-- TK HR: temporary password for a student teacher (user, 20 Dec 2026: "ให้แอดมิน ครูในกลุ่มนี้ดูรหัสผ่านของนักศึกษาและแก้ไขได้"
-- → a stored password cannot be read (one-way hash) → "งั้นใช้ระบบ ตั้งรหัสผ่านชั่วคราว แทน").
-- Who: the intern job (hr_admin has every job). Target: an hr_interns row linked to an account whose role is intern / pending
-- (never a staff, parent or security account). Own TK HR password first (private.hr_check_password, 5 wrong in 15 min = locked).
-- A random THK-XXXXXX is written as the account password, every session of that account ends, the password is returned ONCE
-- (never stored in clear). private.hr_temp_pw remembers the hash: the student teacher's page asks for an own password
-- at the next sign-in (hr_temp_pw_until / hr_temp_pw_done). Unused after 24 h → cron hr-temp-pw-expire puts a random
-- password nobody knows (the job sets a new one). hr_history line without the password. 30 per hour for everyone together.
-- Student Life's own temp password (admin_temp_password, profiles.pw_temp_until) is not used or changed.

create table private.hr_temp_pw (
  user_id uuid primary key references auth.users (id) on delete cascade,
  hash text not null,
  until timestamptz not null,
  by_user uuid,
  at timestamptz not null default now()
);
alter table private.hr_temp_pw enable row level security;
revoke all on private.hr_temp_pw from public, anon, authenticated;

create function public.hr_intern_temp_password(p_intern uuid, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_x public.hr_interns; v_role text; v_chk text; v_rnd bytea; v_pw text := 'THK-';
  v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v_hash text; v_until timestamptz := now() + interval '24 hours'; i int;
begin
  if auth.uid() is null or not coalesce(private.hr_job('intern'), false) then
    raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select * into v_x from public.hr_interns where id = p_intern;
  if not found then raise exception 'ไม่พบนักศึกษาคนนี้' using errcode = 'P0001'; end if;
  if v_x.user_id is null then raise exception 'นักศึกษาคนนี้ยังไม่มีบัญชี (ยังไม่ได้สมัคร / ยังไม่ผูกอีเมล)' using errcode = 'P0001'; end if;
  if v_x.user_id = auth.uid() then raise exception 'ตั้งรหัสชั่วคราวให้บัญชีของตัวเองไม่ได้' using errcode = '22023'; end if;
  select p.role into v_role from public.profiles p where p.id = v_x.user_id;
  if coalesce(v_role, '') not in ('intern', 'pending') then
    raise exception 'ตั้งรหัสชั่วคราวได้เฉพาะบัญชีนักศึกษาฝึกประสบการณ์' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users u where u.id = v_x.user_id and coalesce(u.email, '') <> '') then
    raise exception 'บัญชีนี้ไม่มีอีเมล' using errcode = '22023'; end if;
  v_chk := private.hr_check_password(p_password, ' (ตั้งรหัสผ่านชั่วคราวนักศึกษา)');
  if v_chk <> 'ok' then return jsonb_build_object('result', v_chk); end if;
  if (select count(*) from public.hr_history h where h.action = 'ตั้งรหัสผ่านชั่วคราวนักศึกษา' and h.at > now() - interval '1 hour') >= 30 then
    raise exception 'ตั้งรหัสชั่วคราวได้ชั่วโมงละ 30 ครั้ง' using errcode = '22023'; end if;
  v_rnd := extensions.gen_random_bytes(6);
  for i in 0..5 loop v_pw := v_pw || substr(v_alpha, 1 + get_byte(v_rnd, i) % length(v_alpha), 1); end loop;
  v_hash := extensions.crypt(v_pw, extensions.gen_salt('bf'));
  update auth.users set encrypted_password = v_hash, updated_at = now() where id = v_x.user_id;
  delete from auth.sessions where user_id = v_x.user_id;
  insert into private.hr_temp_pw (user_id, hash, until, by_user) values (v_x.user_id, v_hash, v_until, auth.uid())
    on conflict (user_id) do update set hash = excluded.hash, until = excluded.until, by_user = excluded.by_user, at = now();
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ตั้งรหัสผ่านชั่วคราวนักศึกษา',
      left(trim(coalesce(v_x.prefix, '') || coalesce(v_x.first_name, '') || ' ' || coalesce(v_x.last_name, '')) || ' · ใช้ได้ 24 ชั่วโมง', 200), v_x.id::text);
  return jsonb_build_object('result', 'ok', 'password', v_pw, 'until', v_until);
end $$;
revoke all on function public.hr_intern_temp_password(uuid, text) from public, anon;
grant execute on function public.hr_intern_temp_password(uuid, text) to authenticated;

-- the signed-in account: is it still on a temporary password? (time, or null)
create function public.hr_temp_pw_until() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select t.until from private.hr_temp_pw t join auth.users u on u.id = t.user_id
  where t.user_id = auth.uid() and t.until > now() and u.encrypted_password = t.hash;
$$;
revoke all on function public.hr_temp_pw_until() from public, anon;
grant execute on function public.hr_temp_pw_until() to authenticated;

-- after the student teacher set an own password: forget the mark (only when the password really changed)
create function public.hr_temp_pw_done() returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if auth.uid() is null then return false; end if;
  delete from private.hr_temp_pw t using auth.users u
    where t.user_id = auth.uid() and u.id = t.user_id and u.encrypted_password is distinct from t.hash;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
revoke all on function public.hr_temp_pw_done() from public, anon;
grant execute on function public.hr_temp_pw_done() to authenticated;

-- unused after 24 h → a random password nobody knows; changed passwords → just forget the mark
create function private.hr_temp_pw_expire() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  delete from private.hr_temp_pw t using auth.users u where u.id = t.user_id and u.encrypted_password is distinct from t.hash;
  for r in select t.user_id from private.hr_temp_pw t where t.until < now() loop
    update auth.users set encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')) where id = r.user_id;
    delete from auth.sessions where user_id = r.user_id;
    delete from private.hr_temp_pw where user_id = r.user_id;
  end loop;
end $$;
revoke all on function private.hr_temp_pw_expire() from public, anon, authenticated;

select cron.schedule('hr-temp-pw-expire', '*/10 * * * *', 'select private.hr_temp_pw_expire()');
