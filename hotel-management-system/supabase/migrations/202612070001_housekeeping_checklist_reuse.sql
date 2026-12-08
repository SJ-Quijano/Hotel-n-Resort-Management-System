CREATE OR REPLACE FUNCTION public.create_housekeeping_checklist(
  p_room_id text,
  p_task_id text,
  p_template_id uuid,
  p_remarks text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  room_id_type text;
  task_id_type text;
  task_cleaning_status text;
  v_checklist_id uuid;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('housekeeping', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to create housekeeping checklists.';
  END IF;

  SELECT task.cleaning_status
  INTO task_cleaning_status
  FROM public.housekeeping_tasks AS task
  WHERE task.id::text = p_task_id
    AND task.room_id::text = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose a cleaning task for the selected room.';
  END IF;

  SELECT checklist.id
  INTO v_checklist_id
  FROM public.housekeeping_checklists AS checklist
  WHERE checklist.task_id::text = p_task_id;

  IF FOUND THEN
    RETURN v_checklist_id;
  END IF;

  IF task_cleaning_status NOT IN ('dirty', 'cleaning') THEN
    RAISE EXCEPTION 'Choose a cleaning task for the selected room.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.housekeeping_checklist_templates AS template
    WHERE template.id = p_template_id AND template.active
  ) THEN
    RAISE EXCEPTION 'The selected checklist template is not available.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.housekeeping_checklist_template_items AS item
    WHERE item.template_id = p_template_id
  ) THEN
    RAISE EXCEPTION 'The selected checklist template has no checklist items.';
  END IF;

  SELECT format_type(attribute.atttypid, attribute.atttypmod)
  INTO room_id_type
  FROM pg_attribute AS attribute
  WHERE attribute.attrelid = 'public.rooms'::regclass
    AND attribute.attname = 'id'
    AND NOT attribute.attisdropped;
  SELECT format_type(attribute.atttypid, attribute.atttypmod)
  INTO task_id_type
  FROM pg_attribute AS attribute
  WHERE attribute.attrelid = 'public.housekeeping_tasks'::regclass
    AND attribute.attname = 'id'
    AND NOT attribute.attisdropped;

  EXECUTE format(
    $query$
      INSERT INTO public.housekeeping_checklists (
        room_id, task_id, template_id, assigned_to, created_by, remarks
      )
      VALUES ($1::%s, $2::%s, $3, $4, $4, $5)
      ON CONFLICT (task_id) DO NOTHING
      RETURNING id
    $query$,
    room_id_type,
    task_id_type
  )
  INTO v_checklist_id
  USING p_room_id, p_task_id, p_template_id, auth.uid(), NULLIF(btrim(p_remarks), '');

  IF v_checklist_id IS NULL THEN
    SELECT checklist.id
    INTO v_checklist_id
    FROM public.housekeeping_checklists AS checklist
    WHERE checklist.task_id::text = p_task_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The existing cleaning checklist could not be loaded.';
    END IF;
    RETURN v_checklist_id;
  END IF;

  INSERT INTO public.housekeeping_checklist_items (checklist_id, item_text, sort_order)
  SELECT v_checklist_id, item.item_text, item.sort_order
  FROM public.housekeeping_checklist_template_items AS item
  WHERE item.template_id = p_template_id
  ORDER BY item.sort_order;

  RETURN v_checklist_id;
END;
$$;
