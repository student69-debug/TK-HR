-- TK HR: online teaching day, a full check-in simulated (19–20 Dec 2026; result 5 PASS 0 FAIL). One do-block, everything rolled back.
-- The check-in hours are opened all day INSIDE this transaction only (copy of hr_intern_check without the 05:00–08:00 / 15:20–19:00 lines),
-- so it can run at any hour; the real function is back as soon as the block ends.
do $$
declare r text := ''; v_off uuid; v_people uuid; v_pend uuid; v_pemail text; v_in uuid; j jsonb; v_def text; v_new text;
  v_today date := (now() at time zone 'Asia/Bangkok')::date; v_p1 text; v_p2 text; v_p3 text;
begin
  v_def := replace(pg_get_functiondef('public.hr_intern_check(text, jsonb)'::regprocedure), chr(13), '');
  v_new := replace(replace(v_def, $q$not between '05:00' and '08:00'$q$, $q$not between '00:00' and '23:59'$q$), $q$not between '15:20' and '19:00'$q$, $q$not between '00:00' and '23:59'$q$);
  if v_new = v_def then raise exception 'window text not found'; end if;
  execute v_new;
  select user_id into v_off from public.hr_roles where role = 'hr_admin' limit 1;
  select h.id into v_people from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' limit 1;
  select id, email into v_pend, v_pemail from public.profiles where role in ('pending','intern') and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  if v_pend is null then
    select id, email into v_pend, v_pemail from public.profiles where role = 'teacher' and id not in (select user_id from public.hr_roles) limit 1;
    update public.profiles set role = 'pending' where id = v_pend;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_site_set(14.1, 100.6, 200);
  v_in := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ออนไลน์', 'email', v_pemail, 'mentor_id', v_people, 'start_date', v_today - 3, 'end_date', v_today + 30));
  reset role;
  insert into public.hr_intern_events (title, start_date, end_date, kind, by_name) values ('ทดสอบสอนออนไลน์', v_today, v_today, 'online', 'check');
  perform set_config('request.jwt.claims', json_build_object('sub', v_pend, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_p1 := v_in || '/in-1765790000000.jpg'; v_p2 := v_in || '/out-1765790000001.jpg'; v_p3 := v_in || '/in-1765790000002.jpg';
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_p1, v_pend::text), ('hr-intern', v_p2, v_pend::text), ('hr-intern', v_p3, v_pend::text);
  begin perform public.hr_intern_check('in', jsonb_build_object('lat', 14.5, 'lng', 100.9, 'acc', 10)); r := r || E'\nFAIL 1 checked in without a selfie';
  exception when others then r := r || E'\nPASS 1 online day: still no check-in without the selfie'; end;
  j := public.hr_intern_check('in', jsonb_build_object('photo', v_p1));
  r := r || E'\n' || case when j ->> 'in_flag' = 'online' and j ->> 'in_lat' is null and j ->> 'in_dist' is null then 'PASS 2 arrival from home, no GPS: flag online, no location stored' else 'FAIL 2 ' || j::text end;
  j := public.hr_intern_check('out', jsonb_build_object('photo', v_p2));
  r := r || E'\n' || case when j ->> 'out_flag' = 'online' then 'PASS 3 departure from home: flag online' else 'FAIL 3 ' || j::text end;
  reset role;
  delete from public.hr_intern_days where intern_id = v_in;
  insert into public.hr_intern_events (title, start_date, end_date, kind, by_name) values ('ทดสอบมาโรงเรียน', v_today, v_today, 'onsite', 'check');
  perform set_config('request.jwt.claims', json_build_object('sub', v_pend, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_check('in', jsonb_build_object('photo', v_p3)); r := r || E'\nFAIL 4 onsite day accepted without GPS';
  exception when others then r := r || E'\nPASS 4 onsite day: GPS required again'; end;
  begin perform public.hr_intern_check('in', jsonb_build_object('photo', v_p3, 'lat', 14.5, 'lng', 100.9, 'acc', 10)); r := r || E'\nFAIL 5 onsite day accepted far away';
  exception when others then r := r || E'\nPASS 5 onsite day: far from school refused'; end;
  reset role;
  raise exception 'ROLLED BACK%', r;
end $$;
