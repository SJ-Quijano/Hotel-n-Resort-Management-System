CREATE OR REPLACE FUNCTION public.confirm_housekeeping_guest_request(p_task_id integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller_role text;
  updated boolean;
BEGIN
  SELECT role.name
  INTO caller_role
  FROM public.profiles AS profile
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE profile.id = auth.uid()
    AND profile.active = true;

  IF caller_role NOT IN ('receptionist', 'manager', 'admin') THEN
    RAISE EXCEPTION 'Only reception or management may confirm a completed guest request';
  END IF;

  UPDATE public.housekeeping_tasks
  SET request_status = 'confirmed'
  WHERE id = p_task_id
    AND request_type IS NOT NULL
    AND request_status = 'done';

  updated := FOUND;
  RETURN updated;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_housekeeping_guest_request(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_housekeeping_guest_request(integer) TO authenticated;