alter table public.profiles
  add column if not exists invite_sent_at timestamptz;

update public.profiles
set invite_sent_at = created_at
where invitation_status = 'pending'
  and invite_sent_at is null
  and created_at is not null;
