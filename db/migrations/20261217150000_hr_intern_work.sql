-- hr_intern_work (17 Dec 2026): department weeks, department help records signed by a teacher, duty roster with a picture, end-of-training feedback,
-- settings for the official summary, and the Friday summary push to mentors. Spec: docs/specs/2026-12-17-intern-work-reports-design.md
-- Departments (user): academic วิชาการ · budget งบประมาณ · personnel บุคคล · general บริหารทั่วไป · student กิจการนักเรียน.

create function private.hr_depts() returns text[] language sql immutable set search_path = '' as $$ select array['academic', 'budget', 'personnel', 'general', 'student'] $$;

-- ---------------------------------------------------------------- settings for the official summary (one row)
create table public.hr_intern_conf (
  id int primary key default 1 check (id = 1),
  director_name text check (director_name is null or char_length(director_name) <= 120),
  director_position text check (director_position is null or char_length(director_position) <= 120),
  head_name text check (head_name is null or char_length(head_name) <= 120),
  head_position text check (head_position is null or char_length(head_position) <= 120),
  by_name text,
  updated_at timestamptz not null default now()
);
alter table public.hr_intern_conf enable row level security;
revoke all on public.hr_intern_conf from anon, authenticated;
grant select on public.hr_intern_conf to authenticated;
create policy "staff: hr intern conf" on public.hr_intern_conf as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff read: hr intern conf" on public.hr_intern_conf for select to authenticated using (true);
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_conf for each statement execute function private.readonly_guard();

create function public.hr_intern_conf_set(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare f text; v text;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  foreach f in array array['director_name', 'director_position', 'head_name', 'head_position'] loop
    v := btrim(coalesce(p ->> f, ''));
    if char_length(v) > 120 then raise exception 'ข้อความยาวเกิน 120 ตัวอักษร'; end if;
  end loop;
  insert into public.hr_intern_conf (id, director_name, director_position, head_name, head_position, by_name, updated_at)
    values (1, nullif(btrim(coalesce(p ->> 'director_name', '')), ''), nullif(btrim(coalesce(p ->> 'director_position', '')), ''),
            nullif(btrim(coalesce(p ->> 'head_name', '')), ''), nullif(btrim(coalesce(p ->> 'head_position', '')), ''), private.hr_me_name(), now())
    on conflict (id) do update set director_name = excluded.director_name, director_position = excluded.director_position,
      head_name = excluded.head_name, head_position = excluded.head_position, by_name = excluded.by_name, updated_at = excluded.updated_at;
  insert into public.hr_history (menu, by_name, action, detail) values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ตั้งค่าผู้ลงนามใบสรุปผลการฝึก', null);
end $$;
revoke all on function public.hr_intern_conf_set(jsonb) from public, anon;
grant execute on function public.hr_intern_conf_set(jsonb) to authenticated;

-- ---------------------------------------------------------------- department of the week
create table public.hr_intern_dept_weeks (
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  week date not null check (extract(isodow from week) = 1),
  dept text not null check (dept = any (array['academic', 'budget', 'personnel', 'general', 'student'])),
  by_name text,
  updated_at timestamptz not null default now(),
  primary key (intern_id, week)
);
alter table public.hr_intern_dept_weeks enable row level security;
revoke all on public.hr_intern_dept_weeks from anon, authenticated;
grant select on public.hr_intern_dept_weeks to authenticated;
create policy "staff or intern: hr intern dept weeks" on public.hr_intern_dept_weeks as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr readers, mentor or self: hr intern dept weeks" on public.hr_intern_dept_weeks for select to authenticated
  using ((select private.hr_intern_reader()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_dept_weeks for each statement execute function private.readonly_guard();

-- p_rows = [{i: intern id, d: dept key or '' = remove}] for the week starting p_week (a Monday)
create function public.hr_intern_dept_set(p_week date, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_i uuid; v_d text; n int := 0;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if p_week is null or extract(isodow from p_week) <> 1 then raise exception 'สัปดาห์ต้องเริ่มวันจันทร์'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 300 then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    begin v_i := (r ->> 'i')::uuid; exception when others then raise exception 'ข้อมูลไม่ถูกต้อง'; end;
    v_d := nullif(r ->> 'd', '');
    if not exists (select 1 from public.hr_interns where id = v_i) then raise exception 'ไม่พบนักศึกษา'; end if;
    if v_d is null then
      delete from public.hr_intern_dept_weeks where intern_id = v_i and week = p_week;
    else
      if not (v_d = any (private.hr_depts())) then raise exception 'ฝ่ายไม่ถูกต้อง'; end if;
      insert into public.hr_intern_dept_weeks (intern_id, week, dept, by_name) values (v_i, p_week, v_d, private.hr_me_name())
        on conflict (intern_id, week) do update set dept = excluded.dept, by_name = excluded.by_name, updated_at = now();
    end if;
    n := n + 1;
  end loop;
  insert into public.hr_history (menu, by_name, action, detail) values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'จัดฝ่ายประจำสัปดาห์', to_char(p_week, 'YYYY-MM-DD') || ' · ' || n || ' คน');
  return n;
end $$;
revoke all on function public.hr_intern_dept_set(date, jsonb) from public, anon;
grant execute on function public.hr_intern_dept_set(date, jsonb) to authenticated;

-- ---------------------------------------------------------------- teacher search for the student teacher (name only)
create function public.hr_intern_teachers(p_q text) returns table (id uuid, name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := lower(regexp_replace(coalesce(p_q, ''), '\s+', '', 'g'));
begin
  if private.hr_my_intern() is null and not private.is_staff() then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
  if char_length(v_q) < 1 then return; end if;
  if char_length(v_q) > 60 then v_q := left(v_q, 60); end if;
  return query select p.id, p.name from public.profiles p
    where p.role not in ('pending', 'parent', 'security', 'intern') and p.name is not null
      and lower(regexp_replace(p.name, '\s+', '', 'g')) like '%' || replace(replace(v_q, '%', ''), '_', '') || '%'
    order by p.name limit 20;
end $$;
revoke all on function public.hr_intern_teachers(text) from public, anon;
grant execute on function public.hr_intern_teachers(text) to authenticated;

-- ---------------------------------------------------------------- department help records (the teacher signs)
create table public.hr_intern_helps (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  intern_name text,
  dept text not null check (dept = any (array['academic', 'budget', 'personnel', 'general', 'student'])),
  teacher_id uuid not null,
  teacher_name text,
  task text not null check (char_length(task) between 1 and 300),
  periods int not null check (periods between 1 and 20),
  at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  sign text,
  decide_at timestamptz,
  decide_note text check (decide_note is null or char_length(decide_note) <= 300),
  check (sign is null or sign like intern_id::text || '/helpsign-%'),
  check ((status = 'approved') = (sign is not null))
);
create index hr_intern_helps_intern on public.hr_intern_helps (intern_id, at);
create index hr_intern_helps_teacher on public.hr_intern_helps (teacher_id) where status = 'pending';
alter table public.hr_intern_helps enable row level security;
revoke all on public.hr_intern_helps from anon, authenticated;
grant select on public.hr_intern_helps to authenticated;
create policy "staff or intern: hr intern helps" on public.hr_intern_helps as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr readers, mentor, teacher or self: hr intern helps" on public.hr_intern_helps for select to authenticated
  using ((select private.hr_intern_reader()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees())
         or teacher_id = (select auth.uid()));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_helps for each statement execute function private.readonly_guard();

create function public.hr_intern_help_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_t public.profiles; v_dept text := p ->> 'dept';
        v_task text := nullif(btrim(coalesce(p ->> 'task', '')), ''); v_per int; v_teacher uuid; v_new uuid; v_today date := private.hr_bkk_today();
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if v_i.active is false then raise exception 'สิ้นสุดการฝึกแล้ว'; end if;
  if (v_i.start_date is not null and v_today < v_i.start_date) or (v_i.end_date is not null and v_today > v_i.end_date) then
    raise exception 'วันนี้อยู่นอกช่วงฝึกประสบการณ์'; end if;
  if v_dept is null or not (v_dept = any (private.hr_depts())) then raise exception 'เลือกฝ่ายที่ไปช่วยงาน'; end if;
  begin v_teacher := (p ->> 'teacher_id')::uuid; v_per := (p ->> 'periods')::int; exception when others then raise exception 'ข้อมูลไม่ถูกต้อง'; end;
  select * into v_t from public.profiles where id = v_teacher;
  if not found or v_t.role in ('pending', 'parent', 'security', 'intern') then raise exception 'เลือกครูผู้รับรองจากรายชื่อ'; end if;
  if v_t.id = v_i.user_id then raise exception 'เลือกครูผู้รับรองจากรายชื่อ'; end if;
  if v_per is null or v_per not between 1 and 20 then raise exception 'จำนวนคาบ 1–20'; end if;
  if v_task is null then raise exception 'ระบุงานที่ไปช่วย'; end if;
  if char_length(v_task) > 300 then raise exception 'รายละเอียดงานยาวเกิน 300 ตัวอักษร'; end if;
  if (select count(*) from public.hr_intern_helps h where h.intern_id = v_id and h.at > now() - interval '1 day') >= 20 then
    raise exception 'บันทึกได้ไม่เกิน 20 รายการต่อวัน'; end if;
  insert into public.hr_intern_helps (intern_id, intern_name, dept, teacher_id, teacher_name, task, periods)
    values (v_id, trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')), v_dept, v_t.id, v_t.name, v_task, v_per)
    returning id into v_new;
  begin
    perform private.push_notify(array[v_t.id], 'ฝึกประสบการณ์: ขอให้ลงนามรับรองการช่วยงาน', 'นักศึกษาฝึกประสบการณ์ขอให้คุณลงนามรับรองการช่วยงาน',
      '#/intern?tab=sign', 'hr-intern-help');
  exception when others then null;
  end;
  return v_new;
end $$;
revoke all on function public.hr_intern_help_save(jsonb) from public, anon;
grant execute on function public.hr_intern_help_save(jsonb) to authenticated;

-- approve (the named teacher, with an on-screen signature uploaded first) | reject (the named teacher, reason) | cancel (the student teacher, while pending)
create function public.hr_intern_help_act(p_id uuid, p_action text, p_note text, p_sign text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_h public.hr_intern_helps; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_user uuid;
begin
  select * into v_h from public.hr_intern_helps where id = p_id for update;
  if not found then raise exception 'ไม่พบรายการ'; end if;
  if p_action not in ('approve', 'reject', 'cancel') then raise exception 'bad action'; end if;
  if char_length(v_note) > 300 then raise exception 'หมายเหตุยาวเกิน 300 ตัวอักษร'; end if;
  if v_h.status <> 'pending' then raise exception 'รายการนี้พิจารณาแล้ว'; end if;
  if p_action = 'cancel' then
    if v_h.intern_id is distinct from private.hr_my_intern() then raise exception 'ยกเลิกได้เฉพาะรายการของตนเอง' using errcode = '42501'; end if;
    update public.hr_intern_helps set status = 'cancelled' where id = p_id;
    return;
  end if;
  if v_h.teacher_id is distinct from auth.uid() then raise exception 'เฉพาะครูที่นักศึกษาเลือกให้ลงนาม' using errcode = '42501'; end if;
  if p_action = 'reject' then
    if v_note is null then raise exception 'ระบุเหตุผลที่ไม่รับรอง'; end if;
    update public.hr_intern_helps set status = 'rejected', decide_at = now(), decide_note = v_note where id = p_id;
  else
    if p_sign is null or p_sign !~ ('^' || v_h.intern_id::text || '/helpsign-[0-9]{10,14}\.jpg$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = p_sign and o.owner_id = auth.uid()::text)
       or exists (select 1 from public.hr_intern_helps x where x.sign = p_sign) then
      raise exception 'ลงลายมือชื่อก่อนรับรอง'; end if;
    update public.hr_intern_helps set status = 'approved', sign = p_sign, decide_at = now(), decide_note = v_note where id = p_id;
  end if;
  select user_id into v_user from public.hr_interns where id = v_h.intern_id;
  begin
    if v_user is not null then
      perform private.push_notify(array[v_user], 'ฝึกประสบการณ์: ผลการรับรองการช่วยงาน',
        case when p_action = 'approve' then 'ครูลงนามรับรองการช่วยงานแล้ว' else 'ครูไม่รับรองการช่วยงาน ดูเหตุผลในระบบ' end, '#/intern', 'hr-intern-help');
    end if;
  exception when others then null;
  end;
end $$;
revoke all on function public.hr_intern_help_act(uuid, text, text, text) from public, anon;
grant execute on function public.hr_intern_help_act(uuid, text, text, text) to authenticated;

-- the signature upload: only the teacher a pending help names, into that student teacher's folder
create function private.hr_help_sign_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_intern uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/helpsign-[0-9]{10,14}\.jpg$' then return false; end if;
  v_intern := private.as_uuid(split_part(p_name, '/', 1));
  if v_intern is null or not exists (select 1 from public.hr_intern_helps h where h.intern_id = v_intern and h.status = 'pending' and h.teacher_id = auth.uid()) then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'hr-intern' and o.owner_id = (select auth.uid())::text
          and o.name like '%/helpsign-%' and o.created_at > now() - interval '1 day') < 40;
end $$;
revoke all on function private.hr_help_sign_ok(text) from public, anon;
grant execute on function private.hr_help_sign_ok(text) to authenticated;
create policy "hr intern help sign upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-intern' and private.hr_help_sign_ok(name));

-- ---------------------------------------------------------------- duty roster
create table public.hr_intern_duties (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  day date not null,
  start_time time not null,
  end_time time not null,
  place text not null check (char_length(place) between 1 and 120),
  photo text,
  done_at timestamptz,
  by_name text,
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  check (photo is null or photo like intern_id::text || '/duty-%'),
  check ((photo is null) = (done_at is null)),
  unique (intern_id, day, start_time)
);
create index hr_intern_duties_day on public.hr_intern_duties (day);
alter table public.hr_intern_duties enable row level security;
revoke all on public.hr_intern_duties from anon, authenticated;
grant select on public.hr_intern_duties to authenticated;
create policy "staff or intern: hr intern duties" on public.hr_intern_duties as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr readers, mentor or self: hr intern duties" on public.hr_intern_duties for select to authenticated
  using ((select private.hr_intern_reader()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_duties for each statement execute function private.readonly_guard();

-- p: {day, start_time, end_time, place, interns: [ids]} → one row per student teacher (inside the period, not already on that slot)
create function public.hr_intern_duty_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_day date; v_s time; v_e time; v_place text := nullif(btrim(coalesce(p ->> 'place', '')), ''); v_i uuid; v_x public.hr_interns;
        n int := 0; k int := 0; v_today date := private.hr_bkk_today();
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  begin v_day := (p ->> 'day')::date; v_s := (p ->> 'start_time')::time; v_e := (p ->> 'end_time')::time;
  exception when others then raise exception 'วันที่หรือเวลาไม่ถูกต้อง'; end;
  if v_day is null or v_s is null or v_e is null then raise exception 'ระบุวันที่และเวลา'; end if;
  if v_e <= v_s then raise exception 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม'; end if;
  if v_day < v_today - 30 or v_day > v_today + 180 then raise exception 'วันที่ต้องอยู่ในช่วง 30 วันที่ผ่านมา ถึง 180 วันข้างหน้า'; end if;
  if v_place is null then raise exception 'ระบุจุดเวร'; end if;
  if char_length(v_place) > 120 then raise exception 'จุดเวรยาวเกิน 120 ตัวอักษร'; end if;
  if jsonb_typeof(p -> 'interns') <> 'array' or jsonb_array_length(p -> 'interns') < 1 or jsonb_array_length(p -> 'interns') > 100 then
    raise exception 'เลือกนักศึกษาอย่างน้อย 1 คน'; end if;
  for v_i in select (x)::uuid from jsonb_array_elements_text(p -> 'interns') x loop
    select * into v_x from public.hr_interns where id = v_i;
    if not found or v_x.active is false or (v_x.start_date is not null and v_day < v_x.start_date) or (v_x.end_date is not null and v_day > v_x.end_date) then
      k := k + 1; continue; end if;
    insert into public.hr_intern_duties (intern_id, day, start_time, end_time, place, by_name)
      values (v_i, v_day, v_s, v_e, v_place, private.hr_me_name()) on conflict (intern_id, day, start_time) do nothing;
    if found then n := n + 1; else k := k + 1; end if;
  end loop;
  insert into public.hr_history (menu, by_name, action, detail) values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'จัดเวรนักศึกษา',
    to_char(v_day, 'YYYY-MM-DD') || ' ' || to_char(v_s, 'HH24:MI') || '–' || to_char(v_e, 'HH24:MI') || ' · ' || v_place || ' · ' || n || ' คน');
  return jsonb_build_object('added', n, 'skipped', k);
end $$;
revoke all on function public.hr_intern_duty_set(jsonb) from public, anon;
grant execute on function public.hr_intern_duty_set(jsonb) to authenticated;

create function public.hr_intern_duty_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_d public.hr_intern_duties;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select * into v_d from public.hr_intern_duties where id = p_id for update;
  if not found then raise exception 'ไม่พบเวร'; end if;
  if v_d.photo is not null then raise exception 'นักศึกษาแนบรูปยืนเวรแล้ว ลบไม่ได้'; end if;
  delete from public.hr_intern_duties where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref) values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ลบเวรนักศึกษา',
    to_char(v_d.day, 'YYYY-MM-DD') || ' · ' || v_d.place, v_d.intern_id::text);
end $$;
revoke all on function public.hr_intern_duty_delete(uuid) from public, anon;
grant execute on function public.hr_intern_duty_delete(uuid) to authenticated;

-- the student teacher attaches the picture: from the duty day up to 3 days later; a new picture replaces the old one
create function public.hr_intern_duty_done(p_id uuid, p_photo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_d public.hr_intern_duties; v_today date := private.hr_bkk_today();
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_d from public.hr_intern_duties where id = p_id and intern_id = v_id for update;
  if not found then raise exception 'ไม่พบเวรของคุณ'; end if;
  if v_d.day > v_today then raise exception 'ยังไม่ถึงวันเวร'; end if;
  if v_d.day < v_today - 3 then raise exception 'แนบรูปได้ภายใน 3 วันหลังวันเวร'; end if;
  if p_photo is null or p_photo !~ ('^' || v_id::text || '/duty-[0-9]{10,14}\.jpg$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = p_photo and o.owner_id = auth.uid()::text)
     or exists (select 1 from public.hr_intern_duties x where x.photo = p_photo) then
    raise exception 'แนบรูปก่อนบันทึก'; end if;
  update public.hr_intern_duties set photo = p_photo, done_at = now() where id = p_id;
end $$;
revoke all on function public.hr_intern_duty_done(uuid, text) from public, anon;
grant execute on function public.hr_intern_duty_done(uuid, text) to authenticated;

do $$
declare v_src text := pg_get_functiondef('private.hr_intern_upload_ok(text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '|fix-[0-9]{10,14}\.jpg)$''', '|fix-[0-9]{10,14}\.jpg|duty-[0-9]{10,14}\.jpg)$''');
  if v_new = v_src then raise exception 'upload patch did not apply'; end if;
  execute v_new;
end $$;

-- ---------------------------------------------------------------- end-of-training feedback (read: the intern job and the writer)
create table public.hr_intern_feedback (
  intern_id uuid primary key references public.hr_interns(id) on delete cascade,
  scores jsonb not null,
  comment text check (comment is null or char_length(comment) <= 1000),
  at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hr_intern_feedback enable row level security;
revoke all on public.hr_intern_feedback from anon, authenticated;
grant select on public.hr_intern_feedback to authenticated;
create policy "staff or intern: hr intern feedback" on public.hr_intern_feedback as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "intern job or self: hr intern feedback" on public.hr_intern_feedback for select to authenticated
  using ((select private.hr_job('intern')) or intern_id = (select private.hr_my_intern()));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_feedback for each statement execute function private.readonly_guard();

create function public.hr_intern_feedback_save(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_s jsonb := '{}'::jsonb; k text; v int;
        v_c text := nullif(btrim(coalesce(p ->> 'comment', '')), '');
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if v_i.end_date is not null and private.hr_bkk_today() < v_i.end_date - 14 then raise exception 'เปิดให้ประเมินใน 14 วันสุดท้ายของการฝึก'; end if;
  foreach k in array array['k1', 'k2', 'k3', 'k4', 'k5'] loop
    begin v := (p -> 'scores' ->> k)::int; exception when others then v := null; end;
    if v is null or v not between 1 and 5 then raise exception 'ให้คะแนนครบทุกข้อ (1–5)'; end if;
    v_s := v_s || jsonb_build_object(k, v);
  end loop;
  if char_length(v_c) > 1000 then raise exception 'ข้อเสนอแนะยาวเกิน 1000 ตัวอักษร'; end if;
  insert into public.hr_intern_feedback (intern_id, scores, comment) values (v_id, v_s, v_c)
    on conflict (intern_id) do update set scores = excluded.scores, comment = excluded.comment, updated_at = now();
end $$;
revoke all on function public.hr_intern_feedback_save(jsonb) from public, anon;
grant execute on function public.hr_intern_feedback_save(jsonb) to authenticated;

-- ---------------------------------------------------------------- Friday summary (counts only; skipped when nothing waits)
create function private.hr_intern_digest() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_today date := private.hr_bkk_today(); v_body text;
begin
  -- mentors (and the intern job, over every student teacher)
  for r in
    with live as (
      select i.id, h.user_id as mentor from public.hr_interns i left join public.hr_people h on h.id = i.mentor_id
      where i.active is not false and (i.start_date is null or i.start_date <= v_today) and (i.end_date is null or i.end_date >= v_today - 7)),
    per as (
      select l.id, l.mentor,
        (select count(*) from public.hr_intern_days d where d.intern_id = l.id and d.status is null and (d.in_at is not null or d.out_at is not null)) as chk,
        (select count(*) from public.hr_intern_leaves v where v.intern_id = l.id and v.status = 'pending')
          + (select count(*) from public.hr_intern_fixes f where f.intern_id = l.id and f.status = 'pending') as req,
        case when (select count(*) from public.hr_intern_evals e where e.intern_id = l.id and e.cancelled_at is null) < 2 then 1 else 0 end as ev
      from live l),
    who as (
      select p.mentor as uid, p.chk, p.req, p.ev from per p where p.mentor is not null
      union all
      select j.u, p.chk, p.req, p.ev from per p cross join unnest(coalesce(private.hr_job_users('intern'), '{}'::uuid[])) j(u))
    select uid, sum(chk)::int chk, sum(req)::int req, sum(ev)::int ev from who group by uid
  loop
    if r.chk + r.req + r.ev = 0 then continue; end if;
    v_body := concat_ws(' · ', case when r.chk > 0 then 'รอเช็คการลงเวลา ' || r.chk || ' วัน' end,
      case when r.req > 0 then 'คำขอลา / ลงเวลาย้อนหลังรออนุมัติ ' || r.req || ' รายการ' end,
      case when r.ev > 0 then 'ยังประเมินไม่ครบ 2 ครั้ง ' || r.ev || ' คน' end);
    begin
      perform private.push_notify(array[r.uid], 'ฝึกประสบการณ์: งานค้างสัปดาห์นี้', v_body, '#/intern?tab=list&watch=1', 'hr-intern-digest');
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  -- teachers with signature requests waiting
  for r in select h.teacher_id as uid, count(*)::int c from public.hr_intern_helps h where h.status = 'pending' group by h.teacher_id loop
    begin
      perform private.push_notify(array[r.uid], 'ฝึกประสบการณ์: รอคุณลงนามรับรองการช่วยงาน', 'มีคำขอรับรองการช่วยงานของนักศึกษา ' || r.c || ' รายการ',
        '#/intern?tab=sign', 'hr-intern-help');
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  return n;
end $$;
revoke all on function private.hr_intern_digest() from public, anon, authenticated;
select cron.schedule('hr-intern-digest', '0 8 * * 5', $c$select private.hr_intern_digest()$c$);

-- ---------------------------------------------------------------- trash keeps the new rows (delete / restore a student teacher)
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '''_fixes'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_fixes v where v.intern_id = p_id), ''[]''::jsonb)),',
    '''_fixes'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_fixes v where v.intern_id = p_id), ''[]''::jsonb),
      ''_helps'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_helps v where v.intern_id = p_id), ''[]''::jsonb),
      ''_duties'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_duties v where v.intern_id = p_id), ''[]''::jsonb),
      ''_deptweeks'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_dept_weeks v where v.intern_id = p_id), ''[]''::jsonb),
      ''_feedback'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_feedback v where v.intern_id = p_id), ''[]''::jsonb)),');
  if v_new = v_src then raise exception 'delete patch did not apply'; end if;
  execute v_new;
end $$;

do $$
declare v_src text := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'insert into public.hr_intern_fixes select',
    'insert into public.hr_intern_helps select (jsonb_populate_record(null::public.hr_intern_helps, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_helps'', ''[]''::jsonb)) e;
    insert into public.hr_intern_duties select (jsonb_populate_record(null::public.hr_intern_duties, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_duties'', ''[]''::jsonb)) e;
    insert into public.hr_intern_dept_weeks select (jsonb_populate_record(null::public.hr_intern_dept_weeks, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_deptweeks'', ''[]''::jsonb)) e;
    insert into public.hr_intern_feedback select (jsonb_populate_record(null::public.hr_intern_feedback, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_feedback'', ''[]''::jsonb)) e;
    insert into public.hr_intern_fixes select');
  if v_new = v_src then raise exception 'restore patch did not apply'; end if;
  execute v_new;
end $$;
