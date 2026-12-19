-- hr_intern_fix_in_out (19 Dec 2026): back-dated requests = arrival OR departure (2 requests when both were forgotten); a departure request needs an arrival
-- (scanned / approved, or a waiting arrival request); approving a departure writes only its time; hr_intern_reader() = the intern job only (hr_admin has every job).
drop index if exists public.hr_intern_fixes_one_pending;
create unique index hr_intern_fixes_one_pending on public.hr_intern_fixes (intern_id, day, kind) where status = 'pending';

create or replace function private.hr_intern_reader() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_job('intern'), false)
$$;

create or replace function public.hr_intern_fix_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_today date := private.hr_bkk_today(); v_d public.hr_intern_days;
        v_day date; v_kind text := p ->> 'kind'; v_in time; v_out time; v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
        v_files text[] := '{}'; f text; v_new uuid; v_mentor uuid; v_to uuid[]; v_found boolean; v_ref time; v_pin time; v_pout time;
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if v_i.active is false then raise exception 'สิ้นสุดการฝึกแล้ว'; end if;
  if v_kind is null or v_kind not in ('in', 'out') then raise exception 'เลือกว่าขอลงเวลามา หรือลงเวลากลับ (ลืมทั้งสองอย่าง ส่งคำขอ 2 ครั้ง)'; end if;
  begin
    v_day := (p ->> 'day')::date;
    v_in := case when v_kind = 'in' then (p ->> 'in_time')::time end;
    v_out := case when v_kind = 'out' then (p ->> 'out_time')::time end;
  exception when others then raise exception 'วันที่หรือเวลาไม่ถูกต้อง';
  end;
  if v_day is null then raise exception 'เลือกวันที่'; end if;
  if v_day > v_today then raise exception 'ขอได้ถึงวันนี้เท่านั้น'; end if;
  if v_day < v_today - 7 then raise exception 'ขอย้อนหลังได้ไม่เกิน 7 วัน'; end if;
  if (v_i.start_date is not null and v_day < v_i.start_date) or (v_i.end_date is not null and v_day > v_i.end_date) then
    raise exception 'วันที่อยู่นอกช่วงฝึกประสบการณ์'; end if;
  if v_kind = 'in' and (v_in is null or v_in not between '05:00' and '21:00') then raise exception 'ระบุเวลามา (05:00–21:00)'; end if;
  if v_kind = 'out' and (v_out is null or v_out not between '05:00' and '21:00') then raise exception 'ระบุเวลากลับ (05:00–21:00)'; end if;
  if exists (select 1 from public.hr_intern_fixes x where x.intern_id = v_id and x.day = v_day and x.status = 'pending' and x.kind in (v_kind, 'both')) then
    raise exception 'วันนี้มีคำขอ%ที่รออนุมัติอยู่แล้ว', case v_kind when 'in' then 'ลงเวลามา' else 'ลงเวลากลับ' end; end if;
  select * into v_d from public.hr_intern_days where intern_id = v_id and day = v_day;
  v_found := found;
  select x.in_time into v_pin from public.hr_intern_fixes x where x.intern_id = v_id and x.day = v_day and x.status = 'pending' and x.kind = 'in' limit 1;
  select x.out_time into v_pout from public.hr_intern_fixes x where x.intern_id = v_id and x.day = v_day and x.status = 'pending' and x.kind = 'out' limit 1;
  if v_kind = 'in' then
    if v_found and v_d.in_at is not null then raise exception 'วันนี้ลงเวลามาแล้ว ไม่ต้องขอ'; end if;
    v_ref := coalesce(case when v_found and v_d.out_at is not null then (v_d.out_at at time zone 'Asia/Bangkok')::time end, v_pout);
    if v_ref is not null and v_in >= v_ref then raise exception 'เวลามาต้องก่อนเวลากลับ'; end if;
  else
    if v_found and v_d.out_at is not null then raise exception 'วันนี้ลงเวลากลับแล้ว ไม่ต้องขอ'; end if;
    v_ref := coalesce(case when v_found and v_d.in_at is not null then (v_d.in_at at time zone 'Asia/Bangkok')::time end, v_pin);
    if v_ref is null then raise exception 'วันนี้ยังไม่มีเวลามา · ส่งคำขอ "ลงเวลามา" ของวันนั้นก่อน แล้วค่อยส่งคำขอ "ลงเวลากลับ"'; end if;
    if v_out <= v_ref then raise exception 'เวลากลับต้องหลังเวลามา'; end if;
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
        '#/intern?tab=req', 'hr-intern-fix');
    end if;
  exception when others then null;
  end;
  return v_new;
end $$;
revoke all on function public.hr_intern_fix_save(jsonb) from public, anon;
grant execute on function public.hr_intern_fix_save(jsonb) to authenticated;

create or replace function public.hr_intern_fix_act(p_id uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_x public.hr_intern_fixes; v_i public.hr_interns; v_d public.hr_intern_days; v_note text := nullif(btrim(coalesce(p_note, '')), '');
        v_in timestamptz; v_out timestamptz; v_label text; v_found boolean;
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
  if v_x.kind = 'out' and p_action = 'late' then p_action := 'present'; end if;
  select * into v_i from public.hr_interns where id = v_x.intern_id;
  v_label := left('ขอลงเวลาย้อนหลัง: ' || v_x.reason || coalesce(' · ' || v_note, ''), 300);
  if p_action in ('present', 'late') then
    v_in := case when v_x.in_time is not null then (v_x.day + v_x.in_time) at time zone 'Asia/Bangkok' end;
    v_out := case when v_x.out_time is not null then (v_x.day + v_x.out_time) at time zone 'Asia/Bangkok' end;
    select * into v_d from public.hr_intern_days where intern_id = v_x.intern_id and day = v_x.day for update;
    v_found := found;
    if v_x.kind = 'out' then
      if v_found and v_d.out_at is not null then raise exception 'วันนั้นมีเวลากลับแล้ว'; end if;
      if v_found and v_d.in_at is not null and v_d.in_at >= v_out then raise exception 'เวลากลับต้องหลังเวลามา'; end if;
      if v_found then
        update public.hr_intern_days set out_at = v_out, out_flag = 'fix', note = coalesce(note, v_label) where id = v_d.id;
      else
        insert into public.hr_intern_days (intern_id, day, out_at, out_flag, note) values (v_x.intern_id, v_x.day, v_out, 'fix', v_label);
      end if;
    else
      if v_in is null and (not v_found or v_d.in_at is null) then raise exception 'วันนั้นไม่มีเวลามา · ไม่อนุมัติ แล้วให้นักศึกษาขอลงเวลามาใหม่'; end if;
      if coalesce(v_out, case when v_found then v_d.out_at end) is not null and coalesce(v_in, v_d.in_at) >= coalesce(v_out, v_d.out_at) then
        raise exception 'เวลากลับต้องหลังเวลามา'; end if;
      insert into public.hr_intern_days (intern_id, day, in_at, in_flag, out_at, out_flag, status, note, ok_by, ok_name, ok_at)
        values (v_x.intern_id, v_x.day, coalesce(v_in, v_d.in_at), case when v_in is not null then 'fix' else v_d.in_flag end,
                coalesce(v_out, v_d.out_at), case when v_out is not null then 'fix' else v_d.out_flag end,
                p_action, v_label, auth.uid(), private.hr_me_name(), now())
        on conflict (intern_id, day) do update set
          in_at = coalesce(public.hr_intern_days.in_at, excluded.in_at),
          in_flag = case when public.hr_intern_days.in_at is null then excluded.in_flag else public.hr_intern_days.in_flag end,
          out_at = coalesce(public.hr_intern_days.out_at, excluded.out_at),
          out_flag = case when public.hr_intern_days.out_at is null then excluded.out_flag else public.hr_intern_days.out_flag end,
          status = excluded.status, note = excluded.note, ok_by = excluded.ok_by, ok_name = excluded.ok_name, ok_at = excluded.ok_at;
    end if;
  end if;
  update public.hr_intern_fixes set status = case when p_action = 'reject' then 'rejected' else 'approved' end,
    decision = case when p_action in ('present', 'late') then p_action end,
    decide_by = auth.uid(), decide_name = private.hr_me_name(), decide_at = now(), decide_note = v_note where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(),
      case when p_action = 'reject' then 'ไม่อนุมัติลงเวลาย้อนหลัง' when v_x.kind = 'out' then 'อนุมัติลงเวลากลับย้อนหลัง'
           when p_action = 'late' then 'อนุมัติลงเวลาย้อนหลัง (สาย)' else 'อนุมัติลงเวลาย้อนหลัง (มา)' end,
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
