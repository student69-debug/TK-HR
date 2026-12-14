-- TK HR (เว็บกลุ่มบริหารงานบุคคล) รอบที่ 1: สิทธิ์ของเว็บ ประวัติ ทะเบียนบุคลากร ถังขยะ 30 วัน
-- design: docs/specs/2026-12-14-tk-hr-design.md
-- Same database and accounts as Student Life. TK HR has its own admins (hr_roles), its own history (hr_history),
-- and never writes to registry_history (Student Life's) except what check_delete_password logs on a wrong password.
-- The first hr_admin is set by a separate one-off statement (not in this file: no e-mail in a public repo).

-- ---------------------------------------------------------------- tables
create table public.hr_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('hr_admin', 'hr_officer', 'hr_approver')),
  at timestamptz not null default now(),
  by_name text,
  primary key (user_id, role));

create table public.hr_history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  menu text not null default '',
  by_user uuid default auth.uid(),
  by_name text,
  action text not null,
  detail text,
  ref text);
create index hr_history_at on public.hr_history (at desc);

create table public.hr_people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,
  prefix text not null default '' check (length(prefix) <= 40),
  first_name text not null check (length(first_name) between 1 and 80),
  last_name text not null default '' check (length(last_name) <= 80),
  nick text check (length(nick) <= 40),
  staff_type text not null default 'teacher_gov'
    check (staff_type in ('teacher_gov', 'gov_employee', 'contract_teacher', 'perm_employee', 'temp_employee', 'other')),
  position text check (length(position) <= 120),
  academic_rank text check (length(academic_rank) <= 80),
  dept text check (length(dept) <= 120),
  duty text check (length(duty) <= 500),
  start_date date check (start_date >= '1950-01-01'),
  birth_date date check (birth_date >= '1940-01-01'),
  education jsonb not null default '[]'::jsonb
    check (jsonb_typeof(education) = 'array' and jsonb_array_length(education) <= 10 and length(education::text) <= 4000),
  phone text check (phone ~ '^0[0-9]{9}$'),
  email text check (length(email) <= 200),
  address text check (length(address) <= 500),
  emergency_name text check (length(emergency_name) <= 120),
  emergency_phone text check (emergency_phone ~ '^0[0-9]{9}$'),
  note text check (length(note) <= 1000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_name text);
create index hr_people_names on public.hr_people (first_name, last_name);

-- deleted rows wait here 30 days (TK HR's own bin; Student Life's bins are not touched)
create table private.hr_trash (
  id uuid primary key,
  kind text not null,
  row_data jsonb not null,
  deleted_at timestamptz not null default now(),
  deleted_by uuid,
  deleted_by_name text);
alter table private.hr_trash enable row level security;
revoke all on private.hr_trash from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers (one value per call: use them inside (select …))
create function private.hr_has(p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff() and exists (
    select 1 from public.hr_roles r where r.user_id = auth.uid() and r.role = p_role), false)
$$;
create function private.hr_officer() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.hr_has('hr_admin') or private.hr_has('hr_officer')
$$;
-- who reads the whole registry: admins, officers, approvers (the director / deputies sign leave forms in round 2)
create function private.hr_reads() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.hr_officer() or private.hr_has('hr_approver')
$$;
create function private.hr_me_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(p.name, ''), p.email, '') from public.profiles p where p.id = auth.uid()
$$;
revoke all on function private.hr_has(text), private.hr_officer(), private.hr_reads(), private.hr_me_name() from public, anon;
grant execute on function private.hr_has(text), private.hr_officer(), private.hr_reads() to authenticated;

-- ---------------------------------------------------------------- RLS (read only; every write goes through the RPCs below)
alter table public.hr_roles enable row level security;
alter table public.hr_history enable row level security;
alter table public.hr_people enable row level security;
revoke all on public.hr_roles, public.hr_history, public.hr_people from anon, authenticated;
grant select on public.hr_roles, public.hr_history, public.hr_people to authenticated;

create policy "staff only: hr roles" on public.hr_roles as restrictive for select to authenticated using ((select private.is_staff()));
create policy "own or hr admin reads hr roles" on public.hr_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select private.hr_has('hr_admin')));

create policy "staff only: hr history" on public.hr_history as restrictive for select to authenticated using ((select private.is_staff()));
create policy "hr officers read hr history" on public.hr_history for select to authenticated using ((select private.hr_officer()));

create policy "staff only: hr people" on public.hr_people as restrictive for select to authenticated using ((select private.is_staff()));
create policy "own row or hr readers" on public.hr_people for select to authenticated
  using (user_id = (select auth.uid()) or (select private.hr_reads()));

create trigger zz_readonly_guard before insert or update or delete on public.hr_roles for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_history for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_people for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- roles
create function public.hr_set_roles(p_user uuid, p_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_who text; v_roles text[] := coalesce(p_roles, '{}');
begin
  if not private.hr_has('hr_admin') then raise exception 'เฉพาะผู้ดูแลเว็บ TK HR' using errcode = '42501'; end if;
  if exists (select 1 from unnest(v_roles) r where r not in ('hr_admin', 'hr_officer', 'hr_approver')) then raise exception 'บทบาทไม่ถูกต้อง'; end if;
  select trim(coalesce(p.name, '') || ' · ' || coalesce(p.email, '')) into v_who
    from public.profiles p where p.id = p_user and p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive');
  if v_who is null then raise exception 'ไม่พบบัญชีครู / บุคลากรนี้ (ต้องเป็นบัญชีที่อนุมัติแล้ว)'; end if;
  if p_user = auth.uid() and not ('hr_admin' = any (v_roles)) then raise exception 'ถอนสิทธิ์ผู้ดูแลของตัวเองไม่ได้ (ให้ผู้ดูแลคนอื่นทำ)'; end if;
  delete from public.hr_roles where user_id = p_user and not (role = any (v_roles));
  insert into public.hr_roles (user_id, role, by_name) select p_user, r, private.hr_me_name() from unnest(v_roles) r on conflict do nothing;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ผู้ดูแล', private.hr_me_name(), 'สิทธิ์ TK HR', v_who || ' · ' || coalesce(nullif(array_to_string(v_roles, ', '), ''), 'ไม่มีสิทธิ์'), p_user::text);
end $$;

-- people who hold a TK HR role, and every approved account (to pick from); hr admins / officers only
create function public.hr_accounts() returns table (id uuid, name text, email text, role text, roles text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  return query
    select p.id, p.name, p.email, p.role,
           coalesce((select array_agg(r.role order by r.role) from public.hr_roles r where r.user_id = p.id), '{}')
      from public.profiles p
     where p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive')
     order by p.name;
end $$;

-- ---------------------------------------------------------------- registry
-- every staff member sees colleagues' work details only (no birth date, address, phone, emergency contact, note)
create function public.hr_directory() returns table (id uuid, user_id uuid, prefix text, first_name text, last_name text, nick text,
  staff_type text, "position" text, academic_rank text, dept text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select h.id, h.user_id, h.prefix, h.first_name, h.last_name, h.nick, h.staff_type, h.position, h.academic_rank, h.dept
    from public.hr_people h where h.active order by h.first_name, h.last_name;
end $$;

create function private.hr_phone(v text) returns text language sql immutable set search_path = '' as $$
  select case when coalesce(v, '') = '' then null else nullif(regexp_replace(v, '[^0-9]', '', 'g'), '') end
$$;
create function private.hr_txt(p jsonb, k text) returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(p ->> k), '')
$$;
create function private.hr_edu(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare e jsonb := coalesce(p -> 'education', '[]'::jsonb);
begin
  if jsonb_typeof(e) <> 'array' then raise exception 'วุฒิการศึกษาไม่ถูกต้อง'; end if;
  if exists (select 1 from jsonb_array_elements(e) x where jsonb_typeof(x) <> 'object'
             or exists (select 1 from jsonb_each(x) kv where kv.key not in ('level', 'degree', 'major', 'school', 'year')
                        or jsonb_typeof(kv.value) not in ('string', 'null') or length(kv.value #>> '{}') > 200)) then
    raise exception 'วุฒิการศึกษาไม่ถูกต้อง';
  end if;
  return e;
end $$;

-- add / edit one person. Officers: every field. A staff member: own row only, contact fields + education (+ names when first creating it).
create function public.hr_person_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_off boolean := private.hr_officer();
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_row public.hr_people;
  v_link uuid;
  v_by text := private.hr_me_name();
  v_birth date := nullif(p ->> 'birth_date', '')::date;
  v_start date := nullif(p ->> 'start_date', '')::date;
begin
  if not private.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if v_birth > current_date then raise exception 'วันเกิดเป็นวันในอนาคตไม่ได้'; end if;
  if v_start > current_date + 365 then raise exception 'วันบรรจุไกลเกินไป'; end if;
  if v_off and p ? 'user_id' then
    v_link := nullif(p ->> 'user_id', '')::uuid;
    if v_link is not null and not exists (select 1 from public.profiles x where x.id = v_link
         and x.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive')) then
      raise exception 'บัญชีที่เลือกไม่ใช่บัญชีครู / บุคลากรที่อนุมัติแล้ว';
    end if;
    if v_link is not null and exists (select 1 from public.hr_people x where x.user_id = v_link and x.id is distinct from v_id) then
      raise exception 'บัญชีนี้ผูกกับบุคลากรอีกคนแล้ว';
    end if;
  end if;

  if v_id is null then
    if not v_off and exists (select 1 from public.hr_people x where x.user_id = v_uid) then raise exception 'คุณมีข้อมูลในทะเบียนแล้ว'; end if;
    if private.hr_txt(p, 'first_name') is null then raise exception 'กรอกชื่อ'; end if;
    insert into public.hr_people (user_id, prefix, first_name, last_name, nick, staff_type, position, academic_rank, dept, duty,
        start_date, birth_date, education, phone, email, address, emergency_name, emergency_phone, note, active, updated_by_name)
    values (case when v_off then v_link else v_uid end,
        coalesce(private.hr_txt(p, 'prefix'), ''), private.hr_txt(p, 'first_name'), coalesce(private.hr_txt(p, 'last_name'), ''),
        private.hr_txt(p, 'nick'),
        case when v_off then coalesce(private.hr_txt(p, 'staff_type'), 'teacher_gov') else 'teacher_gov' end,
        case when v_off then private.hr_txt(p, 'position') end, case when v_off then private.hr_txt(p, 'academic_rank') end,
        case when v_off then private.hr_txt(p, 'dept') end, case when v_off then private.hr_txt(p, 'duty') end,
        case when v_off then v_start end, case when v_off then v_birth end, private.hr_edu(p),
        private.hr_phone(p ->> 'phone'), private.hr_txt(p, 'email'), private.hr_txt(p, 'address'),
        private.hr_txt(p, 'emergency_name'), private.hr_phone(p ->> 'emergency_phone'),
        case when v_off then private.hr_txt(p, 'note') end, true, v_by)
    returning * into v_row;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ทะเบียนบุคลากร', v_by, 'เพิ่มบุคลากร', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), v_row.id::text);
    return v_row.id;
  end if;

  select * into v_row from public.hr_people where id = v_id for update;
  if not found then raise exception 'ไม่พบข้อมูลบุคลากรนี้'; end if;
  if not v_off and v_row.user_id is distinct from v_uid then raise exception 'แก้ได้เฉพาะข้อมูลของตัวเอง' using errcode = '42501'; end if;
  if nullif(p ->> 'seen', '') is not null and v_row.updated_at <> (p ->> 'seen')::timestamptz then
    raise exception 'มีคนแก้ไขข้อมูลนี้หลังจากที่คุณเปิด · ปิดแล้วเปิดใหม่' using errcode = '40001';
  end if;
  if v_off and private.hr_txt(p, 'first_name') is null then raise exception 'กรอกชื่อ'; end if;
  update public.hr_people h set
    user_id = case when v_off and p ? 'user_id' then v_link else h.user_id end,
    prefix = case when v_off then coalesce(private.hr_txt(p, 'prefix'), '') else h.prefix end,
    first_name = case when v_off then private.hr_txt(p, 'first_name') else h.first_name end,
    last_name = case when v_off then coalesce(private.hr_txt(p, 'last_name'), '') else h.last_name end,
    staff_type = case when v_off then coalesce(private.hr_txt(p, 'staff_type'), h.staff_type) else h.staff_type end,
    position = case when v_off then private.hr_txt(p, 'position') else h.position end,
    academic_rank = case when v_off then private.hr_txt(p, 'academic_rank') else h.academic_rank end,
    dept = case when v_off then private.hr_txt(p, 'dept') else h.dept end,
    duty = case when v_off then private.hr_txt(p, 'duty') else h.duty end,
    start_date = case when v_off then v_start else h.start_date end,
    birth_date = case when v_off then v_birth else h.birth_date end,
    note = case when v_off then private.hr_txt(p, 'note') else h.note end,
    active = case when v_off and p ? 'active' then coalesce((p ->> 'active')::boolean, true) else h.active end,
    nick = private.hr_txt(p, 'nick'),
    education = private.hr_edu(p),
    phone = private.hr_phone(p ->> 'phone'),
    email = private.hr_txt(p, 'email'),
    address = private.hr_txt(p, 'address'),
    emergency_name = private.hr_txt(p, 'emergency_name'),
    emergency_phone = private.hr_phone(p ->> 'emergency_phone'),
    updated_at = now(), updated_by_name = v_by
  where h.id = v_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ทะเบียนบุคลากร', v_by, case when v_off then 'แก้ไขข้อมูลบุคลากร' else 'แก้ไขข้อมูลของตัวเอง' end,
            trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), v_id::text);
  return v_id;
end $$;

-- one click: a registry row for every approved staff account that has none (name split from the account name); officers only
create function public.hr_seed_from_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  with src as (
    select p.id, p.email,
           regexp_match(btrim(coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))),
             '^(นางสาว|นาง|นาย|ว่าที่\s*ร\.?\s*ต\.?\s*(?:หญิง)?|ดร\.|ครู)?\s*(\S+)\s*(.*)$') m
      from public.profiles p
     where p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive')
       and not exists (select 1 from public.hr_people h where h.user_id = p.id))
  insert into public.hr_people (user_id, prefix, first_name, last_name, email, updated_by_name)
  select id, coalesce(m[1], ''), left(coalesce(m[2], '?'), 80), left(coalesce(m[3], ''), 80), email, private.hr_me_name() from src;
  get diagnostics n = row_count;
  insert into public.hr_history (menu, by_name, action, detail) values ('ทะเบียนบุคลากร', private.hr_me_name(), 'สร้างจากบัญชีผู้ใช้', n || ' คน');
  return n;
end $$;

-- import from Excel (officers): up to 500 rows; a row matches an existing person by account e-mail, else by first + last name.
-- blank cells keep the old value. returns {added, updated, bad: [row numbers]}
create function public.hr_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; i integer := 0; v_id uuid; v_user uuid; v_add integer := 0; v_upd integer := 0; v_bad integer[] := '{}';
        v_by text := private.hr_me_name(); v_first text; v_last text;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'นำเข้าได้ครั้งละไม่เกิน 500 แถว'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      v_first := private.hr_txt(r, 'first_name'); v_last := coalesce(private.hr_txt(r, 'last_name'), '');
      if v_first is null or jsonb_typeof(r) <> 'object' then v_bad := v_bad || i; continue; end if;
      select x.id into v_user from public.profiles x where lower(x.email) = lower(private.hr_txt(r, 'email'))
         and x.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive');
      select h.id into v_id from public.hr_people h
       where (v_user is not null and h.user_id = v_user) or (h.first_name = v_first and h.last_name = v_last)
       order by (h.user_id = v_user) desc nulls last limit 1;
      if v_id is null then
        insert into public.hr_people (user_id, prefix, first_name, last_name, nick, staff_type, position, academic_rank, dept, duty,
            start_date, birth_date, phone, email, updated_by_name)
        values (case when v_user is not null and not exists (select 1 from public.hr_people h where h.user_id = v_user) then v_user end,
            coalesce(private.hr_txt(r, 'prefix'), ''), v_first, v_last, private.hr_txt(r, 'nick'),
            coalesce(private.hr_txt(r, 'staff_type'), 'teacher_gov'), private.hr_txt(r, 'position'), private.hr_txt(r, 'academic_rank'),
            private.hr_txt(r, 'dept'), private.hr_txt(r, 'duty'), nullif(r ->> 'start_date', '')::date, nullif(r ->> 'birth_date', '')::date,
            private.hr_phone(r ->> 'phone'), private.hr_txt(r, 'email'), v_by);
        v_add := v_add + 1;
      else
        update public.hr_people h set
          user_id = coalesce(h.user_id, case when v_user is not null and not exists (select 1 from public.hr_people y where y.user_id = v_user) then v_user end),
          prefix = coalesce(private.hr_txt(r, 'prefix'), h.prefix),
          nick = coalesce(private.hr_txt(r, 'nick'), h.nick),
          staff_type = coalesce(private.hr_txt(r, 'staff_type'), h.staff_type),
          position = coalesce(private.hr_txt(r, 'position'), h.position),
          academic_rank = coalesce(private.hr_txt(r, 'academic_rank'), h.academic_rank),
          dept = coalesce(private.hr_txt(r, 'dept'), h.dept),
          duty = coalesce(private.hr_txt(r, 'duty'), h.duty),
          start_date = coalesce(nullif(r ->> 'start_date', '')::date, h.start_date),
          birth_date = coalesce(nullif(r ->> 'birth_date', '')::date, h.birth_date),
          phone = coalesce(private.hr_phone(r ->> 'phone'), h.phone),
          email = coalesce(private.hr_txt(r, 'email'), h.email),
          updated_at = now(), updated_by_name = v_by
        where h.id = v_id;
        v_upd := v_upd + 1;
      end if;
    exception when others then v_bad := v_bad || i;
    end;
    v_id := null; v_user := null;
  end loop;
  insert into public.hr_history (menu, by_name, action, detail)
    values ('ทะเบียนบุคลากร', v_by, 'นำเข้าจาก Excel', 'เพิ่ม ' || v_add || ' · แก้ ' || v_upd || ' · ข้าม ' || coalesce(array_length(v_bad, 1), 0));
  return jsonb_build_object('added', v_add, 'updated', v_upd, 'bad', to_jsonb(v_bad));
end $$;

-- ---------------------------------------------------------------- bin (30 days)
create function public.hr_person_delete(p_id uuid, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_row public.hr_people; v_chk text;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  select * into v_row from public.hr_people where id = p_id;
  if not found then return 'not_found'; end if;
  v_chk := private.check_delete_password(p_password, 'ข้อมูลบุคลากร (TK HR)');
  if v_chk <> 'ok' then return v_chk; end if;
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    values (v_row.id, 'person', to_jsonb(v_row), auth.uid(), private.hr_me_name())
    on conflict (id) do update set row_data = excluded.row_data, deleted_at = now(), deleted_by = excluded.deleted_by, deleted_by_name = excluded.deleted_by_name;
  delete from public.hr_people where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ทะเบียนบุคลากร', private.hr_me_name(), 'ลบบุคลากร', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), p_id::text);
  return 'ok';
end $$;

create function public.hr_trash_list() returns table (id uuid, kind text, name text, deleted_at timestamptz, deleted_by_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  return query select t.id, t.kind, trim(coalesce(t.row_data ->> 'prefix', '') || coalesce(t.row_data ->> 'first_name', '') || ' ' || coalesce(t.row_data ->> 'last_name', '')),
      t.deleted_at, t.deleted_by_name from private.hr_trash t where t.deleted_at > now() - interval '30 days' order by t.deleted_at desc;
end $$;

create function public.hr_restore(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_t private.hr_trash; v_row public.hr_people;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  select * into v_t from private.hr_trash where id = p_id for update;
  if not found or v_t.kind <> 'person' then raise exception 'ไม่พบรายการในถังขยะ'; end if;
  v_row := jsonb_populate_record(null::public.hr_people, v_t.row_data);
  -- the account may have been linked to someone else meanwhile, or deleted
  if v_row.user_id is not null and (exists (select 1 from public.hr_people h where h.user_id = v_row.user_id)
     or not exists (select 1 from public.profiles x where x.id = v_row.user_id)) then v_row.user_id := null; end if;
  insert into public.hr_people select v_row.*;
  delete from private.hr_trash where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ทะเบียนบุคลากร', private.hr_me_name(), 'กู้คืนบุคลากร', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), p_id::text);
end $$;

create function private.hr_purge_trash() returns void language sql security definer set search_path = '' as $$
  delete from private.hr_trash where deleted_at < now() - interval '30 days'
$$;
select cron.schedule('purge-hr-trash', '40 19 * * *', 'select private.hr_purge_trash()');

-- ---------------------------------------------------------------- rights on the functions
revoke all on function public.hr_set_roles(uuid, text[]), public.hr_accounts(), public.hr_directory(), public.hr_person_save(jsonb),
  public.hr_seed_from_accounts(), public.hr_import(jsonb), public.hr_person_delete(uuid, text), public.hr_trash_list(), public.hr_restore(uuid)
  from public, anon;
grant execute on function public.hr_set_roles(uuid, text[]), public.hr_accounts(), public.hr_directory(), public.hr_person_save(jsonb),
  public.hr_seed_from_accounts(), public.hr_import(jsonb), public.hr_person_delete(uuid, text), public.hr_trash_list(), public.hr_restore(uuid)
  to authenticated;
revoke all on function private.hr_phone(text), private.hr_txt(jsonb, text), private.hr_edu(jsonb), private.hr_purge_trash() from public, anon, authenticated;
