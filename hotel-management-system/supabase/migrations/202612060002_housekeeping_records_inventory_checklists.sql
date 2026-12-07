-- Stops before creating anything when known equivalent tables already exist.
DO $$
DECLARE
  conflicting_tables text[];
BEGIN
  SELECT array_agg(table_name ORDER BY table_name)
  INTO conflicting_tables
  FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name IN (
      'lost_and_found',
      'lost_found',
      'lost_property',
      'lost_and_found_items',
      'housekeeping_lost_found',
      'housekeeping_inventory',
      'housekeeping_inventory_items',
      'housekeeping_inventory_transactions',
      'linen_inventory',
      'housekeeping_supplies',
      'linen_and_supplies',
      'cleaning_checklists',
      'room_cleaning_checklists',
      'housekeeping_checklists',
      'housekeeping_checklist_items',
      'housekeeping_checklist_templates',
      'housekeeping_checklist_template_items',
      'checklist_templates'
    );

  IF conflicting_tables IS NOT NULL THEN
    RAISE EXCEPTION
      'Possible existing Housekeeping feature tables found: %. Inspect and map these before applying this migration.',
      array_to_string(conflicting_tables, ', ');
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.housekeeping_checklist_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_key text NOT NULL UNIQUE,
  template_name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  room_id_type text;
  task_id_type text;
BEGIN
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

  IF room_id_type IS NULL OR task_id_type IS NULL THEN
    RAISE EXCEPTION 'Could not determine the room and housekeeping-task ID types.';
  END IF;

  EXECUTE format($ddl$
    CREATE TABLE IF NOT EXISTS public.housekeeping_lost_found (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      item_name text NOT NULL CHECK (length(btrim(item_name)) > 0),
      description text,
      found_location text NOT NULL CHECK (length(btrim(found_location)) > 0),
      room_id %s REFERENCES public.rooms(id) ON DELETE SET NULL,
      date_found date NOT NULL DEFAULT CURRENT_DATE,
      reported_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
      reported_by_name text NOT NULL,
      item_status text NOT NULL DEFAULT 'unclaimed'
        CHECK (item_status IN ('unclaimed', 'claimed', 'returned')),
      claimant_name text,
      claimant_contact text,
      date_returned date,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (
        item_status = 'unclaimed'
        OR length(btrim(COALESCE(claimant_name, ''))) > 0
      ),
      CHECK (date_returned IS NULL OR date_returned >= date_found),
      CHECK (
        item_status <> 'returned'
        OR (length(btrim(COALESCE(claimant_name, ''))) > 0 AND date_returned IS NOT NULL)
      )
    )
  $ddl$, room_id_type);

  EXECUTE format($ddl$
    CREATE TABLE IF NOT EXISTS public.housekeeping_checklists (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      room_id %s NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
      task_id %s NOT NULL REFERENCES public.housekeeping_tasks(id) ON DELETE RESTRICT,
      template_id uuid REFERENCES public.housekeeping_checklist_templates(id) ON DELETE SET NULL,
      assigned_to uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
      status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'in_progress', 'completed')),
      started_at timestamptz,
      completed_at timestamptz,
      remarks text,
      created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  $ddl$, room_id_type, task_id_type);
END;
$$;

CREATE TABLE IF NOT EXISTS public.housekeeping_inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name text NOT NULL CHECK (length(btrim(item_name)) > 0),
  category text NOT NULL CHECK (length(btrim(category)) > 0),
  unit text NOT NULL CHECK (length(btrim(unit)) > 0),
  current_stock integer NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  minimum_stock integer NOT NULL DEFAULT 0 CHECK (minimum_stock >= 0),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.housekeeping_inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.housekeeping_inventory_items(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (movement_type IN ('in', 'out')),
  quantity integer NOT NULL CHECK (quantity > 0),
  notes text,
  performed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.housekeeping_checklist_template_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.housekeeping_checklist_templates(id) ON DELETE CASCADE,
  item_text text NOT NULL CHECK (length(btrim(item_text)) > 0),
  sort_order integer NOT NULL,
  UNIQUE (template_id, sort_order)
);

CREATE TABLE IF NOT EXISTS public.housekeeping_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checklist_id uuid NOT NULL REFERENCES public.housekeeping_checklists(id) ON DELETE CASCADE,
  item_text text NOT NULL CHECK (length(btrim(item_text)) > 0),
  is_completed boolean NOT NULL DEFAULT false,
  completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  sort_order integer NOT NULL,
  UNIQUE (checklist_id, sort_order),
  CHECK (
    (is_completed AND completed_by IS NOT NULL AND completed_at IS NOT NULL)
    OR (NOT is_completed AND completed_by IS NULL AND completed_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS housekeeping_lost_found_status_date_idx
  ON public.housekeeping_lost_found (item_status, date_found DESC);
CREATE INDEX IF NOT EXISTS housekeeping_inventory_transactions_item_date_idx
  ON public.housekeeping_inventory_transactions (item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS housekeeping_checklists_room_date_idx
  ON public.housekeeping_checklists (room_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS housekeeping_checklists_task_uidx
  ON public.housekeeping_checklists (task_id);
CREATE INDEX IF NOT EXISTS housekeeping_checklist_items_checklist_idx
  ON public.housekeeping_checklist_items (checklist_id, sort_order);

INSERT INTO public.housekeeping_checklist_templates (template_key, template_name)
VALUES ('standard-room-turnover', 'Standard room turnover')
ON CONFLICT (template_key) DO NOTHING;

INSERT INTO public.housekeeping_checklist_template_items (template_id, item_text, sort_order)
SELECT template.id, item.item_text, item.sort_order
FROM public.housekeeping_checklist_templates AS template
CROSS JOIN (
  VALUES
    ('Change bedsheets', 1),
    ('Replace pillowcases', 2),
    ('Clean bathroom', 3),
    ('Replace towels', 4),
    ('Refill toiletries', 5),
    ('Empty trash bins', 6),
    ('Clean floors', 7),
    ('Check room amenities', 8),
    ('Final room inspection', 9)
) AS item(item_text, sort_order)
WHERE template.template_key = 'standard-room-turnover'
ON CONFLICT (template_id, sort_order) DO NOTHING;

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
  v_checklist_id uuid;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('housekeeping', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to create housekeeping checklists.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.housekeeping_tasks AS task
    WHERE task.id::text = p_task_id
      AND task.room_id::text = p_room_id
      AND task.cleaning_status IN ('dirty', 'cleaning')
  ) THEN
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
    'INSERT INTO public.housekeeping_checklists (room_id, task_id, template_id, assigned_to, created_by, remarks)
     VALUES ($1::%s, $2::%s, $3, $4, $4, $5)
     RETURNING id',
    room_id_type,
    task_id_type
  )
  INTO v_checklist_id
  USING p_room_id, p_task_id, p_template_id, auth.uid(), NULLIF(btrim(p_remarks), '');

  INSERT INTO public.housekeeping_checklist_items (checklist_id, item_text, sort_order)
  SELECT v_checklist_id, item.item_text, item.sort_order
  FROM public.housekeeping_checklist_template_items AS item
  WHERE item.template_id = p_template_id
  ORDER BY item.sort_order;

  RETURN v_checklist_id;
END;
$$;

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
  v_task_id text;
  v_checklist_status text;
  all_complete boolean;
  any_complete boolean;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('housekeeping', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to update housekeeping checklists.';
  END IF;

  SELECT checklist.id, checklist.task_id::text, checklist.status
  INTO v_checklist_id, v_task_id, v_checklist_status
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
      started_at = CASE
        WHEN any_complete THEN COALESCE(started_at, now())
        ELSE NULL
      END,
      completed_at = CASE WHEN all_complete THEN now() ELSE NULL END
  WHERE id = v_checklist_id;

  IF all_complete THEN
    UPDATE public.housekeeping_tasks
    SET cleaning_status = 'clean',
        assigned_to = auth.uid()
    WHERE id::text = v_task_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The cleaning task linked to the checklist no longer exists.';
    END IF;
  END IF;

  RETURN v_checklist_status;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_housekeeping_inventory_item(
  p_item_name text,
  p_category text,
  p_unit text,
  p_minimum_stock integer,
  p_opening_stock integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item_id uuid;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('housekeeping', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to create housekeeping inventory items.';
  END IF;
  IF length(btrim(COALESCE(p_item_name, ''))) = 0
     OR length(btrim(COALESCE(p_category, ''))) = 0
     OR length(btrim(COALESCE(p_unit, ''))) = 0
     OR p_minimum_stock IS NULL OR p_minimum_stock < 0
     OR p_opening_stock IS NULL OR p_opening_stock < 0 THEN
    RAISE EXCEPTION 'Enter an item, category, unit, and non-negative stock quantities.';
  END IF;

  INSERT INTO public.housekeeping_inventory_items
    (item_name, category, unit, current_stock, minimum_stock, created_by)
  VALUES
    (btrim(p_item_name), btrim(p_category), btrim(p_unit), 0, p_minimum_stock, auth.uid())
  RETURNING id INTO item_id;

  IF p_opening_stock > 0 THEN
    UPDATE public.housekeeping_inventory_items
    SET current_stock = p_opening_stock
    WHERE id = item_id;

    INSERT INTO public.housekeeping_inventory_transactions
      (item_id, movement_type, quantity, notes, performed_by)
    VALUES (item_id, 'in', p_opening_stock, 'Opening stock', auth.uid());
  END IF;

  RETURN item_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_housekeeping_inventory_movement(
  p_item_id uuid,
  p_movement_type text,
  p_quantity integer,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item_stock integer;
  transaction_id uuid;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('housekeeping', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to update housekeeping inventory.';
  END IF;
  IF p_movement_type IS NULL OR p_movement_type NOT IN ('in', 'out')
     OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Choose stock in or stock out and enter a quantity greater than zero.';
  END IF;

  SELECT current_stock
  INTO item_stock
  FROM public.housekeeping_inventory_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Housekeeping inventory item % was not found.', p_item_id;
  END IF;
  IF p_movement_type = 'out' AND item_stock < p_quantity THEN
    RAISE EXCEPTION 'Stock out quantity exceeds current stock (%).', item_stock;
  END IF;

  UPDATE public.housekeeping_inventory_items
  SET current_stock = CASE
        WHEN p_movement_type = 'in' THEN current_stock + p_quantity
        ELSE current_stock - p_quantity
      END,
      updated_at = now()
  WHERE id = p_item_id;

  INSERT INTO public.housekeeping_inventory_transactions
    (item_id, movement_type, quantity, notes, performed_by)
  VALUES
    (p_item_id, p_movement_type, p_quantity, NULLIF(btrim(p_notes), ''), auth.uid())
  RETURNING id INTO transaction_id;

  RETURN transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_housekeeping_inventory_movement(uuid, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_housekeeping_inventory_movement(uuid, text, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.create_housekeeping_inventory_item(text, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_housekeeping_inventory_item(text, text, text, integer, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.create_housekeeping_checklist(text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_housekeeping_checklist(text, text, uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.set_housekeeping_checklist_item_completed(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_housekeeping_checklist_item_completed(uuid, boolean) TO authenticated;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'housekeeping_lost_found',
    'housekeeping_inventory_items',
    'housekeeping_inventory_transactions',
    'housekeeping_checklist_templates',
    'housekeeping_checklist_template_items',
    'housekeeping_checklists',
    'housekeeping_checklist_items'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_staff_select', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.current_role() IN (''housekeeping'', ''manager'', ''admin''))',
      table_name || '_staff_select',
      table_name
    );
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_staff_insert', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.current_role() IN (''housekeeping'', ''manager'', ''admin''))',
      table_name || '_staff_insert',
      table_name
    );
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_staff_update', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.current_role() IN (''housekeeping'', ''manager'', ''admin'')) WITH CHECK (public.current_role() IN (''housekeeping'', ''manager'', ''admin''))',
      table_name || '_staff_update',
      table_name
    );
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS housekeeping_inventory_transactions_staff_insert
  ON public.housekeeping_inventory_transactions;
DROP POLICY IF EXISTS housekeeping_inventory_transactions_staff_update
  ON public.housekeeping_inventory_transactions;
DROP POLICY IF EXISTS housekeeping_inventory_transactions_staff_delete
  ON public.housekeeping_inventory_transactions;
DROP POLICY IF EXISTS housekeeping_lost_found_staff_insert
  ON public.housekeeping_lost_found;
CREATE POLICY housekeeping_lost_found_staff_insert
  ON public.housekeeping_lost_found
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_role() IN ('housekeeping', 'manager', 'admin')
    AND reported_by = auth.uid()
  );

DROP POLICY IF EXISTS housekeeping_lost_found_staff_delete ON public.housekeeping_lost_found;
DROP POLICY IF EXISTS housekeeping_inventory_items_staff_delete ON public.housekeeping_inventory_items;
DROP POLICY IF EXISTS housekeeping_checklist_templates_staff_delete ON public.housekeeping_checklist_templates;
DROP POLICY IF EXISTS housekeeping_checklist_template_items_staff_delete ON public.housekeeping_checklist_template_items;
DROP POLICY IF EXISTS housekeeping_checklists_staff_delete ON public.housekeeping_checklists;

CREATE POLICY housekeeping_lost_found_staff_delete
  ON public.housekeeping_lost_found
  FOR DELETE TO authenticated
  USING (public.current_role() IN ('housekeeping', 'manager', 'admin'));
CREATE POLICY housekeeping_inventory_items_staff_delete
  ON public.housekeeping_inventory_items
  FOR DELETE TO authenticated
  USING (public.current_role() IN ('housekeeping', 'manager', 'admin'));
CREATE POLICY housekeeping_checklist_templates_staff_delete
  ON public.housekeeping_checklist_templates
  FOR DELETE TO authenticated
  USING (public.current_role() IN ('manager', 'admin'));
CREATE POLICY housekeeping_checklist_template_items_staff_delete
  ON public.housekeeping_checklist_template_items
  FOR DELETE TO authenticated
  USING (public.current_role() IN ('manager', 'admin'));
CREATE POLICY housekeeping_checklists_staff_delete
  ON public.housekeeping_checklists
  FOR DELETE TO authenticated
  USING (public.current_role() IN ('manager', 'admin'));

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.housekeeping_lost_found
  TO authenticated;
REVOKE UPDATE ON public.housekeeping_lost_found FROM authenticated;
GRANT UPDATE (
  item_name, description, found_location, room_id, date_found,
  item_status, claimant_name, claimant_contact, date_returned, updated_at
) ON public.housekeeping_lost_found TO authenticated;
GRANT SELECT, DELETE ON public.housekeeping_inventory_items TO authenticated;
GRANT SELECT
  ON public.housekeeping_inventory_transactions
  TO authenticated;
GRANT SELECT
  ON public.housekeeping_checklist_templates, public.housekeeping_checklist_template_items,
     public.housekeeping_checklist_items
  TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.housekeeping_inventory_transactions FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.housekeeping_checklist_templates,
  public.housekeeping_checklist_template_items, public.housekeeping_checklists,
  public.housekeeping_checklist_items FROM authenticated;
REVOKE INSERT, UPDATE ON public.housekeeping_inventory_items FROM authenticated;
GRANT SELECT, DELETE ON public.housekeeping_checklists TO authenticated;
GRANT UPDATE (item_name, category, unit, minimum_stock, updated_at)
  ON public.housekeeping_inventory_items TO authenticated;
