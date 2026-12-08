CREATE TABLE IF NOT EXISTS public.maintenance_staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  duty_status text NOT NULL DEFAULT 'on_duty'
    CHECK (duty_status IN ('on_duty', 'off_duty')),
  shift_started_at timestamptz NOT NULL DEFAULT now(),
  shift_ended_at timestamptz,
  CHECK (
    (duty_status = 'on_duty' AND shift_ended_at IS NULL)
    OR (duty_status = 'off_duty' AND shift_ended_at IS NOT NULL AND shift_ended_at >= shift_started_at)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS maintenance_staff_shifts_one_active_uidx
  ON public.maintenance_staff_shifts (staff_id)
  WHERE duty_status = 'on_duty';
CREATE INDEX IF NOT EXISTS maintenance_staff_shifts_history_idx
  ON public.maintenance_staff_shifts (staff_id, shift_started_at DESC);

ALTER TABLE public.maintenance_staff_shifts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS maintenance_staff_shifts_select ON public.maintenance_staff_shifts;
CREATE POLICY maintenance_staff_shifts_select
  ON public.maintenance_staff_shifts
  FOR SELECT TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'));

REVOKE ALL ON public.maintenance_staff_shifts FROM PUBLIC, authenticated;
GRANT SELECT ON public.maintenance_staff_shifts TO authenticated;

CREATE OR REPLACE FUNCTION public.start_maintenance_staff_shift()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_shift_id uuid;
BEGIN
  IF COALESCE(public.current_role(), '') <> 'maintenance' THEN
    RAISE EXCEPTION 'Only Maintenance staff can start a Maintenance shift.';
  END IF;
  PERFORM profile.id
  FROM public.profiles AS profile
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE profile.id = auth.uid()
    AND profile.active
    AND role.name = 'maintenance'
  FOR UPDATE OF profile;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active Maintenance staff profile is required to start a shift.';
  END IF;

  INSERT INTO public.maintenance_staff_shifts (staff_id, duty_status)
  VALUES (auth.uid(), 'on_duty')
  ON CONFLICT (staff_id) WHERE duty_status = 'on_duty'
    DO NOTHING
  RETURNING id INTO v_shift_id;

  IF v_shift_id IS NULL THEN
    SELECT shift.id
    INTO v_shift_id
    FROM public.maintenance_staff_shifts AS shift
    WHERE shift.staff_id = auth.uid()
      AND shift.duty_status = 'on_duty';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The Maintenance shift could not be started.';
    END IF;
  END IF;

  RETURN v_shift_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.end_maintenance_staff_shift()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(public.current_role(), '') <> 'maintenance' THEN
    RAISE EXCEPTION 'Only Maintenance staff can end a Maintenance shift.';
  END IF;

  UPDATE public.maintenance_staff_shifts
  SET duty_status = 'off_duty',
      shift_ended_at = now()
  WHERE staff_id = auth.uid()
    AND duty_status = 'on_duty';

  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_maintenance_staff_on_duty()
RETURNS TABLE (staff_id uuid, full_name text, shift_started_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('maintenance', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to view Maintenance shift records.';
  END IF;

  RETURN QUERY
  SELECT
    profile.id,
    COALESCE(NULLIF(btrim(profile.full_name), ''), profile.email, 'Maintenance staff')::text,
    shift.shift_started_at
  FROM public.maintenance_staff_shifts AS shift
  JOIN public.profiles AS profile ON profile.id = shift.staff_id
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE shift.duty_status = 'on_duty'
    AND profile.active
    AND role.name = 'maintenance'
  ORDER BY shift.shift_started_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_ineligible_maintenance_staff_shift()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT COALESCE(NEW.active, false)
     OR NOT EXISTS (
       SELECT 1
       FROM public.roles AS role
       WHERE role.id = NEW.role_id
         AND role.name = 'maintenance'
     ) THEN
    UPDATE public.maintenance_staff_shifts
    SET duty_status = 'off_duty',
        shift_ended_at = now()
    WHERE staff_id = NEW.id
      AND duty_status = 'on_duty';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_close_maintenance_shift ON public.profiles;
CREATE TRIGGER profiles_close_maintenance_shift
  AFTER UPDATE OF active, role_id ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.close_ineligible_maintenance_staff_shift();

REVOKE ALL ON FUNCTION public.start_maintenance_staff_shift() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_maintenance_staff_shift() TO authenticated;
REVOKE ALL ON FUNCTION public.end_maintenance_staff_shift() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.end_maintenance_staff_shift() TO authenticated;
REVOKE ALL ON FUNCTION public.get_maintenance_staff_on_duty() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_maintenance_staff_on_duty() TO authenticated;
