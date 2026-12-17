-- hr_intern_timetable (17 Dec 2026)
-- User: each student teacher has a teaching timetable; the intern, the mentor and admins see it; only the intern job / hr_admin add or remove periods.
-- Spec: docs/specs/2026-12-17-intern-timetable-design.md

create table public.hr_intern_slots (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns (id) on delete cascade,
  year int not null check (year between 2500 and 2700),
  term int not null check (term between 1 and 3),
  day smallint not null check (day between 1 and 5),
  period smallint not null check (period between 0 and 15),
  subject text not null check (char_length(btrim(subject)) between 1 and 120),
  grade smallint check (grade between 1 and 6),
  room smallint check (room between 1 and 40),
  place text check (char_length(place) <= 60),
  src text check (char_length(src) <= 80),
  by_user uuid,
  by_name text,
  at timestamptz not null default now(),
  unique (intern_id, year, term, day, period)
);
create index hr_intern_slots_intern on public.hr_intern_slots (intern_id);

alter table public.hr_intern_slots enable row level security;
revoke all on public.hr_intern_slots from anon, authenticated;
grant select on public.hr_intern_slots to authenticated;
create policy "staff or intern: hr intern slots" on public.hr_intern_slots as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr intern sees: hr intern slots" on public.hr_intern_slots for select to authenticated
  using (private.hr_intern_sees(intern_id));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_slots
  for each statement execute function private.readonly_guard();

-- the timetable term = the newest term of TK-Academic's period times
create or replace function public.hr_intern_tt(p_intern uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_y int; v_t int;
begin
  if p_intern is null or not coalesce(private.hr_intern_sees(p_intern), false) then return null; end if;
  select year, term into v_y, v_t from public.tt_periods order by year desc, term desc limit 1;
  return jsonb_build_object('year', v_y, 'term', v_t,
    'periods', coalesce((select jsonb_agg(jsonb_build_object('period', p.period, 'starts', p.starts, 'ends', p.ends) order by p.period)
                         from public.tt_periods p where p.year = v_y and p.term = v_t), '[]'::jsonb),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'day', s.day, 'period', s.period, 'subject', s.subject, 'grade', s.grade,
                         'room', s.room, 'place', s.place, 'src', s.src) order by s.day, s.period)
                       from public.hr_intern_slots s where s.intern_id = p_intern and s.year = v_y and s.term = v_t), '[]'::jsonb));
end $$;

create or replace function public.hr_intern_slots_save(p_intern uuid, p_add jsonb, p_remove uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name(); v_y int; v_t int; v_name text; e jsonb; v_add int := 0; v_rm int := 0;
  v_subj text; v_place text; v_src text; v_g int; v_r int; v_d int; v_p int;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select btrim(concat_ws(' ', coalesce(i.prefix, '') || i.first_name, i.last_name)) into v_name from public.hr_interns i where i.id = p_intern;
  if not found then raise exception 'ไม่พบนักศึกษาคนนี้'; end if;
  select year, term into v_y, v_t from public.tt_periods order by year desc, term desc limit 1;
  if v_y is null then raise exception 'ยังไม่มีเวลาคาบเรียนของภาคเรียนปัจจุบัน'; end if;
  if p_add is not null and jsonb_typeof(p_add) <> 'array' then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if coalesce(jsonb_array_length(p_add), 0) > 60 or coalesce(cardinality(p_remove), 0) > 100 then raise exception 'เพิ่ม / ลบได้ครั้งละไม่เกิน 60 คาบ'; end if;

  if p_remove is not null and cardinality(p_remove) > 0 then
    delete from public.hr_intern_slots where intern_id = p_intern and id = any (p_remove);
    get diagnostics v_rm = row_count;
  end if;

  for e in select * from jsonb_array_elements(coalesce(p_add, '[]'::jsonb)) loop
    v_d := (e ->> 'day')::int; v_p := (e ->> 'period')::int;
    v_subj := btrim(coalesce(e ->> 'subject', ''));
    v_place := nullif(btrim(coalesce(e ->> 'place', '')), '');
    v_src := nullif(btrim(coalesce(e ->> 'src', '')), '');
    v_g := nullif(e ->> 'grade', '')::int; v_r := nullif(e ->> 'room', '')::int;
    if v_d is null or v_d not between 1 and 5 or v_p is null or v_p not between 0 and 15 then raise exception 'วัน / คาบไม่ถูกต้อง'; end if;
    if not exists (select 1 from public.tt_periods where year = v_y and term = v_t and period = v_p) then raise exception 'ไม่มีคาบที่ % ในภาคเรียนนี้', v_p; end if;
    if char_length(v_subj) not between 1 and 120 then raise exception 'ใส่ชื่อวิชา (ไม่เกิน 120 ตัวอักษร)'; end if;
    if (v_g is null) <> (v_r is null) or (v_g is not null and (v_g not between 1 and 6 or v_r not between 1 and 40)) then raise exception 'ชั้น / ห้องไม่ถูกต้อง'; end if;
    if char_length(v_place) > 60 or char_length(v_src) > 80 then raise exception 'ห้องเรียน / ชื่อครูยาวเกินไป'; end if;
    insert into public.hr_intern_slots (intern_id, year, term, day, period, subject, grade, room, place, src, by_user, by_name)
    values (p_intern, v_y, v_t, v_d, v_p, v_subj, v_g, v_r, v_place, v_src, auth.uid(), v_by)
    on conflict (intern_id, year, term, day, period) do update set subject = excluded.subject, grade = excluded.grade, room = excluded.room,
      place = excluded.place, src = excluded.src, by_user = excluded.by_user, by_name = excluded.by_name, at = now();
    v_add := v_add + 1;
  end loop;

  if v_add + v_rm > 0 then
    insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'แก้ตารางสอนนักศึกษา', v_name || ' · เพิ่ม ' || v_add || ' คาบ · ลบ ' || v_rm || ' คาบ', p_intern::text);
  end if;
  return jsonb_build_object('added', v_add, 'removed', v_rm);
end $$;

revoke all on function public.hr_intern_tt(uuid) from public, anon;
revoke all on function public.hr_intern_slots_save(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.hr_intern_tt(uuid) to authenticated;
grant execute on function public.hr_intern_slots_save(uuid, jsonb, uuid[]) to authenticated;

-- the bin keeps the timetable like leaves / evaluations (checked replace)
do $$
declare o text; d text;
begin
  select pg_get_functiondef(p.oid) into o from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'hr_intern_delete';
  d := replace(o, '''_evals'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_evals v where v.intern_id = p_id), ''[]''::jsonb)),',
    '''_evals'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_evals v where v.intern_id = p_id), ''[]''::jsonb),
      ''_slots'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_slots v where v.intern_id = p_id), ''[]''::jsonb)),');
  if d = o then raise exception 'hr_intern_delete not patched'; end if;
  execute d;

  select pg_get_functiondef(p.oid) into o from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'hr_restore';
  d := replace(o, 'insert into public.hr_intern_evals select (jsonb_populate_record(null::public.hr_intern_evals, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_evals'', ''[]''::jsonb)) e;',
    'insert into public.hr_intern_evals select (jsonb_populate_record(null::public.hr_intern_evals, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_evals'', ''[]''::jsonb)) e;
    insert into public.hr_intern_slots select (jsonb_populate_record(null::public.hr_intern_slots, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_slots'', ''[]''::jsonb)) e;');
  if d = o then raise exception 'hr_restore not patched'; end if;
  execute d;
end $$;
