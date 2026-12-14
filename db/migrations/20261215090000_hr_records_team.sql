-- แนะนำบุคลากรกลุ่มงาน (user, 15 Dec 2026: "เพิ่มการแนะนำบุคลากรของแต่ละฝ่าย … ยึดตามงานที่ผมส่งให้ตอนแรก"):
-- kind 'team' = one person assigned to one job of the 5 modules (data.job = menu key, or 'lead' for the group's leaders; title = role label).
-- Every staff member reads it (work information only); officers write; removing = hr_record_action cancel (no password needed).
alter table public.hr_records drop constraint hr_records_kind_check;
alter table public.hr_records add constraint hr_records_kind_check check (kind in ('news', 'honor', 'meeting', 'guest', 'docs', 'ethics',
  'develop', 'trip', 'welfare', 'rank', 'license', 'transfer', 'evaluate', 'decoration', 'coaching', 'requisition',
  'employee', 'recruit', 'project', 'supplies', 'discipline', 'frame', 'team'));
create or replace function private.hr_rec_read(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('news', 'honor', 'meeting', 'guest', 'docs', 'ethics', 'team') then 'all'
              when p_kind in ('employee', 'recruit', 'project', 'supplies', 'frame') then 'readers'
              when p_kind = 'discipline' then 'secret' else 'own' end
$$;
do $$
declare v text := pg_get_functiondef('public.hr_record_save(jsonb)'::regprocedure); n text;
begin
  n := replace(v, $q$'supplies', 'discipline', 'frame') then raise exception$q$, $q$'supplies', 'discipline', 'frame', 'team') then raise exception$q$);
  if n = v then raise exception 'patch spot not found'; end if;
  execute n;
end $$;
