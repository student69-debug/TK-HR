-- ยกย่องเชิดชูเกียรติ: add-many, card photo (lh3 public link), per-job Drive config.
-- One do-block, rolled back. Run in the SQL Editor or via execute_sql.
-- Uses the admin account and two hr_people ids; a plain teacher (no honor job) for the refusal checks.
do $$
declare
  admin uuid := '13f38609-ca77-4445-8c83-940fd5e4f6eb';      -- first hr_admin
  teacher uuid := 'b08e5d27-fbc2-4637-a1ff-4174b0e3ba20';    -- role teacher, no hr job
  p1 uuid;
  p2 uuid;
  r text := '';
  v_n int; v_rec_id uuid; v_photo text; v_cnt int; g jsonb;
begin
  select id into p1 from public.hr_people where active order by id limit 1;
  select id into p2 from public.hr_people where active and id <> p1 order by id limit 1;

  -- ADMIN (honor job via hr_admin)
  perform set_config('role','authenticated',true);
  perform set_config('request.jwt.claims', json_build_object('sub',admin,'role','authenticated')::text, true);

  v_n := public.hr_honor_add_many(jsonb_build_object('title','รางวัลครูดีเด่น (ตรวจสอบ)','level','province','org','สพม.ปทุมธานี','d1','2027-01-02'), array[p1,p2]);
  r := r || case when v_n = 2 then 'PASS' else 'FAIL' end || ' add_many returns 2 (got '||v_n||')'||chr(10);
  select count(*) into v_cnt from public.hr_records where kind='honor' and title='รางวัลครูดีเด่น (ตรวจสอบ)' and person_id in (p1,p2);
  r := r || case when v_cnt = 2 then 'PASS' else 'FAIL' end || ' two honor rows (got '||v_cnt||')'||chr(10);

  select id into v_rec_id from public.hr_records where kind='honor' and title='รางวัลครูดีเด่น (ตรวจสอบ)' and person_id=p1 limit 1;
  perform public.hr_honor_photo(v_rec_id, 'https://lh3.googleusercontent.com/d/abc123=w800');
  select data->>'photo' into v_photo from public.hr_records where id=v_rec_id;
  r := r || case when v_photo = 'https://lh3.googleusercontent.com/d/abc123=w800' then 'PASS' else 'FAIL' end || ' photo set'||chr(10);
  perform public.hr_honor_photo(v_rec_id, null);
  select data->>'photo' into v_photo from public.hr_records where id=v_rec_id;
  r := r || case when v_photo is null then 'PASS' else 'FAIL' end || ' photo cleared'||chr(10);

  begin perform public.hr_honor_photo(v_rec_id, 'http://evil.example/x'); r := r || 'FAIL non-https photo not refused'||chr(10);
  exception when others then r := r || 'PASS non-https photo refused'||chr(10); end;
  begin perform public.hr_honor_add_many(jsonb_build_object('title','x','level','bogus'), array[p1]); r := r || 'FAIL bad level not refused'||chr(10);
  exception when others then r := r || 'PASS bad level refused'||chr(10); end;
  begin perform public.hr_honor_add_many(jsonb_build_object('title','','level','school'), array[p1]); r := r || 'FAIL empty title not refused'||chr(10);
  exception when others then r := r || 'PASS empty title refused'||chr(10); end;
  begin perform public.hr_honor_add_many(jsonb_build_object('title','x','level','school','d1','2027/01/02'), array[p1]); r := r || 'FAIL bad date not refused'||chr(10);
  exception when others then r := r || 'PASS bad date refused'||chr(10); end;

  -- Drive config round-trip (admin)
  perform public.hr_job_drive_set('honor','https://script.google.com/macros/s/AKfycbxAAAAAAAAAAAAAAAAAA/exec','abcdef23456789abcdef2345');
  g := public.hr_job_drive_get('honor');
  r := r || case when g->>'url' like 'https://script.google.com/macros/s/%/exec' and g->>'secret'='abcdef23456789abcdef2345' then 'PASS' else 'FAIL' end || ' admin drive round-trip'||chr(10);
  begin perform public.hr_job_drive_set('honor','https://evil.example/exec','abcdef23456789abcdef2345'); r := r || 'FAIL bad drive url not refused'||chr(10);
  exception when others then r := r || 'PASS bad drive url refused'||chr(10); end;
  perform public.hr_job_drive_set('honor','',' ');
  g := public.hr_job_drive_get('honor');
  r := r || case when g is null then 'PASS' else 'FAIL' end || ' drive config cleared'||chr(10);

  -- TEACHER (no honor job) refused everywhere
  perform set_config('request.jwt.claims', json_build_object('sub',teacher,'role','authenticated')::text, true);
  r := r || case when coalesce(private.hr_job('honor'),false) = false then 'PASS' else 'FAIL' end || ' teacher has no honor job'||chr(10);
  begin perform public.hr_honor_add_many(jsonb_build_object('title','x','level','school'), array[p1]); r := r || 'FAIL teacher add_many not refused'||chr(10);
  exception when others then r := r || 'PASS teacher add_many refused'||chr(10); end;
  begin perform public.hr_job_drive_set('honor','https://script.google.com/macros/s/AKfycbxAAAAAAAAAAAAAAAAAA/exec','abcdef23456789abcdef2345'); r := r || 'FAIL teacher drive_set not refused'||chr(10);
  exception when others then r := r || 'PASS teacher drive_set refused'||chr(10); end;
  begin perform public.hr_job_drive_get('honor'); r := r || 'FAIL teacher drive_get not refused'||chr(10);
  exception when others then r := r || 'PASS teacher drive_get refused'||chr(10); end;

  raise exception 'ROLLED BACK%', chr(10)||r;
end $$;
