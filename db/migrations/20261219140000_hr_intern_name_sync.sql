-- hr_intern_name_sync (19 Dec 2026)
-- User (screenshot of Student Life ทะเบียนครู showing two student-teacher accounts): "เวลาแก้ไขชื่อต่าง ๆ ใน TK HR เปลี่ยนที่ student life ด้วยสิ"
-- The user explicitly asked for TK HR to write the NAME of a SHARED table row (public.profiles) — only for accounts linked to a
-- student teacher (hr_interns.user_id) whose role is still intern / pending, never a staff / parent / security account.
-- Name = prefix + first name + ' ' + last name (the Student Life style, e.g. "นายฝึกสอน ขยันมาก"), ≤ 120 characters.
-- Student Life's log_staff_profile writes no registry_history line for an intern / pending account's name (checked 19 Dec 2026),
-- profile_push / acad_member_auto ignore name changes of these roles. Runs on insert, on a name edit and when the account is linked.

create function private.hr_intern_name_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if new.user_id is null then return null; end if;
  v_name := left(btrim(concat_ws(' ', coalesce(new.prefix, '') || coalesce(new.first_name, ''), nullif(btrim(coalesce(new.last_name, '')), ''))), 120);
  if coalesce(v_name, '') = '' then return null; end if;
  update public.profiles set name = v_name
   where id = new.user_id and role in ('intern', 'pending') and name is distinct from v_name;
  return null;
end $$;
revoke all on function private.hr_intern_name_sync() from public, anon, authenticated;

create trigger hr_intern_name_sync after insert or update of prefix, first_name, last_name, user_id on public.hr_interns
  for each row execute function private.hr_intern_name_sync();

-- the accounts already linked take the TK HR name now (intern / pending only)
update public.profiles p
   set name = left(btrim(concat_ws(' ', coalesce(i.prefix, '') || coalesce(i.first_name, ''), nullif(btrim(coalesce(i.last_name, '')), ''))), 120)
  from public.hr_interns i
 where i.user_id = p.id and p.role in ('intern', 'pending')
   and btrim(concat_ws(' ', coalesce(i.prefix, '') || coalesce(i.first_name, ''), nullif(btrim(coalesce(i.last_name, '')), ''))) <> ''
   and p.name is distinct from left(btrim(concat_ws(' ', coalesce(i.prefix, '') || coalesce(i.first_name, ''), nullif(btrim(coalesce(i.last_name, '')), ''))), 120);
