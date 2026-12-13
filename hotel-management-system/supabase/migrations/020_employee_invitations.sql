BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS personal_email text,
  ADD COLUMN IF NOT EXISTS invitation_status text NOT NULL DEFAULT 'active';

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_invitation_status_check
  CHECK (invitation_status IN ('pending', 'active'));

CREATE UNIQUE INDEX IF NOT EXISTS profiles_personal_email_unique
  ON public.profiles (lower(personal_email))
  WHERE personal_email IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.employee_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);

CREATE INDEX IF NOT EXISTS employee_invites_profile_id_idx
  ON public.employee_invites (profile_id, created_at DESC);

ALTER TABLE public.employee_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_invites FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_invites TO service_role;

CREATE TABLE IF NOT EXISTS public.employee_code_sequences (
  role_name text PRIMARY KEY,
  prefix text NOT NULL UNIQUE,
  next_number bigint NOT NULL CHECK (next_number > 0)
);
ALTER TABLE public.employee_code_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_code_sequences FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_code_sequences TO service_role;

INSERT INTO public.employee_code_sequences (role_name, prefix, next_number)
SELECT role_map.role_name,
       role_map.prefix,
       COALESCE(MAX((regexp_match(profile.employee_code, '([0-9]+)$'))[1]::bigint), 1000) + 1
FROM (VALUES
  ('receptionist', 'RP'),
  ('reservation_officer', 'RO'),
  ('housekeeping', 'HK'),
  ('maintenance', 'MT'),
  ('manager', 'MG'),
  ('accountant', 'AC'),
  ('admin', 'AD')
) AS role_map(role_name, prefix)
LEFT JOIN public.roles AS role ON role.name = role_map.role_name
LEFT JOIN public.profiles AS profile ON profile.role_id = role.id
GROUP BY role_map.role_name, role_map.prefix
ON CONFLICT (role_name) DO NOTHING;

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

CREATE OR REPLACE FUNCTION public.claim_employee_invite(p_token_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile_id uuid;
BEGIN
  UPDATE public.employee_invites AS invite
  SET consumed_at = now()
  FROM public.profiles AS profile
  WHERE invite.token_hash = p_token_hash
    AND invite.profile_id = profile.id
    AND invite.consumed_at IS NULL
    AND invite.expires_at > now()
    AND profile.invitation_status = 'pending'
    AND profile.active = false
  RETURNING invite.profile_id INTO v_profile_id;

  RETURN v_profile_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_employee_invite(p_token_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.profiles AS profile
  SET active = true,
      invitation_status = 'active'
  FROM public.employee_invites AS invite
  WHERE invite.token_hash = p_token_hash
    AND invite.profile_id = profile.id
    AND invite.consumed_at IS NOT NULL
    AND invite.expires_at > now()
    AND profile.invitation_status = 'pending'
    AND profile.active = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation is invalid or expired';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_employee_invite(p_token_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.employee_invites
  SET consumed_at = NULL
  WHERE token_hash = p_token_hash
    AND expires_at > now()
    AND EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = employee_invites.profile_id
        AND profile.invitation_status = 'pending'
        AND profile.active = false
    );
$$;

REVOKE ALL ON FUNCTION public.next_employee_code(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_employee_invite(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.activate_employee_invite(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_employee_invite(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_employee_code(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_employee_invite(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.activate_employee_invite(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_employee_invite(text) TO service_role;

COMMIT;
