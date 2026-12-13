DO $$
DECLARE
  booking_function regprocedure;
  booking_function_name text;
BEGIN
  FOR booking_function, booking_function_name IN
    SELECT proc.oid::regprocedure, proc.proname
    FROM pg_proc AS proc
    JOIN pg_namespace AS ns ON ns.oid = proc.pronamespace
    WHERE ns.nspname = 'public'
      AND proc.proname IN (
        'reserve_room_with_details',
        'reserve_room_without_account'
      )
  LOOP
    IF booking_function_name = 'reserve_room_without_account' THEN
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated',
        booking_function
      );
    ELSE
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon',
        booking_function
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION %s TO authenticated',
        booking_function
      );
    END IF;
  END LOOP;
END;
$$;
