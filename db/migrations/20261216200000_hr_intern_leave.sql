-- hr_intern_leave (16 Dec 2026, user: mentors check only today, shared holidays on the internship calendar, leave requests by student teachers)
-- * hr_intern_mark / hr_intern_void: a mentor (not in the intern job) can decide / cancel only TODAY; the intern job (hr_job('intern') = hr_admin or
--   the job holder, even when also a mentor) keeps any day up to today (the 60-day limit is dropped; the period check on a new row stays).
-- * hr_intern_holidays(from, to): the school holidays (public.hr_holidays, set by the leave job) for a student teacher, clamped to the own training period
--   (the student teacher cannot read hr_holidays directly: its read policy is staff-only).
-- * Bucket hr-intern: 5 MB, jpeg + pdf; the student teacher may upload leave-<ms>.(jpg|pdf) into the own folder.
-- * public.hr_intern_leaves + hr_intern_leave_save / hr_intern_leave_act: a student teacher files a leave (sick | personal) of up to 3 files;
--   the mentor (or the intern job) approves -> workdays of the range inside the training period become status 'leave' (days already decided
--   present / late / leave keep their decision; absent or undecided days are changed); or rejects with a reason. No bin: a leave is cancelled, never deleted.

-- ---------------------------------------------------------------- mentor = today only
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_mark(uuid,date,jsonb)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'v_today date := private.hr_bkk_today();', 'v_today date := private.hr_bkk_today(); v_job boolean := private.hr_job(''intern'');');
  if v_new = v_src then raise exception 'mark patch 1 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src, 'if not (private.hr_job(''intern'') or p_intern in (select private.hr_my_mentees())) then',
                          'if not (v_job or p_intern in (select private.hr_my_mentees())) then');
  if v_new = v_src then raise exception 'mark patch 2 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src, 'if p_day is null or p_day > v_today or p_day < v_today - 60 then raise exception ''เช็คได้ตั้งแต่วันนี้ย้อนหลังไม่เกิน 60 วัน''; end if;',
    'if p_day is null or p_day > v_today then raise exception ''เช็คได้ถึงวันนี้เท่านั้น''; end if;
  if not v_job and p_day <> v_today then raise exception ''ครูพี่เลี้ยงเช็คได้เฉพาะวันนี้''; end if;');
  if v_new = v_src then raise exception 'mark patch 3 did not apply'; end if;
  execute v_new;
end $$;

do $$
declare v_src text := pg_get_functiondef('public.hr_intern_void(uuid,text,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'v_i public.hr_interns; v_note text :=', 'v_i public.hr_interns; v_job boolean := private.hr_job(''intern''); v_note text :=');
  if v_new = v_src then raise exception 'void patch 1 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src, 'if not (private.hr_job(''intern'') or v_d.intern_id in (select private.hr_my_mentees())) then',
                          'if not (v_job or v_d.intern_id in (select private.hr_my_mentees())) then');
  if v_new = v_src then raise exception 'void patch 2 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src, 'if p_kind not in (''in'', ''out'') then raise exception ''bad kind''; end if;',
    'if p_kind not in (''in'', ''out'') then raise exception ''bad kind''; end if;
  if not v_job and v_d.day <> private.hr_bkk_today() then raise exception ''ครูพี่เลี้ยงยกเลิกได้เฉพาะวันนี้''; end if;');
  if v_new = v_src then raise exception 'void patch 3 did not apply'; end if;
  execute v_new;
end $$;

-- ---------------------------------------------------------------- holidays for the student teacher
create function public.hr_intern_holidays(p_from date, p_to date) returns table(day date, name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if v_id is not null then
    select * into v_i from public.hr_interns where id = v_id;
    p_from := greatest(p_from, coalesce(v_i.start_date, p_from));
    p_to := least(p_to, coalesce(v_i.end_date, p_to));
  elsif not private.is_staff() then
    raise exception 'ไม่มีสิทธิ์' using errcode = '42501';
  end if;
  return query select h.day, h.name from public.hr_holidays h where h.day between p_from and p_to order by h.day;
end $$;
revoke all on function public.hr_intern_holidays(date, date) from public, anon;
grant execute on function public.hr_intern_holidays(date, date) to authenticated;

-- ---------------------------------------------------------------- bucket + upload rule
update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'application/pdf'] where id = 'hr-intern';

do $$
declare v_src text := pg_get_functiondef('private.hr_intern_upload_ok(text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '''/(in|out|profile)-[0-9]{10,14}\.jpg$''', '''/((in|out|profile)-[0-9]{10,14}\.jpg|leave-[0-9]{10,14}\.(jpg|pdf))$''');
  if v_new = v_src then raise exception 'upload patch did not apply'; end if;
  execute v_new;
end $$;

-- ---------------------------------------------------------------- leave requests
create table public.hr_intern_leaves (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  kind text not null check (kind in ('sick', 'personal')),
  start_date date not null,
  end_date date not null,
  reason text not null check (char_length(reason) between 1 and 500),
  files text[] not null default '{}' check (cardinality(files) <= 3),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decide_by uuid,
  decide_name text,
  decide_at timestamptz,
  decide_note text check (decide_note is null or char_length(decide_note) <= 300),
  by_name text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date and end_date - start_date <= 60)
);
create index hr_intern_leaves_intern on public.hr_intern_leaves (intern_id, start_date);
alter table public.hr_intern_leaves enable row level security;
revoke all on public.hr_intern_leaves from anon, authenticated;
grant select on public.hr_intern_leaves to authenticated;
create policy "staff or intern: hr intern leaves" on public.hr_intern_leaves as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr readers, mentor or self: hr intern leaves" on public.hr_intern_leaves for select to authenticated
  using ((select private.hr_intern_reader()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_leaves for each statement execute function private.readonly_guard();

-- file / edit a leave (the student teacher; p: id (edit a pending one), kind, start_date, end_date, reason, files)
create function public.hr_intern_leave_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_today date := private.hr_bkk_today(); v_edit uuid;
        v_kind text := p ->> 'kind'; v_from date; v_to date; v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
        v_files text[] := '{}'; f text; v_new uuid; v_mentor uuid; v_to_users uuid[];
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if v_kind is null or v_kind not in ('sick', 'personal') then raise exception 'เลือกประเภทการลา'; end if;
  begin
    v_from := (p ->> 'start_date')::date; v_to := (p ->> 'end_date')::date; v_edit := nullif(p ->> 'id', '')::uuid;
  exception when others then raise exception 'วันที่ไม่ถูกต้อง';
  end;
  if v_from is null or v_to is null or v_to < v_from then raise exception 'ช่วงวันที่ลาไม่ถูกต้อง'; end if;
  if v_to - v_from > 60 then raise exception 'ลาได้ครั้งละไม่เกิน 60 วัน'; end if;
  if v_from < v_today - 7 then raise exception 'ย้อนหลังได้ไม่เกิน 7 วัน'; end if;
  if v_to > v_today + 30 then raise exception 'ล่วงหน้าได้ไม่เกิน 30 วัน'; end if;
  if (v_i.start_date is not null and v_from < v_i.start_date) or (v_i.end_date is not null and v_to > v_i.end_date) then
    raise exception 'วันที่ลาอยู่นอกช่วงฝึกประสบการณ์'; end if;
  if v_reason is null then raise exception 'ระบุเหตุผลการลา'; end if;
  if char_length(v_reason) > 500 then raise exception 'เหตุผลยาวเกิน 500 ตัวอักษร'; end if;
  if jsonb_typeof(p -> 'files') = 'array' then
    select coalesce(array_agg(x), '{}') into v_files from jsonb_array_elements_text(p -> 'files') x;
  elsif p -> 'files' is not null and jsonb_typeof(p -> 'files') <> 'null' then raise exception 'ไฟล์แนบไม่ถูกต้อง';
  end if;
  if cardinality(v_files) > 3 or cardinality(v_files) <> (select count(distinct x) from unnest(v_files) x) then
    raise exception 'แนบไฟล์ได้ไม่เกิน 3 ไฟล์'; end if;
  foreach f in array v_files loop
    if f !~ ('^' || v_id::text || '/leave-[0-9]{10,14}\.(jpg|pdf)$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = f and o.owner_id = auth.uid()::text)
       or exists (select 1 from public.hr_intern_leaves l where f = any (l.files) and l.id is distinct from v_edit) then
      raise exception 'ไฟล์แนบไม่ถูกต้อง · อัปโหลดไฟล์ใหม่แล้วลองอีกครั้ง';
    end if;
  end loop;
  if v_edit is not null then
    update public.hr_intern_leaves set kind = v_kind, start_date = v_from, end_date = v_to, reason = v_reason, files = v_files
      where id = v_edit and intern_id = v_id and status = 'pending';
    if not found then raise exception 'แก้ไขได้เฉพาะคำขอของตนเองที่ยังรออนุมัติ'; end if;
    return v_edit;
  end if;
  if (select count(*) from public.hr_intern_leaves l where l.intern_id = v_id and l.status = 'pending') >= 10 then
    raise exception 'มีคำขอลาที่รออนุมัติหลายรายการแล้ว'; end if;
  insert into public.hr_intern_leaves (intern_id, kind, start_date, end_date, reason, files, by_name)
    values (v_id, v_kind, v_from, v_to, v_reason, v_files, trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')))
    returning id into v_new;
  -- the mentor, else the intern job (text carries no name)
  select h.user_id into v_mentor from public.hr_people h where h.id = v_i.mentor_id;
  v_to_users := case when v_mentor is not null then array[v_mentor] else private.hr_job_users('intern') end;
  begin
    if v_to_users is not null and cardinality(v_to_users) > 0 then
      perform private.push_notify(v_to_users, 'ฝึกประสบการณ์: มีคำขอลาใหม่', 'นักศึกษาฝึกประสบการณ์ยื่นคำขอลา รอการพิจารณา',
        '#/intern?id=' || v_id::text || '&go=in-leave', 'hr-intern-leave');
    end if;
  exception when others then null;
  end;
  return v_new;
end $$;
revoke all on function public.hr_intern_leave_save(jsonb) from public, anon;
grant execute on function public.hr_intern_leave_save(jsonb) to authenticated;

-- decide / cancel a leave: approve | reject (mentor or the intern job) · cancel (the student teacher, only while pending)
create function public.hr_intern_leave_act(p_id uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l public.hr_intern_leaves; v_i public.hr_interns; v_note text := nullif(btrim(coalesce(p_note, '')), '');
        v_label text; v_user uuid;
begin
  select * into v_l from public.hr_intern_leaves where id = p_id for update;
  if not found then raise exception 'ไม่พบคำขอลา'; end if;
  if p_action not in ('approve', 'reject', 'cancel') then raise exception 'bad action'; end if;
  if char_length(v_note) > 300 then raise exception 'หมายเหตุยาวเกิน 300 ตัวอักษร'; end if;
  if p_action = 'cancel' then
    if v_l.intern_id is distinct from private.hr_my_intern() then
      raise exception 'ยกเลิกได้เฉพาะคำขอของตนเอง' using errcode = '42501'; end if;
    if v_l.status <> 'pending' then raise exception 'ยกเลิกได้เฉพาะคำขอที่ยังรออนุมัติ'; end if;
    update public.hr_intern_leaves set status = 'cancelled' where id = p_id;
    return;
  end if;
  if not (private.hr_job('intern') or v_l.intern_id in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if v_l.status <> 'pending' then raise exception 'คำขอนี้พิจารณาแล้ว'; end if;
  if p_action = 'reject' and v_note is null then raise exception 'ระบุเหตุผลที่ไม่อนุมัติ'; end if;
  select * into v_i from public.hr_interns where id = v_l.intern_id;
  update public.hr_intern_leaves set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
    decide_by = auth.uid(), decide_name = private.hr_me_name(), decide_at = now(), decide_note = v_note where id = p_id;
  if p_action = 'approve' then
    v_label := case when v_l.kind = 'sick' then 'ลาป่วย' else 'ลากิจ' end || ': ' || v_l.reason;
    insert into public.hr_intern_days (intern_id, day, status, note, ok_by, ok_name, ok_at)
      select v_l.intern_id, d::date, 'leave', left(v_label, 300), auth.uid(), private.hr_me_name(), now()
      from generate_series(v_l.start_date::timestamp, v_l.end_date::timestamp, interval '1 day') d
      where extract(isodow from d) < 6
        and not exists (select 1 from public.hr_holidays h where h.day = d::date)
        and (v_i.start_date is null or d::date >= v_i.start_date) and (v_i.end_date is null or d::date <= v_i.end_date)
      on conflict (intern_id, day) do update set status = 'leave', note = excluded.note, ok_by = excluded.ok_by,
        ok_name = excluded.ok_name, ok_at = excluded.ok_at
        where public.hr_intern_days.status is null or public.hr_intern_days.status = 'absent';
  end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), case when p_action = 'approve' then 'อนุมัติการลา' else 'ไม่อนุมัติการลา' end,
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')) || ' · '
        || to_char(v_l.start_date, 'YYYY-MM-DD') || ' – ' || to_char(v_l.end_date, 'YYYY-MM-DD') || coalesce(' · ' || v_note, ''), v_l.intern_id::text);
  v_user := v_i.user_id;
  begin
    if v_user is not null then
      perform private.push_notify(array[v_user], 'ฝึกประสบการณ์: ผลการพิจารณาคำขอลา',
        case when p_action = 'approve' then 'คำขอลาของคุณได้รับอนุมัติแล้ว' else 'คำขอลาของคุณไม่ได้รับอนุมัติ ดูเหตุผลในระบบ' end,
        '#/intern', 'hr-intern-leave');
    end if;
  exception when others then null;
  end;
end $$;
revoke all on function public.hr_intern_leave_act(uuid, text, text) from public, anon;
grant execute on function public.hr_intern_leave_act(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- trash keeps the leaves (delete / restore an intern)
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'where l.intern_id = p_id), ''[]''::jsonb)),',
    'where l.intern_id = p_id), ''[]''::jsonb),
      ''_leaves'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_leaves v where v.intern_id = p_id), ''[]''::jsonb)),');
  if v_new = v_src then raise exception 'delete patch did not apply'; end if;
  execute v_new;
end $$;

do $$
declare v_src text := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'from jsonb_array_elements(v_t.row_data -> ''_logs'') e;',
    'from jsonb_array_elements(v_t.row_data -> ''_logs'') e;
    insert into public.hr_intern_leaves select (jsonb_populate_record(null::public.hr_intern_leaves, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_leaves'', ''[]''::jsonb)) e;');
  if v_new = v_src then raise exception 'restore patch did not apply'; end if;
  execute v_new;
end $$;
