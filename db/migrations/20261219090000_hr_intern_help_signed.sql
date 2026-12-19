-- hr_intern_help_signed (user, 19 Dec 2026): "ช่วยงานฝ่ายให้คุณครูเซ็นตรงนั้นได้เลย ไม่ต้องไปแจ้งเตือนครู · บันทึกเวลาจริงที่น้องกดบันทึกอัตโนมัติ"
-- The teacher who gave the work signs on the student teacher's phone inside the same form. Saving needs that signature
-- (uploaded first by the student teacher into their own folder as <intern>/helpsign-<ms>.jpg) and the record is final at once
-- (status approved, decide_at = at = the server time of the save). No push to the teacher any more.
-- Old pending records keep the old flow (the named teacher signs in TK HR → hr_intern_help_act, unchanged).
-- Limit (told to the user): the database cannot tell who drew the signature; it records the teacher picked from the list.

-- 1. the student teacher may upload helpsign-* into their own folder (same 20-a-day cap as every other own upload)
do $$
declare v_src text := pg_get_functiondef('private.hr_intern_upload_ok(text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '|duty-[0-9]{10,14}\.jpg)$''', '|duty-[0-9]{10,14}\.jpg|helpsign-[0-9]{10,14}\.jpg)$''');
  if v_new = v_src then raise exception 'upload patch did not apply'; end if;
  execute v_new;
end $$;

-- 2. save = signed and final
create or replace function public.hr_intern_help_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_t public.profiles; v_dept text := p ->> 'dept';
        v_task text := nullif(btrim(coalesce(p ->> 'task', '')), ''); v_sign text := p ->> 'sign';
        v_per int; v_teacher uuid; v_new uuid; v_today date := private.hr_bkk_today();
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if v_i.active is false then raise exception 'สิ้นสุดการฝึกแล้ว'; end if;
  if (v_i.start_date is not null and v_today < v_i.start_date) or (v_i.end_date is not null and v_today > v_i.end_date) then
    raise exception 'วันนี้อยู่นอกช่วงฝึกประสบการณ์'; end if;
  if v_dept is null or not (v_dept = any (private.hr_depts())) then raise exception 'เลือกฝ่ายที่ไปช่วยงาน'; end if;
  begin v_teacher := (p ->> 'teacher_id')::uuid; v_per := (p ->> 'periods')::int; exception when others then raise exception 'ข้อมูลไม่ถูกต้อง'; end;
  select * into v_t from public.profiles where id = v_teacher;
  if not found or v_t.role in ('pending', 'parent', 'security', 'intern') then raise exception 'เลือกครูผู้มอบหมายงานจากรายชื่อ'; end if;
  if v_t.id = v_i.user_id then raise exception 'เลือกครูผู้มอบหมายงานจากรายชื่อ'; end if;
  if v_per is null or v_per not between 1 and 20 then raise exception 'จำนวนคาบ 1–20'; end if;
  if v_task is null then raise exception 'ระบุงานที่ไปช่วย'; end if;
  if char_length(v_task) > 300 then raise exception 'รายละเอียดงานยาวเกิน 300 ตัวอักษร'; end if;
  if v_sign is null or v_sign !~ ('^' || v_id::text || '/helpsign-[0-9]{10,14}\.jpg$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = v_sign and o.owner_id = auth.uid()::text)
     or exists (select 1 from public.hr_intern_helps x where x.sign = v_sign) then
    raise exception 'ให้ครูผู้มอบหมายงานลงลายมือชื่อก่อนบันทึก'; end if;
  if (select count(*) from public.hr_intern_helps h where h.intern_id = v_id and h.at > now() - interval '1 day') >= 20 then
    raise exception 'บันทึกได้ไม่เกิน 20 รายการต่อวัน'; end if;
  insert into public.hr_intern_helps (intern_id, intern_name, dept, teacher_id, teacher_name, task, periods, status, sign, decide_at)
    values (v_id, trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')), v_dept, v_t.id, v_t.name, v_task, v_per,
            'approved', v_sign, now())
    returning id into v_new;
  return v_new;
end $$;
revoke all on function public.hr_intern_help_save(jsonb) from public, anon;
grant execute on function public.hr_intern_help_save(jsonb) to authenticated;
