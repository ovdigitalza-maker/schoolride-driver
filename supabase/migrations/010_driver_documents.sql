-- ============================================================
-- 010: Driver documents (licence and police clearance)
-- ============================================================
-- Safe to run more than once. Copy to schoolride-parent/supabase/migrations too.
-- Run AFTER 009. Parent app impact: none (new nullable columns).
--
-- Read-only for drivers (they have no UPDATE rights on `drivers`); School Ride
-- keeps these up to date in the SQL Editor / admin dashboard.
--   licence_number
--   licence_expiry            (date; the app warns 30 days before and flags expired)
--   police_clearance_status   not_submitted | pending | approved | expired | rejected
--
-- Test data: driver@test.com gets a licence that expires in 20 days so the
-- amber warning shows. (supabase/seed_driver_test_rides.sql refreshes this.)
-- ============================================================

ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS licence_number           TEXT,
  ADD COLUMN IF NOT EXISTS licence_expiry           DATE,
  ADD COLUMN IF NOT EXISTS police_clearance_status  TEXT NOT NULL DEFAULT 'not_submitted';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'drivers_police_clearance_status_check'
  ) THEN
    ALTER TABLE public.drivers
      ADD CONSTRAINT drivers_police_clearance_status_check
      CHECK (police_clearance_status IN
             ('not_submitted', 'pending', 'approved', 'expired', 'rejected'));
  END IF;
END $$;

UPDATE public.drivers d
   SET licence_number          = 'TEST-DL-123456',
       licence_expiry          = (now() AT TIME ZONE 'Africa/Johannesburg')::date + 20,
       police_clearance_status = 'approved'
  FROM auth.users u
 WHERE u.id = d.id AND u.email = 'driver@test.com';
