-- user, 23 Dec 2026: ordinary teachers no longer see six menus. Only people assigned to the job
-- (แนะนำบุคลากรกลุ่มงาน), hr_admin and hr_approver read them; filing is for the job only.
-- meeting, guest, docs, ethics: read 'all' -> 'readers'
-- transfer, requisition: write 'self' -> 'officer', read 'own' -> 'readers'
-- news, honor, team stay 'all'. The secret discipline part does not change.
create or replace function private.hr_rec_read(p_kind text)
 returns text language sql immutable set search_path to ''
as $function$
  select case when p_kind in ('news', 'honor', 'team') then 'all'
              when p_kind in ('employee', 'recruit', 'project', 'supplies', 'frame', 'meeting', 'guest', 'docs', 'ethics', 'transfer', 'requisition') then 'readers'
              when p_kind = 'discipline' then 'secret' else 'own' end
$function$;

create or replace function private.hr_rec_write(p_kind text)
 returns text language sql immutable set search_path to ''
as $function$
  select case when p_kind in ('develop', 'trip', 'welfare', 'rank', 'license') then 'self'
              when p_kind = 'discipline' then 'secret' else 'officer' end
$function$;
