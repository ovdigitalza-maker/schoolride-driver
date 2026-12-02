-- ============================================================
-- 006: Ride labels + direction, drivers can't cancel, support requests
-- ============================================================
-- Safe to run more than once. Copy to schoolride-parent/supabase/migrations too.
--
-- Parent app impact: none. Only NEW columns (with defaults / nullable) and a
-- NEW table are added. No existing column, policy or the parent cancel policy
-- (002) is touched. Parent inserts that don't mention the new columns keep
-- working (ride_direction defaults to 'other').
--
-- 1. rides.ride_direction (to_school | from_school | other),
--    rides.pickup_label, rides.dropoff_label (short names such as "Home")
-- 2. Drivers can no longer cancel rides: the guard trigger from 005 is
--    replaced. A driver can only move a ride forward (start, collect,
--    deliver). Label/direction fields are read-only for drivers.
-- 3. ride_support_requests: what a driver sends instead of cancelling.
--    Drivers can create and read only their own. Staff resolve them in the
--    SQL Editor / admin dashboard (status open -> resolved).
-- ============================================================


-- ─── 1. Ride direction and address labels ────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ride_direction') THEN
    CREATE TYPE public.ride_direction AS ENUM ('to_school', 'from_school', 'other');
  END IF;
END $$;

ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS ride_direction public.ride_direction NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS pickup_label   TEXT,
  ADD COLUMN IF NOT EXISTS dropoff_label  TEXT;


-- ─── 2. Drivers can't cancel ─────────────────────────────────────────────────
-- Replaces the guard from 005. Applies only when the ride's own driver makes
-- the update. Parents (002 cancel policy) and the SQL Editor / admin are not
-- affected (auth.uid() is not the ride's driver there).
-- Allowed driver moves:
--   scheduled               -> in_progress   (start navigation)
--   in_progress, no pickup  -> in_progress + actual_pickup_time  (collected)
--   in_progress, picked up  -> completed     (delivered)
-- Anything else, including setting status to cancelled, is rejected.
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
  OR NEW.ride_direction  IS DISTINCT FROM OLD.ride_direction
  OR NEW.pickup_label    IS DISTINCT FROM OLD.pickup_label
  OR NEW.dropoff_label   IS DISTINCT FROM OLD.dropoff_label
  OR NEW.fare_amount     IS DISTINCT FROM OLD.fare_amount
  OR NEW.created_at      IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Drivers can only update the progress of a ride';
  END IF;

  IF NEW.status = 'cancelled' THEN
    RAISE EXCEPTION 'Drivers cannot cancel rides. Contact School Ride support instead';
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

  ELSE
    RAISE EXCEPTION 'Ride cannot move from % to %', OLD.status, NEW.status;
  END IF;

  -- Drivers can't touch the cancellation fields.
  NEW.cancelled_by        := OLD.cancelled_by;
  NEW.cancellation_reason := OLD.cancellation_reason;
  RETURN NEW;
END; $$;

-- The trigger itself (from 005) already points at this function name.
DROP TRIGGER IF EXISTS rides_driver_update_guard ON public.rides;
CREATE TRIGGER rides_driver_update_guard
  BEFORE UPDATE ON public.rides
  FOR EACH ROW EXECUTE FUNCTION public.guard_driver_ride_update();


-- ─── 3. Support requests ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.ride_support_requests (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id    UUID NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
  driver_id  UUID NOT NULL REFERENCES public.drivers(id),
  reason     TEXT NOT NULL,
  note       TEXT,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT support_request_other_needs_note
    CHECK (reason <> 'Other' OR COALESCE(btrim(note), '') <> '')
);

CREATE INDEX IF NOT EXISTS ride_support_requests_ride_idx   ON public.ride_support_requests (ride_id);
CREATE INDEX IF NOT EXISTS ride_support_requests_driver_idx ON public.ride_support_requests (driver_id);

ALTER TABLE public.ride_support_requests ENABLE ROW LEVEL SECURITY;

-- Drivers can create a request for their OWN ride, as themselves, as 'open'.
DROP POLICY IF EXISTS "driver insert own support requests" ON public.ride_support_requests;
CREATE POLICY "driver insert own support requests"
  ON public.ride_support_requests FOR INSERT TO authenticated
  WITH CHECK (
    driver_id = auth.uid()
    AND status = 'open'
    AND EXISTS (
      SELECT 1 FROM public.rides r
       WHERE r.id = ride_id AND r.driver_id = auth.uid()
    )
  );

-- Drivers can read only their own requests. No update or delete for drivers.
DROP POLICY IF EXISTS "driver select own support requests" ON public.ride_support_requests;
CREATE POLICY "driver select own support requests"
  ON public.ride_support_requests FOR SELECT TO authenticated
  USING (driver_id = auth.uid());

REVOKE ALL ON public.ride_support_requests FROM anon;
GRANT SELECT, INSERT ON public.ride_support_requests TO authenticated;
