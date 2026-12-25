-- hr_records_teacher_view (25 Dec 2026): a teacher without the job reads no meeting / guest / docs / ethics /
-- transfer / requisition rows and cannot file transfer / requisition; news / honor / license still work.
do $$
declare r text := ''; t uuid; n int; ok boolean;
begin
  select p.id into t from public.profiles p
    where p.role = 'teacher' and not exists (select 1 from public.hr_roles x where x.user_id = p.id)
      and exists (select 1 from public.hr_people h where h.user_id = p.id)
      and not exists (select 1 from public.hr_records m join public.hr_people h on h.id = m.person_id
                      where m.kind = 'team' and m.status <> 'cancelled' and h.user_id = p.id)
    limit 1;
  insert into public.hr_records (kind, title, d1, status) values ('meeting', 'ทดสอบ', current_date, 'open'), ('docs', 'ทดสอบ', current_date, 'open'), ('news', 'ทดสอบ', current_date, 'open');
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_records where kind in ('meeting', 'guest', 'docs', 'ethics', 'transfer', 'requisition');
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' 1 teacher reads none of the six kinds (' || n || E')\n';
  select count(*) into n from public.hr_records where kind = 'news' and title = 'ทดสอบ';
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || E' 2 teacher still reads news\n';
  begin perform public.hr_record_save(jsonb_build_object('kind', 'requisition', 'title', 'x')); ok := false;
  exception when others then ok := sqlstate = '42501'; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || E' 3 teacher cannot file a requisition\n';
  begin perform public.hr_record_save(jsonb_build_object('kind', 'transfer', 'title', 'x')); ok := false;
  exception when others then ok := sqlstate = '42501'; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || E' 4 teacher cannot file a transfer\n';
  begin perform public.hr_record_save(jsonb_build_object('kind', 'license', 'title', 'x')); ok := true;
  exception when others then ok := false; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || E' 5 teacher still files own license\n';
  reset role;
  raise exception 'ROLLED BACK %', r;
end $$;
