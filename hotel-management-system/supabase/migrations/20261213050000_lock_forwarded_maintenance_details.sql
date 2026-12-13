CREATE OR REPLACE FUNCTION public.prevent_maintenance_edit_of_forwarded_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller_role text;
BEGIN
  IF OLD.source = 'receptionist' THEN
    SELECT role.name
    INTO caller_role
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true;

    IF caller_role = 'maintenance' AND (
      NEW.title IS DISTINCT FROM OLD.title
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.room_id IS DISTINCT FROM OLD.room_id
      OR NEW.priority IS DISTINCT FROM OLD.priority
      OR NEW.reported_by IS DISTINCT FROM OLD.reported_by
      OR NEW.reported_by_name IS DISTINCT FROM OLD.reported_by_name
      OR NEW.source IS DISTINCT FROM OLD.source
    ) THEN
      RAISE EXCEPTION 'Maintenance staff cannot edit the details of receptionist-forwarded requests';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_maintenance_edit_forwarded_request
  ON public.maintenance_requests;
CREATE TRIGGER prevent_maintenance_edit_forwarded_request
  BEFORE UPDATE OF title, description, room_id, priority, reported_by, reported_by_name, source
  ON public.maintenance_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_maintenance_edit_of_forwarded_request();