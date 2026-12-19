-- ============================================================
-- Driver app test rides (driver@test.com)
-- ============================================================
-- Run by hand in the Supabase SQL Editor AFTER migrations 005 to 010. Every
-- ride gets ride_direction, pickup_label and dropoff_label.
--
-- RESETS on every run: deletes driver@test.com's rides for the two test
-- children (Liam Test, Zoe Test) and recreates them. Run it again any time
-- you want fresh rides to test the flow. Other data is not touched.
-- (Replaces supabase/test_data/driver_test_rides.sql.)
--
-- Creates, in South African time (Africa/Johannesburg):
--   Past      : COMPLETED rides on each weekday of the last 7 days (Liam 07:00
--               and Zoe 14:30, plus a second Liam ride at 14:30 on some days so
--               "trip 2" pricing shows). Fares are calculated by the database
--               trigger from migration 007 (nothing is hard-coded here).
--   Yesterday : Zoe 14:30 CANCELLED by driver
--   Today     : Liam 07:00 home -> school, Zoe 14:30 school -> home (upcoming)
--   Every weekday after today until the end of next week:
--               Liam 07:00 home -> school, Zoe 14:30 school -> home (upcoming)
-- Also refreshes the test driver's documents: licence expires in 20 days (amber
-- warning), police clearance approved.
-- Liam has a special requirement ("Uses a booster seat").
-- Coordinates are approximate (within roughly 100-200 m).
-- ============================================================

DO $$
DECLARE
  v_driver_id  UUID;
  v_parent_id  UUID;
  v_liam_id    UUID;
  v_zoe_id     UUID;

  v_home_addr  TEXT             := '14 Kildare Road, Newlands, Cape Town, 7700';
  v_home_lat   DOUBLE PRECISION := -33.9745;
  v_home_lng   DOUBLE PRECISION := 18.4628;

  v_liam_school TEXT             := 'Rondebosch Boys'' Preparatory School';
  v_liam_addr   TEXT             := 'Rouwkoop Road, Rondebosch, Cape Town, 7700';
  v_liam_lat    DOUBLE PRECISION := -33.9617;
  v_liam_lng    DOUBLE PRECISION := 18.4720;

  v_zoe_school TEXT             := 'Herschel Girls'' School';
  v_zoe_addr   TEXT             := 'Herschel Road, Claremont, Cape Town, 7708';
  v_zoe_lat    DOUBLE PRECISION := -33.9822;
  v_zoe_lng    DOUBLE PRECISION := 18.4688;

  v_home_label  TEXT := 'Home';
  v_liam_label  TEXT := 'Rondebosch Boys Prep';
  v_zoe_label   TEXT := 'Herschel Girls';

  v_fare      NUMERIC(10,2) := 85.00;
  v_tz        TEXT := 'Africa/Johannesburg';
  v_today     DATE;
  v_yesterday DATE;
  v_end       DATE;
  v_day       DATE;
BEGIN
  -- ── Accounts ──────────────────────────────────────────────────────────────
  SELECT id INTO v_driver_id FROM auth.users WHERE email = 'driver@test.com';
  SELECT id INTO v_parent_id FROM auth.users WHERE email = 'parent@test.com';

  IF v_driver_id IS NULL THEN RAISE EXCEPTION 'driver@test.com not found in auth.users'; END IF;
  IF v_parent_id IS NULL THEN RAISE EXCEPTION 'parent@test.com not found in auth.users'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.drivers WHERE id = v_driver_id) THEN
    RAISE EXCEPTION 'driver@test.com has no row in public.drivers (id %)', v_driver_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parents WHERE id = v_parent_id) THEN
    RAISE EXCEPTION 'parent@test.com has no row in public.parents (id %)', v_parent_id;
  END IF;

  -- Parent name and phone shown on Ride Detail (only filled in if empty).
  UPDATE public.parents
     SET full_name = CASE WHEN COALESCE(btrim(full_name), '') = '' THEN 'Sarah Test' ELSE full_name END,
         phone     = COALESCE(NULLIF(btrim(phone), ''), '082 555 0123')
   WHERE id = v_parent_id;

  -- ── Children (created if missing, details refreshed) ──────────────────────
  SELECT id INTO v_liam_id FROM public.children
   WHERE parent_id = v_parent_id AND full_name = 'Liam Test';
  IF v_liam_id IS NULL THEN
    INSERT INTO public.children (parent_id, full_name, school_name)
    VALUES (v_parent_id, 'Liam Test', v_liam_school)
    RETURNING id INTO v_liam_id;
  END IF;
  UPDATE public.children
     SET school_name = v_liam_school, grade = 'Grade 4',
         date_of_birth = DATE '2017-03-14',
         special_requirements = 'Uses a booster seat'
   WHERE id = v_liam_id;

  SELECT id INTO v_zoe_id FROM public.children
   WHERE parent_id = v_parent_id AND full_name = 'Zoe Test';
  IF v_zoe_id IS NULL THEN
    INSERT INTO public.children (parent_id, full_name, school_name)
    VALUES (v_parent_id, 'Zoe Test', v_zoe_school)
    RETURNING id INTO v_zoe_id;
  END IF;
  UPDATE public.children
     SET school_name = v_zoe_school, grade = 'Grade 7',
         date_of_birth = DATE '2014-06-02',
         special_requirements = NULL
   WHERE id = v_zoe_id;

  -- Parent can see this driver (parent app Track screen).
  INSERT INTO public.parent_driver_assignments (parent_id, driver_id)
  VALUES (v_parent_id, v_driver_id)
  ON CONFLICT (parent_id, driver_id) DO NOTHING;

  -- ── Reset this driver's test rides ────────────────────────────────────────
  DELETE FROM public.rides
   WHERE driver_id = v_driver_id
     AND child_id IN (v_liam_id, v_zoe_id);

  v_today     := (now() AT TIME ZONE v_tz)::date;
  v_yesterday := v_today - 1;
  v_end       := date_trunc('week', v_today)::date + 11;  -- Friday next week

  -- ── Driver documents (amber licence warning) ─────────────────────────────
  UPDATE public.drivers
     SET licence_number = 'TEST-DL-123456',
         licence_expiry = v_today + 20,
         police_clearance_status = 'approved'
   WHERE id = v_driver_id;

  -- ── Past completed rides, oldest first so trip numbers come out right ────
  -- The fare columns are filled in by the rides_fare_on_complete trigger.
  FOR v_day IN
    SELECT d::date
      FROM generate_series(v_today - 7, v_today - 1, INTERVAL '1 day') AS d
     WHERE d::date = v_yesterday OR extract(isodow FROM d) BETWEEN 1 AND 5
  LOOP
    -- Liam morning (trip 1)
    INSERT INTO public.rides (child_id, driver_id, scheduled_time,
        pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
        status, fare_amount, actual_pickup_time, actual_dropoff_time,
        ride_direction, pickup_label, dropoff_label)
      VALUES (v_liam_id, v_driver_id, (v_day + TIME '07:00') AT TIME ZONE v_tz,
        v_home_addr, v_home_lat, v_home_lng, v_liam_addr, v_liam_lat, v_liam_lng,
        'completed', 0,
        (v_day + TIME '07:03') AT TIME ZONE v_tz,
        (v_day + TIME '07:24') AT TIME ZONE v_tz,
        'to_school', v_home_label, v_liam_label);

    -- Liam afternoon (trip 2 that day) on yesterday and every other day
    IF v_day = v_yesterday OR extract(day FROM v_day)::int % 2 = 0 THEN
      INSERT INTO public.rides (child_id, driver_id, scheduled_time,
        pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
        status, fare_amount, actual_pickup_time, actual_dropoff_time,
        ride_direction, pickup_label, dropoff_label)
      VALUES (v_liam_id, v_driver_id, (v_day + TIME '14:30') AT TIME ZONE v_tz,
        v_liam_addr, v_liam_lat, v_liam_lng, v_home_addr, v_home_lat, v_home_lng,
        'completed', 0,
        (v_day + TIME '14:35') AT TIME ZONE v_tz,
        (v_day + TIME '14:58') AT TIME ZONE v_tz,
        'from_school', v_liam_label, v_home_label);
    END IF;

    -- Zoe afternoon (trip 1 for her). Yesterday's is the cancelled one below.
    IF v_day <> v_yesterday THEN
      INSERT INTO public.rides (child_id, driver_id, scheduled_time,
        pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
        status, fare_amount, actual_pickup_time, actual_dropoff_time,
        ride_direction, pickup_label, dropoff_label)
      VALUES (v_zoe_id, v_driver_id, (v_day + TIME '14:30') AT TIME ZONE v_tz,
        v_zoe_addr, v_zoe_lat, v_zoe_lng, v_home_addr, v_home_lat, v_home_lng,
        'completed', 0,
        (v_day + TIME '14:33') AT TIME ZONE v_tz,
        (v_day + TIME '14:55') AT TIME ZONE v_tz,
        'from_school', v_zoe_label, v_home_label);
    END IF;
  END LOOP;

  -- Yesterday: Zoe's ride was cancelled by the driver.
  INSERT INTO public.rides (child_id, driver_id, scheduled_time,
    pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
    status, fare_amount, cancelled_by, cancellation_reason,
    ride_direction, pickup_label, dropoff_label)
  VALUES (v_zoe_id, v_driver_id, (v_yesterday + TIME '14:30') AT TIME ZONE v_tz,
    v_zoe_addr, v_zoe_lat, v_zoe_lng, v_home_addr, v_home_lat, v_home_lng,
    'cancelled', 0, 'driver', 'Vehicle breakdown or maintenance required',
    'from_school', v_zoe_label, v_home_label);

  -- ── Today and every weekday until Friday next week ───────────────────────
  -- Today is always included, even on a weekend, so Home has rides to test.
  FOR v_day IN
    SELECT d::date
      FROM generate_series(v_today, v_end, INTERVAL '1 day') AS d
     WHERE d::date = v_today OR extract(isodow FROM d) BETWEEN 1 AND 5
  LOOP
    -- Liam: morning, home -> school
    INSERT INTO public.rides (child_id, driver_id, scheduled_time,
      pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
      status, fare_amount, ride_direction, pickup_label, dropoff_label)
    VALUES (v_liam_id, v_driver_id, (v_day + TIME '07:00') AT TIME ZONE v_tz,
      v_home_addr, v_home_lat, v_home_lng, v_liam_addr, v_liam_lat, v_liam_lng,
      'scheduled', v_fare, 'to_school', v_home_label, v_liam_label);

    -- Zoe: afternoon, school -> home
    INSERT INTO public.rides (child_id, driver_id, scheduled_time,
      pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
      status, fare_amount, ride_direction, pickup_label, dropoff_label)
    VALUES (v_zoe_id, v_driver_id, (v_day + TIME '14:30') AT TIME ZONE v_tz,
      v_zoe_addr, v_zoe_lat, v_zoe_lng, v_home_addr, v_home_lat, v_home_lng,
      'scheduled', v_fare, 'from_school', v_zoe_label, v_home_label);
  END LOOP;

  RAISE NOTICE 'Test rides reset for driver % (Liam %, Zoe %)', v_driver_id, v_liam_id, v_zoe_id;
END $$;
