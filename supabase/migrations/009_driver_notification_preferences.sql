-- ============================================================
-- 009: Driver notification preferences
-- ============================================================
-- Safe to run more than once. Copy to schoolride-parent/supabase/migrations too.
-- Run AFTER 008. Parent app impact: none.
--
-- Same pattern as parents.notification_preferences (migration 004): a jsonb
-- column of true/false toggles. Drivers have no UPDATE rights on `drivers`
-- (005), so they save through set_driver_notification_preferences(), which
-- changes ONLY this column on the caller's own row and only accepts the known
-- keys with true/false values.
--
-- Events (one toggle each). Sending is built in Checkpoint 3; this only stores
-- the choices:
--   new_ride_assigned, ride_changed, ride_cancelled, ride_reminder,
--   earnings_summary, document_expiry
-- ============================================================

ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS notification_preferences JSONB
  DEFAULT jsonb_build_object(
    'new_ride_assigned', true,
    'ride_changed',      true,
    'ride_cancelled',    true,
    'ride_reminder',     true,
    'earnings_summary',  true,
    'document_expiry',   true
  );

-- Existing drivers get the defaults too.
UPDATE public.drivers
   SET notification_preferences = jsonb_build_object(
         'new_ride_assigned', true, 'ride_changed', true, 'ride_cancelled', true,
         'ride_reminder', true, 'earnings_summary', true, 'document_expiry', true)
 WHERE notification_preferences IS NULL;

CREATE OR REPLACE FUNCTION public.set_driver_notification_preferences(prefs JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid   UUID := auth.uid();
  v_key   TEXT;
  v_known TEXT[] := ARRAY['new_ride_assigned','ride_changed','ride_cancelled',
                          'ride_reminder','earnings_summary','document_expiry'];
  v_clean JSONB := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.drivers WHERE id = v_uid) THEN
    RAISE EXCEPTION 'Not a driver';
  END IF;
  IF prefs IS NULL OR jsonb_typeof(prefs) <> 'object' THEN
    RAISE EXCEPTION 'Preferences must be a JSON object';
  END IF;

  FOREACH v_key IN ARRAY v_known LOOP
    IF prefs ? v_key THEN
      IF jsonb_typeof(prefs -> v_key) <> 'boolean' THEN
        RAISE EXCEPTION '% must be true or false', v_key;
      END IF;
      v_clean := v_clean || jsonb_build_object(v_key, prefs -> v_key);
    END IF;
  END LOOP;

  UPDATE public.drivers
     SET notification_preferences = COALESCE(notification_preferences, '{}'::jsonb) || v_clean
   WHERE id = v_uid;

  RETURN (SELECT notification_preferences FROM public.drivers WHERE id = v_uid);
END; $$;

REVOKE ALL ON FUNCTION public.set_driver_notification_preferences(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_driver_notification_preferences(JSONB) TO authenticated;
