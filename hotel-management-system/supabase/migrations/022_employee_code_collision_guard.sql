BEGIN;

CREATE OR REPLACE FUNCTION public.next_employee_code(p_role text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prefix text;
  v_number bigint;
  v_code text;
BEGIN
  LOOP
    UPDATE public.employee_code_sequences
    SET next_number = next_number + 1
    WHERE role_name = p_role
    RETURNING prefix, next_number - 1 INTO v_prefix, v_number;

    IF v_prefix IS NULL THEN
      RAISE EXCEPTION 'Unsupported employee role';
    END IF;

    v_code := v_prefix || '-' || v_number::text;
    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE lower(employee_code) = lower(v_code)
    ) THEN
      RETURN v_code;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.next_employee_code(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_employee_code(text) TO service_role;

COMMIT;
