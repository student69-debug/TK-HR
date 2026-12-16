-- hr_intern_status (16 Dec 2026, user: "เพิ่มสถานะ มาสาย ขาด ลา · และยกเลิกเฉพาะ มาหรือกลับได้")
-- * hr_intern_days.status: the mentor / intern job's decision for the day = present | late | absent | leave (+ note).
--   status set ⇔ ok_at set (the old "confirmed" = present). absent / leave can be recorded for a day without a check-in.
-- * hr_intern_mark(intern, day, {status, note}) replaces hr_intern_day_ok (dropped): status null = take the decision back.
-- * hr_intern_void(day id, in|out, note): cancel only the arrival or only the departure; the picture, time and place move to
--   `voided` (kept for the record, and a voided picture can never be used again); the day's decision is cleared; the
--   student teacher can check in / out again that day.
-- * hr_intern_check: an arrival may fill a row whose arrival was cancelled (or that was marked absent / leave) — the decision is cleared.

update public.hr_intern_days set ok_at = null, ok_by = null, ok_name = null where ok_at is not null and in_at is null;

alter table public.hr_intern_days
  add column status text check (status in ('present', 'late', 'absent', 'leave')),
  add column note text check (note is null or char_length(note) <= 300),
  add column voided jsonb not null default '[]'::jsonb check (jsonb_typeof(voided) = 'array' and jsonb_array_length(voided) <= 20);
update public.hr_intern_days set status = 'present' where ok_at is not null;
alter table public.hr_intern_days
  add constraint hr_intern_days_status_ok check ((status is null) = (ok_at is null)),
  add constraint hr_intern_days_status_in check (status is null or status not in ('present', 'late') or in_at is not null),
  add constraint hr_intern_days_status_absent check (status is distinct from 'absent' or (in_at is null and out_at is null));

drop function public.hr_intern_day_ok(uuid, boolean);

-- ---------------------------------------------------------------- the day's decision
create function public.hr_intern_mark(p_intern uuid, p_day date, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i public.hr_interns; v_d public.hr_intern_days; v_today date := private.hr_bkk_today();
        v_s text := nullif(p ->> 'status', ''); v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
begin
  select * into v_i from public.hr_interns where id = p_intern;
  if not found then raise exception 'ไม่พบนักศึกษา'; end if;
  if not (private.hr_job('intern') or p_intern in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if v_s is not null and v_s not in ('present', 'late', 'absent', 'leave') then raise exception 'สถานะไม่ถูกต้อง'; end if;
  if char_length(v_note) > 300 then raise exception 'หมายเหตุยาวเกิน 300 ตัวอักษร'; end if;
  if p_day is null or p_day > v_today or p_day < v_today - 60 then raise exception 'เช็คได้ตั้งแต่วันนี้ย้อนหลังไม่เกิน 60 วัน'; end if;
  select * into v_d from public.hr_intern_days where intern_id = p_intern and day = p_day for update;
  if v_s is null then
    if not found then return; end if;
    if v_d.in_at is null and v_d.out_at is null and v_d.voided = '[]'::jsonb then
      delete from public.hr_intern_days where id = v_d.id;
    else
      update public.hr_intern_days set status = null, note = null, ok_by = null, ok_name = null, ok_at = null where id = v_d.id;
    end if;
    return;
  end if;
  if v_s in ('present', 'late') and (not found or v_d.in_at is null) then
    raise exception 'ยังไม่ได้ลงเวลามา · เลือก ขาด หรือ ลา'; end if;
  if v_s = 'absent' and found and (v_d.in_at is not null or v_d.out_at is not null) then
    raise exception 'วันนี้มีการลงเวลาแล้ว · ยกเลิกการลงเวลาก่อนบันทึกขาด'; end if;
  if not found then
    if (v_i.start_date is not null and p_day < v_i.start_date) or (v_i.end_date is not null and p_day > v_i.end_date) then
      raise exception 'วันนี้อยู่นอกช่วงฝึกประสบการณ์ของนักศึกษา'; end if;
    insert into public.hr_intern_days (intern_id, day, status, note, ok_by, ok_name, ok_at)
      values (p_intern, p_day, v_s, v_note, auth.uid(), private.hr_me_name(), now());
  else
    update public.hr_intern_days set status = v_s, note = v_note, ok_by = auth.uid(), ok_name = private.hr_me_name(), ok_at = now() where id = v_d.id;
  end if;
end $$;
revoke all on function public.hr_intern_mark(uuid, date, jsonb) from public, anon;
grant execute on function public.hr_intern_mark(uuid, date, jsonb) to authenticated;

-- ---------------------------------------------------------------- cancel only the arrival or only the departure
create function public.hr_intern_void(p_day uuid, p_kind text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_d public.hr_intern_days; v_i public.hr_interns; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_d from public.hr_intern_days where id = p_day for update;
  if not found then raise exception 'ไม่พบวันที่ลงเวลา'; end if;
  if not (private.hr_job('intern') or v_d.intern_id in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if p_kind not in ('in', 'out') then raise exception 'bad kind'; end if;
  if char_length(v_note) > 300 then raise exception 'เหตุผลยาวเกิน 300 ตัวอักษร'; end if;
  if (p_kind = 'in' and v_d.in_at is null) or (p_kind = 'out' and v_d.out_at is null) then raise exception 'ไม่มีการลงเวลานี้'; end if;
  if jsonb_array_length(v_d.voided) >= 20 then raise exception 'ยกเลิกการลงเวลาของวันนี้หลายครั้งเกินไป'; end if;
  update public.hr_intern_days set
    voided = voided || jsonb_build_array(jsonb_build_object('kind', p_kind, 'at', case when p_kind = 'in' then in_at else out_at end,
      'photo', case when p_kind = 'in' then in_photo else out_photo end, 'by', auth.uid(), 'name', private.hr_me_name(), 'note', v_note, 'when', now())),
    in_at = case when p_kind = 'in' then null else in_at end, in_photo = case when p_kind = 'in' then null else in_photo end,
    in_lat = case when p_kind = 'in' then null else in_lat end, in_lng = case when p_kind = 'in' then null else in_lng end,
    in_acc = case when p_kind = 'in' then null else in_acc end, in_dist = case when p_kind = 'in' then null else in_dist end,
    in_flag = case when p_kind = 'in' then null else in_flag end,
    out_at = case when p_kind = 'out' then null else out_at end, out_photo = case when p_kind = 'out' then null else out_photo end,
    out_lat = case when p_kind = 'out' then null else out_lat end, out_lng = case when p_kind = 'out' then null else out_lng end,
    out_acc = case when p_kind = 'out' then null else out_acc end, out_dist = case when p_kind = 'out' then null else out_dist end,
    out_flag = case when p_kind = 'out' then null else out_flag end,
    status = null, note = null, ok_by = null, ok_name = null, ok_at = null
  where id = v_d.id;
  select * into v_i from public.hr_interns where id = v_d.intern_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), case when p_kind = 'in' then 'ยกเลิกการลงเวลามา' else 'ยกเลิกการลงเวลากลับ' end,
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')) || ' · ' || to_char(v_d.day, 'YYYY-MM-DD')
        || coalesce(' · ' || v_note, ''), v_d.intern_id::text);
end $$;
revoke all on function public.hr_intern_void(uuid, text, text) from public, anon;
grant execute on function public.hr_intern_void(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- check-in: refill a cancelled arrival; voided pictures stay used
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_check(text,jsonb)'::regprocedure); v_new text;
begin
  v_new := replace(v_src,
    'or exists (select 1 from public.hr_intern_days d where d.in_photo = v_photo or d.out_photo = v_photo) then',
    'or exists (select 1 from public.hr_intern_days d where d.in_photo = v_photo or d.out_photo = v_photo
                or d.voided @> jsonb_build_array(jsonb_build_object(''photo'', v_photo))) then');
  if v_new = v_src then raise exception 'patch 1 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src,
    '      on conflict (intern_id, day) do nothing;',
    '      on conflict (intern_id, day) do update set in_at = excluded.in_at, in_photo = excluded.in_photo, in_lat = excluded.in_lat,
        in_lng = excluded.in_lng, in_acc = excluded.in_acc, in_dist = excluded.in_dist, in_flag = excluded.in_flag,
        status = null, note = null, ok_by = null, ok_name = null, ok_at = null
        where public.hr_intern_days.in_at is null;');
  if v_new = v_src then raise exception 'patch 2 did not apply'; end if;
  execute v_new;
end $$;
