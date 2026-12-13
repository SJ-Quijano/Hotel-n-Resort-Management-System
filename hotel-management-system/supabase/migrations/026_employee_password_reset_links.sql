alter table public.password_reset_requests
  add column if not exists reset_sent_at timestamptz;
