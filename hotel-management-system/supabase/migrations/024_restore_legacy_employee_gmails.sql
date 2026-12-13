with candidates as (
  select
    id,
    email,
    row_number() over (
      partition by lower(email)
      order by created_at, id
    ) as email_order
  from public.profiles as source
  where source.personal_email is null
    and source.email ~* '^[a-z0-9._%+-]+@(gmail\.com|googlemail\.com)$'
    and exists (
      select 1
      from public.roles as role
      where role.id = source.role_id
        and role.name <> 'guest'
    )
)
update public.profiles as profile
set personal_email = candidate.email
from candidates as candidate
where profile.id = candidate.id
  and candidate.email_order = 1
  and not exists (
    select 1
    from public.profiles as existing
    where existing.personal_email is not null
      and lower(existing.personal_email) = lower(candidate.email)
  );
