with auth_sources as (
  select
    profile.id,
    profile.created_at,
    nullif(auth_user.raw_user_meta_data ->> 'personal_email', '') as metadata_personal_email,
    nullif(auth_user.raw_user_meta_data ->> 'email', '') as metadata_email,
    identity.email as identity_email,
    nullif(profile.email, '') as profile_email
  from public.profiles as profile
  join auth.users as auth_user on auth_user.id = profile.id
  left join lateral (
    select nullif(auth_identity.identity_data ->> 'email', '') as email
    from auth.identities as auth_identity
    where auth_identity.user_id = profile.id
    order by (auth_identity.provider = 'email') desc, auth_identity.created_at
    limit 1
  ) as identity on true
  where profile.personal_email is null
    and exists (
      select 1
      from public.roles as role
      where role.id = profile.role_id
        and role.name <> 'guest'
    )
),
email_candidates as (
  select
    source.id,
    source.created_at,
    candidate.email,
    candidate.priority
  from auth_sources as source
  cross join lateral (
    values
      (1, source.metadata_personal_email),
      (2, source.identity_email),
      (3, source.metadata_email),
      (4, source.profile_email)
  ) as candidate(priority, email)
  where candidate.email ~* '^[a-z0-9._%+-]+@(gmail\.com|googlemail\.com)$'
),
ranked_candidates as (
  select
    id,
    created_at,
    email,
    row_number() over (
      partition by id
      order by priority
    ) as source_rank
  from email_candidates
),
one_per_employee as (
  select
    id,
    created_at,
    email,
    row_number() over (
      partition by lower(email)
      order by created_at, id
    ) as email_rank
  from ranked_candidates
  where source_rank = 1
)
update public.profiles as profile
set personal_email = candidate.email
from one_per_employee as candidate
where profile.id = candidate.id
  and profile.personal_email is null
  and candidate.email_rank = 1
  and not exists (
    select 1
    from public.profiles as existing
    where existing.personal_email is not null
      and lower(existing.personal_email) = lower(candidate.email)
  );
