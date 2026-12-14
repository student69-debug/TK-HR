-- กรอบอัตรากำลัง per กลุ่มสาระ (manpower dashboard): kind 'frame', TK HR readers read, officers write
alter table public.hr_records drop constraint hr_records_kind_check;
alter table public.hr_records add constraint hr_records_kind_check check (kind in ('news', 'honor', 'meeting', 'guest', 'docs', 'ethics',
  'develop', 'trip', 'welfare', 'rank', 'license', 'transfer', 'evaluate', 'decoration', 'coaching', 'requisition',
  'employee', 'recruit', 'project', 'supplies', 'discipline', 'frame'));
create or replace function private.hr_rec_read(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('news', 'honor', 'meeting', 'guest', 'docs', 'ethics') then 'all'
              when p_kind in ('employee', 'recruit', 'project', 'supplies', 'frame') then 'readers'
              when p_kind = 'discipline' then 'secret' else 'own' end
$$;
do $$
declare v text := pg_get_functiondef('public.hr_record_save(jsonb)'::regprocedure); n text;
begin
  n := replace(v, $q$'supplies', 'discipline') then raise exception$q$, $q$'supplies', 'discipline', 'frame') then raise exception$q$);
  if n = v then raise exception 'patch spot not found'; end if;
  execute n;
end $$;
