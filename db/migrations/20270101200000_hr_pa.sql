create or replace function private.hr_all_jobs()
returns text[] language sql immutable set search_path = ''
as $$
  select array['people', 'employees', 'manpower', 'recruit', 'intern', 'leave', 'develop', 'evaluate', 'rank', 'decoration', 'honor',
               'discipline', 'office', 'docs', 'project', 'supplies', 'news', 'welfare', 'meeting', 'guest', 'pa']
$$;

create table public.hr_pa (
  person_id uuid primary key references public.hr_people(id) on delete cascade,
  rank_date date,
  plan boolean not null default false,
  waiting text not null default '' check (waiting in ('', 'announce', 'order')),
  cond text not null default '' check (cond in ('', 'english', 'degree')),
  topic text check (char_length(topic) <= 500),
  due_override date,
  note text check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  updated_by_name text
);
alter table public.hr_pa enable row level security;
revoke all on public.hr_pa from public, anon, authenticated;
grant select on public.hr_pa to authenticated;
create policy "staff only: hr pa" on public.hr_pa as restrictive for select to authenticated using ((select private.is_staff()));
create policy "own or pa job: hr pa" on public.hr_pa for select to authenticated using (
  (select private.hr_job('pa')) or person_id in (select h.id from public.hr_people h where h.user_id = (select auth.uid())));
create trigger zz_readonly_guard before insert or update or delete on public.hr_pa for each statement execute function private.readonly_guard();

create table public.hr_pa_rounds (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  at_time text check (at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  title text not null check (char_length(title) between 1 and 120),
  place text check (char_length(place) <= 120),
  people uuid[] not null default '{}' check (cardinality(people) <= 60),
  by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hr_pa_rounds_day on public.hr_pa_rounds (day);
alter table public.hr_pa_rounds enable row level security;
revoke all on public.hr_pa_rounds from public, anon, authenticated;
grant select on public.hr_pa_rounds to authenticated;
create policy "staff only: hr pa rounds" on public.hr_pa_rounds as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff read: hr pa rounds" on public.hr_pa_rounds for select to authenticated using (true);
create trigger zz_readonly_guard before insert or update or delete on public.hr_pa_rounds for each statement execute function private.readonly_guard();

-- a government teacher from คศ.1 up (ครูผู้ช่วย not yet)
create or replace function private.hr_pa_eligible(p_person uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select h.staff_type = 'teacher_gov' and h.active
      and coalesce(h.academic_rank, '') not like '%ครูผู้ช่วย%' and coalesce(h.position, '') not like '%ครูผู้ช่วย%'
    from public.hr_people h where h.id = p_person), false)
$$;
revoke all on function private.hr_pa_eligible(uuid) from public, anon, authenticated;

create or replace function public.hr_pa_save(p jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_job boolean := private.hr_job('pa');
  v_by text := private.hr_me_name();
  v_person uuid;
  v_rank date := nullif(p ->> 'rank_date', '')::date;
  v_old public.hr_pa;
begin
  if not private.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if v_job and nullif(p ->> 'person_id', '') is not null then
    v_person := (p ->> 'person_id')::uuid;
    if not exists (select 1 from public.hr_people h where h.id = v_person) then raise exception 'ไม่พบบุคลากรนี้'; end if;
  else
    select h.id into v_person from public.hr_people h where h.user_id = auth.uid();
    if v_person is null then raise exception 'ยังไม่มีข้อมูลของคุณในทะเบียนบุคลากร'; end if;
    if not private.hr_pa_eligible(v_person) then raise exception 'กรอกได้เฉพาะข้าราชการครูตั้งแต่ คศ.1 ขึ้นไป' using errcode = '42501'; end if;
  end if;
  if v_rank > (now() at time zone 'Asia/Bangkok')::date then raise exception 'วันที่ได้รับวิทยฐานะเป็นวันในอนาคตไม่ได้'; end if;
  if coalesce(p ->> 'waiting', '') not in ('', 'announce', 'order') or coalesce(p ->> 'cond', '') not in ('', 'english', 'degree') then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if char_length(coalesce(p ->> 'topic', '')) > 500 then raise exception 'หัวข้อยาวเกิน 500 ตัวอักษร'; end if;
  select * into v_old from public.hr_pa where person_id = v_person for update;
  if found and nullif(p ->> 'seen', '') is not null and v_old.updated_at <> (p ->> 'seen')::timestamptz then
    raise exception 'มีคนแก้ไขข้อมูลนี้หลังจากที่คุณเปิด · ปิดแล้วเปิดใหม่' using errcode = 'PT409';
  end if;
  insert into public.hr_pa (person_id, rank_date, plan, waiting, cond, topic, due_override, note, updated_at, updated_by_name)
  values (v_person, v_rank, coalesce((p ->> 'plan')::boolean, false), coalesce(p ->> 'waiting', ''), coalesce(p ->> 'cond', ''),
          nullif(trim(p ->> 'topic'), ''),
          case when v_job then nullif(p ->> 'due_override', '')::date end,
          case when v_job then nullif(left(trim(p ->> 'note'), 500), '') end, now(), v_by)
  on conflict (person_id) do update set rank_date = excluded.rank_date, plan = excluded.plan, waiting = excluded.waiting, cond = excluded.cond,
    topic = excluded.topic,
    due_override = case when v_job then excluded.due_override else public.hr_pa.due_override end,
    note = case when v_job then excluded.note else public.hr_pa.note end,
    updated_at = now(), updated_by_name = v_by;
  if v_job then
    insert into public.hr_history (menu, by_name, action, detail, ref)
      select 'งานส่งเสริม PA', v_by, 'แก้ข้อมูล PA', trim(h.prefix || h.first_name || ' ' || h.last_name), v_person::text from public.hr_people h where h.id = v_person;
  end if;
  return v_person;
end $$;

create or replace function public.hr_pa_round_save(p jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_by text := private.hr_me_name();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_people uuid[];
  v_old uuid[] := '{}';
  v_to uuid[];
begin
  if not private.hr_job('pa') then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(array_agg(x.v::uuid order by x.o), '{}') into v_people
    from (select distinct on (e.v) e.v, e.o from jsonb_array_elements_text(coalesce(p -> 'people', '[]'::jsonb)) with ordinality e(v, o) order by e.v, e.o) x;
  if cardinality(v_people) > 60 then raise exception 'รอบละไม่เกิน 60 คน'; end if;
  if exists (select 1 from unnest(v_people) u where not exists (select 1 from public.hr_people h where h.id = u)) then raise exception 'มีรายชื่อที่ไม่อยู่ในทะเบียน'; end if;
  if nullif(p ->> 'day', '') is null then raise exception 'เลือกวันที่นำเสนอ'; end if;
  if nullif(trim(p ->> 'title'), '') is null then raise exception 'ใส่ชื่อรอบ'; end if;
  if v_id is null then
    insert into public.hr_pa_rounds (day, at_time, title, place, people, by_name)
      values ((p ->> 'day')::date, nullif(p ->> 'at_time', ''), left(trim(p ->> 'title'), 120), nullif(left(trim(p ->> 'place'), 120), ''), v_people, v_by)
      returning id into v_id;
  else
    select people into v_old from public.hr_pa_rounds where id = v_id for update;
    if not found then raise exception 'ไม่พบรอบนี้'; end if;
    update public.hr_pa_rounds set day = (p ->> 'day')::date, at_time = nullif(p ->> 'at_time', ''), title = left(trim(p ->> 'title'), 120),
      place = nullif(left(trim(p ->> 'place'), 120), ''), people = v_people, by_name = v_by, updated_at = now() where id = v_id;
  end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานส่งเสริม PA', v_by, 'จัดรอบนำเสนอ PA', left(trim(p ->> 'title'), 120) || ' · ' || cardinality(v_people) || ' คน', v_id::text);
  select array_agg(distinct h.user_id) into v_to from public.hr_people h
    where h.id = any(v_people) and not (h.id = any(coalesce(v_old, '{}'))) and h.user_id is not null;
  if v_to is not null then
    begin perform private.push_notify(v_to, 'TK HR: มีกำหนดนำเสนอผลงาน PA', 'แตะเพื่อดูวันและลำดับของคุณ', '#/pa', 'hr-pa');
    exception when others then null; end;
  end if;
  return v_id;
end $$;

create or replace function public.hr_pa_round_delete(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_by text := private.hr_me_name(); v_t text;
begin
  if not private.hr_job('pa') then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.hr_pa_rounds where id = p_id returning title into v_t;
  if v_t is null then raise exception 'ไม่พบรอบนี้'; end if;
  insert into public.hr_history (menu, by_name, action, detail, ref) values ('งานส่งเสริม PA', v_by, 'ลบรอบนำเสนอ PA', v_t, p_id::text);
end $$;

revoke all on function public.hr_pa_save(jsonb) from public, anon;
revoke all on function public.hr_pa_round_save(jsonb) from public, anon;
revoke all on function public.hr_pa_round_delete(uuid) from public, anon;
grant execute on function public.hr_pa_save(jsonb) to authenticated;
grant execute on function public.hr_pa_round_save(jsonb) to authenticated;
grant execute on function public.hr_pa_round_delete(uuid) to authenticated;
