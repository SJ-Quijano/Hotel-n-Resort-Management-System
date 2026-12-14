-- Resolve change requests with plain text operations so PostgreSQL regex parsing
-- cannot reject bracketed marker lines.

DROP FUNCTION IF EXISTS public.resolve_change_request(uuid, text);
DROP FUNCTION IF EXISTS public.resolve_change_request(uuid, text, text);

CREATE OR REPLACE FUNCTION public.resolve_change_request(
  p_reservation_id uuid,
  p_note text,
  p_request_marker text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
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

  if p_request_marker is null or btrim(p_request_marker) = '' then
    raise exception 'Choose the change request to mark as handled';
  end if;

  select special_requests into current_requests
  from public.reservations
  where id = p_reservation_id
  for update;

  if not found then
    raise exception 'No reservation found';
  end if;

  selected_line := btrim(p_request_marker);

  if coalesce(current_requests, '') not like '%' || selected_line || '%' then
    raise exception 'That change request is no longer open';
  end if;

  handled_line := replace(selected_line, '[Guest change request ', '[Change request handled ');
  remaining_requests := replace(coalesce(current_requests, ''), selected_line, '');

  remaining_requests := replace(remaining_requests, E'\n\n\n', E'\n');
  remaining_requests := replace(remaining_requests, E'\n\n', E'\n');

  update public.reservations
  set special_requests = concat_ws(
        E'\n',
        nullif(btrim(remaining_requests), ''),
        handled_line,
        '[Request handled ' || current_date::text || '] ' || left(btrim(p_note), 300)
      ),
      updated_at = now()
  where id = p_reservation_id;
end;
$function$;
