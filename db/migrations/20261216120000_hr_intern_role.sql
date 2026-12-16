-- hr_intern_role (16 Dec 2026, user: "เพิ่มในระบบ student life เป็น นักศึกษาฝึกประสบการณ์ สิทธิ์เหมือนเดิม ใช้ได้แค่ TK HR")
-- Student teachers no longer sit in Student Life's "รออนุมัติ" queue and no longer ping its admins:
--   * new profiles.role 'intern' (Thai: นักศึกษาฝึกประสบการณ์) = the same rights as 'pending' (0 rows of school data;
--     is_staff / reads_all / every explicit staff list leave it out);
--   * an account signed up with an e-mail an HR officer already registered in hr_interns becomes 'intern' at once
--     (handle_new_user) and is linked: no pending row, no "มีครูสมัครใช้งานใหม่" push, no Student Life history line;
--   * an account that signed up first (pending) turns 'intern' when TK HR links it (hr_intern_save / hr_intern_import /
--     hr_intern_me), without the "บัญชีได้รับอนุมัติ" push or a Student Life history line;
--   * every function in public / private that means "staff" by "role not in ('pending', 'parent' ...)" gets 'intern'
--     in that list too (56 functions of Student Life, THK-Academic and the other sites), so a student teacher never
--     shows up in a staff picker / push list / online count.
-- Change made on the user's explicit request although the shared-database agreement keeps Student Life objects
-- off-limits; written down in docs/hr-shared-database-agreement.md.

-- 1. the role value
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role = any (array['pending', 'parent', 'teacher', 'inspector',
  'grade_head', 'counselor', 'admin', 'executive', 'security', 'intern']));

create or replace function private.role_th(r text)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
  select case r when 'admin' then 'ผู้ดูแลระบบ' when 'counselor' then 'ครูแนะแนว' when 'grade_head' then 'หัวหน้า/รองหัวหน้าระดับ'
    when 'inspector' then 'สารวัตรนักเรียน' when 'executive' then 'ผู้บริหาร' when 'security' then 'เจ้าหน้าที่รักษาความปลอดภัย'
    when 'teacher' then 'ครูที่ปรึกษา' when 'parent' then 'ผู้ปกครอง' when 'pending' then 'รออนุมัติ' when 'none' then 'ไม่มีสิทธิ์'
    when 'intern' then 'นักศึกษาฝึกประสบการณ์'
    else coalesce(nullif(r, ''), '—') end $function$;

-- 2. "staff = not pending / parent ..." lists: intern joins every one of them (checked: each patch must change the text)
do $$
declare r record; d text; n int := 0;
begin
  for r in select p.oid, pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname in ('public', 'private') and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ~ 'not in \(''(pending'', ''parent|parent'', ''pending)''' loop
    d := replace(replace(r.def, 'not in (''pending'', ''parent''', 'not in (''pending'', ''intern'', ''parent'''),
                 'not in (''parent'', ''pending''', 'not in (''parent'', ''pending'', ''intern''');
    if d = r.def then raise exception 'no change in %', r.oid::regprocedure; end if;
    execute d;
    n := n + 1;
  end loop;
  if n < 50 then raise exception 'only % functions patched (expected 56)', n; end if;
  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
             where ns.nspname in ('public', 'private') and p.prokind = 'f'
               and pg_get_functiondef(p.oid) ~ 'not in \((''pending'', ''parent''|''parent'', ''pending''(?!, ''intern''))') then
    raise exception 'a staff list without intern is left';
  end if;
  raise notice 'patched % functions', n;
end $$;

-- 3. Student Life's account log: becoming a student teacher is not a Student Life event
do $$
declare d text; o text;
begin
  select pg_get_functiondef('private.log_staff_profile'::regproc) into o;
  d := replace(o, 'if new.role = ''parent'' or coalesce(new.email, '''') like ''%.invalid'' then return new; end if;',
    'if new.role = ''parent'' or coalesce(new.email, '''') like ''%.invalid'' then return new; end if;
  -- student teachers (TK HR) are not Student Life staff: their sign-up / link is not logged here (16 Dec 2026)
  if new.role = ''intern'' and (case when tg_op = ''INSERT'' then true else old.role in (''pending'', ''intern'') end) then return new; end if;');
  if d = o then raise exception 'log_staff_profile not patched'; end if;
  execute d;
end $$;

-- 4. sign-up: an e-mail the HR officer already registered becomes a student-teacher account at once
create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare is_parent boolean := false; tv record; v_intern uuid;
begin
  if new.email like '%@parents.thk-student-affairs.invalid' then
    delete from private.parent_signup_allow where email = lower(new.email) and at > now() - interval '5 minutes';
    if not found then raise exception 'reserved address'; end if;
    is_parent := true;
  end if;
  if new.email like '%@tv.thk-student-affairs.invalid' then
    update private.tv_pairs set user_id = new.id where tv_email = lower(new.email) and user_id is null and claimed_at > now() - interval '5 minutes'
    returning name into tv;
    if not found then raise exception 'reserved address'; end if;
    insert into public.profiles (id, name, email, role) values (new.id, 'จอทีวี · ' || tv.name, new.email, 'security');
    return new;
  end if;
  -- TK HR student teacher (16 Dec 2026): the e-mail is in hr_interns, not linked yet → role intern (not the pending queue)
  if not is_parent and new.email is not null then
    select i.id into v_intern from public.hr_interns i
      where lower(i.email) = lower(new.email) and i.active and i.user_id is null order by i.created_at desc limit 1;
  end if;
  insert into public.profiles (id, name, email, role)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
          new.email,
          case when is_parent then 'parent'
               when v_intern is not null then 'intern'
               when exists (select 1 from public.profiles) then 'pending'
               else 'admin' end);
  if v_intern is not null then
    update public.hr_interns set user_id = new.id, updated_at = now() where id = v_intern;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', 'ระบบ (อัตโนมัติ)', 'ผูกบัญชีนักศึกษา', 'สมัครด้วยอีเมลที่ลงทะเบียน', v_intern::text);
  end if;
  return new;
end $function$;

-- 5. TK HR links: a pending account (signed up first) or an intern account; a linked pending account becomes intern
do $$
declare d text; o text;
begin
  -- hr_intern_save
  select pg_get_functiondef('public.hr_intern_save(jsonb)'::regprocedure) into o;
  d := replace(o, 'where lower(x.email) = v_email and x.role = ''pending''', 'where lower(x.email) = v_email and x.role in (''pending'', ''intern'')');
  d := replace(d, '  return v_id;
end', '  if v_user is not null then update public.profiles set role = ''intern'' where id = v_user and role = ''pending''; end if;
  return v_id;
end');
  if d = o or d !~ 'role in \(''pending'', ''intern''\)' or d !~ 'set role = ''intern''' then raise exception 'hr_intern_save not patched'; end if;
  execute d;
  -- hr_intern_import
  select pg_get_functiondef('public.hr_intern_import(jsonb)'::regprocedure) into o;
  d := replace(o, 'where lower(x.email) = v_email and x.role = ''pending''', 'where lower(x.email) = v_email and x.role in (''pending'', ''intern'')');
  d := replace(d, '    v_added := v_added + 1;', '    if v_user is not null then update public.profiles set role = ''intern'' where id = v_user and role = ''pending''; end if;
    v_added := v_added + 1;');
  if d = o or d !~ 'role in \(''pending'', ''intern''\)' or d !~ 'set role = ''intern''' then raise exception 'hr_intern_import not patched'; end if;
  execute d;
  -- hr_intern_me
  select pg_get_functiondef('public.hr_intern_me()'::regprocedure) into o;
  d := replace(o, 'if v_id is null and v_role = ''pending'' and v_email is not null then', 'if v_id is null and v_role in (''pending'', ''intern'') and v_email is not null then');
  d := replace(d, '''ตามอีเมลที่ลงทะเบียน'', v_id::text);', '''ตามอีเมลที่ลงทะเบียน'', v_id::text);
      update public.profiles set role = ''intern'' where id = auth.uid() and role = ''pending'';');
  if d = o or d !~ 'v_role in \(''pending'', ''intern''\)' or d !~ 'set role = ''intern''' then raise exception 'hr_intern_me not patched'; end if;
  execute d;
end $$;

-- 6. accounts already linked while pending
update public.profiles set role = 'intern'
  where role = 'pending' and id in (select i.user_id from public.hr_interns i where i.user_id is not null);
