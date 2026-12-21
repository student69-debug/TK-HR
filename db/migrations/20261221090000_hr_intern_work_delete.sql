-- TK HR: the intern job deletes a duty that already has its picture, and any help record (user, 21 Dec 2026, screenshot of
-- ตารางเวร (the done duty had no delete button) + บันทึกการช่วยงานฝ่าย (no delete at all): "อยากให้ลบได้").
-- Own password (private.hr_check_password, 5 wrong in 15 min = locked) → private.hr_trash kind 'intern_work'
-- (row + _table, label in first_name, like the 'dev' kind) for 30 days; hr_history line. The bin list and restore show it
-- to the intern job only; restore refuses when the student teacher is gone. A duty WITHOUT a picture keeps the quick
-- hr_intern_duty_delete (no password). Files (picture, signature) stay in storage like other intern files.
create function public.hr_intern_work_delete(p_kind text, p_id uuid, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_d public.hr_intern_duties; v_h public.hr_intern_helps; v_row jsonb; v_intern uuid; v_name text; v_label text; v_chk text; v_table text;
begin
  if auth.uid() is null or not coalesce(private.hr_job('intern'), false) then
    raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if p_kind = 'duty' then
    select * into v_d from public.hr_intern_duties where id = p_id for update;
    if not found then return 'not_found'; end if;
    v_row := to_jsonb(v_d); v_intern := v_d.intern_id; v_table := 'hr_intern_duties';
  elsif p_kind = 'help' then
    select * into v_h from public.hr_intern_helps where id = p_id for update;
    if not found then return 'not_found'; end if;
    v_row := to_jsonb(v_h); v_intern := v_h.intern_id; v_table := 'hr_intern_helps';
  else
    raise exception 'ประเภทไม่ถูกต้อง' using errcode = '22023';
  end if;
  v_chk := private.hr_check_password(p_password, case when p_kind = 'duty' then 'เวรนักศึกษา' else 'บันทึกการช่วยงานฝ่าย' end);
  if v_chk <> 'ok' then return v_chk; end if;
  select trim(coalesce(i.prefix, '') || coalesce(i.first_name, '') || ' ' || coalesce(i.last_name, '')) into v_name from public.hr_interns i where i.id = v_intern;
  v_label := case when p_kind = 'duty'
    then 'เวร · ' || coalesce(v_name, '') || ' · ' || to_char(v_d.day, 'DD/MM/') || (extract(year from v_d.day)::int + 543)::text || ' · ' || coalesce(v_d.place, '')
    else 'ช่วยงานฝ่าย · ' || coalesce(v_name, '') || ' · ' || to_char(v_h.at at time zone 'Asia/Bangkok', 'DD/MM/') || (extract(year from v_h.at at time zone 'Asia/Bangkok')::int + 543)::text || ' · ' || coalesce(v_h.task, '') end;
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    values (p_id, 'intern_work', v_row || jsonb_build_object('_table', v_table, 'first_name', left(v_label, 200)), auth.uid(), private.hr_me_name());
  if p_kind = 'duty' then delete from public.hr_intern_duties where id = p_id; else delete from public.hr_intern_helps where id = p_id; end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), case when p_kind = 'duty' then 'ลบเวรนักศึกษา' else 'ลบบันทึกการช่วยงานฝ่าย' end, left(v_label, 200), p_id::text);
  return 'ok';
end $$;
revoke all on function public.hr_intern_work_delete(text, uuid, text) from public, anon;
grant execute on function public.hr_intern_work_delete(text, uuid, text) to authenticated;

-- bin list + restore: kind 'intern_work' = intern job only
do $$
declare v_src text; v_new text;
begin
  v_src := pg_get_functiondef('public.hr_trash_list()'::regprocedure);
  v_new := replace(v_src, $q$when t.kind in ('intern', 'intern_fix') then private.hr_job('intern')$q$, $q$when t.kind in ('intern', 'intern_fix', 'intern_work') then private.hr_job('intern')$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_trash_list'; end if;
  execute v_new;

  v_src := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure);
  v_new := replace(v_src, $q$v_t.kind not in ('person', 'intern', 'record', 'dev', 'intern_fix')$q$, $q$v_t.kind not in ('person', 'intern', 'record', 'dev', 'intern_fix', 'intern_work')$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_restore kinds'; end if;
  v_src := v_new;
  v_new := replace(v_src, $q$when v_t.kind in ('intern', 'intern_fix') then private.hr_job('intern')$q$, $q$when v_t.kind in ('intern', 'intern_fix', 'intern_work') then private.hr_job('intern')$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_restore rights'; end if;
  v_src := v_new;
  v_new := replace(v_src, $q$  if v_t.kind = 'intern_fix' then$q$, $q$  if v_t.kind = 'intern_work' then
    if coalesce(v_t.row_data ->> '_table', '') not in ('hr_intern_duties', 'hr_intern_helps') then raise exception 'ไม่พบรายการในถังขยะ'; end if;
    if not exists (select 1 from public.hr_interns i where i.id = (v_t.row_data ->> 'intern_id')::uuid) then
      raise exception 'นักศึกษาคนนี้ถูกลบแล้ว กู้คืนนักศึกษาก่อน' using errcode = 'P0001'; end if;
    execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)', v_t.row_data ->> '_table', v_t.row_data ->> '_table') using v_t.row_data;
    delete from private.hr_trash where id = p_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'กู้คืนรายการ', left(v_t.row_data ->> 'first_name', 200), p_id::text);
    return;
  end if;
  if v_t.kind = 'intern_fix' then$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_restore branch'; end if;
  execute v_new;
end $$;
