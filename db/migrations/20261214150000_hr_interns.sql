-- TK HR round 5: ฝึกประสบการณ์วิชาชีพ (student teachers). Design: docs/specs/2026-12-14-intern-design.md
-- No change to Student Life objects (user, 14 Dec 2026). A student teacher signs in with an ordinary account
-- (which stays role 'pending' in Student Life = 0 rows of school data); TK HR links it to hr_interns by the
-- e-mail the HR officer typed, and only TK HR's own functions / policies let that account see its own rows.

-- ---------------------------------------------------------------- tables
create table public.hr_interns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,
  prefix text not null default '' check (length(prefix) <= 40),
  first_name text not null check (length(first_name) between 1 and 80),
  last_name text not null default '' check (length(last_name) <= 80),
  nick text check (length(nick) <= 40),
  email text check (length(email) <= 200),
  phone text check (phone ~ '^0[0-9]{9}$'),
  university text check (length(university) <= 160),
  major text check (length(major) <= 160),
  year int check (year between 2560 and 2700),
  term int check (term in (1, 2)),
  start_date date,
  end_date date,
  mentor_id uuid references public.hr_people(id) on delete set null,
  supervisor text check (length(supervisor) <= 160),
  subjects text check (length(subjects) <= 300),
  note text check (length(note) <= 1000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_name text,
  check (end_date is null or start_date is null or end_date >= start_date));
create index hr_interns_mentor on public.hr_interns (mentor_id);
create index hr_interns_year on public.hr_interns (year, term);
create index hr_interns_email on public.hr_interns (lower(email));

create table public.hr_intern_days (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  day date not null,
  in_at timestamptz,
  out_at timestamptz,
  ok_by uuid,
  ok_name text,
  ok_at timestamptz,
  unique (intern_id, day));
create index hr_intern_days_day on public.hr_intern_days (day);

create table public.hr_intern_logs (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  taught text check (length(taught) <= 3000),
  problems text check (length(problems) <= 3000),
  learned text check (length(learned) <= 3000),
  submitted_at timestamptz not null default now(),
  review_note text check (length(review_note) <= 2000),
  review_by uuid,
  review_name text,
  review_at timestamptz,
  unique (intern_id, week_start));
create index hr_intern_logs_review on public.hr_intern_logs (intern_id) where review_at is null;

-- ---------------------------------------------------------------- helpers
-- the intern row of the caller (active), or null
create function private.hr_my_intern() returns uuid
language sql stable security definer set search_path = '' as $$
  select i.id from public.hr_interns i where i.user_id = auth.uid() and i.active limit 1
$$;
-- intern ids the caller mentors (a staff account linked to hr_people)
create function private.hr_my_mentees() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select i.id from public.hr_interns i join public.hr_people p on p.id = i.mentor_id
  where p.user_id = auth.uid() and private.is_staff()
$$;
create function private.hr_intern_sees(p_intern uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.hr_reads() or p_intern = private.hr_my_intern() or p_intern in (select private.hr_my_mentees())
$$;
create function private.hr_bkk_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Bangkok')::date
$$;
revoke all on function private.hr_my_intern(), private.hr_my_mentees(), private.hr_intern_sees(uuid), private.hr_bkk_today() from public, anon;
grant execute on function private.hr_my_intern(), private.hr_my_mentees(), private.hr_intern_sees(uuid) to authenticated;

-- ---------------------------------------------------------------- RLS (read only; writes through the RPCs below)
alter table public.hr_interns enable row level security;
alter table public.hr_intern_days enable row level security;
alter table public.hr_intern_logs enable row level security;
revoke all on public.hr_interns, public.hr_intern_days, public.hr_intern_logs from anon, authenticated;
grant select on public.hr_interns, public.hr_intern_days, public.hr_intern_logs to authenticated;

-- restrictive: staff, or the linked student teacher (whose account is not staff)
create policy "staff or intern: hr interns" on public.hr_interns as restrictive for select to authenticated
  using ((select private.is_staff()) or user_id = (select auth.uid()));
create policy "hr readers, mentor or self: hr interns" on public.hr_interns for select to authenticated
  using ((select private.hr_reads()) or user_id = (select auth.uid()) or id in (select private.hr_my_mentees()));

create policy "staff or intern: hr intern days" on public.hr_intern_days as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr readers, mentor or self: hr intern days" on public.hr_intern_days for select to authenticated
  using ((select private.hr_reads()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));

create policy "staff or intern: hr intern logs" on public.hr_intern_logs as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr readers, mentor or self: hr intern logs" on public.hr_intern_logs for select to authenticated
  using ((select private.hr_reads()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));

create trigger zz_readonly_guard before insert or update or delete on public.hr_interns for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_days for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_logs for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- the caller as a student teacher
-- Links a pending account to the intern row whose e-mail the HR officer typed (only pending accounts: never staff / parent),
-- then returns the caller's own intern row + mentor name, or null.
create function public.hr_intern_me() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_email text; v_id uuid;
begin
  if auth.uid() is null then return null; end if;
  select p.role, lower(p.email) into v_role, v_email from public.profiles p where p.id = auth.uid();
  v_id := private.hr_my_intern();
  if v_id is null and v_role = 'pending' and v_email is not null then
    update public.hr_interns i set user_id = auth.uid(), updated_at = now()
      where i.id = (select x.id from public.hr_interns x where lower(x.email) = v_email and x.user_id is null and x.active
                    order by x.created_at desc limit 1)
      returning i.id into v_id;
    if v_id is not null then
      insert into public.hr_history (menu, by_name, action, detail, ref)
        values ('ฝึกประสบการณ์วิชาชีพ', 'ระบบ (อัตโนมัติ)', 'ผูกบัญชีนักศึกษา', 'ตามอีเมลที่ลงทะเบียน', v_id::text);
    end if;
  end if;
  if v_id is null then return null; end if;
  return (select to_jsonb(i) - 'note' || jsonb_build_object('mentor_name',
      (select trim(p.prefix || p.first_name || ' ' || p.last_name) from public.hr_people p where p.id = i.mentor_id))
    from public.hr_interns i where i.id = v_id);
end $$;

-- ---------------------------------------------------------------- officers: register / edit
create function public.hr_intern_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p ->> 'id', '')::uuid; v_old public.hr_interns; v_by text := private.hr_me_name();
        v_email text := nullif(lower(trim(coalesce(p ->> 'email', ''))), ''); v_user uuid; v_mentor uuid := nullif(p ->> 'mentor_id', '')::uuid;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'อีเมลไม่ถูกต้อง'; end if;
  if v_mentor is not null and not exists (select 1 from public.hr_people h where h.id = v_mentor and h.active) then
    raise exception 'ไม่พบครูพี่เลี้ยงในทะเบียนบุคลากร'; end if;
  if v_id is not null then
    select * into v_old from public.hr_interns where id = v_id for update;
    if not found then raise exception 'ไม่พบรายชื่อนักศึกษา'; end if;
    if nullif(p ->> 'seen', '') is not null and (p ->> 'seen')::timestamptz <> v_old.updated_at then
      raise exception 'มีคนแก้ข้อมูลนี้หลังจากที่คุณเปิด · ปิดแล้วเปิดใหม่' using errcode = '40001'; end if;
  end if;
  -- link: keep the old account unless the e-mail changed; a pending account with that e-mail is linked now
  v_user := case when v_old.id is not null and lower(coalesce(v_old.email, '')) = coalesce(v_email, '') then v_old.user_id end;
  if v_user is null and v_email is not null then
    select x.id into v_user from public.profiles x where lower(x.email) = v_email and x.role = 'pending'
      and not exists (select 1 from public.hr_interns i where i.user_id = x.id and i.id is distinct from v_id) limit 1;
  end if;
  if v_id is null then
    insert into public.hr_interns (user_id, prefix, first_name, last_name, nick, email, phone, university, major, year, term,
        start_date, end_date, mentor_id, supervisor, subjects, note, updated_by_name)
      values (v_user, left(coalesce(p ->> 'prefix', ''), 40), left(trim(p ->> 'first_name'), 80), left(coalesce(p ->> 'last_name', ''), 80),
        private.hr_txt(p, 'nick'), v_email, private.hr_phone(p ->> 'phone'), private.hr_txt(p, 'university'), private.hr_txt(p, 'major'),
        nullif(p ->> 'year', '')::int, nullif(p ->> 'term', '')::int, nullif(p ->> 'start_date', '')::date, nullif(p ->> 'end_date', '')::date,
        v_mentor, private.hr_txt(p, 'supervisor'), private.hr_txt(p, 'subjects'), private.hr_txt(p, 'note'), v_by)
      returning id into v_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'เพิ่มนักศึกษา', trim(coalesce(p ->> 'prefix', '') || (p ->> 'first_name') || ' ' || coalesce(p ->> 'last_name', '')), v_id::text);
  else
    update public.hr_interns set user_id = v_user, prefix = left(coalesce(p ->> 'prefix', ''), 40), first_name = left(trim(p ->> 'first_name'), 80),
        last_name = left(coalesce(p ->> 'last_name', ''), 80), nick = private.hr_txt(p, 'nick'), email = v_email, phone = private.hr_phone(p ->> 'phone'),
        university = private.hr_txt(p, 'university'), major = private.hr_txt(p, 'major'), year = nullif(p ->> 'year', '')::int,
        term = nullif(p ->> 'term', '')::int, start_date = nullif(p ->> 'start_date', '')::date, end_date = nullif(p ->> 'end_date', '')::date,
        mentor_id = v_mentor, supervisor = private.hr_txt(p, 'supervisor'), subjects = private.hr_txt(p, 'subjects'), note = private.hr_txt(p, 'note'),
        active = coalesce((p ->> 'active')::boolean, active), updated_at = now(), updated_by_name = v_by
      where id = v_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'แก้ไขนักศึกษา', trim(coalesce(p ->> 'prefix', '') || (p ->> 'first_name') || ' ' || coalesce(p ->> 'last_name', '')), v_id::text);
  end if;
  return v_id;
end $$;

create function public.hr_intern_delete(p_id uuid, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_row public.hr_interns; v_chk text;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  v_chk := private.hr_check_password(p_password, 'ลบนักศึกษาฝึกประสบการณ์');
  if v_chk <> 'ok' then return v_chk; end if;
  select * into v_row from public.hr_interns where id = p_id for update;
  if not found then return 'not_found'; end if;
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    values (v_row.id, 'intern', to_jsonb(v_row) || jsonb_build_object(
      '_days', coalesce((select jsonb_agg(to_jsonb(d)) from public.hr_intern_days d where d.intern_id = p_id), '[]'::jsonb),
      '_logs', coalesce((select jsonb_agg(to_jsonb(l)) from public.hr_intern_logs l where l.intern_id = p_id), '[]'::jsonb)),
      auth.uid(), private.hr_me_name());
  delete from public.hr_interns where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ลบนักศึกษา', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), p_id::text);
  return 'ok';
end $$;

-- restore: people (as before) and interns (with their days / logs)
create or replace function public.hr_restore(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_t private.hr_trash; v_row public.hr_people; v_in public.hr_interns;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  select * into v_t from private.hr_trash where id = p_id for update;
  if not found or v_t.kind not in ('person', 'intern') then raise exception 'ไม่พบรายการในถังขยะ'; end if;
  if v_t.kind = 'intern' then
    v_in := jsonb_populate_record(null::public.hr_interns, v_t.row_data);
    if v_in.user_id is not null and (exists (select 1 from public.hr_interns h where h.user_id = v_in.user_id)
       or not exists (select 1 from public.profiles x where x.id = v_in.user_id)) then v_in.user_id := null; end if;
    if v_in.mentor_id is not null and not exists (select 1 from public.hr_people h where h.id = v_in.mentor_id) then v_in.mentor_id := null; end if;
    insert into public.hr_interns select v_in.*;
    insert into public.hr_intern_days select (jsonb_populate_record(null::public.hr_intern_days, e)).* from jsonb_array_elements(v_t.row_data -> '_days') e;
    insert into public.hr_intern_logs select (jsonb_populate_record(null::public.hr_intern_logs, e)).* from jsonb_array_elements(v_t.row_data -> '_logs') e;
    delete from private.hr_trash where id = p_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'กู้คืนนักศึกษา', trim(v_in.prefix || v_in.first_name || ' ' || v_in.last_name), p_id::text);
    return;
  end if;
  v_row := jsonb_populate_record(null::public.hr_people, v_t.row_data);
  if v_row.user_id is not null and (exists (select 1 from public.hr_people h where h.user_id = v_row.user_id)
     or not exists (select 1 from public.profiles x where x.id = v_row.user_id)) then v_row.user_id := null; end if;
  insert into public.hr_people select v_row.*;
  delete from private.hr_trash where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ทะเบียนบุคลากร', private.hr_me_name(), 'กู้คืนบุคลากร', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), p_id::text);
end $$;

-- ---------------------------------------------------------------- student teacher: check in / out, weekly log
create function public.hr_intern_check(p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_today date := private.hr_bkk_today(); v_d public.hr_intern_days;
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  if p_kind not in ('in', 'out') then raise exception 'bad kind'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if (v_i.start_date is not null and v_today < v_i.start_date) or (v_i.end_date is not null and v_today > v_i.end_date) then
    raise exception 'วันนี้อยู่นอกช่วงฝึกประสบการณ์'; end if;
  if p_kind = 'in' then
    insert into public.hr_intern_days (intern_id, day, in_at) values (v_id, v_today, now())
      on conflict (intern_id, day) do nothing;
    if not found then raise exception 'ลงเวลามาวันนี้แล้ว'; end if;
  else
    update public.hr_intern_days set out_at = now() where intern_id = v_id and day = v_today and out_at is null and in_at is not null;
    if not found then raise exception 'ยังไม่ได้ลงเวลามา หรือลงเวลากลับแล้ว'; end if;
  end if;
  select * into v_d from public.hr_intern_days where intern_id = v_id and day = v_today;
  return to_jsonb(v_d);
end $$;

create function public.hr_intern_log_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_week date := nullif(p ->> 'week_start', '')::date; v_log uuid; v_mentor uuid;
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  if v_week is null or extract(isodow from v_week) <> 1 or v_week > private.hr_bkk_today() or v_week < private.hr_bkk_today() - 200 then
    raise exception 'สัปดาห์ไม่ถูกต้อง'; end if;
  if coalesce(trim(p ->> 'taught'), '') = '' then raise exception 'กรอกสิ่งที่สอน / ทำในสัปดาห์นี้'; end if;
  if exists (select 1 from public.hr_intern_logs l where l.intern_id = v_id and l.week_start = v_week and l.review_at is not null) then
    raise exception 'ครูพี่เลี้ยงตรวจบันทึกสัปดาห์นี้แล้ว แก้ไม่ได้'; end if;
  insert into public.hr_intern_logs (intern_id, week_start, taught, problems, learned)
    values (v_id, v_week, left(p ->> 'taught', 3000), left(nullif(trim(p ->> 'problems'), ''), 3000), left(nullif(trim(p ->> 'learned'), ''), 3000))
    on conflict (intern_id, week_start) do update set taught = excluded.taught, problems = excluded.problems, learned = excluded.learned, submitted_at = now()
    returning id into v_log;
  -- notify the mentor (no names in the text)
  select h.user_id into v_mentor from public.hr_interns i join public.hr_people h on h.id = i.mentor_id where i.id = v_id;
  if v_mentor is not null then
    begin
      perform private.push_notify(array[v_mentor], 'TK HR: มีบันทึกฝึกประสบการณ์รอตรวจ', 'นักศึกษาในความดูแลส่งบันทึกรายสัปดาห์ แตะเพื่อตรวจ',
        '#/intern?id=' || v_id, 'hr-intern-log');
    exception when others then null;
    end;
  end if;
  return v_log;
end $$;

-- ---------------------------------------------------------------- mentor / officers: review a log, confirm a day
create function public.hr_intern_review(p_log uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l public.hr_intern_logs;
begin
  select * into v_l from public.hr_intern_logs where id = p_log for update;
  if not found then raise exception 'ไม่พบบันทึก'; end if;
  if not (private.hr_officer() or v_l.intern_id in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  update public.hr_intern_logs set review_note = left(nullif(trim(coalesce(p_note, '')), ''), 2000), review_by = auth.uid(),
      review_name = private.hr_me_name(), review_at = now() where id = p_log;
end $$;

create function public.hr_intern_day_ok(p_day uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_d public.hr_intern_days;
begin
  select * into v_d from public.hr_intern_days where id = p_day for update;
  if not found then raise exception 'ไม่พบวันที่ลงเวลา'; end if;
  if not (private.hr_officer() or v_d.intern_id in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  if p_ok then update public.hr_intern_days set ok_by = auth.uid(), ok_name = private.hr_me_name(), ok_at = now() where id = p_day;
  else update public.hr_intern_days set ok_by = null, ok_name = null, ok_at = null where id = p_day; end if;
end $$;

-- ---------------------------------------------------------------- rights on the functions
revoke all on function public.hr_intern_me(), public.hr_intern_save(jsonb), public.hr_intern_delete(uuid, text), public.hr_restore(uuid),
  public.hr_intern_check(text), public.hr_intern_log_save(jsonb), public.hr_intern_review(uuid, text), public.hr_intern_day_ok(uuid, boolean)
  from public, anon;
grant execute on function public.hr_intern_me(), public.hr_intern_save(jsonb), public.hr_intern_delete(uuid, text), public.hr_restore(uuid),
  public.hr_intern_check(text), public.hr_intern_log_save(jsonb), public.hr_intern_review(uuid, text), public.hr_intern_day_ok(uuid, boolean)
  to authenticated;
