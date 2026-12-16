-- check hr_intern_news_help (16 Dec 2026): one do-block, rolled back by the final raise. Run AFTER 20261216230000_hr_intern_news_help.sql (same batch is fine).
-- Actors are picked by role / link only; no names or e-mails are read or printed.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; m text; n int; x1 int; x2 int; x3 int; b boolean; t text; v_job2 uuid; v_job2p uuid;
  v_adm uuid; v_mentor uuid; v_people uuid; v_teacher uuid; v_parent uuid; v_stu uuid; v_semail text; v_stu2 uuid; v_s2email text;
  v_a uuid; v_c uuid; v_today date := private.hr_bkk_today();
  n1 uuid; n2 uuid; n3 uuid; seen_t text; h1 uuid; h2 uuid; h3 uuid; h4 uuid; hc uuid; long_t text := repeat('ก', 1001);
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id
    where p.role = 'teacher' and p.id <> v_adm
      and not exists (select 1 from public.hr_records t where t.kind = 'team' and t.person_id = h.id)
      and not exists (select 1 from public.hr_roles q where q.user_id = p.id) limit 1;
  select id into v_teacher from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = pr.id)
    and not exists (select 1 from public.hr_roles q where q.user_id = pr.id)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id into v_parent from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_teacher)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_teacher, v_parent)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email into v_stu2, v_s2email from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_teacher, v_parent, v_stu)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id in (v_stu, v_stu2);
  update public.profiles set role = 'parent' where id = v_parent;

  -- the intern job (an HR admin) creates two linked student teachers with the same mentor
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ประกาศ', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));
  v_c := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'อีกคน', 'email', v_s2email, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));
  reset role;

  -- storage rows for the picture checks: one owned by someone else, one owned by the job
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', 'news/1765800000001.jpg', v_mentor::text);
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', 'news/1765800000002.jpg', v_adm::text);
  insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hr-intern', 'news/1765800000003.jpg', v_adm::text, '{"mimetype": "application/pdf"}'::jsonb);

  -- ======================================================= the intern job
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n1 := public.hr_intern_news_save(jsonb_build_object('title', 'ทดสอบ <script>alert(1)</script>', 'body', 'ข้อความ "quote" ''x''',
    'image', 'https://example.com/a.jpg', 'link', 'https://example.com/x'));
  reset role;
  if n1 is not null and exists (select 1 from public.hr_intern_news where id = n1 and by_user = v_adm and by_name is not null and by_name <> ''
        and by_name = (select coalesce(nullif(p.name, ''), p.email, '') from public.profiles p where p.id = v_adm)
        and image = 'https://example.com/a.jpg' and link = 'https://example.com/x' and hidden_at is null)
     and exists (select 1 from public.hr_history where ref = n1::text and action = 'ประกาศงานฝึกประสบการณ์' and menu = 'ฝึกประสบการณ์วิชาชีพ') then
    ok := ok + 1; r := r || E'\nPASS 1 the intern job saves an announcement (uuid, by_name from the profile, history line, https picture + link kept as text)';
  else bad := bad + 1; r := r || E'\nFAIL 1 save'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- 2: limits
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', '')); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 2a empty title refused'; else bad := bad + 1; r := r || E'\nFAIL 2a empty title -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', repeat('ก', 121))); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 2b 121-char title refused'; else bad := bad + 1; r := r || E'\nFAIL 2b -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'body', repeat('ก', 3001))); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 2c 3001-char body refused'; else bad := bad + 1; r := r || E'\nFAIL 2c -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', repeat('ก', 120), 'body', repeat('ก', 3000))); exception when others then e := sqlstate; end;
  if e is null then ok := ok + 1; r := r || E'\nPASS 2d 120-char title and 3000-char body accepted'; else bad := bad + 1; r := r || E'\nFAIL 2d limits are too tight -> ' || e; end if;

  -- 3: picture / link must be https
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'image', 'javascript:alert(1)')); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 3a javascript: picture refused'; else bad := bad + 1; r := r || E'\nFAIL 3a -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'image', 'http://x.jpg')); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 3b http:// picture refused'; else bad := bad + 1; r := r || E'\nFAIL 3b -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'link', 'http://example.com/a')); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 3c http:// link refused'; else bad := bad + 1; r := r || E'\nFAIL 3c -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'link', 'javascript:alert(1)')); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 3d javascript: link refused'; else bad := bad + 1; r := r || E'\nFAIL 3d -> ' || coalesce(e, 'accepted'); end if;
  -- 4: a news/ picture must exist in storage, be a jpeg and belong to the caller (the refusal message is matched, not only the code)
  e := null; m := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'image', 'news/1234567890.jpg')); exception when others then e := sqlstate; m := sqlerrm; end;
  if e = 'P0001' and m like 'รูปประกาศไม่ถูกต้อง · อัปโหลด%' then ok := ok + 1; r := r || E'\nPASS 4a news/ picture not in storage refused (upload message)'; else bad := bad + 1; r := r || E'\nFAIL 4a -> ' || coalesce(e, 'accepted') || ' ' || coalesce(m, ''); end if;
  e := null; m := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'image', 'news/1765800000001.jpg')); exception when others then e := sqlstate; m := sqlerrm; end;
  if e = 'P0001' and m like 'รูปประกาศไม่ถูกต้อง · อัปโหลด%' then ok := ok + 1; r := r || E'\nPASS 4b news/ picture owned by someone else refused (upload message)'; else bad := bad + 1; r := r || E'\nFAIL 4b -> ' || coalesce(e, 'accepted') || ' ' || coalesce(m, ''); end if;
  e := null; m := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'image', 'news/x.jpg')); exception when others then e := sqlstate; m := sqlerrm; end;
  if e = 'P0001' and m = 'รูปประกาศไม่ถูกต้อง' then ok := ok + 1; r := r || E'\nPASS 4c malformed news/ name refused (format message)'; else bad := bad + 1; r := r || E'\nFAIL 4c -> ' || coalesce(e, 'accepted') || ' ' || coalesce(m, ''); end if;
  e := null; m := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'image', 'news/1765800000003.jpg')); exception when others then e := sqlstate; m := sqlerrm; end;
  if e = 'P0001' and m like 'รูปประกาศไม่ถูกต้อง · อัปโหลด%' then ok := ok + 1; r := r || E'\nPASS 4e own object that is not a jpeg (pdf) refused'; else bad := bad + 1; r := r || E'\nFAIL 4e -> ' || coalesce(e, 'accepted') || ' ' || coalesce(m, ''); end if;
  n2 := public.hr_intern_news_save(jsonb_build_object('title', 'มีรูป', 'body', '', 'image', 'news/1765800000002.jpg'));
  reset role;
  if exists (select 1 from public.hr_intern_news where id = n2 and image = 'news/1765800000002.jpg' and link is null and body = '') then
    ok := ok + 1; r := r || E'\nPASS 4d own uploaded picture accepted (empty body kept as empty text, no link)';
  else bad := bad + 1; r := r || E'\nFAIL 4d own picture'; end if;

  -- 5: stale edit -> 40001, fresh edit works and is logged
  select updated_at::text into seen_t from public.hr_intern_news where id = n1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('id', n1, 'title', 'แก้', 'seen', (seen_t::timestamptz - interval '1 second')::text)); exception when others then e := sqlstate; end;
  if e = '40001' then ok := ok + 1; r := r || E'\nPASS 5a edit with a stale seen -> 40001'; else bad := bad + 1; r := r || E'\nFAIL 5a -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('id', n1, 'title', 'แก้')); exception when others then e := sqlstate; end;
  if e = '40001' then ok := ok + 1; r := r || E'\nPASS 5b edit without seen -> 40001'; else bad := bad + 1; r := r || E'\nFAIL 5b -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('id', n1, 'title', 'แก้แล้ว', 'body', 'ใหม่', 'image', 'https://example.com/a.jpg', 'seen', seen_t)); exception when others then e := sqlstate; end;
  reset role;
  if e is null and exists (select 1 from public.hr_intern_news where id = n1 and title = 'แก้แล้ว' and body = 'ใหม่' and link is null)
     and exists (select 1 from public.hr_history where ref = n1::text and action = 'แก้ไขประกาศงานฝึกประสบการณ์') then
    ok := ok + 1; r := r || E'\nPASS 5c edit with the right seen saves and writes a history line';
  else bad := bad + 1; r := r || E'\nFAIL 5c edit -> ' || coalesce(e, 'ok but row wrong'); end if;

  -- a third announcement, hidden by the job (check 9)
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n3 := public.hr_intern_news_save(jsonb_build_object('title', 'ซ่อน'));
  perform public.hr_intern_news_hide(n3);
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('id', n3, 'title', 'แก้ที่ซ่อน', 'seen', now()::text)); exception when others then e := sqlstate; end;
  reset role;
  if exists (select 1 from public.hr_intern_news where id = n3 and hidden_at is not null)
     and exists (select 1 from public.hr_history where ref = n3::text and action = 'ลบประกาศงานฝึกประสบการณ์') and e = 'P0001' then
    ok := ok + 1; r := r || E'\nPASS 9a the intern job hides an announcement (hidden_at, history line); a hidden one cannot be edited';
  else bad := bad + 1; r := r || E'\nFAIL 9a hide -> ' || coalesce(e, 'edit accepted'); end if;

  -- ======================================================= a plain teacher (not mentor, no job)
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x')); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 6a a plain teacher cannot post (42501)'; else bad := bad + 1; r := r || E'\nFAIL 6a -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_hide(n1); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 9b a plain teacher cannot hide (42501)'; else bad := bad + 1; r := r || E'\nFAIL 9b -> ' || coalesce(e, 'accepted'); end if;
  select count(*) into n from public.hr_intern_news where id in (n1, n2);
  b := exists (select 1 from public.hr_intern_news where id = n3);
  if n = 2 and b then ok := ok + 1; r := r || E'\nPASS 8a staff reads the announcements (also the hidden one, for the job list)';
  else bad := bad + 1; r := r || E'\nFAIL 8a staff rows = ' || n; end if;
  e := null; begin perform public.hr_intern_help_send('help', 'x'); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 12a a plain teacher cannot send a help message (42501)'; else bad := bad + 1; r := r || E'\nFAIL 12a -> ' || coalesce(e, 'accepted'); end if;
  reset role;

  -- ======================================================= parent account
  perform set_config('request.jwt.claims', json_build_object('sub', v_parent, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_news;
  e := null; begin perform public.hr_intern_help_send('help', 'x'); exception when others then e := sqlstate; end;
  reset role;
  if n = 0 and e = '42501' then ok := ok + 1; r := r || E'\nPASS 8b/12b a parent account reads 0 announcements and cannot send help';
  else bad := bad + 1; r := r || E'\nFAIL 8b/12b parent rows = ' || n || ' / ' || coalesce(e, 'accepted'); end if;

  -- ======================================================= student teacher 1
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x')); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 6b a student teacher cannot post (42501)'; else bad := bad + 1; r := r || E'\nFAIL 6b -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_news_hide(n1); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 9c a student teacher cannot hide (42501)'; else bad := bad + 1; r := r || E'\nFAIL 9c -> ' || coalesce(e, 'accepted'); end if;
  select count(*) into n from public.hr_intern_news where id in (n1, n2);
  b := exists (select 1 from public.hr_intern_news where id = n3);
  if n = 2 and not b then ok := ok + 1; r := r || E'\nPASS 7 a student teacher reads the visible announcements and NOT the hidden one';
  else bad := bad + 1; r := r || E'\nFAIL 7 visible = ' || n || ', hidden seen = ' || b; end if;

  -- help: send
  h1 := public.hr_intern_help_send('help', '  ขอความช่วยเหลือ  ');
  e := null; begin perform public.hr_intern_help_send('x', 'ข้อความ'); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 10b kind x refused'; else bad := bad + 1; r := r || E'\nFAIL 10b -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_help_send('help', ''); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 10c empty message refused'; else bad := bad + 1; r := r || E'\nFAIL 10c -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_help_send('help', '   '); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 10d spaces-only message refused'; else bad := bad + 1; r := r || E'\nFAIL 10d -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_help_send('suggest', long_t); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 10e 1001-char message refused'; else bad := bad + 1; r := r || E'\nFAIL 10e -> ' || coalesce(e, 'accepted'); end if;
  h2 := public.hr_intern_help_send('suggest', repeat('ก', 1000));
  h3 := public.hr_intern_help_send('help', 'สาม');
  h4 := public.hr_intern_help_send('help', 'สี่');
  perform public.hr_intern_help_send('help', 'ห้า');
  e := null; begin perform public.hr_intern_help_send('help', 'หก'); exception when others then e := sqlstate; end;
  select count(*) into n from public.hr_intern_help;
  reset role;
  if h1 is not null and h2 is not null and e = 'P0001' and n = 5 then
    ok := ok + 1; r := r || E'\nPASS 10a/11 a student teacher sends help + suggestion (trimmed, 1000 chars ok); the 6th the same Bangkok day is refused';
  else bad := bad + 1; r := r || E'\nFAIL 10a/11 sixth -> ' || coalesce(e, 'accepted') || ', rows = ' || n; end if;
  if exists (select 1 from public.hr_intern_help where id = h1 and message = 'ขอความช่วยเหลือ' and intern_id = v_a and kind = 'help' and status = 'new' and by_user = v_stu and reply is null) then
    ok := ok + 1; r := r || E'\nPASS 10f stored row: trimmed text, own intern id, status new';
  else bad := bad + 1; r := r || E'\nFAIL 10f row'; end if;
  -- no hr_history line for a message
  if not exists (select 1 from public.hr_history where ref = v_a::text and action ilike '%ข้อความ%' and detail like '%ขอความช่วยเหลือ%') then
    ok := ok + 1; r := r || E'\nPASS 10g no message text in hr_history';
  else bad := bad + 1; r := r || E'\nFAIL 10g history has message text'; end if;
  -- push reached the mentor (in-app inbox of the HR site) and carries no name
  select count(*) into n from public.hr_notices where user_id = v_mentor and tag = 'hr-intern-help';
  if n >= 1 then ok := ok + 1; r := r || E'\nPASS 10h the mentor got a notice (tag hr-intern-help)'; else bad := bad + 1; r := r || E'\nFAIL 10h no notice for the mentor'; end if;
  select count(*) into n from public.hr_notices where tag = 'hr-intern-help' and user_id in (v_mentor, v_adm)
    and (position((select first_name from public.hr_interns where id = v_a) in title || ' ' || body) > 0
      or position((select last_name from public.hr_interns where id = v_a) in title || ' ' || body) > 0);
  if n = 0 and not exists (select 1 from unnest(private.hr_job_users('intern')) u
        where not exists (select 1 from public.hr_notices z where z.user_id = u and z.tag = 'hr-intern-help')) then
    ok := ok + 1; r := r || E'\nPASS 10j notice text carries neither the first nor the last name; every intern-job holder got a notice';
  else bad := bad + 1; r := r || E'\nFAIL 10j name in notice = ' || n; end if;

  -- ======================================================= student teacher 2
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  hc := public.hr_intern_help_send('help', 'อีกคน');
  select count(*) into n from public.hr_intern_help;
  b := exists (select 1 from public.hr_intern_help where id = h1);
  reset role;
  if hc is not null and n = 1 and not b then ok := ok + 1; r := r || E'\nPASS 13b the other student teacher sees only their own message (1), not the first one';
  else bad := bad + 1; r := r || E'\nFAIL 13b rows = ' || n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_help;
  b := exists (select 1 from public.hr_intern_help where id = hc);
  reset role;
  if n = 5 and not b then ok := ok + 1; r := r || E'\nPASS 13a a student teacher reads their own 5 messages only'; else bad := bad + 1; r := r || E'\nFAIL 13a rows = ' || n; end if;

  -- ======================================================= mentor / plain teacher / parent read help
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_help where intern_id = v_a;
  reset role;
  if n = 5 then ok := ok + 1; r := r || E'\nPASS 14a the mentor reads the messages of their student teacher'; else bad := bad + 1; r := r || E'\nFAIL 14a mentor rows = ' || n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_help;
  reset role;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 14b a plain teacher (not mentor, no job) reads 0 messages'; else bad := bad + 1; r := r || E'\nFAIL 14b rows = ' || n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_parent, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_help;
  reset role;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 14c a parent account reads 0 messages'; else bad := bad + 1; r := r || E'\nFAIL 14c rows = ' || n; end if;

  -- ======================================================= replies
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_help_reply(h1, '  ตอบแล้ว  ', false);
  perform public.hr_intern_help_reply(h2, 'ตอบและปิด', true);
  perform public.hr_intern_help_reply(h3, null, true);
  e := null; begin perform public.hr_intern_help_reply(h4, '', false); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 16c empty reply without done refused'; else bad := bad + 1; r := r || E'\nFAIL 16c -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_help_reply(h4, long_t, true); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 16b 1001-char reply refused'; else bad := bad + 1; r := r || E'\nFAIL 16b -> ' || coalesce(e, 'accepted'); end if;
  reset role;
  if exists (select 1 from public.hr_intern_help where id = h1 and reply = 'ตอบแล้ว' and reply_by_user = v_adm and reply_at is not null and status = 'new'
               and reply_by_name = (select coalesce(nullif(p.name, ''), p.email, '') from public.profiles p where p.id = v_adm))
     and exists (select 1 from public.hr_intern_help where id = h2 and reply = 'ตอบและปิด' and status = 'done')
     and exists (select 1 from public.hr_intern_help where id = h3 and reply is null and reply_at is null and status = 'done')
     and exists (select 1 from public.hr_intern_help where id = h4 and reply is null and status = 'new') then
    ok := ok + 1; r := r || E'\nPASS 15 the intern job replies: text, by_name, reply_at stored; done only when asked; "done" without text works';
  else bad := bad + 1; r := r || E'\nFAIL 15 reply rows'; end if;
  if exists (select 1 from public.hr_history where ref = v_a::text and action = 'ตอบข้อความนักศึกษา' and detail not like '%ตอบ%') then
    ok := ok + 1; r := r || E'\nPASS 15b reply history line holds the student teacher only, no message / reply text';
  else bad := bad + 1; r := r || E'\nFAIL 15b reply history'; end if;
  -- the mentor may reply too
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_help_reply(h4, 'ครูพี่เลี้ยงตอบ', false);
  reset role;
  if exists (select 1 from public.hr_intern_help where id = h4 and reply = 'ครูพี่เลี้ยงตอบ' and reply_by_user = v_mentor) then
    ok := ok + 1; r := r || E'\nPASS 15c the mentor of that student teacher may reply';
  else bad := bad + 1; r := r || E'\nFAIL 15c mentor reply'; end if;
  -- a teacher who is neither job nor mentor
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_help_reply(h4, 'ลอง', true); exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 16a a teacher who is neither job nor mentor cannot reply (42501)'; else bad := bad + 1; r := r || E'\nFAIL 16a -> ' || coalesce(e, 'accepted'); end if;
  -- the student teacher reads the reply on their own row, cannot reply
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select reply into t from public.hr_intern_help where id = h1;
  e := null; begin perform public.hr_intern_help_reply(h1, 'ฉันตอบเอง', true); exception when others then e := sqlstate; end;
  reset role;
  if t = 'ตอบแล้ว' and e = '42501' then ok := ok + 1; r := r || E'\nPASS 16d the student teacher reads the reply on their row and cannot reply (42501)';
  else bad := bad + 1; r := r || E'\nFAIL 16d reply seen = ' || coalesce(t, 'null') || ' / ' || coalesce(e, 'accepted'); end if;

  -- ======================================================= storage rule
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  b := private.hr_news_upload_ok('news/1234567890.jpg');
  n := (case when private.hr_news_upload_ok('news/x.jpg') then 1 else 0 end) + (case when private.hr_news_upload_ok('news/12345678901234.png') then 1 else 0 end)
     + (case when private.hr_news_upload_ok(v_a::text || '/news-1234567890.jpg') then 1 else 0 end);
  reset role;
  if b and n = 0 then ok := ok + 1; r := r || E'\nPASS 19a the intern job may upload news/1234567890.jpg; news/x.jpg, .png and other folders are refused';
  else bad := bad + 1; r := r || E'\nFAIL 19a job upload ' || b || ' / bad names accepted = ' || n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  b := private.hr_news_upload_ok('news/1234567890.jpg');
  reset role;
  if not b then ok := ok + 1; r := r || E'\nPASS 19b a plain teacher cannot upload news pictures'; else bad := bad + 1; r := r || E'\nFAIL 19b teacher upload allowed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  b := private.hr_news_upload_ok('news/1234567890.jpg');
  reset role;
  if not b then ok := ok + 1; r := r || E'\nPASS 19c a student teacher cannot upload news pictures'; else bad := bad + 1; r := r || E'\nFAIL 19c student teacher upload allowed'; end if;
  -- the daily cap: 18 more own files (2 of the job's exist) = 20 -> refused
  insert into storage.objects (bucket_id, name, owner_id) select 'hr-intern', 'news/17658100000' || lpad(g::text, 2, '0') || '.jpg', v_adm::text from generate_series(1, 18) g;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  b := private.hr_news_upload_ok('news/1234567899.jpg');
  reset role;
  if not b then ok := ok + 1; r := r || E'\nPASS 19d 20 news pictures in 24 h: the 21st is refused'; else bad := bad + 1; r := r || E'\nFAIL 19d cap not enforced'; end if;
  -- the policies exist with the expected command
  if (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'hr intern news photo' and polcmd = 'a') = 1
     and (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'hr intern news read' and polcmd = 'r') = 1 then
    ok := ok + 1; r := r || E'\nPASS 19e storage policies "hr intern news photo" (insert) and "hr intern news read" (select) exist';
  else bad := bad + 1; r := r || E'\nFAIL 19e storage policies'; end if;
  -- the read policy works (not only exists): student teacher 1, plain teacher 1, parent 0
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into x1 from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000002.jpg';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into x2 from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000002.jpg';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_parent, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into x3 from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000002.jpg';
  reset role;
  if x1 = 1 and x2 = 1 and x3 = 0 then ok := ok + 1; r := r || E'\nPASS 19f news object read: student teacher 1, plain teacher 1, parent 0';
  else bad := bad + 1; r := r || E'\nFAIL 19f news object read = ' || x1 || '/' || x2 || '/' || x3 || ' (want 1/1/0)'; end if;

  -- notices: the mentor who is ALSO an intern-job holder gets exactly one, another job holder gets one (arranged inside this check)
  select p.id, h.id into v_job2, v_job2p from public.profiles p join public.hr_people h on h.user_id = p.id
    where p.role = 'teacher' and p.id not in (v_adm, v_mentor, v_teacher, v_parent, v_stu, v_stu2)
      and not exists (select 1 from public.hr_roles q where q.user_id = p.id) limit 1;
  insert into public.hr_records (kind, title, person_id, status, data) values ('team', 'ทดสอบ', v_people, 'open', '{"job":"intern"}'::jsonb);
  insert into public.hr_records (kind, title, person_id, status, data) values ('team', 'ทดสอบ', v_job2p, 'open', '{"job":"intern"}'::jsonb);
  select count(*) into x1 from public.hr_notices where user_id = v_mentor and tag = 'hr-intern-help';
  select count(*) into x2 from public.hr_notices where user_id = v_job2 and tag = 'hr-intern-help';
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_help_send('suggest', 'ทดสอบแจ้งเตือน');
  reset role;
  select count(*) into x3 from public.hr_notices where user_id = v_mentor and tag = 'hr-intern-help';
  select count(*) into n from public.hr_notices where user_id = v_job2 and tag = 'hr-intern-help';
  if v_job2 is not null and x3 - x1 = 1 and n - x2 = 1 then
    ok := ok + 1; r := r || E'\nPASS 10i mentor who is also a job holder gets exactly ONE notice (de-dup); another intern-job holder gets one';
  else bad := bad + 1; r := r || E'\nFAIL 10i mentor delta ' || (x3 - x1) || ', job holder delta ' || (n - x2) || ', job2 found = ' || (v_job2 is not null); end if;

  -- ======================================================= leave decision push points at the ปฏิทิน view
  t := pg_get_functiondef('public.hr_intern_leave_act(uuid,text,text)'::regprocedure);
  if position('''#/intern?v=cal&go=in-leave'', ''hr-intern-leave''' in t) > 0 and position('''#/intern'', ''hr-intern-leave''' in t) = 0
     and (select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.hr_intern_leave_act(uuid,text,text)'::regprocedure)
     and not has_function_privilege('anon', 'public.hr_intern_leave_act(uuid,text,text)', 'execute') then
    ok := ok + 1; r := r || E'\nPASS 20 leave decision push opens #/intern?v=cal&go=in-leave (still definer, search_path empty, no anon)';
  else bad := bad + 1; r := r || E'\nFAIL 20 leave decision push url'; end if;

  -- ======================================================= storage: the uploader deletes an own unused news file (a save that failed), nothing else
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', 'news/1765800000004.jpg', v_adm::text);
  perform set_config('storage.allow_delete_query', 'true', true);  -- lets the DELETE reach the policies (Supabase blocks direct deletes otherwise); rolled back
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000004.jpg'; get diagnostics x1 = row_count;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000002.jpg'; get diagnostics x2 = row_count;
  delete from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000004.jpg'; get diagnostics x3 = row_count;
  reset role;
  if x1 = 0 then ok := ok + 1; r := r || E'\nPASS 21a another user cannot delete someone else''s news file';
  else bad := bad + 1; r := r || E'\nFAIL 21a other user deleted ' || x1; end if;
  if x2 = 0 and exists (select 1 from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000002.jpg') then
    ok := ok + 1; r := r || E'\nPASS 21b the owner cannot delete a news file an announcement uses';
  else bad := bad + 1; r := r || E'\nFAIL 21b in-use file deleted ' || x2; end if;
  if x3 = 1 and not exists (select 1 from storage.objects where bucket_id = 'hr-intern' and name = 'news/1765800000004.jpg') then
    ok := ok + 1; r := r || E'\nPASS 21c the owner deletes an own unused news file';
  else bad := bad + 1; r := r || E'\nFAIL 21c own unused file deleted ' || x3; end if;
  perform set_config('storage.allow_delete_query', 'false', true);

  -- ======================================================= picture / link longer than 600 characters
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; m := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'image', 'https://example.com/' || repeat('a', 590) || '.jpg')); exception when others then e := sqlstate; m := sqlerrm; end;
  if e = 'P0001' and m = 'ลิงก์รูปยาวเกิน 600 ตัวอักษร' then ok := ok + 1; r := r || E'\nPASS 22a picture link over 600 characters refused';
  else bad := bad + 1; r := r || E'\nFAIL 22a -> ' || coalesce(e, 'accepted') || ' ' || coalesce(m, ''); end if;
  e := null; m := null; begin perform public.hr_intern_news_save(jsonb_build_object('title', 'x', 'link', 'https://example.com/' || repeat('a', 590))); exception when others then e := sqlstate; m := sqlerrm; end;
  if e = 'P0001' and m = 'ลิงก์ยาวเกิน 600 ตัวอักษร' then ok := ok + 1; r := r || E'\nPASS 22b link over 600 characters refused';
  else bad := bad + 1; r := r || E'\nFAIL 22b -> ' || coalesce(e, 'accepted') || ' ' || coalesce(m, ''); end if;
  reset role;

  -- ======================================================= an intern whose training ended gets a clear refusal
  update public.hr_interns set active = false where id = v_a;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; m := null; begin perform public.hr_intern_help_send('help', 'หลังสิ้นสุด'); exception when others then e := sqlstate; m := sqlerrm; end;
  reset role;
  if e = '42501' and m = 'สิ้นสุดการฝึกแล้ว · ส่งข้อความไม่ได้' then ok := ok + 1; r := r || E'\nPASS 23 an ended (inactive) intern cannot send and is told so';
  else bad := bad + 1; r := r || E'\nFAIL 23 -> ' || coalesce(e, 'accepted') || ' ' || coalesce(m, ''); end if;

  -- ======================================================= catalog
  if (select count(*) = 4 and bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig)) from pg_proc p
      where p.oid in ('public.hr_intern_news_save(jsonb)'::regprocedure, 'public.hr_intern_news_hide(uuid)'::regprocedure,
                      'public.hr_intern_help_send(text,text)'::regprocedure, 'public.hr_intern_help_reply(uuid,text,boolean)'::regprocedure))
     and not has_function_privilege('anon', 'public.hr_intern_news_save(jsonb)', 'execute')
     and not has_function_privilege('anon', 'public.hr_intern_news_hide(uuid)', 'execute')
     and not has_function_privilege('anon', 'public.hr_intern_help_send(text,text)', 'execute')
     and not has_function_privilege('anon', 'public.hr_intern_help_reply(uuid,text,boolean)', 'execute')
     and not has_function_privilege('anon', 'private.hr_news_upload_ok(text)', 'execute')
     and has_function_privilege('authenticated', 'public.hr_intern_help_send(text,text)', 'execute')
     and (select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'private.hr_news_upload_ok(text)'::regprocedure) then
    ok := ok + 1; r := r || E'\nPASS 17 the 4 public functions + the upload helper: definer, search_path empty, no anon, authenticated may execute';
  else bad := bad + 1; r := r || E'\nFAIL 17 catalog functions'; end if;
  if (select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.hr_intern_news'::regclass, 'public.hr_intern_help'::regclass))
     and not has_table_privilege('authenticated', 'public.hr_intern_news', 'insert') and not has_table_privilege('authenticated', 'public.hr_intern_news', 'update')
     and not has_table_privilege('authenticated', 'public.hr_intern_news', 'delete')
     and not has_table_privilege('authenticated', 'public.hr_intern_help', 'insert') and not has_table_privilege('authenticated', 'public.hr_intern_help', 'update')
     and not has_table_privilege('authenticated', 'public.hr_intern_help', 'delete')
     and has_table_privilege('authenticated', 'public.hr_intern_news', 'select') and has_table_privilege('authenticated', 'public.hr_intern_help', 'select')
     and not has_table_privilege('anon', 'public.hr_intern_news', 'select') and not has_table_privilege('anon', 'public.hr_intern_help', 'select')
     and (select count(*) from pg_trigger where tgrelid in ('public.hr_intern_news'::regclass, 'public.hr_intern_help'::regclass) and tgname = 'zz_readonly_guard' and not tgisinternal) = 2
     and (select count(*) from pg_policy where polrelid in ('public.hr_intern_news'::regclass, 'public.hr_intern_help'::regclass) and not polpermissive) = 2
     and (select count(*) from pg_policy where polrelid in ('public.hr_intern_news'::regclass, 'public.hr_intern_help'::regclass) and polpermissive) = 2 then
    ok := ok + 1; r := r || E'\nPASS 18 both tables: RLS on, select-only for authenticated, nothing for anon, zz_readonly_guard, 1 restrictive + 1 permissive policy each';
  else bad := bad + 1; r := r || E'\nFAIL 18 catalog tables'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
