-- check hr_intern_leave (16 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too)
-- Run AFTER the migration 20261216200000_hr_intern_leave.sql (or in the same batch, after it).
-- Real accounts only inside the block: the hr_admin, a mentor teacher, another teacher, two teachers borrowed as student teachers.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_adm uuid; v_adm_people uuid; v_mentor uuid; v_people uuid; v_other uuid;
  v_stu uuid; v_semail text; v_stu2 uuid; v_s2email text;
  v_a uuid; v_b uuid; v_c uuid; v_today date := private.hr_bkk_today(); n int; v_d public.hr_intern_days; v_l public.hr_intern_leaves;
  w date[] := '{}'; d date; v_leave uuid; v_leave2 uuid; v_leave3 uuid; exp_h int; got_h int; v_holi date;
  v_job uuid; v_jobp uuid; v_trash uuid; f1 text; f2 text; f3 text; f4 text; fx text; fy text; fz text;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' limit 1;
  select id into v_other from public.profiles where role = 'teacher' and id <> v_mentor
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = profiles.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles where role = 'teacher' and id not in (v_mentor, v_other)
    and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  select id, email into v_stu2, v_s2email from public.profiles where role = 'teacher' and id not in (v_mentor, v_other, v_stu)
    and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  update public.profiles set role = 'pending' where id in (v_stu, v_stu2);
  select id into v_adm_people from public.hr_people where user_id = v_adm limit 1;
  if v_adm_people is null then
    insert into public.hr_people (user_id, first_name, last_name) values (v_adm, 'ทดสอบ', 'แอดมิน') returning id into v_adm_people;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ลา', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));
  v_b := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ครูพี่เลี้ยงคือแอดมิน', 'email', 'b-leave-check@example.invalid',
    'mentor_id', v_adm_people, 'start_date', v_today - 100, 'end_date', v_today + 60));
  v_c := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ช่วงสั้น', 'email', v_s2email, 'mentor_id', v_people,
    'start_date', v_today - 3, 'end_date', v_today + 10));
  reset role;

  -- fixtures (as the table owner): weekdays of the leave range, a holiday, decided days, files
  for d in select g::date from generate_series((v_today - 7)::timestamp, (v_today + 3)::timestamp, interval '1 day') g loop
    if extract(isodow from d) < 6 then w := w || d; end if;
  end loop;
  insert into public.hr_holidays (day, name, by_name) values (w[2], 'วันหยุดทดสอบ', 'check'), (v_today - 30, 'หยุดเก่า', 'check'), (v_today + 5, 'หยุดทดสอบ 2', 'check');
  insert into public.hr_intern_days (intern_id, day, in_at, status, ok_at, ok_name) values (v_a, w[1], now(), 'present', now(), 'check');
  insert into public.hr_intern_days (intern_id, day, status, ok_at, ok_name) values (v_a, w[3], 'absent', now(), 'check');
  insert into public.hr_intern_days (intern_id, day, in_at) values (v_a, w[4], now());
  insert into public.hr_intern_days (intern_id, day, in_at) values (v_a, v_today - 20, now());
  f1 := v_a || '/leave-1765790000011.pdf'; f2 := v_a || '/leave-1765790000012.pdf'; f3 := v_a || '/leave-1765790000013.jpg';
  f4 := v_a || '/leave-1765790000014.jpg'; fx := v_a || '/leave-1765790000021.pdf'; fy := v_c || '/leave-1765790000022.pdf';
  fz := v_a || '/leave-1765790000023.pdf';
  insert into storage.objects (bucket_id, name, owner_id) values
    ('hr-intern', f1, v_stu::text), ('hr-intern', f2, v_stu::text), ('hr-intern', f3, v_stu::text), ('hr-intern', f4, v_stu::text),
    ('hr-intern', fx, v_other::text), ('hr-intern', fy, v_stu::text), ('hr-intern', fz, v_stu::text);

  -- 1 mentor: yesterday refused, today ok
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_mark(v_a, v_today - 1, '{"status":"absent"}'); bad := bad + 1; r := r || E'\nFAIL 1 mentor marked yesterday';
  exception when others then
    if sqlerrm like '%เฉพาะวันนี้%' then ok := ok + 1; r := r || E'\nPASS 1 mentor marking yesterday is refused (today only)';
    else bad := bad + 1; r := r || E'\nFAIL 1 refused for another reason: ' || sqlerrm; end if;
  end;
  begin
    perform public.hr_intern_mark(v_a, v_today, '{"status":"absent"}');
    select count(*) into n from public.hr_intern_days where intern_id = v_a and day = v_today and status = 'absent';
    perform public.hr_intern_mark(v_a, v_today, '{"status":""}');
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 2 mentor marks today (and takes it back)'; else bad := bad + 1; r := r || E'\nFAIL 2 today not stored'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 2 mentor today: ' || sqlerrm; end;
  -- 3 mentor voids yesterday-or-older refused
  select id into v_leave from public.hr_intern_days where intern_id = v_a and day = v_today - 20;
  begin perform public.hr_intern_void(v_leave, 'in', 'ทดสอบ'); bad := bad + 1; r := r || E'\nFAIL 3 mentor voided an older day';
  exception when others then
    if sqlerrm like '%เฉพาะวันนี้%' then ok := ok + 1; r := r || E'\nPASS 3 mentor cancelling an older day is refused';
    else bad := bad + 1; r := r || E'\nFAIL 3 refused for another reason: ' || sqlerrm; end if;
  end;
  reset role;

  -- 4 the intern job: any day up to today, 70 days back inside the period; a future day still refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.hr_intern_mark(v_a, v_today - 70, '{"status":"absent"}');
    select count(*) into n from public.hr_intern_days where intern_id = v_a and day = v_today - 70 and status = 'absent';
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 4 the intern job marks a day 70 days back'; else bad := bad + 1; r := r || E'\nFAIL 4 not stored'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 4 job 70 days back: ' || sqlerrm; end;
  begin perform public.hr_intern_mark(v_a, v_today + 1, '{"status":"leave"}'); bad := bad + 1; r := r || E'\nFAIL 5 job marked a future day';
  exception when others then ok := ok + 1; r := r || E'\nPASS 5 even the job cannot mark a future day'; end;
  -- 6 void by the job on an older day works
  begin perform public.hr_intern_void(v_leave, 'in', 'ทดสอบ'); ok := ok + 1; r := r || E'\nPASS 6 the intern job cancels an older check-in';
  exception when others then bad := bad + 1; r := r || E'\nFAIL 6 job void: ' || sqlerrm; end;
  -- 7 a mentor who is also in the intern job keeps any-day rights (the admin mentors intern B)
  begin
    perform public.hr_intern_mark(v_b, v_today - 1, '{"status":"absent"}');
    select count(*) into n from public.hr_intern_days where intern_id = v_b and day = v_today - 1 and status = 'absent';
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 7 a mentor who is also the job keeps any-day rights'; else bad := bad + 1; r := r || E'\nFAIL 7 not stored'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 7 mentor + job: ' || sqlerrm; end;
  reset role;

  -- 8 holidays: the student teacher C gets only holidays inside the own period
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into got_h from public.hr_intern_holidays(v_today - 60, v_today + 60);
  select count(*) into n from public.hr_intern_holidays(v_today - 60, v_today + 60) where day < v_today - 3 or day > v_today + 10;
  reset role;
  select count(*) into exp_h from public.hr_holidays where day between v_today - 3 and v_today + 10;
  if got_h = exp_h and got_h >= 1 and n = 0 then ok := ok + 1; r := r || E'\nPASS 8 a student teacher reads only the holidays of the own training period (' || got_h || ')';
  else bad := bad + 1; r := r || E'\nFAIL 8 holidays: got ' || got_h || ' expected ' || exp_h || ' outside ' || n; end if;
  -- 8b it cannot read hr_holidays directly
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_holidays;
  reset role;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 9 hr_holidays itself stays closed to the student teacher'; else bad := bad + 1; r := r || E'\nFAIL 9 hr_holidays readable'; end if;

  -- 10 leave save rules (student teacher A)
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today - 8, 'end_date', v_today, 'reason', 'ป่วย', 'files', '[]'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 10a start 8 days back accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 10a a leave starting 8 days back is refused'; end;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today, 'end_date', v_today + 31, 'reason', 'ป่วย', 'files', '[]'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 10b 31 days ahead accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 10b a leave ending 31 days ahead is refused'; end;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'other', 'start_date', v_today, 'end_date', v_today, 'reason', 'x', 'files', '[]'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 10c bad kind accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 10c unknown kind refused'; end;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today, 'end_date', v_today, 'reason', 'ป่วย',
      'files', jsonb_build_array(f1, f2, f3, f4)));
    bad := bad + 1; r := r || E'\nFAIL 10d 4 files accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 10d more than 3 files refused'; end;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today, 'end_date', v_today, 'reason', 'ป่วย',
      'files', jsonb_build_array(fx)));
    bad := bad + 1; r := r || E'\nFAIL 10e a file uploaded by someone else accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 10e a file not uploaded by the caller refused'; end;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today, 'end_date', v_today, 'reason', 'ป่วย',
      'files', jsonb_build_array(fy)));
    bad := bad + 1; r := r || E'\nFAIL 10f a file of another intern folder accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 10f a file in another intern folder refused'; end;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today, 'end_date', v_today, 'reason', ' ',
      'files', '[]'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 10g empty reason accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 10g a reason is required'; end;
  begin
    v_leave := public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today - 7, 'end_date', v_today + 3, 'reason', 'ไข้หวัดใหญ่',
      'files', jsonb_build_array(f1, f3)));
    select * into v_l from public.hr_intern_leaves where id = v_leave;
    if v_l.status = 'pending' and v_l.files = array[f1, f3] and v_l.by_name is not null then ok := ok + 1; r := r || E'\nPASS 11 a valid leave (pdf + jpg) is saved as pending';
    else bad := bad + 1; r := r || E'\nFAIL 11 stored wrong'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 11 valid leave refused: ' || sqlerrm; end;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today, 'end_date', v_today, 'reason', 'ป่วย', 'files', jsonb_build_array(f1)));
    bad := bad + 1; r := r || E'\nFAIL 12 a file used by another leave accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 12 a file already used by another leave refused'; end;
  -- 13 the own file is readable by its owner through the storage policy
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = f1;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 13 the student teacher opens the own leave file'; else bad := bad + 1; r := r || E'\nFAIL 13 own file not readable'; end if;
  -- 14 the second leave (reject test) and the third (cancel test)
  v_leave2 := public.hr_intern_leave_save(jsonb_build_object('kind', 'personal', 'start_date', v_today + 6, 'end_date', v_today + 7, 'reason', 'ธุระ', 'files', '[]'::jsonb));
  v_leave3 := public.hr_intern_leave_save(jsonb_build_object('kind', 'personal', 'start_date', v_today + 9, 'end_date', v_today + 9, 'reason', 'ธุระ 2', 'files', '[]'::jsonb));
  -- the student cannot approve
  begin perform public.hr_intern_leave_act(v_leave, 'approve', null); bad := bad + 1; r := r || E'\nFAIL 15 the student approved own leave';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 15 the student teacher cannot approve own leave'; end;
  reset role;

  -- 16 outside the period (student teacher C: period today-3 .. today+10)
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_today - 5, 'end_date', v_today - 4, 'reason', 'ป่วย', 'files', '[]'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 16 a leave outside the period accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 16 a leave outside the training period refused'; end;
  -- 17 another student teacher cannot read the row or open the file
  select count(*) into n from public.hr_intern_leaves where id = v_leave;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 17 another student teacher cannot read the leave row'; else bad := bad + 1; r := r || E'\nFAIL 17 row readable'; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = f1;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 18 another student teacher cannot open the leave file'; else bad := bad + 1; r := r || E'\nFAIL 18 file readable'; end if;
  begin perform public.hr_intern_leave_act(v_leave3, 'cancel', null); bad := bad + 1; r := r || E'\nFAIL 19 cancelled someone else''s leave';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 19 another student teacher cannot cancel the leave'; end;
  reset role;

  -- 20 another teacher cannot approve
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_leave_act(v_leave, 'approve', null); bad := bad + 1; r := r || E'\nFAIL 20 another teacher approved';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 20 another teacher cannot approve'; end;
  select count(*) into n from public.hr_intern_leaves where id = v_leave;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 21 another teacher cannot read the leave row'; else bad := bad + 1; r := r || E'\nFAIL 21 row readable'; end if;
  reset role;

  -- 22 the mentor: reject needs a reason; reject; approve over a range with a weekend, a holiday and decided days
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_leaves where id = v_leave;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 22 the mentor reads the leave row'; else bad := bad + 1; r := r || E'\nFAIL 22 mentor cannot read'; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = f1;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 23 the mentor opens the leave file'; else bad := bad + 1; r := r || E'\nFAIL 23 mentor cannot open the file'; end if;
  begin perform public.hr_intern_leave_act(v_leave2, 'reject', '  '); bad := bad + 1; r := r || E'\nFAIL 24 reject without a reason accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 24 reject without a reason refused'; end;
  perform public.hr_intern_leave_act(v_leave2, 'reject', 'ช่วงสอบ');
  select * into v_l from public.hr_intern_leaves where id = v_leave2;
  if v_l.status = 'rejected' and v_l.decide_note = 'ช่วงสอบ' and v_l.decide_name is not null then ok := ok + 1; r := r || E'\nPASS 25 reject with a reason';
  else bad := bad + 1; r := r || E'\nFAIL 25 reject'; end if;
  perform public.hr_intern_leave_act(v_leave, 'approve', null);
  reset role;
  select * into v_l from public.hr_intern_leaves where id = v_leave;
  if v_l.status = 'approved' and v_l.decide_at is not null and v_l.decide_name is not null then ok := ok + 1; r := r || E'\nPASS 26 approved with who / when';
  else bad := bad + 1; r := r || E'\nFAIL 26 approve'; end if;
  select count(*) into n from public.hr_intern_days where intern_id = v_a and day between v_today - 7 and v_today + 3 and extract(isodow from day) >= 6;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 27 a weekend inside the range gets no row'; else bad := bad + 1; r := r || E'\nFAIL 27 weekend rows ' || n; end if;
  select count(*) into n from public.hr_intern_days where intern_id = v_a and day = w[2];
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 28 a holiday inside the range gets no row'; else bad := bad + 1; r := r || E'\nFAIL 28 holiday row'; end if;
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = w[1];
  if v_d.status = 'present' then ok := ok + 1; r := r || E'\nPASS 29 a day already decided มา stays มา'; else bad := bad + 1; r := r || E'\nFAIL 29 present overwritten: ' || coalesce(v_d.status, 'null'); end if;
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = w[3];
  if v_d.status = 'leave' and v_d.note like 'ลาป่วย: %' then ok := ok + 1; r := r || E'\nPASS 30 a day marked absent becomes ลา with the note ลาป่วย: <reason>';
  else bad := bad + 1; r := r || E'\nFAIL 30 absent not turned to leave'; end if;
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = w[4];
  if v_d.status = 'leave' and v_d.in_at is not null then ok := ok + 1; r := r || E'\nPASS 31 an undecided checked-in day becomes ลา';
  else bad := bad + 1; r := r || E'\nFAIL 31 undecided day'; end if;
  select count(*) into n from public.hr_intern_days where intern_id = v_a and day between v_today - 7 and v_today + 3 and status = 'leave' and in_at is null;
  -- weekdays: w minus holiday (w[2]) minus present (w[1]) minus the checked-in one (w[4]) = created rows
  if n = coalesce(array_length(w, 1), 0) - 3 then ok := ok + 1; r := r || E'\nPASS 32 new leave rows = workdays only, no check-in on them (' || n || ')';
  else bad := bad + 1; r := r || E'\nFAIL 32 leave rows ' || n || ' expected ' || (coalesce(array_length(w, 1), 0) - 3); end if;

  -- 33 the student cannot cancel an approved leave; can cancel a pending one; an approved one is not decided twice
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_leave_act(v_leave, 'cancel', null); bad := bad + 1; r := r || E'\nFAIL 33 approved leave cancelled by the student';
  exception when others then ok := ok + 1; r := r || E'\nPASS 33 the student cannot cancel an approved leave'; end;
  perform public.hr_intern_leave_act(v_leave3, 'cancel', null);
  select count(*) into n from public.hr_intern_leaves where id = v_leave3 and status = 'cancelled';
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 34 the student cancels a pending leave (the row stays)'; else bad := bad + 1; r := r || E'\nFAIL 34 cancel'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_leave_act(v_leave, 'reject', 'ซ้ำ'); bad := bad + 1; r := r || E'\nFAIL 35 an approved leave decided again';
  exception when others then ok := ok + 1; r := r || E'\nPASS 35 an approved leave cannot be decided twice'; end;
  reset role;

  -- 36 no way to delete a leave and no direct write
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin delete from public.hr_intern_leaves where id = v_leave; bad := bad + 1; r := r || E'\nFAIL 36 direct delete worked';
  exception when others then ok := ok + 1; r := r || E'\nPASS 36 no direct delete (no write grant)'; end;
  reset role;

  -- 37 a push reached the mentor, without a name
  if to_regclass('public.hr_notices') is not null then
    select count(*) into n from public.hr_notices where user_id = v_mentor and tag = 'hr-intern-leave' and body not like '%ทดสอบ%';
    if n >= 1 then ok := ok + 1; r := r || E'\nPASS 37 the mentor was notified (hr-intern-leave), text without a name'; else bad := bad + 1; r := r || E'\nFAIL 37 no notice'; end if;
  end if;

  -- 41 a teacher holding the intern job (not a mentor, not the admin) reads and approves a leave
  select h.user_id, h.id into v_job, v_jobp from public.hr_people h join public.profiles p on p.id = h.user_id
    where p.role = 'teacher' and h.user_id not in (v_adm, v_mentor, v_stu, v_stu2)
      and not exists (select 1 from public.hr_roles x where x.user_id = h.user_id) limit 1;
  insert into public.hr_records (kind, person_id, title, status, data, by_name) values ('team', v_jobp, 'เจ้าหน้าที่', 'open', '{"job":"intern","role":"staff"}', 'test');
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_leave2 := public.hr_intern_leave_save(jsonb_build_object('kind', 'personal', 'start_date', v_today + 12, 'end_date', v_today + 13, 'reason', 'ธุระงาน', 'files', '[]'::jsonb));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_job, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_leaves where id = v_leave2;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 41 the intern-job holder reads the leave row'; else bad := bad + 1; r := r || E'\nFAIL 41 job holder cannot read'; end if;
  begin
    perform public.hr_intern_leave_act(v_leave2, 'approve', null);
    select count(*) into n from public.hr_intern_leaves where id = v_leave2 and status = 'approved';
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 42 the intern-job holder approves a leave'; else bad := bad + 1; r := r || E'\nFAIL 42 not approved'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 42 job holder approve: ' || sqlerrm; end;
  reset role;

  -- 43 delete an intern with leaves (hr_admin, real password path), restore it: the leaves are back with their status
  update auth.users set encrypted_password = extensions.crypt('Chk-pass-1', extensions.gen_salt('bf')) where id = v_adm;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.hr_intern_delete(v_a, 'Chk-pass-1') = 'ok' then
    reset role;
    select count(*) into n from public.hr_intern_leaves where intern_id = v_a;
    select id into v_trash from private.hr_trash where id = v_a;
    if n = 0 and v_trash is not null and jsonb_array_length((select row_data -> '_leaves' from private.hr_trash where id = v_a)) = 4 then
      ok := ok + 1; r := r || E'\nPASS 43a deleting an intern keeps its 4 leaves in the trash row';
    else bad := bad + 1; r := r || E'\nFAIL 43a trash has no leaves (' || n || ')'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.hr_restore(v_a);
    reset role;
    select count(*) into n from public.hr_intern_leaves where intern_id = v_a;
    if n = 4 and exists (select 1 from public.hr_intern_leaves where id = v_leave and status = 'approved' and files = array[f1, f3])
       and exists (select 1 from public.hr_intern_leaves where id = v_leave2 and status = 'approved') then
      ok := ok + 1; r := r || E'\nPASS 43b restore brings the leaves back with their status and files';
    else bad := bad + 1; r := r || E'\nFAIL 43b leaves after restore: ' || n; end if;
  else reset role; bad := bad + 1; r := r || E'\nFAIL 43 delete refused'; end if;

  -- catalog
  select count(*) into n from pg_proc p where p.oid in ('public.hr_intern_holidays(date,date)'::regprocedure,
      'public.hr_intern_leave_save(jsonb)'::regprocedure, 'public.hr_intern_leave_act(uuid,text,text)'::regprocedure,
      'public.hr_intern_mark(uuid,date,jsonb)'::regprocedure, 'public.hr_intern_void(uuid,text,text)'::regprocedure)
    and p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute');
  if n = 5 then ok := ok + 1; r := r || E'\nPASS 38 five functions: definer, search_path empty, no anon'; else bad := bad + 1; r := r || E'\nFAIL 38 catalog ' || n; end if;
  select count(*) into n from pg_class c where c.oid = 'public.hr_intern_leaves'::regclass and c.relrowsecurity
    and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'insert')
    and not has_table_privilege('authenticated', c.oid, 'update') and not has_table_privilege('authenticated', c.oid, 'delete');
  if n = 1 and exists (select 1 from pg_trigger where tgrelid = 'public.hr_intern_leaves'::regclass and tgname = 'zz_readonly_guard')
     and exists (select 1 from pg_policy where polrelid = 'public.hr_intern_leaves'::regclass and not polpermissive) then
    ok := ok + 1; r := r || E'\nPASS 39 hr_intern_leaves: RLS on, select only, restrictive policy, readonly guard';
  else bad := bad + 1; r := r || E'\nFAIL 39 table rights'; end if;
  if exists (select 1 from storage.buckets where id = 'hr-intern' and not public and file_size_limit = 5242880
      and allowed_mime_types @> array['image/jpeg', 'application/pdf'] and cardinality(allowed_mime_types) = 2) then
    ok := ok + 1; r := r || E'\nPASS 40 bucket hr-intern: private, 5 MB, jpeg + pdf only';
  else bad := bad + 1; r := r || E'\nFAIL 40 bucket'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
