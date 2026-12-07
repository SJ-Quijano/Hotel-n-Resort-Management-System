ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS cleaning_status text;

UPDATE public.rooms
SET cleaning_status = CASE
  WHEN status::text = 'cleaning' THEN 'cleaning'
  WHEN status::text = 'dirty' THEN 'dirty'
  ELSE 'clean'
END
WHERE cleaning_status IS NULL;

ALTER TABLE public.rooms
  ALTER COLUMN cleaning_status SET DEFAULT 'clean',
  ALTER COLUMN cleaning_status SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.rooms'::regclass
      AND conname = 'rooms_cleaning_status_check'
  ) THEN
    ALTER TABLE public.rooms
      ADD CONSTRAINT rooms_cleaning_status_check
      CHECK (cleaning_status IN ('dirty', 'cleaning', 'clean', 'inspected'));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_room_cleaning_states(p_room_ids text[])
RETURNS TABLE (room_id text, status text, cleaning_status text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT r.id::text, r.status::text, r.cleaning_status
  FROM public.rooms AS r
  WHERE r.id::text = ANY(COALESCE(p_room_ids, ARRAY[]::text[]));
$$;

REVOKE ALL ON FUNCTION public.get_room_cleaning_states(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_room_cleaning_states(text[]) TO anon, authenticated;

ALTER TABLE public.housekeeping_tasks
  ADD COLUMN IF NOT EXISTS cleaning_status text,
  ADD COLUMN IF NOT EXISTS checkout_reservation_id text,
  ADD COLUMN IF NOT EXISTS checkout_date date,
  ADD COLUMN IF NOT EXISTS cleaned_at timestamptz;

UPDATE public.housekeeping_tasks
SET cleaning_status = CASE lower(status::text)
  WHEN 'in_progress' THEN 'cleaning'
  WHEN 'cleaned' THEN 'clean'
  WHEN 'completed' THEN 'clean'
  WHEN 'inspected' THEN 'inspected'
  ELSE 'dirty'
END
WHERE cleaning_status IS NULL;

ALTER TABLE public.housekeeping_tasks
  ALTER COLUMN cleaning_status SET DEFAULT 'dirty',
  ALTER COLUMN cleaning_status SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.housekeeping_tasks'::regclass
      AND conname = 'housekeeping_tasks_cleaning_status_check'
  ) THEN
    ALTER TABLE public.housekeeping_tasks
      ADD CONSTRAINT housekeeping_tasks_cleaning_status_check
      CHECK (cleaning_status IN ('dirty', 'cleaning', 'clean', 'inspected'));
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS housekeeping_tasks_checkout_reservation_uidx
  ON public.housekeeping_tasks (checkout_reservation_id)
  WHERE checkout_reservation_id IS NOT NULL;

INSERT INTO public.housekeeping_tasks (
  room_id,
  task_type,
  status,
  notes,
  cleaning_status
)
SELECT
  r.id,
  'cleaning',
  CASE WHEN r.cleaning_status = 'cleaning' THEN 'in_progress' ELSE 'pending' END,
  'Outstanding room cleaning task created during room turnover setup.',
  r.cleaning_status
FROM public.rooms AS r
WHERE r.cleaning_status IN ('dirty', 'cleaning')
  AND NOT EXISTS (
    SELECT 1
    FROM public.housekeeping_tasks AS task
    WHERE task.room_id = r.id
      AND task.cleaning_status IN ('dirty', 'cleaning')
      AND COALESCE(task.notes, '') !~* '^Guest (request|complaint)( \([^)]*\))?:'
  );

ALTER TABLE public.maintenance_requests
  ADD COLUMN IF NOT EXISTS reported_on date;

CREATE OR REPLACE FUNCTION public.sync_housekeeping_task_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  CASE NEW.cleaning_status
    WHEN 'dirty' THEN
      NEW.status := 'pending';
      NEW.cleaned_at := NULL;
    WHEN 'cleaning' THEN
      NEW.status := 'in_progress';
      NEW.cleaned_at := NULL;
    WHEN 'clean' THEN
      NEW.status := 'completed';
      NEW.cleaned_at := COALESCE(NEW.cleaned_at, now());
    WHEN 'inspected' THEN
      NEW.status := 'completed';
      NEW.cleaned_at := COALESCE(NEW.cleaned_at, now());
  END CASE;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS housekeeping_task_status_sync ON public.housekeeping_tasks;
CREATE TRIGGER housekeeping_task_status_sync
  BEFORE INSERT OR UPDATE OF cleaning_status ON public.housekeeping_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_housekeeping_task_status();

CREATE OR REPLACE FUNCTION public.sync_room_from_housekeeping_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(NEW.task_type, '') <> 'cleaning'
     OR NEW.notes ~* '^Guest (request|complaint)( \([^)]*\))?:' THEN
    RETURN NEW;
  END IF;

  UPDATE public.rooms
  SET cleaning_status = NEW.cleaning_status,
      status = CASE
        WHEN NEW.cleaning_status IN ('clean', 'inspected') AND status::text IN ('dirty', 'cleaning') THEN 'available'
        ELSE status
      END
  WHERE id = NEW.room_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS housekeeping_task_room_sync ON public.housekeeping_tasks;
CREATE TRIGGER housekeeping_task_room_sync
  AFTER INSERT OR UPDATE OF cleaning_status, room_id ON public.housekeeping_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_room_from_housekeeping_task();

CREATE OR REPLACE FUNCTION public.mark_checked_out_room_dirty()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status
     OR OLD.status <> 'checked_in'
     OR NEW.status <> 'checked_out'
     OR NEW.room_id IS NULL THEN
    RETURN NEW;
  END IF;

  UPDATE public.rooms
  SET cleaning_status = 'dirty',
      status = CASE WHEN status = 'occupied' THEN 'available' ELSE status END
  WHERE id = NEW.room_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room % for reservation % was not found.', NEW.room_id, NEW.id;
  END IF;

  INSERT INTO public.housekeeping_tasks (
    room_id,
    task_type,
    status,
    notes,
    cleaning_status,
    checkout_reservation_id,
    checkout_date
  )
  VALUES (
    NEW.room_id,
    'cleaning',
    'pending',
    format('Automatic check-out cleaning for reservation %s.', NEW.id),
    'dirty',
    NEW.id::text,
    COALESCE(NEW.checked_out_at::date, NEW.check_out, CURRENT_DATE)
  )
  ON CONFLICT (checkout_reservation_id)
    WHERE checkout_reservation_id IS NOT NULL
    DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservation_checkout_housekeeping ON public.reservations;
CREATE TRIGGER reservation_checkout_housekeeping
  AFTER UPDATE OF status ON public.reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.mark_checked_out_room_dirty();

CREATE OR REPLACE FUNCTION public.guard_reservation_room_readiness()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  room_status text;
  room_cleaning_status text;
  assignment_changed boolean;
  status_changed boolean;
  check_in_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    assignment_changed := true;
    status_changed := true;
    check_in_changed := true;
  ELSE
    assignment_changed := NEW.room_id IS DISTINCT FROM OLD.room_id;
    status_changed := NEW.status IS DISTINCT FROM OLD.status;
    check_in_changed := NEW.check_in IS DISTINCT FROM OLD.check_in;
  END IF;

  IF NEW.room_id IS NULL OR NOT assignment_changed AND NOT status_changed AND NOT check_in_changed THEN
    RETURN NEW;
  END IF;

  SELECT status, cleaning_status
  INTO room_status, room_cleaning_status
  FROM public.rooms
  WHERE id = NEW.room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room % does not exist.', NEW.room_id;
  END IF;

  IF room_status IN ('maintenance', 'out_of_service', 'inactive') THEN
    RAISE EXCEPTION 'Room % is unavailable because it is %.', NEW.room_id, room_status;
  END IF;

  IF NEW.status = 'checked_in' THEN
    IF EXISTS (
      SELECT 1
      FROM public.reservations AS active_stay
      WHERE active_stay.room_id = NEW.room_id
        AND active_stay.id IS DISTINCT FROM NEW.id
        AND active_stay.status = 'checked_in'
    ) THEN
      RAISE EXCEPTION 'Room % is already occupied by another reservation.', NEW.room_id;
    END IF;
    IF room_status = 'cleaning'
       OR COALESCE(room_cleaning_status, 'dirty') NOT IN ('clean', 'inspected') THEN
      RAISE EXCEPTION 'Room % is not ready for check-in; housekeeping must mark it clean first.', NEW.room_id;
    END IF;
  ELSIF NEW.status IN ('pending', 'reserved')
        AND NEW.check_in <= CURRENT_DATE
        AND (assignment_changed OR status_changed OR check_in_changed) THEN
    IF room_status = 'occupied' THEN
      RAISE EXCEPTION 'Room % is currently occupied.', NEW.room_id;
    END IF;
    IF room_status = 'cleaning'
       OR COALESCE(room_cleaning_status, 'dirty') NOT IN ('clean', 'inspected') THEN
      RAISE EXCEPTION 'Room % is not ready for an immediate stay; housekeeping must mark it clean first.', NEW.room_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservation_room_readiness_guard ON public.reservations;
CREATE TRIGGER reservation_room_readiness_guard
  BEFORE INSERT OR UPDATE OF room_id, check_in, status ON public.reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_reservation_room_readiness();

ALTER TABLE public.housekeeping_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS housekeeping_workflow_select ON public.housekeeping_tasks;
CREATE POLICY housekeeping_workflow_select
  ON public.housekeeping_tasks
  FOR SELECT
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'receptionist', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_insert ON public.housekeeping_tasks;
CREATE POLICY housekeeping_workflow_insert
  ON public.housekeeping_tasks
  FOR INSERT
  TO authenticated
  WITH CHECK (public.current_role() IN ('housekeeping', 'receptionist', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_update ON public.housekeeping_tasks;
CREATE POLICY housekeeping_workflow_update
  ON public.housekeeping_tasks
  FOR UPDATE
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'manager', 'admin'))
  WITH CHECK (public.current_role() IN ('housekeeping', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_select_role_guard ON public.housekeeping_tasks;
CREATE POLICY housekeeping_workflow_select_role_guard
  ON public.housekeeping_tasks
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'receptionist', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_insert_role_guard ON public.housekeeping_tasks;
CREATE POLICY housekeeping_workflow_insert_role_guard
  ON public.housekeeping_tasks
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (public.current_role() IN ('housekeeping', 'receptionist', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_update_role_guard ON public.housekeeping_tasks;
CREATE POLICY housekeeping_workflow_update_role_guard
  ON public.housekeeping_tasks
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'manager', 'admin'))
  WITH CHECK (public.current_role() IN ('housekeeping', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_rooms_select ON public.rooms;
CREATE POLICY housekeeping_workflow_rooms_select
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_room_types_select ON public.room_types;
CREATE POLICY housekeeping_workflow_room_types_select
  ON public.room_types
  FOR SELECT
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'manager', 'admin'));

ALTER TABLE public.maintenance_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS housekeeping_workflow_reports_select ON public.maintenance_requests;
CREATE POLICY housekeeping_workflow_reports_select
  ON public.maintenance_requests
  FOR SELECT
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'receptionist', 'maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS housekeeping_workflow_reports_insert ON public.maintenance_requests;
CREATE POLICY housekeeping_workflow_reports_insert
  ON public.maintenance_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_role() IN ('housekeeping', 'receptionist', 'maintenance', 'manager', 'admin')
    AND reported_by = auth.uid()
  );

DROP POLICY IF EXISTS maintenance_workflow_select_role_guard ON public.maintenance_requests;
CREATE POLICY maintenance_workflow_select_role_guard
  ON public.maintenance_requests
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (public.current_role() IN ('housekeeping', 'receptionist', 'maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_workflow_insert_role_guard ON public.maintenance_requests;
CREATE POLICY maintenance_workflow_insert_role_guard
  ON public.maintenance_requests
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_role() IN ('housekeeping', 'receptionist', 'maintenance', 'manager', 'admin')
    AND reported_by = auth.uid()
  );

DROP POLICY IF EXISTS maintenance_workflow_update ON public.maintenance_requests;
CREATE POLICY maintenance_workflow_update
  ON public.maintenance_requests
  FOR UPDATE
  TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'))
  WITH CHECK (public.current_role() IN ('maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_workflow_update_role_guard ON public.maintenance_requests;
CREATE POLICY maintenance_workflow_update_role_guard
  ON public.maintenance_requests
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'))
  WITH CHECK (public.current_role() IN ('maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_workflow_delete ON public.maintenance_requests;
CREATE POLICY maintenance_workflow_delete
  ON public.maintenance_requests
  FOR DELETE
  TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_workflow_delete_role_guard ON public.maintenance_requests;
CREATE POLICY maintenance_workflow_delete_role_guard
  ON public.maintenance_requests
  AS RESTRICTIVE
  FOR DELETE
  TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'));

GRANT SELECT, INSERT, UPDATE ON public.housekeeping_tasks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.maintenance_requests TO authenticated;

