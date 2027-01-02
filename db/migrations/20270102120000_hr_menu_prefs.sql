-- ตั้งค่าเมนู (user, 2 Jan 2027: "ตั้งค่าแอดมิน เลือกโชว์เมนูให้ครูทั่วไป ครูกลุ่มงาน แอดมิน"):
-- hr_admin picks which tier sees each menu item. One row (id = 1), prefs = { "<menuKey>": ["teacher","job","admin"] }.
-- A key absent = the item is shown to everyone who can open it (the natural default). DISPLAY ONLY — the route / RLS still decide data access.
create table public.hr_menu_prefs (
  id int primary key default 1 check (id = 1),
  prefs jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object'),
  by_name text,
  updated_at timestamptz not null default now());
alter table public.hr_menu_prefs enable row level security;
revoke all on public.hr_menu_prefs from anon, authenticated;
grant select on public.hr_menu_prefs to authenticated;
create policy "staff only: hr menu prefs" on public.hr_menu_prefs as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff read: hr menu prefs" on public.hr_menu_prefs for select to authenticated using (true);
create trigger zz_readonly_guard before insert or update or delete on public.hr_menu_prefs for each statement execute function private.readonly_guard();

create or replace function public.hr_menu_prefs_set(p_prefs jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := private.hr_me_name();
begin
  if not private.hr_has('hr_admin') then raise exception 'เฉพาะผู้ดูแล TK HR' using errcode = '42501'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'รูปแบบไม่ถูกต้อง'; end if;
  if (select count(*) from jsonb_object_keys(p_prefs)) > 100 then raise exception 'เมนูมากเกินไป'; end if;
  if exists (select 1 from jsonb_each(p_prefs) e where length(e.key) > 40 or jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) > 3) then
    raise exception 'รูปแบบไม่ถูกต้อง'; end if;
  if exists (select 1 from jsonb_each(p_prefs) e, jsonb_array_elements(e.value) el
             where jsonb_typeof(el) <> 'string' or (el #>> '{}') not in ('teacher', 'job', 'admin')) then
    raise exception 'ระดับผู้ใช้ไม่ถูกต้อง'; end if;
  insert into public.hr_menu_prefs (id, prefs, by_name, updated_at) values (1, p_prefs, v_name, now())
    on conflict (id) do update set prefs = excluded.prefs, by_name = excluded.by_name, updated_at = now();
  insert into public.hr_history (menu, by_name, action, detail) values ('ตั้งค่าเมนู', v_name, 'ตั้งค่าการแสดงเมนูตามกลุ่มผู้ใช้', null);
end $$;
revoke all on function public.hr_menu_prefs_set(jsonb) from public, anon;
grant execute on function public.hr_menu_prefs_set(jsonb) to authenticated;
