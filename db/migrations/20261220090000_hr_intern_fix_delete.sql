-- TK HR: delete a CANCELLED back-dated check-in request, with the account password (user, 20 Dec 2026: "อยากลบได้ อันไหนที่ยกเลิกแล้ว เห็นแล้วขัดตา กรอกรหัสด้วยนะ").
-- Who: anyone who sees that student teacher's requests (the student teacher, the mentor, the intern job / hr_admin = private.hr_intern_sees).
-- Only status 'cancelled' (pending / approved / rejected stay). The row goes to private.hr_trash kind 'intern_fix' for 30 days (name in row_data.first_name,
-- like the 'dev' kind); the bin list and restore show it to the intern job only. Wrong password = private.hr_check_password (5 in 15 min = locked).
create function public.hr_intern_fix_delete(p_id uuid, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_x public.hr_intern_fixes; v_name text; v_label text; v_chk text;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_x from public.hr_intern_fixes where id = p_id for update;
  if not found then return 'not_found'; end if;
  if not private.hr_intern_sees(v_x.intern_id) then raise exception 'ไม่มีสิทธิ์ลบคำขอนี้' using errcode = '42501'; end if;
  if v_x.status <> 'cancelled' then raise exception 'ลบได้เฉพาะคำขอที่ยกเลิกแล้ว' using errcode = 'P0001'; end if;
  v_chk := private.hr_check_password(p_password, 'คำขอลงเวลาย้อนหลัง');
  if v_chk <> 'ok' then return v_chk; end if;
  select trim(coalesce(i.prefix, '') || coalesce(i.first_name, '') || ' ' || coalesce(i.last_name, '')) into v_name from public.hr_interns i where i.id = v_x.intern_id;
  v_label := 'คำขอลงเวลาย้อนหลัง · ' || coalesce(v_name, '') || ' · ' || to_char(v_x.day, 'DD/MM/') || (extract(year from v_x.day)::int + 543)::text;
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    values (v_x.id, 'intern_fix', to_jsonb(v_x) || jsonb_build_object('first_name', left(v_label, 200)), auth.uid(), private.hr_me_name());
  delete from public.hr_intern_fixes where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ลบคำขอลงเวลาย้อนหลังที่ยกเลิกแล้ว', left(v_label, 200), p_id::text);
  return 'ok';
end $$;
revoke all on function public.hr_intern_fix_delete(uuid, text) from public, anon;
grant execute on function public.hr_intern_fix_delete(uuid, text) to authenticated;

-- bin list + restore: kind 'intern_fix' = intern job only; restore puts the cancelled request back (if the student teacher still exists)
do $$
declare v_src text; v_new text;
begin
  v_src := pg_get_functiondef('public.hr_trash_list()'::regprocedure);
  v_new := replace(v_src, $q$when t.kind = 'intern' then private.hr_job('intern')$q$, $q$when t.kind in ('intern', 'intern_fix') then private.hr_job('intern')$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_trash_list'; end if;
  execute v_new;

  v_src := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure);
  v_new := replace(v_src, $q$v_t.kind not in ('person', 'intern', 'record', 'dev')$q$, $q$v_t.kind not in ('person', 'intern', 'record', 'dev', 'intern_fix')$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_restore kinds'; end if;
  v_src := v_new;
  v_new := replace(v_src, $q$when v_t.kind = 'intern' then private.hr_job('intern')$q$, $q$when v_t.kind in ('intern', 'intern_fix') then private.hr_job('intern')$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_restore rights'; end if;
  v_src := v_new;
  v_new := replace(v_src, $q$  if v_t.kind = 'dev' then$q$, $q$  if v_t.kind = 'intern_fix' then
    if not exists (select 1 from public.hr_interns i where i.id = (v_t.row_data ->> 'intern_id')::uuid) then
      raise exception 'นักศึกษาคนนี้ถูกลบแล้ว กู้คืนนักศึกษาก่อน' using errcode = 'P0001'; end if;
    insert into public.hr_intern_fixes select (jsonb_populate_record(null::public.hr_intern_fixes, v_t.row_data)).*;
    delete from private.hr_trash where id = p_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'กู้คืนคำขอลงเวลาย้อนหลัง', left(v_t.row_data ->> 'first_name', 200), p_id::text);
    return;
  end if;
  if v_t.kind = 'dev' then$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_restore branch'; end if;
  execute v_new;
end $$;
