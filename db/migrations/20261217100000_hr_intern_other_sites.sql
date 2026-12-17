-- hr_intern_other_sites (17 Dec 2026)
-- User: "บัญชีน้องฝึกสอน เข้า TK-repair THK academic TK student life ไม่ได้" (interns use TK HR only).
-- Four shared functions still let role intern through because they listed 'pending' without 'intern':
--   private.acad_member_auto  (THK-Academic auto-membership on a profile change)
--   public.tt_teacher_set / tt_teacher_set_many  (timetable name → account; would widen behaviour reach in Student Life)
--   public.push_subscribe     (device registration)
-- Checked replace: each patch must change the text or the migration fails. Nothing else changes.
do $$
declare o text; d text;
begin
  select pg_get_functiondef('private.acad_member_auto()'::regprocedure) into o;
  d := replace(o, 'new.role in (''pending'', ''parent'', ''security'')', 'new.role in (''pending'', ''intern'', ''parent'', ''security'')');
  if d = o then raise exception 'acad_member_auto not patched'; end if;
  execute d;

  select pg_get_functiondef(p.oid) into o from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'tt_teacher_set';
  d := replace(o, 'v_role in (''pending'', ''parent'', ''security'')', 'v_role in (''pending'', ''intern'', ''parent'', ''security'')');
  if d = o then raise exception 'tt_teacher_set not patched'; end if;
  execute d;

  select pg_get_functiondef(p.oid) into o from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'tt_teacher_set_many';
  d := replace(o, 'v_role in (''pending'', ''parent'', ''security'')', 'v_role in (''pending'', ''intern'', ''parent'', ''security'')');
  if d = o then raise exception 'tt_teacher_set_many not patched'; end if;
  execute d;

  select pg_get_functiondef(p.oid) into o from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'push_subscribe';
  d := replace(o, 'r is null or r = ''pending'' then', 'r is null or r in (''pending'', ''intern'') then');
  if d = o then raise exception 'push_subscribe not patched'; end if;
  execute d;
end $$;
