-- ============================================================
-- 007: Driver pay settings + fare calculated in the database
-- ============================================================
-- Safe to run more than once. Copy to schoolride-parent/supabase/migrations too.
-- Run AFTER 006.
--
-- Parent app impact: none. Only NEW columns (nullable) and a NEW table.
-- rides.fare_amount keeps its meaning; it is now filled in automatically when
-- a ride becomes completed.
--
-- 1. driver_pay_settings: ONE row of pay rules. Drivers can read it, nobody
--    can change it from the apps (edit it in the SQL Editor).
-- 2. rides: distance_km, trip_number_of_day, hourly_component, km_component.
-- 3. Trigger rides_fare_on_complete calculates the fare when a ride becomes
--    completed:
--      rate         = senior rate if the driver's years_experience >= senior_min_years,
--                     otherwise junior rate
--      minutes      = collection -> delivery, but never less than min_billable_minutes
--      trip number  = this child's Nth completed ride of the day (South African date)
--      hourly part  = minutes/60 x rate     (trip 1: full rate)
--                     minutes/60 x rate x additional_trip_hourly_factor  (trip 2+)
--      km part      = distance_km x km_rate
--      fare_amount  = hourly part + km part
--    Until live GPS exists (Checkpoint 3), distance_km is the STRAIGHT-LINE
--    distance between pickup and drop-off (haversine), not the road distance.
-- 4. The driver guard from 006 is replaced so drivers also cannot touch the
--    new columns. The fare trigger is named so it fires AFTER the guard.
-- ============================================================


-- ─── 1. Pay settings ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.driver_pay_settings (
  id                            BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),  -- exactly one row
  junior_hourly_rate            NUMERIC(8,2) NOT NULL DEFAULT 85.00,
  senior_hourly_rate            NUMERIC(8,2) NOT NULL DEFAULT 95.00,
  senior_min_years              INTEGER      NOT NULL DEFAULT 2,
  km_rate                       NUMERIC(8,2) NOT NULL DEFAULT 6.80,
  additional_trip_hourly_factor NUMERIC(4,2) NOT NULL DEFAULT 0.50,
  min_billable_minutes          INTEGER      NOT NULL DEFAULT 60,
  updated_at                    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

INSERT INTO public.driver_pay_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.driver_pay_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "driver read pay settings" ON public.driver_pay_settings;
CREATE POLICY "driver read pay settings"
  ON public.driver_pay_settings FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.drivers d WHERE d.id = auth.uid()));

REVOKE ALL ON public.driver_pay_settings FROM anon, authenticated;
GRANT SELECT ON public.driver_pay_settings TO authenticated;


-- ─── 2. Fare breakdown columns on rides ─────────────────────────────────────

ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS distance_km         NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS trip_number_of_day  INTEGER,
  ADD COLUMN IF NOT EXISTS hourly_component    NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS km_component        NUMERIC(10,2);


-- ─── 3. Straight-line distance helper ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.straight_line_km(
  lat1 DOUBLE PRECISION, lng1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION, lng2 DOUBLE PRECISION
) RETURNS NUMERIC
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN NULL
    ELSE round((
      6371 * 2 * asin(sqrt(
        power(sin(radians(lat2 - lat1) / 2), 2)
        + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
      ))
    )::numeric, 2)
  END
$$;


-- ─── 4. Fare calculation when a ride becomes completed ──────────────────────
-- SECURITY DEFINER so the trip number counts this child's rides from ALL
-- drivers (a driver can only see their own rides).

CREATE OR REPLACE FUNCTION public.calc_ride_fare()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s          public.driver_pay_settings%ROWTYPE;
  v_years    INTEGER;
  v_rate     NUMERIC;
  v_minutes  NUMERIC;
  v_trip     INTEGER;
  v_distance NUMERIC;
  v_day      DATE;
  v_hourly   NUMERIC;
BEGIN
  IF NEW.status IS DISTINCT FROM 'completed' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;  -- already priced
  IF NEW.driver_id IS NULL
     OR NEW.actual_pickup_time IS NULL
     OR NEW.actual_dropoff_time IS NULL THEN
    RETURN NEW;  -- nothing to price yet
  END IF;

  SELECT * INTO s FROM public.driver_pay_settings LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;

  SELECT COALESCE(years_experience, 0) INTO v_years FROM public.drivers WHERE id = NEW.driver_id;
  v_rate := CASE WHEN COALESCE(v_years, 0) >= s.senior_min_years
                 THEN s.senior_hourly_rate ELSE s.junior_hourly_rate END;

  v_minutes := GREATEST(
    extract(epoch FROM (NEW.actual_dropoff_time - NEW.actual_pickup_time)) / 60.0,
    s.min_billable_minutes
  );

  v_day := (NEW.scheduled_time AT TIME ZONE 'Africa/Johannesburg')::date;
  SELECT COUNT(*) + 1 INTO v_trip
    FROM public.rides r
   WHERE r.child_id = NEW.child_id
     AND r.id <> NEW.id
     AND r.status = 'completed'
     AND r.actual_dropoff_time IS NOT NULL
     AND r.actual_dropoff_time < NEW.actual_dropoff_time
     AND (r.scheduled_time AT TIME ZONE 'Africa/Johannesburg')::date = v_day;

  v_distance := COALESCE(
    NEW.distance_km,
    public.straight_line_km(NEW.pickup_lat, NEW.pickup_lng, NEW.dropoff_lat, NEW.dropoff_lng),
    0
  );

  v_hourly := (v_minutes / 60.0) * v_rate
              * CASE WHEN v_trip = 1 THEN 1 ELSE s.additional_trip_hourly_factor END;

  NEW.distance_km        := round(v_distance, 2);
  NEW.trip_number_of_day := v_trip;
  NEW.hourly_component   := round(v_hourly, 2);
  NEW.km_component       := round(v_distance * s.km_rate, 2);
  NEW.fare_amount        := NEW.hourly_component + NEW.km_component;
  RETURN NEW;
END; $$;

-- Name matters: triggers on one table fire in alphabetical order, and this one
-- must run AFTER rides_driver_update_guard (which fixes actual_dropoff_time).
DROP TRIGGER IF EXISTS rides_fare_on_complete ON public.rides;
CREATE TRIGGER rides_fare_on_complete
  BEFORE INSERT OR UPDATE ON public.rides
  FOR EACH ROW EXECUTE FUNCTION public.calc_ride_fare();


-- ─── 5. Driver guard (from 006) now also protects the new columns ──────────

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
  IF NEW.child_id           IS DISTINCT FROM OLD.child_id
  OR NEW.driver_id          IS DISTINCT FROM OLD.driver_id
  OR NEW.scheduled_time     IS DISTINCT FROM OLD.scheduled_time
  OR NEW.pickup_address     IS DISTINCT FROM OLD.pickup_address
  OR NEW.pickup_lat         IS DISTINCT FROM OLD.pickup_lat
  OR NEW.pickup_lng         IS DISTINCT FROM OLD.pickup_lng
  OR NEW.dropoff_address    IS DISTINCT FROM OLD.dropoff_address
  OR NEW.dropoff_lat        IS DISTINCT FROM OLD.dropoff_lat
  OR NEW.dropoff_lng        IS DISTINCT FROM OLD.dropoff_lng
  OR NEW.ride_direction     IS DISTINCT FROM OLD.ride_direction
  OR NEW.pickup_label       IS DISTINCT FROM OLD.pickup_label
  OR NEW.dropoff_label      IS DISTINCT FROM OLD.dropoff_label
  OR NEW.fare_amount        IS DISTINCT FROM OLD.fare_amount
  OR NEW.distance_km        IS DISTINCT FROM OLD.distance_km
  OR NEW.trip_number_of_day IS DISTINCT FROM OLD.trip_number_of_day
  OR NEW.hourly_component   IS DISTINCT FROM OLD.hourly_component
  OR NEW.km_component       IS DISTINCT FROM OLD.km_component
  OR NEW.created_at         IS DISTINCT FROM OLD.created_at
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

  -- Confirm delivery (the fare is calculated by rides_fare_on_complete)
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
