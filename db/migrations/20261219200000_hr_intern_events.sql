-- hr_intern_events (19 Dec 2026, user: "เพิ่มวันหยุดหรือกิจกรรมพิเศษในปฏิทินให้น้องได้เห็น · เชื่อมกับวิชาการไว้ก่อน แต่ผมลบ เพิ่ม แก้ได้
--   · การเพิ่ม ลบ แสดงเฉพาะในกลุ่มงานฝึกประสบการณ์ · วิชาการบอก 28 สอนออนไลน์ ผมเปลี่ยนเป็นสอนออนไซต์ น้องเห็นตามผม แต่วิชาการยังคงเดิม")
-- The student teachers' calendar = THK-Academic's acad_events (read only, never changed here) + a TK HR layer:
--   a row with src_id = an academic event replaces it for the student teachers (edited), or hides it (hidden = true);
--   a row without src_id = an own holiday / special day. Deleting a layer row = the academic event shows again.
-- Holiday-kind days of the merged calendar (and hr_holidays as before) are not workdays for the student teachers' score / approved leave.

create table public.hr_intern_events (
  id uuid primary key default gen_random_uuid(),
  src_id uuid unique,                                   -- acad_events.id it replaces / hides (no FK: another site's table)
  title text not null check (char_length(title) between 1 and 150),
  start_date date not null,
  end_date date not null,
  kind text not null default 'other' check (kind in ('holiday', 'online', 'onsite', 'activity', 'exam', 'meeting', 'other')),
  place text check (place is null or char_length(place) <= 150),
  detail text check (detail is null or char_length(detail) <= 1000),
  hidden boolean not null default false,
  by_user uuid, by_name text,
  at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date and end_date - start_date <= 366),
  check (not hidden or src_id is not null)
);
create index hr_intern_events_dates on public.hr_intern_events (start_date, end_date);
alter table public.hr_intern_events enable row level security;
revoke all on public.hr_intern_events from anon, authenticated;
grant select on public.hr_intern_events to authenticated;
create policy "staff only: hr intern events" on public.hr_intern_events as restrictive for select to authenticated using ((select private.is_staff()));
create policy "intern job: hr intern events" on public.hr_intern_events for select to authenticated using ((select private.hr_job('intern')));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_events for each statement execute function private.readonly_guard();

-- the merged calendar (definer: student teachers cannot read acad_events themselves)
create function private.hr_intern_cal(p_from date, p_to date)
returns table (id uuid, src_id uuid, title text, start_date date, end_date date, kind text, place text, detail text, origin text, hidden boolean, acad_title text, acad_kind text, by_name text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.id, a.title, a.start_date, a.end_date, a.kind, a.place, a.detail, 'acad', false, a.title, a.kind, a.by_name
    from public.acad_events a
   where a.start_date <= p_to and a.end_date >= p_from
     and not exists (select 1 from public.hr_intern_events o where o.src_id = a.id)
  union all
  select o.id, o.src_id, o.title, o.start_date, o.end_date, o.kind, o.place, o.detail, case when o.src_id is null then 'hr' else 'edit' end, o.hidden,
         a.title, a.kind, o.by_name
    from public.hr_intern_events o left join public.acad_events a on a.id = o.src_id
   where o.start_date <= p_to and o.end_date >= p_from
$$;
revoke all on function private.hr_intern_cal(date, date) from public, anon, authenticated;

-- a day off for the student teachers: hr_holidays (งานการลา) or a holiday of the merged calendar
create function private.hr_intern_offday(d date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hr_holidays h where h.day = d)
      or exists (select 1 from public.hr_intern_events o where not o.hidden and o.kind = 'holiday' and d between o.start_date and o.end_date)
      or exists (select 1 from public.acad_events a where a.kind = 'holiday' and d between a.start_date and a.end_date
                   and not exists (select 1 from public.hr_intern_events o where o.src_id = a.id))
$$;
revoke all on function private.hr_intern_offday(date) from public, anon, authenticated;

-- what the page reads: student teachers (own period) and staff; hidden rows + the academic original only for the intern job
create function public.hr_intern_calendar(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_job boolean := private.hr_job('intern');
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if private.hr_my_intern() is null and not private.is_staff() then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'src', c.src_id, 'title', c.title, 'start_date', c.start_date, 'end_date', c.end_date,
      'kind', c.kind, 'place', c.place, 'detail', c.detail, 'origin', c.origin, 'hidden', c.hidden)
      || case when v_job then jsonb_build_object('acad_title', c.acad_title, 'acad_kind', c.acad_kind, 'by_name', c.by_name) else '{}'::jsonb end
      order by c.start_date, c.title)
    from private.hr_intern_cal(p_from, p_to) c where v_job or not c.hidden), '[]'::jsonb);
end $$;
revoke all on function public.hr_intern_calendar(date, date) from public, anon;
grant execute on function public.hr_intern_calendar(date, date) to authenticated;

-- add / edit (p.id = own layer row; p.src = an academic event to replace or hide; p.hidden = hide it from the student teachers)
create function public.hr_intern_event_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p ->> 'id', '')::uuid; v_src uuid := nullif(p ->> 'src', '')::uuid; v_hide boolean := coalesce((p ->> 'hidden')::boolean, false);
  v_title text := btrim(coalesce(p ->> 'title', '')); v_kind text := coalesce(nullif(p ->> 'kind', ''), 'other');
  v_place text := nullif(btrim(coalesce(p ->> 'place', '')), ''); v_detail text := nullif(btrim(coalesce(p ->> 'detail', '')), '');
  v_s date; v_e date; a public.acad_events; v_by text := private.hr_me_name();
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  begin v_s := (p ->> 'start_date')::date; v_e := coalesce(nullif(p ->> 'end_date', '')::date, v_s);
  exception when others then raise exception 'วันที่ไม่ถูกต้อง'; end;
  if v_id is not null then select o.src_id into v_src from public.hr_intern_events o where o.id = v_id;
    if not found then raise exception 'ไม่พบรายการนี้'; end if; end if;
  if v_src is not null then
    if v_id is null then select o.id into v_id from public.hr_intern_events o where o.src_id = v_src; end if;   -- one layer row per academic event
    select * into a from public.acad_events where id = v_src;
    if not found then raise exception 'ไม่พบกิจกรรมของวิชาการนี้'; end if;
    if v_hide then v_title := a.title; v_kind := a.kind; v_s := a.start_date; v_e := a.end_date; v_place := a.place; v_detail := a.detail; end if;
  elsif v_hide then raise exception 'ซ่อนได้เฉพาะกิจกรรมของวิชาการ';
  end if;
  if v_s is null then raise exception 'เลือกวันที่'; end if;
  if v_e < v_s then raise exception 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม'; end if;
  if v_e - v_s > 366 then raise exception 'ช่วงวันที่ยาวเกิน 1 ปี'; end if;
  if char_length(v_title) not between 1 and 150 then raise exception 'ใส่ชื่อวันหยุด / กิจกรรม (ไม่เกิน 150 ตัวอักษร)'; end if;
  if v_kind not in ('holiday', 'online', 'onsite', 'activity', 'exam', 'meeting', 'other') then raise exception 'ประเภทไม่ถูกต้อง'; end if;
  if char_length(coalesce(v_place, '')) > 150 or char_length(coalesce(v_detail, '')) > 1000 then raise exception 'สถานที่ / รายละเอียดยาวเกินไป'; end if;
  insert into public.hr_intern_events as o (id, src_id, title, start_date, end_date, kind, place, detail, hidden, by_user, by_name)
    values (coalesce(v_id, gen_random_uuid()), v_src, v_title, v_s, v_e, v_kind, v_place, v_detail, v_hide, auth.uid(), v_by)
    on conflict (id) do update set title = excluded.title, start_date = excluded.start_date, end_date = excluded.end_date, kind = excluded.kind,
      place = excluded.place, detail = excluded.detail, hidden = excluded.hidden, by_user = excluded.by_user, by_name = excluded.by_name, updated_at = now()
    returning o.id into v_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', v_by,
      case when v_hide then 'ซ่อนกิจกรรมวิชาการจากนักศึกษา' when v_src is not null then 'แก้กิจกรรมวิชาการ (เฉพาะนักศึกษา)' else 'บันทึกวันหยุด / กิจกรรมนักศึกษา' end,
      v_title || ' · ' || to_char(v_s, 'YYYY-MM-DD') || case when v_e <> v_s then ' – ' || to_char(v_e, 'YYYY-MM-DD') else '' end, v_id::text);
  return v_id;
end $$;
revoke all on function public.hr_intern_event_save(jsonb) from public, anon;
grant execute on function public.hr_intern_event_save(jsonb) to authenticated;

-- delete a layer row (an edited / hidden academic event shows its original again)
create function public.hr_intern_event_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.hr_intern_events;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  delete from public.hr_intern_events where id = p_id returning * into o;
  if not found then raise exception 'ไม่พบรายการนี้'; end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(),
      case when o.src_id is null then 'ลบวันหยุด / กิจกรรมนักศึกษา' else 'คืนกิจกรรมวิชาการตามเดิม' end,
      o.title || ' · ' || to_char(o.start_date, 'YYYY-MM-DD'), p_id::text);
end $$;
revoke all on function public.hr_intern_event_delete(uuid) from public, anon;
grant execute on function public.hr_intern_event_delete(uuid) to authenticated;

-- holidays drawn on the calendars + used for expected days = hr_holidays + holiday days of the merged calendar
create or replace function public.hr_intern_holidays(p_from date, p_to date)
 returns table(day date, name text)
 language plpgsql stable security definer set search_path to ''
as $function$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if v_id is not null then
    select * into v_i from public.hr_interns where id = v_id;
    p_from := greatest(p_from, coalesce(v_i.start_date, p_from));
    p_to := least(p_to, coalesce(v_i.end_date, p_to));
  elsif not private.is_staff() then
    raise exception 'ไม่มีสิทธิ์' using errcode = '42501';
  end if;
  return query
    select x.day, min(x.name) from (
      select h.day, h.name from public.hr_holidays h where h.day between p_from and p_to
      union all
      select g::date, c.title from private.hr_intern_cal(p_from, p_to) c
        cross join lateral generate_series(greatest(c.start_date, p_from)::timestamp, least(c.end_date, p_to)::timestamp, interval '1 day') g
       where c.kind = 'holiday' and not c.hidden
    ) x group by x.day order by x.day;
end $function$;

-- score and approved leave: the same days off
do $$
declare s text;
begin
  select pg_get_functiondef('private.hr_intern_score(uuid)'::regprocedure) into s;
  if position('not exists (select 1 from public.hr_holidays h where h.day = g::date)' in s) = 0 then raise exception 'hr_intern_score: holiday check not found'; end if;
  execute replace(s, 'not exists (select 1 from public.hr_holidays h where h.day = g::date)', 'not private.hr_intern_offday(g::date)');
  select pg_get_functiondef('public.hr_intern_leave_act(uuid, text, text)'::regprocedure) into s;
  if position('not exists (select 1 from public.hr_holidays h where h.day = d::date)' in s) = 0 then raise exception 'hr_intern_leave_act: holiday check not found'; end if;
  execute replace(s, 'not exists (select 1 from public.hr_holidays h where h.day = d::date)', 'not private.hr_intern_offday(d::date)');
end $$;
