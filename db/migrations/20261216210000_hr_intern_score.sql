-- hr_intern_score (16 Dec 2026, user: a 100-point score for each student teacher = attendance 50 + deductions 20 + mentor evaluation 30)
-- * public.hr_intern_deductions + hr_intern_deduct / hr_intern_deduct_cancel: the mentor (or the intern job) takes 1-5 points off with a reason; only the
--   intern job cancels a wrong one (the row stays, marked cancelled). No bin: nothing is deleted.
-- * public.hr_intern_evals + hr_intern_eval_save / hr_intern_eval_cancel: the mentor (or the intern job) records an evaluation (5 areas, 1-5 each,
--   note, up to 3 photos); at most 5 active per student teacher; the recorder or the job cancels.
-- * Storage: the mentor / the intern job may upload <intern>/eval-<ms>.jpg into hr-intern (separate policy; the student teacher's own upload rule is NOT widened).
-- * private.hr_intern_score(intern) computes the score from the rows on every read; public.hr_intern_scores() = one row per student teacher the caller may see.
-- * hr_intern_delete / hr_restore keep and bring back the deductions and the evaluations (trash row: _deductions, _evals).

-- ---------------------------------------------------------------- deductions
create table public.hr_intern_deductions (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  points int not null check (points between 1 and 5),
  reason text not null check (char_length(reason) between 1 and 300),
  by_user uuid,
  by_name text,
  at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_name text
);
create index hr_intern_deductions_intern on public.hr_intern_deductions (intern_id, at);
alter table public.hr_intern_deductions enable row level security;
revoke all on public.hr_intern_deductions from anon, authenticated;
grant select on public.hr_intern_deductions to authenticated;
create policy "staff or intern: hr intern deductions" on public.hr_intern_deductions as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr intern sees: hr intern deductions" on public.hr_intern_deductions for select to authenticated
  using (private.hr_intern_sees(intern_id));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_deductions for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- evaluations
create table public.hr_intern_evals (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  eval_date date not null,
  scores jsonb not null check (jsonb_typeof(scores) = 'object'),
  note text check (note is null or char_length(note) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) <= 3),
  by_user uuid,
  by_name text,
  at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_name text
);
create index hr_intern_evals_intern on public.hr_intern_evals (intern_id, eval_date);
alter table public.hr_intern_evals enable row level security;
revoke all on public.hr_intern_evals from anon, authenticated;
grant select on public.hr_intern_evals to authenticated;
create policy "staff or intern: hr intern evals" on public.hr_intern_evals as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr intern sees: hr intern evals" on public.hr_intern_evals for select to authenticated
  using (private.hr_intern_sees(intern_id));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_evals for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- storage: evaluation photos (mentor / intern job only; reading is the existing hr-intern read policy)
create function private.hr_eval_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_intern uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/eval-[0-9]{10,14}\.jpg$' then return false; end if;
  v_intern := private.as_uuid(split_part(p_name, '/', 1));
  if v_intern is null or not (private.hr_job('intern') or v_intern in (select private.hr_my_mentees())) then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'hr-intern' and o.name like v_intern::text || '/eval-%'
          and o.created_at > now() - interval '1 day') < 20;
end $$;
revoke all on function private.hr_eval_upload_ok(text) from public, anon;
grant execute on function private.hr_eval_upload_ok(text) to authenticated;
create policy "hr intern eval photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-intern' and private.hr_eval_upload_ok(name));

-- ---------------------------------------------------------------- deduct / cancel
create function public.hr_intern_deduct(p_intern uuid, p_points int, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_i public.hr_interns; v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); v_id uuid;
begin
  select * into v_i from public.hr_interns where id = p_intern;
  if not found then raise exception 'ไม่พบนักศึกษา'; end if;
  if not (private.hr_job('intern') or p_intern in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if p_points is null or p_points not between 1 and 5 then raise exception 'หักคะแนนได้ครั้งละ 1–5 คะแนน'; end if;
  if v_reason is null then raise exception 'ระบุเหตุผลที่หักคะแนน'; end if;
  if char_length(v_reason) > 300 then raise exception 'เหตุผลยาวเกิน 300 ตัวอักษร'; end if;
  insert into public.hr_intern_deductions (intern_id, points, reason, by_user, by_name)
    values (p_intern, p_points, v_reason, auth.uid(), private.hr_me_name()) returning id into v_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'หักคะแนนนักศึกษา',
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')) || ' · -' || p_points || ' · ' || left(v_reason, 120), p_intern::text);
  return v_id;
end $$;
revoke all on function public.hr_intern_deduct(uuid, int, text) from public, anon;
grant execute on function public.hr_intern_deduct(uuid, int, text) to authenticated;

create function public.hr_intern_deduct_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_d public.hr_intern_deductions; v_i public.hr_interns;
begin
  if not private.hr_job('intern') then
    raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select * into v_d from public.hr_intern_deductions where id = p_id for update;
  if not found then raise exception 'ไม่พบรายการหักคะแนน'; end if;
  if v_d.cancelled_at is not null then raise exception 'รายการนี้ถูกยกเลิกแล้ว'; end if;
  update public.hr_intern_deductions set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_name = private.hr_me_name() where id = p_id;
  select * into v_i from public.hr_interns where id = v_d.intern_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ยกเลิกการหักคะแนน',
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')) || ' · -' || v_d.points || ' · ' || left(v_d.reason, 120), v_d.intern_id::text);
end $$;
revoke all on function public.hr_intern_deduct_cancel(uuid) from public, anon;
grant execute on function public.hr_intern_deduct_cancel(uuid) to authenticated;

-- ---------------------------------------------------------------- evaluations: save / edit / cancel
-- p: id (edit an active evaluation: its recorder, who must still be the mentor, or the job), intern_id, eval_date, scores {trait, know, teach, assess, manage} each 1-5, note, photos
create function public.hr_intern_eval_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_intern uuid; v_edit uuid; v_date date; v_i public.hr_interns; v_e public.hr_intern_evals; v_today date := private.hr_bkk_today();
        v_job boolean := private.hr_job('intern'); v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
        v_scores jsonb := '{}'::jsonb; v_photos text[] := '{}'; k text; x jsonb; n numeric; f text; v_new uuid;
begin
  begin
    v_intern := (p ->> 'intern_id')::uuid; v_edit := nullif(p ->> 'id', '')::uuid; v_date := (p ->> 'eval_date')::date;
  exception when others then raise exception 'ข้อมูลไม่ถูกต้อง';
  end;
  if v_edit is not null then
    select * into v_e from public.hr_intern_evals where id = v_edit for update;
    if not found or v_e.cancelled_at is not null then raise exception 'ไม่พบการประเมินนี้'; end if;
    v_intern := v_e.intern_id;
    if not (v_job or (v_e.by_user = auth.uid() and v_intern in (select private.hr_my_mentees()))) then
      raise exception 'แก้ไขได้เฉพาะผู้บันทึกการประเมินหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  end if;
  select * into v_i from public.hr_interns where id = v_intern for update;
  if not found then raise exception 'ไม่พบนักศึกษา'; end if;
  if v_edit is null and not (v_job or v_intern in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if v_date is null or v_date > v_today or (v_i.start_date is not null and v_date < v_i.start_date) then
    raise exception 'วันที่ประเมินต้องอยู่ระหว่างวันเริ่มฝึกถึงวันนี้'; end if;
  if jsonb_typeof(p -> 'scores') is distinct from 'object' then raise exception 'กรอกคะแนนให้ครบ 5 ด้าน'; end if;
  foreach k in array array['trait', 'know', 'teach', 'assess', 'manage'] loop
    x := p -> 'scores' -> k;
    if x is null or jsonb_typeof(x) <> 'number' then raise exception 'กรอกคะแนนให้ครบ 5 ด้าน'; end if;
    n := (x #>> '{}')::numeric;
    if n <> trunc(n) or n < 1 or n > 5 then raise exception 'คะแนนแต่ละด้านต้องเป็นจำนวนเต็ม 1–5'; end if;
    v_scores := v_scores || jsonb_build_object(k, n::int);
  end loop;
  if char_length(v_note) > 1000 then raise exception 'ข้อเสนอแนะยาวเกิน 1000 ตัวอักษร'; end if;
  if jsonb_typeof(p -> 'photos') = 'array' then
    select coalesce(array_agg(a), '{}') into v_photos from jsonb_array_elements_text(p -> 'photos') a;
  elsif p -> 'photos' is not null and jsonb_typeof(p -> 'photos') <> 'null' then raise exception 'รูปแนบไม่ถูกต้อง';
  end if;
  if cardinality(v_photos) > 3 or cardinality(v_photos) <> (select count(distinct a) from unnest(v_photos) a) then
    raise exception 'แนบรูปได้ไม่เกิน 3 รูป'; end if;
  foreach f in array v_photos loop
    if f !~ ('^' || v_intern::text || '/eval-[0-9]{10,14}\.jpg$')
       or (not (f = any (coalesce(v_e.photos, '{}')))
           and not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = f and o.owner_id = auth.uid()::text))
       or exists (select 1 from public.hr_intern_evals e where f = any (e.photos) and e.id is distinct from v_edit) then
      raise exception 'รูปแนบไม่ถูกต้อง · อัปโหลดรูปใหม่แล้วลองอีกครั้ง';
    end if;
  end loop;
  if v_edit is not null then
    update public.hr_intern_evals set eval_date = v_date, scores = v_scores, note = v_note, photos = v_photos where id = v_edit;
    v_new := v_edit;
  else
    if (select count(*) from public.hr_intern_evals e where e.intern_id = v_intern and e.cancelled_at is null) >= 5 then
      raise exception 'ประเมินได้ไม่เกิน 5 ครั้งต่อนักศึกษา · ยกเลิกครั้งที่ไม่ใช้ก่อน'; end if;
    insert into public.hr_intern_evals (intern_id, eval_date, scores, note, photos, by_user, by_name)
      values (v_intern, v_date, v_scores, v_note, v_photos, auth.uid(), private.hr_me_name()) returning id into v_new;
  end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'บันทึกการประเมินนักศึกษา',
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')) || ' · ' || to_char(v_date, 'YYYY-MM-DD')
        || case when v_edit is not null then ' · แก้ไข' else '' end, v_intern::text);
  return v_new;
end $$;
revoke all on function public.hr_intern_eval_save(jsonb) from public, anon;
grant execute on function public.hr_intern_eval_save(jsonb) to authenticated;

create function public.hr_intern_eval_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_e public.hr_intern_evals; v_i public.hr_interns;
begin
  select * into v_e from public.hr_intern_evals where id = p_id for update;
  if not found then raise exception 'ไม่พบการประเมินนี้'; end if;
  if not (private.hr_job('intern') or v_e.by_user = auth.uid()) then
    raise exception 'ยกเลิกได้เฉพาะผู้บันทึกการประเมินหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if v_e.cancelled_at is not null then raise exception 'การประเมินนี้ถูกยกเลิกแล้ว'; end if;
  update public.hr_intern_evals set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_name = private.hr_me_name() where id = p_id;
  select * into v_i from public.hr_interns where id = v_e.intern_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ยกเลิกการประเมินนักศึกษา',
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')) || ' · ' || to_char(v_e.eval_date, 'YYYY-MM-DD'), v_e.intern_id::text);
end $$;
revoke all on function public.hr_intern_eval_cancel(uuid) from public, anon;
grant execute on function public.hr_intern_eval_cancel(uuid) to authenticated;

-- ---------------------------------------------------------------- the score (computed on every read, never stored)
-- att: workdays (Mon-Fri, not a school holiday) from start_date to least(end_date, today); decided = a row with a status.
--   present = every day decided มา (noout = the part of it with a check-in and no check-out, worth 0.75); late 0.5; leave 1; absent 0.
--   score = 50 x sum / decided days (2 decimals), null when no day is decided. pending = workdays with a check-in / out but no decision yet.
-- ded: 20 - active points, not below 0.  ev: 30 x average(sum of the 5 areas / 25) over the active evaluations, null when none.
-- total = sum of the parts that exist (a missing part counts 0).
create function private.hr_intern_score(p_intern uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_i public.hr_interns; v_today date := private.hr_bkk_today(); v_to date;
        v_days int := 0; v_pres int := 0; v_late int := 0; v_abs int := 0; v_leave int := 0; v_noout int := 0; v_pend int := 0;
        v_att numeric; v_pts int; v_ded numeric; v_evn int; v_ev numeric;
begin
  select * into v_i from public.hr_interns where id = p_intern;
  if not found then return null; end if;
  v_to := least(coalesce(v_i.end_date, v_today), v_today);
  if v_i.start_date is not null and v_i.start_date <= v_to then
    select count(*) filter (where d.status is not null),
           count(*) filter (where d.status = 'present'),
           count(*) filter (where d.status = 'late'),
           count(*) filter (where d.status = 'absent'),
           count(*) filter (where d.status = 'leave'),
           count(*) filter (where d.status = 'present' and d.in_at is not null and d.out_at is null),
           count(*) filter (where d.status is null and (d.in_at is not null or d.out_at is not null))
      into v_days, v_pres, v_late, v_abs, v_leave, v_noout, v_pend
      from generate_series(v_i.start_date::timestamp, v_to::timestamp, interval '1 day') g
      left join public.hr_intern_days d on d.intern_id = p_intern and d.day = g::date
      where extract(isodow from g) < 6 and not exists (select 1 from public.hr_holidays h where h.day = g::date);
  end if;
  if v_days > 0 then
    v_att := round(50 * ((v_pres - v_noout) + 0.75 * v_noout + 0.5 * v_late + v_leave) / v_days, 2);
  end if;
  select coalesce(sum(points), 0) into v_pts from public.hr_intern_deductions where intern_id = p_intern and cancelled_at is null;
  v_ded := greatest(0, 20 - v_pts);
  select count(*), round(30 * avg(((e.scores ->> 'trait')::numeric + (e.scores ->> 'know')::numeric + (e.scores ->> 'teach')::numeric
                                   + (e.scores ->> 'assess')::numeric + (e.scores ->> 'manage')::numeric) / 25), 2)
    into v_evn, v_ev from public.hr_intern_evals e where e.intern_id = p_intern and e.cancelled_at is null;
  return jsonb_build_object(
    'att', jsonb_build_object('days', v_days, 'present', v_pres, 'late', v_late, 'absent', v_abs, 'leave', v_leave,
                              'noout', v_noout, 'pending', v_pend, 'score', v_att),
    'ded', jsonb_build_object('points', v_pts, 'score', v_ded),
    'ev', jsonb_build_object('count', v_evn, 'score', v_ev),
    'total', round(coalesce(v_att, 0) + v_ded + coalesce(v_ev, 0), 2));
end $$;
revoke all on function private.hr_intern_score(uuid) from public, anon, authenticated;

create function public.hr_intern_scores() returns table(intern_id uuid, score jsonb)
language sql stable security definer set search_path = '' as $$
  select i.id, private.hr_intern_score(i.id) from public.hr_interns i where private.hr_intern_sees(i.id) order by i.id
$$;
revoke all on function public.hr_intern_scores() from public, anon;
grant execute on function public.hr_intern_scores() to authenticated;

-- ---------------------------------------------------------------- trash keeps the deductions and the evaluations
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'from public.hr_intern_leaves v where v.intern_id = p_id), ''[]''::jsonb)),',
    'from public.hr_intern_leaves v where v.intern_id = p_id), ''[]''::jsonb),
      ''_deductions'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_deductions v where v.intern_id = p_id), ''[]''::jsonb),
      ''_evals'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_evals v where v.intern_id = p_id), ''[]''::jsonb)),');
  if v_new = v_src then raise exception 'delete patch did not apply'; end if;
  execute v_new;
end $$;

do $$
declare v_src text := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'from jsonb_array_elements(coalesce(v_t.row_data -> ''_leaves'', ''[]''::jsonb)) e;',
    'from jsonb_array_elements(coalesce(v_t.row_data -> ''_leaves'', ''[]''::jsonb)) e;
    insert into public.hr_intern_deductions select (jsonb_populate_record(null::public.hr_intern_deductions, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_deductions'', ''[]''::jsonb)) e;
    insert into public.hr_intern_evals select (jsonb_populate_record(null::public.hr_intern_evals, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_evals'', ''[]''::jsonb)) e;');
  if v_new = v_src then raise exception 'restore patch did not apply'; end if;
  execute v_new;
end $$;
