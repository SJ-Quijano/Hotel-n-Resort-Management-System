-- Refuse to add a parallel inventory model when likely equivalents already exist.
DO $$
DECLARE
  existing_tables text[];
BEGIN
  SELECT array_agg(table_name ORDER BY table_name)
  INTO existing_tables
  FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name IN (
      'spare_parts',
      'maintenance_spare_parts',
      'maintenance_parts',
      'maintenance_spares',
      'repair_parts',
      'maintenance_inventory',
      'maintenance_parts_inventory',
      'maintenance_inventory_items',
      'maintenance_inventory_transactions',
      'parts_inventory',
      'spare_part_inventory',
      'spare_parts_inventory',
      'spare_part_transactions',
      'spare_parts_transactions',
      'maintenance_stock_transactions',
      'stock_transactions',
      'inventory_items',
      'inventory_movements',
      'inventory_transactions'
    );

  IF existing_tables IS NOT NULL THEN
    RAISE EXCEPTION
      'Possible existing Maintenance inventory tables found: %. Inspect and map these before applying this migration.',
      array_to_string(existing_tables, ', ');
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.maintenance_spare_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_name text NOT NULL CHECK (length(btrim(part_name)) > 0),
  category text NOT NULL CHECK (length(btrim(category)) > 0),
  description text,
  quantity_available integer NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
  unit_of_measure text NOT NULL CHECK (length(btrim(unit_of_measure)) > 0),
  minimum_stock_level integer NOT NULL DEFAULT 0 CHECK (minimum_stock_level >= 0),
  supplier text,
  unit_cost numeric(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  storage_location text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  date_added timestamptz NOT NULL DEFAULT now(),
  last_updated timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  request_id_type text;
BEGIN
  SELECT format_type(attribute.atttypid, attribute.atttypmod)
  INTO request_id_type
  FROM pg_attribute AS attribute
  WHERE attribute.attrelid = 'public.maintenance_requests'::regclass
    AND attribute.attname = 'id'
    AND NOT attribute.attisdropped;

  IF request_id_type IS NULL THEN
    RAISE EXCEPTION 'Could not determine the Maintenance request ID type.';
  END IF;

  EXECUTE format($ddl$
    CREATE TABLE IF NOT EXISTS public.maintenance_inventory_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      spare_part_id uuid NOT NULL REFERENCES public.maintenance_spare_parts(id) ON DELETE RESTRICT,
      movement_type text NOT NULL CHECK (movement_type IN ('in', 'out')),
      quantity integer NOT NULL CHECK (quantity > 0),
      maintenance_request_id %s REFERENCES public.maintenance_requests(id) ON DELETE RESTRICT,
      notes text,
      performed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK (movement_type <> 'out' OR maintenance_request_id IS NOT NULL)
    )
  $ddl$, request_id_type);
END;
$$;

CREATE INDEX IF NOT EXISTS maintenance_spare_parts_category_idx
  ON public.maintenance_spare_parts (category, part_name);
CREATE INDEX IF NOT EXISTS maintenance_inventory_transactions_part_date_idx
  ON public.maintenance_inventory_transactions (spare_part_id, created_at DESC);
CREATE INDEX IF NOT EXISTS maintenance_inventory_transactions_request_idx
  ON public.maintenance_inventory_transactions (maintenance_request_id);

CREATE OR REPLACE FUNCTION public.create_maintenance_spare_part(
  p_part_name text,
  p_category text,
  p_description text,
  p_unit_of_measure text,
  p_minimum_stock_level integer,
  p_supplier text,
  p_unit_cost numeric,
  p_storage_location text,
  p_opening_quantity integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_part_id uuid;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('maintenance', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to manage Maintenance spare parts.';
  END IF;
  IF length(btrim(COALESCE(p_part_name, ''))) = 0
     OR length(btrim(COALESCE(p_category, ''))) = 0
     OR length(btrim(COALESCE(p_unit_of_measure, ''))) = 0
     OR p_minimum_stock_level IS NULL OR p_minimum_stock_level < 0
     OR p_opening_quantity IS NULL OR p_opening_quantity < 0
     OR p_unit_cost IS NULL OR p_unit_cost < 0 THEN
    RAISE EXCEPTION 'Enter a part name, category, unit, and valid non-negative quantities and cost.';
  END IF;

  INSERT INTO public.maintenance_spare_parts (
    part_name, category, description, quantity_available, unit_of_measure,
    minimum_stock_level, supplier, unit_cost, storage_location, created_by
  )
  VALUES (
    btrim(p_part_name), btrim(p_category), NULLIF(btrim(p_description), ''),
    0, btrim(p_unit_of_measure), p_minimum_stock_level,
    NULLIF(btrim(p_supplier), ''), p_unit_cost,
    NULLIF(btrim(p_storage_location), ''), auth.uid()
  )
  RETURNING id INTO v_part_id;

  IF p_opening_quantity > 0 THEN
    UPDATE public.maintenance_spare_parts
    SET quantity_available = p_opening_quantity,
        last_updated = now()
    WHERE id = v_part_id;

    INSERT INTO public.maintenance_inventory_transactions (
      spare_part_id, movement_type, quantity, notes, performed_by
    )
    VALUES (v_part_id, 'in', p_opening_quantity, 'Opening stock', auth.uid());
  END IF;

  RETURN v_part_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_maintenance_inventory_transaction(
  p_spare_part_id uuid,
  p_movement_type text,
  p_quantity integer,
  p_maintenance_request_id text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_quantity integer;
  v_request_id_type text;
  v_transaction_id uuid;
BEGIN
  IF COALESCE(public.current_role(), '') NOT IN ('maintenance', 'manager', 'admin') THEN
    RAISE EXCEPTION 'You are not authorized to record Maintenance stock movements.';
  END IF;
  IF p_movement_type IS NULL OR p_movement_type NOT IN ('in', 'out')
     OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Choose stock in or stock out and enter a quantity greater than zero.';
  END IF;
  IF p_movement_type = 'out' AND NULLIF(btrim(p_maintenance_request_id), '') IS NULL THEN
    RAISE EXCEPTION 'Select an active maintenance request before using spare parts.';
  END IF;
  IF NULLIF(btrim(p_maintenance_request_id), '') IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.maintenance_requests AS request
    WHERE request.id::text = p_maintenance_request_id
      AND lower(request.status::text) NOT IN ('resolved', 'completed', 'cancelled')
  ) THEN
    RAISE EXCEPTION 'The selected maintenance request does not exist or is already closed.';
  END IF;

  SELECT quantity_available
  INTO v_current_quantity
  FROM public.maintenance_spare_parts
  WHERE id = p_spare_part_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Spare part % was not found.', p_spare_part_id;
  END IF;
  IF p_movement_type = 'out' AND v_current_quantity < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock. Only % unit(s) are available.', v_current_quantity;
  END IF;

  SELECT format_type(attribute.atttypid, attribute.atttypmod)
  INTO v_request_id_type
  FROM pg_attribute AS attribute
  WHERE attribute.attrelid = 'public.maintenance_requests'::regclass
    AND attribute.attname = 'id'
    AND NOT attribute.attisdropped;

  UPDATE public.maintenance_spare_parts
  SET quantity_available = CASE
        WHEN p_movement_type = 'in' THEN quantity_available + p_quantity
        ELSE quantity_available - p_quantity
      END,
      last_updated = now()
  WHERE id = p_spare_part_id;

  EXECUTE format(
    'INSERT INTO public.maintenance_inventory_transactions
       (spare_part_id, movement_type, quantity, maintenance_request_id, notes, performed_by)
     VALUES ($1, $2, $3, NULLIF($4, '''')::%s, NULLIF(btrim($5), ''''), $6)
     RETURNING id',
    v_request_id_type
  )
  INTO v_transaction_id
  USING p_spare_part_id, p_movement_type, p_quantity,
        NULLIF(btrim(p_maintenance_request_id), ''), p_notes, auth.uid();

  RETURN v_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_maintenance_spare_part(text, text, text, text, integer, text, numeric, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_maintenance_spare_part(text, text, text, text, integer, text, numeric, text, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.record_maintenance_inventory_transaction(uuid, text, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_maintenance_inventory_transaction(uuid, text, integer, text, text) TO authenticated;

ALTER TABLE public.maintenance_spare_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_inventory_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS maintenance_spare_parts_select ON public.maintenance_spare_parts;
CREATE POLICY maintenance_spare_parts_select
  ON public.maintenance_spare_parts
  FOR SELECT TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_spare_parts_insert ON public.maintenance_spare_parts;
CREATE POLICY maintenance_spare_parts_insert
  ON public.maintenance_spare_parts
  FOR INSERT TO authenticated
  WITH CHECK (public.current_role() IN ('maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_spare_parts_update ON public.maintenance_spare_parts;
CREATE POLICY maintenance_spare_parts_update
  ON public.maintenance_spare_parts
  FOR UPDATE TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'))
  WITH CHECK (public.current_role() IN ('maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_spare_parts_delete ON public.maintenance_spare_parts;
CREATE POLICY maintenance_spare_parts_delete
  ON public.maintenance_spare_parts
  FOR DELETE TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'));

DROP POLICY IF EXISTS maintenance_inventory_transactions_select ON public.maintenance_inventory_transactions;
CREATE POLICY maintenance_inventory_transactions_select
  ON public.maintenance_inventory_transactions
  FOR SELECT TO authenticated
  USING (public.current_role() IN ('maintenance', 'manager', 'admin'));

GRANT SELECT, DELETE ON public.maintenance_spare_parts TO authenticated;
GRANT UPDATE (
  part_name, category, description, unit_of_measure, minimum_stock_level,
  supplier, unit_cost, storage_location, last_updated
) ON public.maintenance_spare_parts TO authenticated;
GRANT SELECT ON public.maintenance_inventory_transactions TO authenticated;
REVOKE INSERT, UPDATE ON public.maintenance_spare_parts FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.maintenance_inventory_transactions FROM authenticated;
