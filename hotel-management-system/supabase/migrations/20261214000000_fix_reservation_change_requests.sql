-- Resolve only the selected guest change-request line.
-- Each request remains independently open until it is marked handled.

create or replace function public.resolve_change_request(
  p_reservation_id uuid,
  p_note text,
  p_request_marker text default null
)
returns void
language plpgsql
security definer
set search_path to ''
AS $function$
declare
  current_requests text;
  selected_line text;
  handled_line text;
  remaining_requests text;
begin
  if coalesce(public.get_my_role(), '') not in ('reservation_officer', 'manager') then
    raise exception 'You are not allowed to manage reservation requests';
  end if;

  if p_note is null or length(btrim(p_note)) < 3 then
    raise exception 'Add a short note about how the request was handled';
  end if;

  select special_requests into current_requests
  from public.reservations
  where id = p_reservation_id
  for update;

  if not found then
    raise exception 'No reservation found';
  end if;

  if p_request_marker is not null and btrim(p_request_marker) <> '' then
    selected_line := btrim(p_request_marker);

    if coalesce(current_requests, '') not like '%' || selected_line || '%' then
      raise exception 'That change request is no longer open';
    end if;

    handled_line := regexp_replace(
      selected_line,
      '^\\[Guest change request ',
      '[Change request handled ',
      'i'
    );

    remaining_requests := replace(coalesce(current_requests, ''), selected_line, '');
    remaining_requests := regexp_replace(remaining_requests, '(^\\n+|\\n+$)', '', 'g');
    remaining_requests := regexp_replace(remaining_requests, '\\n{2,}', '\\n', 'g');

    update public.reservations
    set special_requests = concat_ws(
          E'\n',
          nullif(btrim(remaining_requests), ''),
          handled_line,
          '[Request handled ' || current_date::text || '] ' || left(btrim(p_note), 300)
        ),
        updated_at = now()
    where id = p_reservation_id;
  else
    -- Compatibility for older callers that do not provide a selected marker:
    -- preserve the old behavior for that single caller path.
    update public.reservations
    set special_requests = concat_ws(
          E'\n',
          nullif(replace(special_requests, '[Guest change request ', '[Change request handled '), ''),
          '[Request handled ' || current_date::text || '] ' || left(btrim(p_note), 300)
        ),
        updated_at = now()
    where id = p_reservation_id
      and special_requests like '%[Guest change request %';

    if not found then
      raise exception 'No open change request found on this reservation';
    end if;
  end if;
end;
$function$;
