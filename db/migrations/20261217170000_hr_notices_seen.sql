-- hr_notices_seen (17 Dec 2026, TK HR as an installable app with a staff bell): mark the caller's OWN TK HR notices read when the bell opens.
create function public.hr_notices_seen() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะบุคลากร' using errcode = '42501'; end if;
  update public.hr_notices set read_at = now() where user_id = auth.uid() and read_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.hr_notices_seen() from public, anon;
grant execute on function public.hr_notices_seen() to authenticated;
