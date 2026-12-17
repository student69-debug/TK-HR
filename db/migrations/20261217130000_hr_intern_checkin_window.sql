-- hr_intern_checkin_window (17 Dec 2026, user: "สแกนหน้าเข้าโรงเรียนได้เวลา 05.00 - 08.00 ออกได้ช่วง 15.20-19.00 น. กรณีลืมสแกนหน้า มีปุ่มย้อนหลังให้แนบหลักฐานเป็นภาพได้";
-- late arrival = choice ก: the arrival button closes, the student teacher files a back-dated request and the mentor decides มา / สาย)
-- * hr_intern_check: arrival only 05:00–08:00, departure only 15:20–19:00 (Bangkok, minute precision: 08:00:59 still counts).
-- * hr_intern_days in_flag / out_flag may be 'fix' (= time written from an approved back-dated request).
-- * hr-intern bucket: the student teacher may upload fix-<ms>.jpg into the own folder (same 20 files a day cap).
-- * public.hr_intern_fixes + hr_intern_fix_save / hr_intern_fix_act. No bin of its own: a request is cancelled, never deleted;
--   deleting a student teacher keeps the requests in private.hr_trash (_fixes) and restore puts them back.
-- Spec: docs/specs/2026-12-17-intern-checkin-window-design.md

-- ---------------------------------------------------------------- check-in hours
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_check(text,jsonb)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'if p_kind not in (''in'', ''out'') then raise exception ''bad kind''; end if;',
    'if p_kind not in (''in'', ''out'') then raise exception ''bad kind''; end if;
  if p_kind = ''in'' and to_char(now() at time zone ''Asia/Bangkok'', ''HH24:MI'') not between ''05:00'' and ''08:00'' then
    raise exception ''ลงเวลามาได้เฉพาะ 05:00–08:00 น. · ลืมสแกนหรือมาสาย กด "ขอลงเวลาย้อนหลัง" แล้วแนบรูปหลักฐาน''; end if;
  if p_kind = ''out'' and to_char(now() at time zone ''Asia/Bangkok'', ''HH24:MI'') not between ''15:20'' and ''19:00'' then
    raise exception ''ลงเวลากลับได้เฉพาะ 15:20–19:00 น. · ลืมสแกน กด "ขอลงเวลาย้อนหลัง" แล้วแนบรูปหลักฐาน''; end if;');
  if v_new = v_src then raise exception 'check patch did not apply'; end if;
  execute v_new;
end $$;

-- ---------------------------------------------------------------- flag 'fix'
alter table public.hr_intern_days drop constraint hr_intern_days_in_flag_check;
alter table public.hr_intern_days add constraint hr_intern_days_in_flag_check check (in_flag = any (array['ok', 'check', 'nogeo', 'fix']));
alter table public.hr_intern_days drop constraint hr_intern_days_out_flag_check;
alter table public.hr_intern_days add constraint hr_intern_days_out_flag_check check (out_flag = any (array['ok', 'check', 'nogeo', 'fix']));

-- ---------------------------------------------------------------- upload rule
do $$
declare v_src text := pg_get_functiondef('private.hr_intern_upload_ok(text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '|leave-[0-9]{10,14}\.(jpg|pdf))$''', '|leave-[0-9]{10,14}\.(jpg|pdf)|fix-[0-9]{10,14}\.jpg)$''');
  if v_new = v_src then raise exception 'upload patch did not apply'; end if;
  execute v_new;
end $$;

-- ---------------------------------------------------------------- back-dated requests
create table public.hr_intern_fixes (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('in', 'out', 'both')),
  in_time time,
  out_time time,
  reason text not null check (char_length(reason) between 1 and 500),
  files text[] not null check (cardinality(files) between 1 and 3),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decision text check (decision is null or decision in ('present', 'late')),
  decide_by uuid,
  decide_name text,
  decide_at timestamptz,
  decide_note text check (decide_note is null or char_length(decide_note) <= 300),
  by_name text,
  created_at timestamptz not null default now(),
  check ((kind = 'out') = (in_time is null) and (kind = 'in') = (out_time is null)),
  check (in_time is null or out_time is null or out_time > in_time),
  check ((status = 'approved') = (decision is not null))
);
create index hr_intern_fixes_intern on public.hr_intern_fixes (intern_id, day);
create unique index hr_intern_fixes_one_pending on public.hr_intern_fixes (intern_id, day) where status = 'pending';
alter table public.hr_intern_fixes enable row level security;
revoke all on public.hr_intern_fixes from anon, authenticated;
grant select on public.hr_intern_fixes to authenticated;
create policy "staff or intern: hr intern fixes" on public.hr_intern_fixes as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr readers, mentor or self: hr intern fixes" on public.hr_intern_fixes for select to authenticated
  using ((select private.hr_intern_reader()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_fixes for each statement execute function private.readonly_guard();

-- file a request (the student teacher; p: day, kind in|out|both, in_time, out_time 'HH:MM', reason, files = uploaded paths)
create function public.hr_intern_fix_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_today date := private.hr_bkk_today(); v_d public.hr_intern_days;
        v_day date; v_kind text := p ->> 'kind'; v_in time; v_out time; v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
        v_files text[] := '{}'; f text; v_new uuid; v_mentor uuid; v_to uuid[];
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if v_i.active is false then raise exception 'สิ้นสุดการฝึกแล้ว'; end if;
  if v_kind is null or v_kind not in ('in', 'out', 'both') then raise exception 'เลือกว่าขอลงเวลามา กลับ หรือทั้งสองอย่าง'; end if;
  begin
    v_day := (p ->> 'day')::date;
    v_in := case when v_kind <> 'out' then (p ->> 'in_time')::time end;
    v_out := case when v_kind <> 'in' then (p ->> 'out_time')::time end;
  exception when others then raise exception 'วันที่หรือเวลาไม่ถูกต้อง';
  end;
  if v_day is null then raise exception 'เลือกวันที่'; end if;
  if v_day > v_today then raise exception 'ขอได้ถึงวันนี้เท่านั้น'; end if;
  if v_day < v_today - 7 then raise exception 'ขอย้อนหลังได้ไม่เกิน 7 วัน'; end if;
  if (v_i.start_date is not null and v_day < v_i.start_date) or (v_i.end_date is not null and v_day > v_i.end_date) then
    raise exception 'วันที่อยู่นอกช่วงฝึกประสบการณ์'; end if;
  if v_kind <> 'out' and (v_in is null or v_in not between '05:00' and '21:00') then raise exception 'ระบุเวลามา (05:00–21:00)'; end if;
  if v_kind <> 'in' and (v_out is null or v_out not between '05:00' and '21:00') then raise exception 'ระบุเวลากลับ (05:00–21:00)'; end if;
  if v_in is not null and v_out is not null and v_out <= v_in then raise exception 'เวลากลับต้องหลังเวลามา'; end if;
  select * into v_d from public.hr_intern_days where intern_id = v_id and day = v_day;
  if v_kind <> 'out' and found and v_d.in_at is not null then raise exception 'วันนี้ลงเวลามาแล้ว ไม่ต้องขอ'; end if;
  if v_kind <> 'in' and found and v_d.out_at is not null then raise exception 'วันนี้ลงเวลากลับแล้ว ไม่ต้องขอ'; end if;
  if v_kind = 'out' then
    if not found or v_d.in_at is null then raise exception 'วันนี้ยังไม่มีเวลามา · เลือก "ทั้งมาและกลับ"'; end if;
    if v_out <= (v_d.in_at at time zone 'Asia/Bangkok')::time then raise exception 'เวลากลับต้องหลังเวลามา'; end if;
  end if;
  if v_reason is null then raise exception 'ระบุเหตุผล'; end if;
  if char_length(v_reason) > 500 then raise exception 'เหตุผลยาวเกิน 500 ตัวอักษร'; end if;
  if jsonb_typeof(p -> 'files') = 'array' then
    select coalesce(array_agg(x), '{}') into v_files from jsonb_array_elements_text(p -> 'files') x;
  end if;
  if cardinality(v_files) < 1 then raise exception 'แนบรูปหลักฐานอย่างน้อย 1 รูป'; end if;
  if cardinality(v_files) > 3 or cardinality(v_files) <> (select count(distinct x) from unnest(v_files) x) then
    raise exception 'แนบรูปได้ไม่เกิน 3 รูป'; end if;
  foreach f in array v_files loop
    if f !~ ('^' || v_id::text || '/fix-[0-9]{10,14}\.jpg$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = f and o.owner_id = auth.uid()::text)
       or exists (select 1 from public.hr_intern_fixes x where f = any (x.files)) then
      raise exception 'รูปแนบไม่ถูกต้อง · เลือกรูปใหม่แล้วลองอีกครั้ง';
    end if;
  end loop;
  if exists (select 1 from public.hr_intern_fixes x where x.intern_id = v_id and x.day = v_day and x.status = 'pending') then
    raise exception 'วันนี้มีคำขอที่รออนุมัติอยู่แล้ว'; end if;
  if (select count(*) from public.hr_intern_fixes x where x.intern_id = v_id and x.status = 'pending') >= 10 then
    raise exception 'มีคำขอที่รออนุมัติหลายรายการแล้ว'; end if;
  insert into public.hr_intern_fixes (intern_id, day, kind, in_time, out_time, reason, files, by_name)
    values (v_id, v_day, v_kind, v_in, v_out, v_reason, v_files, trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')))
    returning id into v_new;
  select h.user_id into v_mentor from public.hr_people h where h.id = v_i.mentor_id;
  v_to := case when v_mentor is not null then array[v_mentor] else private.hr_job_users('intern') end;
  begin
    if v_to is not null and cardinality(v_to) > 0 then
      perform private.push_notify(v_to, 'ฝึกประสบการณ์: มีคำขอลงเวลาย้อนหลัง', 'นักศึกษาฝึกประสบการณ์ขอลงเวลาย้อนหลัง พร้อมรูปหลักฐาน รอการพิจารณา',
        '#/intern?id=' || v_id::text || '&go=in-fix', 'hr-intern-fix');
    end if;
  exception when others then null;
  end;
  return v_new;
end $$;
revoke all on function public.hr_intern_fix_save(jsonb) from public, anon;
grant execute on function public.hr_intern_fix_save(jsonb) to authenticated;

-- decide / cancel: present | late (approve, writes the time) | reject (reason) — mentor or the intern job · cancel — the student teacher, while pending
create function public.hr_intern_fix_act(p_id uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_x public.hr_intern_fixes; v_i public.hr_interns; v_d public.hr_intern_days; v_note text := nullif(btrim(coalesce(p_note, '')), '');
        v_in timestamptz; v_out timestamptz; v_label text;
begin
  select * into v_x from public.hr_intern_fixes where id = p_id for update;
  if not found then raise exception 'ไม่พบคำขอ'; end if;
  if p_action not in ('present', 'late', 'reject', 'cancel') then raise exception 'bad action'; end if;
  if char_length(v_note) > 300 then raise exception 'หมายเหตุยาวเกิน 300 ตัวอักษร'; end if;
  if p_action = 'cancel' then
    if v_x.intern_id is distinct from private.hr_my_intern() then raise exception 'ยกเลิกได้เฉพาะคำขอของตนเอง' using errcode = '42501'; end if;
    if v_x.status <> 'pending' then raise exception 'ยกเลิกได้เฉพาะคำขอที่ยังรออนุมัติ'; end if;
    update public.hr_intern_fixes set status = 'cancelled' where id = p_id;
    return;
  end if;
  if not (private.hr_job('intern') or v_x.intern_id in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if v_x.status <> 'pending' then raise exception 'คำขอนี้พิจารณาแล้ว'; end if;
  if p_action = 'reject' and v_note is null then raise exception 'ระบุเหตุผลที่ไม่อนุมัติ'; end if;
  select * into v_i from public.hr_interns where id = v_x.intern_id;
  if p_action in ('present', 'late') then
    v_in := case when v_x.in_time is not null then (v_x.day + v_x.in_time) at time zone 'Asia/Bangkok' end;
    v_out := case when v_x.out_time is not null then (v_x.day + v_x.out_time) at time zone 'Asia/Bangkok' end;
    select * into v_d from public.hr_intern_days where intern_id = v_x.intern_id and day = v_x.day for update;
    if v_in is null and (not found or v_d.in_at is null) then raise exception 'วันนั้นไม่มีเวลามาแล้ว · ไม่อนุมัติ แล้วให้นักศึกษาขอใหม่แบบทั้งมาและกลับ'; end if;
    if v_out is not null and coalesce(v_in, v_d.in_at) >= v_out then raise exception 'เวลากลับต้องหลังเวลามา'; end if;
    v_label := left('ขอลงเวลาย้อนหลัง: ' || v_x.reason || coalesce(' · ' || v_note, ''), 300);
    insert into public.hr_intern_days (intern_id, day, in_at, in_flag, out_at, out_flag, status, note, ok_by, ok_name, ok_at)
      values (v_x.intern_id, v_x.day, v_in, case when v_in is not null then 'fix' end, v_out, case when v_out is not null then 'fix' end,
              p_action, v_label, auth.uid(), private.hr_me_name(), now())
      on conflict (intern_id, day) do update set
        in_at = coalesce(public.hr_intern_days.in_at, excluded.in_at),
        in_flag = case when public.hr_intern_days.in_at is null then excluded.in_flag else public.hr_intern_days.in_flag end,
        out_at = coalesce(public.hr_intern_days.out_at, excluded.out_at),
        out_flag = case when public.hr_intern_days.out_at is null then excluded.out_flag else public.hr_intern_days.out_flag end,
        status = excluded.status, note = excluded.note, ok_by = excluded.ok_by, ok_name = excluded.ok_name, ok_at = excluded.ok_at;
  end if;
  update public.hr_intern_fixes set status = case when p_action = 'reject' then 'rejected' else 'approved' end,
    decision = case when p_action in ('present', 'late') then p_action end,
    decide_by = auth.uid(), decide_name = private.hr_me_name(), decide_at = now(), decide_note = v_note where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(),
      case p_action when 'present' then 'อนุมัติลงเวลาย้อนหลัง (มา)' when 'late' then 'อนุมัติลงเวลาย้อนหลัง (สาย)' else 'ไม่อนุมัติลงเวลาย้อนหลัง' end,
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')) || ' · ' || to_char(v_x.day, 'YYYY-MM-DD') || coalesce(' · ' || v_note, ''),
      v_x.intern_id::text);
  begin
    if v_i.user_id is not null then
      perform private.push_notify(array[v_i.user_id], 'ฝึกประสบการณ์: ผลคำขอลงเวลาย้อนหลัง',
        case when p_action = 'reject' then 'คำขอลงเวลาย้อนหลังไม่ได้รับอนุมัติ ดูเหตุผลในระบบ'
             when p_action = 'late' then 'คำขอลงเวลาย้อนหลังได้รับอนุมัติ (สาย)' else 'คำขอลงเวลาย้อนหลังได้รับอนุมัติแล้ว' end,
        '#/intern?v=checkin&go=in-fix', 'hr-intern-fix');
    end if;
  exception when others then null;
  end;
end $$;
revoke all on function public.hr_intern_fix_act(uuid, text, text) from public, anon;
grant execute on function public.hr_intern_fix_act(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- trash keeps the requests (delete / restore a student teacher)
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '''_slots'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_slots v where v.intern_id = p_id), ''[]''::jsonb)),',
    '''_slots'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_slots v where v.intern_id = p_id), ''[]''::jsonb),
      ''_fixes'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_fixes v where v.intern_id = p_id), ''[]''::jsonb)),');
  if v_new = v_src then raise exception 'delete patch did not apply'; end if;
  execute v_new;
end $$;

do $$
declare v_src text := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'insert into public.hr_intern_slots select',
    'insert into public.hr_intern_fixes select (jsonb_populate_record(null::public.hr_intern_fixes, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_fixes'', ''[]''::jsonb)) e;
    insert into public.hr_intern_slots select');
  if v_new = v_src then raise exception 'restore patch did not apply'; end if;
  execute v_new;
end $$;
