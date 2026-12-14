-- TK HR: follow the shared-database agreement of 14 Dec 2026 (hr-shared-database-agreement.md)
-- 1. cron job name starts with hr-
-- 2. password check of our own: a wrong password is logged in hr_history, never in registry_history
-- 3. our help answers leave Student Life's help_faq (its bot is Student Life's)

-- 1 ---------------------------------------------------------------------------
select cron.unschedule('purge-hr-trash');
select cron.schedule('hr-purge-trash', '40 19 * * *', 'select private.hr_purge_trash()');

-- 2 ---------------------------------------------------------------------------
create function private.hr_check_password(p_password text, p_what text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_hash text;
begin
  if v_uid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from public.hr_history
       where by_user = v_uid and action = 'ลบไม่สำเร็จ' and at > now() - interval '15 minutes') >= 5 then
    return 'locked';
  end if;
  select encrypted_password into v_hash from auth.users where id = v_uid;
  if coalesce(v_hash, '') = '' or coalesce(p_password, '') = ''
     or v_hash <> extensions.crypt(p_password, v_hash) then
    insert into public.hr_history (menu, by_name, action, detail)
      values ('ทะเบียนบุคลากร', private.hr_me_name(), 'ลบไม่สำเร็จ', 'รหัสผ่านไม่ถูกต้อง · พยายามลบ' || p_what);
    return 'bad_password';
  end if;
  return 'ok';
end $$;
revoke all on function private.hr_check_password(text, text) from public, anon, authenticated;

create or replace function public.hr_person_delete(p_id uuid, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_row public.hr_people; v_chk text;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  select * into v_row from public.hr_people where id = p_id;
  if not found then return 'not_found'; end if;
  v_chk := private.hr_check_password(p_password, 'ข้อมูลบุคลากร');
  if v_chk <> 'ok' then return v_chk; end if;
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    values (v_row.id, 'person', to_jsonb(v_row), auth.uid(), private.hr_me_name())
    on conflict (id) do update set row_data = excluded.row_data, deleted_at = now(), deleted_by = excluded.deleted_by, deleted_by_name = excluded.deleted_by_name;
  delete from public.hr_people where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ทะเบียนบุคลากร', private.hr_me_name(), 'ลบบุคลากร', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), p_id::text);
  return 'ok';
end $$;
revoke all on function public.hr_person_delete(uuid, text) from public, anon;
grant execute on function public.hr_person_delete(uuid, text) to authenticated;

-- 3 ---------------------------------------------------------------------------
delete from public.help_faq where question in (
  'TK HR คืออะไร เข้าที่ไหน',
  'แก้ข้อมูลของตัวเองใน TK HR ได้ไหม',
  'ใครเห็นข้อมูลส่วนตัวของครูใน TK HR',
  'ตั้งเจ้าหน้าที่บุคคล / ผู้ดูแล TK HR ยังไง');
