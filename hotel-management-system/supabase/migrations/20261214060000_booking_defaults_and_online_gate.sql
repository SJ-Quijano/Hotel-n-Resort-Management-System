CREATE OR REPLACE FUNCTION public.public_booking_settings()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'default_check_in_time',
    (SELECT NULLIF(btrim(setting.value), '')::time::text
     FROM public.system_settings AS setting
     WHERE setting.key = 'default_check_in_time'),
    'default_check_out_time',
    (SELECT NULLIF(btrim(setting.value), '')::time::text
     FROM public.system_settings AS setting
     WHERE setting.key = 'default_check_out_time'),
    'online_booking_enabled',
    lower(btrim(COALESCE(
      (SELECT setting.value
       FROM public.system_settings AS setting
       WHERE setting.key = 'online_booking_enabled'),
      'true'
    ))) NOT IN ('false', 'no', 'off', '0')
  );
$function$;

REVOKE ALL ON FUNCTION public.public_booking_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_booking_settings() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.apply_booking_settings_to_reservation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  booking_settings jsonb := public.public_booking_settings();
  actor_role text := COALESCE(public.get_my_role(), '');
  default_check_in_time time := (booking_settings->>'default_check_in_time')::time;
  default_check_out_time time := (booking_settings->>'default_check_out_time')::time;
  online_booking_enabled boolean := (booking_settings->>'online_booking_enabled')::boolean;
BEGIN
  IF actor_role NOT IN (
    'admin',
    'manager',
    'receptionist',
    'reservation_officer',
    'housekeeping',
    'maintenance',
    'accountant'
  ) THEN
    IF NOT online_booking_enabled THEN
      RAISE EXCEPTION 'Online booking is currently unavailable. Please contact the hotel to make a reservation.';
    END IF;
    NEW.check_in_time := COALESCE(NEW.check_in_time, default_check_in_time);
    NEW.check_out_time := COALESCE(NEW.check_out_time, default_check_out_time);
  ELSE
    NEW.check_in_time := COALESCE(default_check_in_time, NEW.check_in_time);
    NEW.check_out_time := COALESCE(default_check_out_time, NEW.check_out_time);
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_booking_settings_to_reservation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS apply_booking_settings_to_reservation ON public.reservations;
CREATE TRIGGER apply_booking_settings_to_reservation
  BEFORE INSERT ON public.reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_booking_settings_to_reservation();
