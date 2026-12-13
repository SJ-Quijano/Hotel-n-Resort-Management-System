BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS invite_claimed_at timestamptz;

DROP FUNCTION IF EXISTS public.claim_employee_invite(text);
DROP FUNCTION IF EXISTS public.activate_employee_invite(text);
DROP FUNCTION IF EXISTS public.release_employee_invite(text);
DROP TABLE IF EXISTS public.employee_invites;

CREATE OR REPLACE FUNCTION public.claim_employee_activation(p_profile_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_claimed boolean;
BEGIN
  UPDATE public.profiles
  SET invite_claimed_at = now()
  WHERE id = p_profile_id
    AND active = false
    AND invitation_status = 'pending'
    AND invite_claimed_at IS NULL
  RETURNING true INTO v_claimed;

  RETURN COALESCE(v_claimed, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_employee_account(
  p_profile_id uuid,
  p_email text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_activated boolean;
BEGIN
  UPDATE public.profiles
  SET email = p_email,
      active = true,
      invitation_status = 'active',
      invite_claimed_at = NULL
  WHERE id = p_profile_id
    AND active = false
    AND invitation_status = 'pending'
    AND invite_claimed_at IS NOT NULL
  RETURNING true INTO v_activated;

  RETURN COALESCE(v_activated, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.release_employee_activation(p_profile_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.profiles
  SET invite_claimed_at = NULL
  WHERE id = p_profile_id
    AND active = false
    AND invitation_status = 'pending';
$$;

REVOKE ALL ON FUNCTION public.claim_employee_activation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.activate_employee_account(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_employee_activation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_employee_activation(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.activate_employee_account(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_employee_activation(uuid) TO service_role;

COMMIT;
