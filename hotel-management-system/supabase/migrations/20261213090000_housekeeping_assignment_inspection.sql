ALTER TABLE public.housekeeping_tasks
  ADD COLUMN IF NOT EXISTS inspection_note text,
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent'));

ALTER TABLE public.guest_service_requests
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent'));

CREATE OR REPLACE FUNCTION public.set_housekeeping_checklist_item_completed(
  p_item_id uuid,
  p_is_completed boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_checklist_id uuid;
  v_checklist_status text;
  all_complete boolean;
  any_complete boolean;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('housekeeping', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to update housekeeping checklists.';
  END IF;

  SELECT checklist.id, checklist.status
  INTO v_checklist_id, v_checklist_status
  FROM public.housekeeping_checklist_items AS item
  JOIN public.housekeeping_checklists AS checklist ON checklist.id = item.checklist_id
  WHERE item.id = p_item_id
  FOR UPDATE OF item, checklist;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cleaning checklist item % was not found.', p_item_id;
  END IF;
  IF v_checklist_status = 'completed' THEN
    RAISE EXCEPTION 'Completed checklists cannot be changed.';
  END IF;
  IF p_is_completed IS NULL THEN
    RAISE EXCEPTION 'Checklist completion must be true or false.';
  END IF;

  UPDATE public.housekeeping_checklist_items
  SET is_completed = p_is_completed,
      completed_by = CASE WHEN p_is_completed THEN auth.uid() ELSE NULL END,
      completed_at = CASE WHEN p_is_completed THEN now() ELSE NULL END
  WHERE id = p_item_id;

  SELECT bool_and(item.is_completed), bool_or(item.is_completed)
  INTO all_complete, any_complete
  FROM public.housekeeping_checklist_items AS item
  WHERE item.checklist_id = v_checklist_id;

  v_checklist_status := CASE
    WHEN all_complete THEN 'completed'
    WHEN any_complete THEN 'in_progress'
    ELSE 'pending'
  END;

  UPDATE public.housekeeping_checklists
  SET status = v_checklist_status,
      started_at = CASE WHEN any_complete THEN COALESCE(started_at, now()) ELSE NULL END,
      completed_at = CASE WHEN all_complete THEN now() ELSE NULL END
  WHERE id = v_checklist_id;

  RETURN v_checklist_status;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_housekeeping_staff()
RETURNS TABLE(id uuid, full_name text, email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('receptionist', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to assign housekeeping staff.';
  END IF;

  RETURN QUERY
  SELECT profile.id, profile.full_name, profile.email
  FROM public.profiles AS profile
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE profile.active = true
    AND role.name = 'housekeeping'
  ORDER BY profile.full_name, profile.email;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_housekeeping_task(p_task_id integer, p_assignee uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated boolean;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('receptionist', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to assign housekeeping tasks.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = p_assignee AND profile.active = true AND role.name = 'housekeeping'
  ) THEN
    RAISE EXCEPTION 'Choose an active housekeeper.';
  END IF;

  UPDATE public.housekeeping_tasks
  SET assigned_to = p_assignee
  WHERE id = p_task_id
    AND task_type = 'cleaning'
    AND cleaning_status = 'dirty';
  v_updated := FOUND;
  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_housekeeping_task(p_task_id integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated boolean;
BEGIN
  IF COALESCE(public.current_role(), '') <> 'housekeeping' THEN
    RAISE EXCEPTION 'Only housekeeping staff may accept a cleaning task.';
  END IF;

  UPDATE public.housekeeping_tasks
  SET cleaning_status = 'cleaning',
      assigned_to = auth.uid()
  WHERE id = p_task_id
    AND task_type = 'cleaning'
    AND cleaning_status = 'dirty'
    AND (assigned_to IS NULL OR assigned_to = auth.uid());
  v_updated := FOUND;
  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_housekeeping_task(p_task_id integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated boolean;
BEGIN
  IF COALESCE(public.current_role(), '') <> 'housekeeping' THEN
    RAISE EXCEPTION 'Only housekeeping staff may complete a cleaning task.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.housekeeping_tasks AS task
    WHERE task.id = p_task_id
      AND task.task_type = 'cleaning'
      AND task.cleaning_status = 'cleaning'
      AND task.assigned_to = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Accept and own this cleaning task before marking it done.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.housekeeping_checklists AS checklist
    WHERE checklist.task_id = p_task_id AND checklist.status = 'completed'
  ) THEN
    RAISE EXCEPTION 'Complete the room checklist before marking this room done.';
  END IF;

  UPDATE public.housekeeping_tasks
  SET cleaning_status = 'clean', cleaned_at = now()
  WHERE id = p_task_id;
  v_updated := FOUND;
  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_housekeeping_inspection(
  p_task_id integer,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_assignee uuid;
  v_status text;
BEGIN
  IF COALESCE(public.current_role(), '') <> 'manager' THEN
    RAISE EXCEPTION 'Only a manager may approve or reject a room inspection.';
  END IF;
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Choose approve or reject.';
  END IF;
  IF p_decision = 'reject' AND length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'A reason is required when rejecting an inspection.';
  END IF;

  SELECT assigned_to, cleaning_status
  INTO v_assignee, v_status
  FROM public.housekeeping_tasks
  WHERE id = p_task_id AND task_type = 'cleaning'
  FOR UPDATE;
  IF NOT FOUND OR v_status <> 'clean' THEN
    RAISE EXCEPTION 'This room is not waiting for inspection.';
  END IF;
  IF v_assignee = auth.uid() THEN
    RAISE EXCEPTION 'The person who cleaned the room cannot approve its inspection.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.housekeeping_checklists AS checklist
    WHERE checklist.task_id = p_task_id AND checklist.status = 'completed'
  ) THEN
    RAISE EXCEPTION 'A completed room checklist is required before inspection.';
  END IF;

  IF p_decision = 'approve' THEN
    UPDATE public.housekeeping_tasks
    SET cleaning_status = 'inspected', inspection_note = NULL
    WHERE id = p_task_id;
  ELSE
    UPDATE public.housekeeping_tasks
    SET cleaning_status = 'dirty',
        assigned_to = NULL,
        cleaned_at = NULL,
        inspection_note = trim(p_reason)
    WHERE id = p_task_id;
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.list_housekeeping_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_housekeeping_task(integer, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_housekeeping_task(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_housekeeping_task(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_housekeeping_inspection(integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_housekeeping_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_housekeeping_task(integer, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_housekeeping_task(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_housekeeping_task(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_housekeeping_inspection(integer, text, text) TO authenticated;