CREATE OR REPLACE FUNCTION public.validate_housekeeping_inventory_unit_label()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF btrim(COALESCE(NEW.unit, '')) = ''
     OR btrim(NEW.unit) ~ '^[0-9]' THEN
    RAISE EXCEPTION 'Enter a unit label, not a quantity, for this inventory item.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS housekeeping_inventory_unit_label_guard
  ON public.housekeeping_inventory_items;
CREATE TRIGGER housekeeping_inventory_unit_label_guard
  BEFORE INSERT OR UPDATE OF unit ON public.housekeeping_inventory_items
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_housekeeping_inventory_unit_label();

DROP POLICY IF EXISTS housekeeping_lost_found_delete_history_guard
  ON public.housekeeping_lost_found;
CREATE POLICY housekeeping_lost_found_delete_history_guard
  ON public.housekeeping_lost_found
  AS RESTRICTIVE
  FOR DELETE TO authenticated
  USING (
    public.current_role() IN ('housekeeping', 'manager', 'admin')
    AND item_status = 'unclaimed'
  );
