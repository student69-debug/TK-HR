create or replace function private.hr_team_hidden(p_job text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_job in ('evaluate', 'recruit'), false) $$;

revoke all on function private.hr_team_hidden(text) from public, anon;
grant execute on function private.hr_team_hidden(text) to authenticated;

create policy "hidden jobs: hr team"
  on public.hr_records
  as restrictive
  for select
  to authenticated
  using (
    kind <> 'team'
    or not private.hr_team_hidden(data->>'job')
    or (select private.hr_has('hr_admin'))
    or person_id in (select p.id from public.hr_people p where p.user_id = (select auth.uid()))
  );
