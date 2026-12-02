-- ============================================================
-- 005: Driver ride flow (driver app)
-- ============================================================
-- Run by hand in the Supabase SQL Editor. Safe to run more than once.
-- Copy this file to schoolride-parent/supabase/migrations as well, so the
-- numbered history stays in one place.
--
-- RIDE STATUSES: no enum change. The existing ride_status values are reused
-- so the parent app keeps working (its Track screen looks for 'in_progress'):
--
--   Driver app label     rides.status   actual_pickup_time
--   ------------------   ------------   ------------------
--   Upcoming             scheduled      null
--   En route to pickup   in_progress    null
--   Child on board       in_progress    set (collection time)
--   Completed            completed      set (+ actual_dropoff_time)
--   Cancelled            cancelled      -
--
-- Already in the schema and reused: rides.cancellation_reason,
-- rides.cancelled_by ('driver'), rides.actual_pickup_time,
-- rides.actual_dropoff_time, children.photo_url,
-- children.special_requirements, parents.full_name, parents.phone.
--
-- What this file adds:
--   1. children.date_of_birth (for the child's age)
--   2. Driver read access: own profile, own rides, children on own rides
--   3. Parent name + phone for a driver's own ride, via a function
--      (drivers get NO direct access to the parents table, so they can't
--      see parent emails, addresses, push tokens or anything payment-related)
--   4. Driver update access to own rides, guarded by a trigger that only
--      allows forward status moves and sets the timestamps server-side
--   5. Realtime on the rides table
-- ============================================================


-- ─── 1. Child age ────────────────────────────────────────────────────────────

ALTER TABLE public.children ADD COLUMN IF NOT EXISTS date_of_birth DATE;


-- ─── 2. Driver read access ───────────────────────────────────────────────────

DROP POLICY IF EXISTS "driver select own profile" ON public.drivers;
CREATE POLICY "driver select own profile"
  ON public.drivers FOR SELECT TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS "driver select own rides" ON public.rides;
CREATE POLICY "driver select own rides"
  ON public.rides FOR SELECT TO authenticated
  USING (driver_id = auth.uid());

-- Helper for the children policy. SECURITY DEFINER avoids an RLS loop
-- (children policy -> rides policy -> children policy -> ...).
CREATE OR REPLACE FUNCTION public.is_driver_for_child(p_child_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.rides
     WHERE child_id = p_child_id
       AND driver_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_driver_for_child(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_driver_for_child(UUID) TO authenticated;

DROP POLICY IF EXISTS "driver select children on own rides" ON public.children;
CREATE POLICY "driver select children on own rides"
  ON public.children FOR SELECT TO authenticated
  USING (public.is_driver_for_child(id));


-- ─── 3. Parent contact for a driver's own ride ───────────────────────────────
-- Returns only name and phone, and only if the ride belongs to the caller.
-- App usage: supabase.rpc('get_ride_parent_contact', { p_ride_id: rideId })

CREATE OR REPLACE FUNCTION public.get_ride_parent_contact(p_ride_id UUID)
RETURNS TABLE (full_name TEXT, phone TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.full_name, p.phone
    FROM public.rides r
    JOIN public.children c ON c.id = r.child_id
    JOIN public.parents  p ON p.id = c.parent_id
   WHERE r.id = p_ride_id
     AND r.driver_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_ride_parent_contact(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ride_parent_contact(UUID) TO authenticated;


-- ─── 4. Driver updates to own rides ──────────────────────────────────────────

DROP POLICY IF EXISTS "driver update own rides" ON public.rides;
CREATE POLICY "driver update own rides"
  ON public.rides FOR UPDATE TO authenticated
  USING (driver_id = auth.uid())
  WITH CHECK (driver_id = auth.uid());

-- Guard: applies only when the ride's own driver makes the update.
-- Parents (002 cancel policy) and the SQL Editor / admin are not affected.
-- Allowed driver moves:
--   scheduled               -> in_progress   (start navigation)
--   in_progress, no pickup  -> in_progress + actual_pickup_time  (collected)
--   in_progress, picked up  -> completed     (delivered)
--   scheduled               -> cancelled     (reason required)
--   in_progress, no pickup  -> cancelled     (reason required)
-- Never: cancel once the child is on board, or move backwards.
-- Timestamps are set from the server clock, not the phone.
CREATE OR REPLACE FUNCTION public.guard_driver_ride_update()
RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL OR OLD.driver_id IS DISTINCT FROM v_uid THEN
    RETURN NEW;
  END IF;

  -- Fields a driver may never change.
  IF NEW.child_id        IS DISTINCT FROM OLD.child_id
  OR NEW.driver_id       IS DISTINCT FROM OLD.driver_id
  OR NEW.scheduled_time  IS DISTINCT FROM OLD.scheduled_time
  OR NEW.pickup_address  IS DISTINCT FROM OLD.pickup_address
  OR NEW.pickup_lat      IS DISTINCT FROM OLD.pickup_lat
  OR NEW.pickup_lng      IS DISTINCT FROM OLD.pickup_lng
  OR NEW.dropoff_address IS DISTINCT FROM OLD.dropoff_address
  OR NEW.dropoff_lat     IS DISTINCT FROM OLD.dropoff_lat
  OR NEW.dropoff_lng     IS DISTINCT FROM OLD.dropoff_lng
  OR NEW.created_at      IS DISTINCT FROM OLD.created_at
  OR (NEW.fare_amount IS DISTINCT FROM OLD.fare_amount AND NEW.status <> 'cancelled')
  THEN
    RAISE EXCEPTION 'Drivers can only update the progress of a ride';
  END IF;

  -- Start navigation
  IF OLD.status = 'scheduled' AND NEW.status = 'in_progress' THEN
    NEW.actual_pickup_time  := NULL;
    NEW.actual_dropoff_time := NULL;

  -- Confirm collection (or a harmless repeat)
  ELSIF OLD.status = 'in_progress' AND NEW.status = 'in_progress' THEN
    IF NEW.actual_pickup_time IS NOT NULL THEN
      NEW.actual_pickup_time := COALESCE(OLD.actual_pickup_time, now());
    ELSE
      NEW.actual_pickup_time := OLD.actual_pickup_time;
    END IF;
    NEW.actual_dropoff_time := NULL;

  -- Confirm delivery
  ELSIF OLD.status = 'in_progress' AND NEW.status = 'completed' THEN
    IF OLD.actual_pickup_time IS NULL THEN
      RAISE EXCEPTION 'Confirm collection before delivery';
    END IF;
    NEW.actual_pickup_time  := OLD.actual_pickup_time;
    NEW.actual_dropoff_time := now();

  -- Cancel (only before the child is on board)
  ELSIF NEW.status = 'cancelled'
    AND (OLD.status = 'scheduled'
         OR (OLD.status = 'in_progress' AND OLD.actual_pickup_time IS NULL)) THEN
    IF NEW.cancelled_by IS DISTINCT FROM 'driver' THEN
      RAISE EXCEPTION 'cancelled_by must be driver';
    END IF;
    IF COALESCE(btrim(NEW.cancellation_reason), '') = '' THEN
      RAISE EXCEPTION 'A cancellation reason is required';
    END IF;
    NEW.actual_pickup_time  := OLD.actual_pickup_time;
    NEW.actual_dropoff_time := OLD.actual_dropoff_time;
    RETURN NEW;

  ELSE
    RAISE EXCEPTION 'Ride cannot move from % to %', OLD.status, NEW.status;
  END IF;

  -- Non-cancel moves can't touch the cancellation fields.
  NEW.cancelled_by        := OLD.cancelled_by;
  NEW.cancellation_reason := OLD.cancellation_reason;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS rides_driver_update_guard ON public.rides;
CREATE TRIGGER rides_driver_update_guard
  BEFORE UPDATE ON public.rides
  FOR EACH ROW EXECUTE FUNCTION public.guard_driver_ride_update();


-- ─── 5. Realtime on rides ────────────────────────────────────────────────────
-- Realtime respects RLS, so each driver/parent only receives their own rides.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'rides'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rides;
  END IF;
END $$;
