-- ============================================================
-- 008: Driver weekly availability
-- ============================================================
-- Safe to run more than once. Copy to schoolride-parent/supabase/migrations too.
-- Run AFTER 007. Parent app impact: none (new table only).
--
-- One row per driver per day of the week (day_of_week: 1 = Monday ... 7 = Sunday).
--   available    : whole day
--   partial      : only between start_time and end_time
--   unavailable  : not working that day
-- A day with no row is treated as "available" by the app.
-- Drivers can read, create and change only their own rows. No delete.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.driver_availability (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id   UUID NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  status      TEXT NOT NULL DEFAULT 'available'
              CHECK (status IN ('available', 'partial', 'unavailable')),
  start_time  TIME,
  end_time    TIME,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT driver_availability_one_per_day UNIQUE (driver_id, day_of_week),
  CONSTRAINT driver_availability_partial_window CHECK (
    status <> 'partial' OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
  )
);

ALTER TABLE public.driver_availability ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "driver select own availability" ON public.driver_availability;
CREATE POLICY "driver select own availability"
  ON public.driver_availability FOR SELECT TO authenticated
  USING (driver_id = auth.uid());

DROP POLICY IF EXISTS "driver insert own availability" ON public.driver_availability;
CREATE POLICY "driver insert own availability"
  ON public.driver_availability FOR INSERT TO authenticated
  WITH CHECK (driver_id = auth.uid());

DROP POLICY IF EXISTS "driver update own availability" ON public.driver_availability;
CREATE POLICY "driver update own availability"
  ON public.driver_availability FOR UPDATE TO authenticated
  USING (driver_id = auth.uid())
  WITH CHECK (driver_id = auth.uid());

REVOKE ALL ON public.driver_availability FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.driver_availability TO authenticated;
