CREATE OR REPLACE FUNCTION public.guard_forwarded_housekeeping_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller_role text;
BEGIN
  IF OLD.request_type IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role.name
  INTO caller_role
  FROM public.profiles AS profile
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE profile.id = auth.uid()
    AND profile.active = true;

  IF caller_role = 'housekeeping' THEN
    IF NEW.room_id IS DISTINCT FROM OLD.room_id
       OR NEW.task_type IS DISTINCT FROM OLD.task_type
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.request_type IS DISTINCT FROM OLD.request_type THEN
      RAISE EXCEPTION 'Housekeeping staff cannot edit receptionist-forwarded request details';
    END IF;

    IF NEW.request_status IS DISTINCT FROM OLD.request_status
       AND NOT (
         (OLD.request_status = 'sent' AND NEW.request_status = 'accepted')
         OR (OLD.request_status = 'accepted' AND NEW.request_status = 'done')
       ) THEN
      RAISE EXCEPTION 'Housekeeping may only accept a request or mark accepted work done';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_forwarded_housekeeping_request
  ON public.housekeeping_tasks;
CREATE TRIGGER guard_forwarded_housekeeping_request
  BEFORE UPDATE OF room_id, task_type, notes, request_type, request_status
  ON public.housekeeping_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_forwarded_housekeeping_request();