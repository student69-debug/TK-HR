-- check hr_intern_photo (16 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too)
-- Real accounts only inside the block: the hr_admin, a mentor teacher, another teacher borrowed as the student teacher.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_adm uuid; v_mentor uuid; v_people uuid; v_stu uuid; v_semail text; v_other uuid;
  v_in uuid; v_old text; n int; p1 text; p2 text;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' limit 1;
  select id into v_other from public.profiles where role = 'teacher' and id <> v_mentor limit 1;
  select id, email into v_stu, v_semail from public.profiles where role = 'teacher' and id not in (v_mentor, v_other)
    and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_in := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'รูปโปรไฟล์', 'email', v_semail, 'mentor_id', v_people));
  reset role;
  p1 := v_in || '/profile-1765790000001.jpg'; p2 := v_in || '/profile-1765790000002.jpg';

  -- the student teacher
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if private.hr_intern_upload_ok(p1) and not private.hr_intern_upload_ok(gen_random_uuid() || '/profile-1765790000001.jpg')
     and not private.hr_intern_upload_ok(v_in || '/profile-1.png') then ok := ok + 1; r := r || E'\nPASS 1 upload: own folder profile-<ms>.jpg only';
  else bad := bad + 1; r := r || E'\nFAIL 1 upload rule'; end if;
  begin perform public.hr_intern_photo(p1); bad := bad + 1; r := r || E'\nFAIL 2 set a photo that was never uploaded';
  exception when others then ok := ok + 1; r := r || E'\nPASS 2 a photo that was never uploaded is refused'; end;
  begin perform public.hr_intern_photo(v_in || '/in-1765790000001.jpg'); bad := bad + 1; r := r || E'\nFAIL 3 check-in picture used as profile';
  exception when others then ok := ok + 1; r := r || E'\nPASS 3 a check-in picture cannot be the profile picture'; end;
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', p1, v_stu::text), ('hr-intern', p2, v_stu::text);
  v_old := public.hr_intern_photo(p1);
  if v_old is null and (select photo from public.hr_interns where id = v_in) = p1 then ok := ok + 1; r := r || E'\nPASS 4 set own uploaded photo';
  else bad := bad + 1; r := r || E'\nFAIL 4 set'; end if;
  v_old := public.hr_intern_photo(p2);
  if v_old = p1 and (select photo from public.hr_interns where id = v_in) = p2 then ok := ok + 1; r := r || E'\nPASS 5 replace returns the old path';
  else bad := bad + 1; r := r || E'\nFAIL 5 replace'; end if;
  reset role;

  -- someone else's file / other accounts
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_in || '/profile-1765790000003.jpg', v_other::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_photo(v_in || '/profile-1765790000003.jpg'); bad := bad + 1; r := r || E'\nFAIL 6 used a file uploaded by someone else';
  exception when others then ok := ok + 1; r := r || E'\nPASS 6 a file uploaded by someone else is refused'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_photo(null); bad := bad + 1; r := r || E'\nFAIL 7 a teacher called it';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 7 a teacher (not a student teacher) is refused'; end;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = p2;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 8 another teacher cannot open the photo'; else bad := bad + 1; r := r || E'\nFAIL 8 other teacher reads it'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = p2;
  if n = 1 and (select photo from public.hr_interns where id = v_in) = p2 then ok := ok + 1; r := r || E'\nPASS 9 the mentor reads the path and opens the photo';
  else bad := bad + 1; r := r || E'\nFAIL 9 mentor'; end if;
  reset role;

  -- remove; the column keeps only own-folder profile paths
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_old := public.hr_intern_photo('');
  reset role;
  if v_old = p2 and (select photo from public.hr_interns where id = v_in) is null then ok := ok + 1; r := r || E'\nPASS 10 remove (empty) clears the photo';
  else bad := bad + 1; r := r || E'\nFAIL 10 remove'; end if;
  begin update public.hr_interns set photo = gen_random_uuid() || '/profile-1765790000001.jpg' where id = v_in; bad := bad + 1; r := r || E'\nFAIL 11 foreign path stored';
  exception when check_violation then ok := ok + 1; r := r || E'\nPASS 11 the column refuses a path outside the own folder'; end;

  -- catalog (storage refuses DELETE from SQL, so the delete rule is checked by its policy text)
  if (select prosecdef and 'search_path=""' = any (proconfig) from pg_proc where oid = 'public.hr_intern_photo(text)'::regprocedure)
     and not has_function_privilege('anon', 'public.hr_intern_photo(text)', 'execute')
     and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'hr intern profile delete' and cmd = 'DELETE'
                 and qual like '%owner_id%' and qual like '%profile-%' and qual like '%IS DISTINCT FROM%') then
    ok := ok + 1; r := r || E'\nPASS 12 catalog (definer, search_path, no anon, delete policy own old profile files only)';
  else bad := bad + 1; r := r || E'\nFAIL 12 catalog'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
