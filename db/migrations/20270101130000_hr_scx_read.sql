-- TK HR: มา-ลา-สาย จาก School Connex — reading (spec docs/specs/2027-01-01-attendance-scx-design.md, "Per-day result" and "Rights").
-- Per-day results are computed on read by private.hr_scx_grid and exposed by hr_scx_days (one person, calendar), hr_scx_summary
-- (totals per person) and hr_scx_leaves_of (one person's SCX leaves). Readers = private.hr_leave_reader(); everyone else reads only
-- the code of their own registry row (hr_people.user_id = auth.uid()), whatever they pass.
-- Also re-creates the two import RPCs of hr_scx with hardenings (everything else identical): lm checked with a regex before the cast
-- (bad values = 22023), the leave key built with to_char(…, 'YYYY-MM-DD') (independent of DateStyle; the tables held 0 rows when
-- this was applied, so no stored key changes), the codes' first / last day clamped into p_d1..p_d2, and one advisory lock
-- (hashtext('hr_scx_import')) per call so two imports never interleave.

-- 4 (re-created) import the time file: the days d1..d2 are replaced (delete then insert), other days untouched.
-- p_rows [{c, d, i, lm, o, di, do}] (i / o 'HH:MM' or null, lm 0–600 or null; a day with neither is not sent)
-- p_codes [{c, n, dp, f, l}] = every person in the file with the first / last day label seen (blank days included)
create or replace function public.hr_scx_import_scans(p_d1 date, p_d2 date, p_rows jsonb, p_codes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_rows int; v_people int;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('hr_scx_import'));
  if p_d1 is null or p_d2 is null or p_d2 < p_d1 or p_d2 - p_d1 > 62 then
    raise exception 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 63 วันต่อครั้ง)' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 3000 then
    raise exception 'ข้อมูลเวลาไม่ถูกต้อง (ไม่เกิน 3,000 แถวต่อครั้ง)' using errcode = '22023'; end if;
  if jsonb_typeof(p_codes) is distinct from 'array' or jsonb_array_length(p_codes) > 2000 then
    raise exception 'รายชื่อรหัสไม่ถูกต้อง' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where not coalesce(
       jsonb_typeof(e) = 'object'
       and (e ->> 'c') ~ '^[0-9]{5}$'
       and (e ->> 'd') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and coalesce(jsonb_typeof(e -> 'i'), 'null') in ('null', 'string') and coalesce(jsonb_typeof(e -> 'o'), 'null') in ('null', 'string')
       and coalesce(e ->> 'i', '00:00') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       and coalesce(e ->> 'o', '00:00') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       and (e ->> 'i' is not null or e ->> 'o' is not null)
       and coalesce(jsonb_typeof(e -> 'lm'), 'null') in ('null', 'number')
       and (e ->> 'lm' is null or coalesce(case when e ->> 'lm' ~ '^[0-9]{1,3}$' then (e ->> 'lm')::int end, 601) <= 600), false)) then
    raise exception 'มีแถวเวลาที่รูปแบบไม่ถูกต้อง' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where (e ->> 'd')::date not between p_d1 and p_d2) then
    raise exception 'มีแถวเวลาที่อยู่นอกช่วงวันที่ของไฟล์' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e group by e ->> 'c', e ->> 'd' having count(*) > 1) then
    raise exception 'มีรหัสและวันที่ซ้ำกันในไฟล์' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_codes) e where not coalesce(
       jsonb_typeof(e) = 'object'
       and (e ->> 'c') ~ '^[0-9]{5}$'
       and coalesce(nullif(e ->> 'f', ''), '2000-01-01') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and coalesce(nullif(e ->> 'l', ''), '2000-01-01') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', false)) then
    raise exception 'มีรหัสบุคลากรที่รูปแบบไม่ถูกต้อง' using errcode = '22023'; end if;

  delete from public.hr_scx_scans where day between p_d1 and p_d2;
  insert into public.hr_scx_scans (code, day, in_time, late_min, out_time, in_dev, out_dev, import_id)
    select e ->> 'c', (e ->> 'd')::date, (e ->> 'i')::time, (e ->> 'lm')::int, (e ->> 'o')::time,
           nullif(left(coalesce(e ->> 'di', ''), 60), ''), nullif(left(coalesce(e ->> 'do', ''), 60), ''), v_id
    from jsonb_array_elements(p_rows) e;
  get diagnostics v_rows = row_count;

  -- codes: from the list, plus any code that only appears in the rows; first / last day only widen
  insert into public.hr_scx_codes as x (code, name, dept, first_day, last_day)
    select c, left(max(n), 200), left(max(dp), 200), least(greatest(min(f), p_d1), p_d2), greatest(least(max(l), p_d2), p_d1)
    from (
      select e ->> 'c' c, coalesce(e ->> 'n', '') n, coalesce(e ->> 'dp', '') dp, nullif(e ->> 'f', '')::date f, nullif(e ->> 'l', '')::date l
        from jsonb_array_elements(p_codes) e
      union all
      select e ->> 'c', '', '', (e ->> 'd')::date, (e ->> 'd')::date from jsonb_array_elements(p_rows) e
    ) s group by c
  on conflict (code) do update set
    name = coalesce(nullif(excluded.name, ''), x.name),
    dept = coalesce(nullif(excluded.dept, ''), x.dept),
    first_day = least(x.first_day, excluded.first_day),
    last_day = greatest(x.last_day, excluded.last_day),
    updated_at = now();

  select count(*) into v_people from (
    select e ->> 'c' from jsonb_array_elements(p_codes) e union select e ->> 'c' from jsonb_array_elements(p_rows) e) s;
  insert into public.hr_scx_imports (id, by_name, kind, d1, d2, rows, people, removed)
    values (v_id, private.hr_me_name(), 'scan', p_d1, p_d2, v_rows, v_people, 0);
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานการลา', private.hr_me_name(), 'นำเข้าเวลาสแกน School Connex',
      to_char(p_d1, 'DD/MM/') || (extract(year from p_d1)::int + 543) || '–' || to_char(p_d2, 'DD/MM/') || (extract(year from p_d2)::int + 543)
        || ' · ' || v_rows || ' แถว · ' || v_people || ' คน', v_id::text);
  return jsonb_build_object('rows', v_rows, 'people', v_people);
end $$;
revoke all on function public.hr_scx_import_scans(date, date, jsonb, jsonb) from public, anon;
grant execute on function public.hr_scx_import_scans(date, date, jsonb, jsonb) to authenticated;

-- 5 (re-created) import the leave file (approved leaves only, as SCX lists them).
-- p_rows [{c, form, d1, d2, amt, unit, kind, proof, filed, appr, by}]; p_d1 / p_d2 = the file's own title range.
-- key = md5(code | d1 | d2 | form | kind | amt | filed | n), n = occurrence number of an otherwise identical row in this batch
-- (two hourly leaves filed the same day stay two). Upsert by key; then remove stored leaves whose start OR end is inside
-- p_d1..p_d2 (SCX's own range rule) and whose key is not in this batch = cancelled in SCX. A leave that only overlaps the
-- range (starts before and ends after) is not listed by SCX for this range and is never removed here.
create or replace function public.hr_scx_import_leaves(p_d1 date, p_d2 date, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_k jsonb; v_all int; v_kept int; v_removed int; v_people int;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('hr_scx_import'));
  if p_d1 is null or p_d2 is null or p_d2 < p_d1 or p_d2 - p_d1 > 400 then
    raise exception 'ช่วงวันที่ไม่ถูกต้อง' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'ข้อมูลใบลาไม่ถูกต้อง (ไม่เกิน 1,000 แถวต่อครั้ง)' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where not coalesce(
       jsonb_typeof(e) = 'object'
       and (e ->> 'c') ~ '^[0-9]{5}$'
       and (e ->> 'd1') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and (e ->> 'd2') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and char_length(e ->> 'form') between 1 and 40
       and char_length(e ->> 'kind') between 1 and 60
       and (e ->> 'unit') in ('day', 'hour')
       and jsonb_typeof(e -> 'amt') = 'number' and (e ->> 'amt')::numeric between 0 and 9999.99
       and coalesce(jsonb_typeof(e -> 'proof'), 'null') in ('null', 'boolean')
       and coalesce(nullif(e ->> 'filed', ''), '2000-01-01') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and coalesce(nullif(e ->> 'appr', ''), '2000-01-01') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', false)) then
    raise exception 'มีแถวใบลาที่รูปแบบไม่ถูกต้อง' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where (e ->> 'd2')::date < (e ->> 'd1')::date) then
    raise exception 'มีใบลาที่วันสิ้นสุดก่อนวันเริ่ม' using errcode = '22023'; end if;

  select coalesce(jsonb_agg(to_jsonb(k) || jsonb_build_object('key', md5(concat_ws('|', k.c, to_char(k.d1, 'YYYY-MM-DD'), to_char(k.d2, 'YYYY-MM-DD'), k.form, k.kind, k.amt, to_char(k.filed, 'YYYY-MM-DD'), k.n)))), '[]'::jsonb)
    into v_k
    from (
      select r.*, row_number() over (partition by r.c, r.d1, r.d2, r.form, r.kind, r.amt, r.filed order by r.ord) n
      from (
        select e ->> 'c' c, (e ->> 'd1')::date d1, (e ->> 'd2')::date d2, e ->> 'form' form, e ->> 'kind' kind,
               (e ->> 'amt')::numeric(6,2) amt, e ->> 'unit' unit, coalesce((e ->> 'proof')::boolean, false) proof,
               nullif(e ->> 'filed', '')::date filed, nullif(e ->> 'appr', '')::date appr,
               nullif(left(coalesce(e ->> 'by', ''), 300), '') appr_by, t.ord
        from jsonb_array_elements(p_rows) with ordinality t(e, ord)
      ) r
    ) k;
  v_all := jsonb_array_length(v_k);
  select count(*) into v_kept from public.hr_scx_leaves l where l.key in (select x ->> 'key' from jsonb_array_elements(v_k) x);

  insert into public.hr_scx_leaves as l (key, code, form, d1, d2, amt, unit, kind, proof, filed_on, approved_on, approvers, import_id)
    select x ->> 'key', x ->> 'c', x ->> 'form', (x ->> 'd1')::date, (x ->> 'd2')::date, (x ->> 'amt')::numeric(6,2), x ->> 'unit', x ->> 'kind',
           (x ->> 'proof')::boolean, (x ->> 'filed')::date, (x ->> 'appr')::date, x ->> 'appr_by', v_id
    from jsonb_array_elements(v_k) x
  on conflict (key) do update set
    unit = excluded.unit, proof = excluded.proof, approved_on = excluded.approved_on, approvers = excluded.approvers,
    import_id = excluded.import_id, updated_at = now();

  delete from public.hr_scx_leaves l
    where (l.d1 between p_d1 and p_d2 or l.d2 between p_d1 and p_d2)
      and not exists (select 1 from jsonb_array_elements(v_k) x where x ->> 'key' = l.key);
  get diagnostics v_removed = row_count;

  select count(distinct x ->> 'c') into v_people from jsonb_array_elements(v_k) x;
  insert into public.hr_scx_imports (id, by_name, kind, d1, d2, rows, people, removed)
    values (v_id, private.hr_me_name(), 'leave', p_d1, p_d2, v_all, v_people, v_removed);
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานการลา', private.hr_me_name(), 'นำเข้าใบลา School Connex',
      to_char(p_d1, 'DD/MM/') || (extract(year from p_d1)::int + 543) || '–' || to_char(p_d2, 'DD/MM/') || (extract(year from p_d2)::int + 543)
        || ' · ใหม่ ' || (v_all - v_kept) || ' · เดิม ' || v_kept || ' · ลบ ' || v_removed, v_id::text);
  return jsonb_build_object('added', v_all - v_kept, 'kept', v_kept, 'removed', v_removed);
end $$;
revoke all on function public.hr_scx_import_leaves(date, date, jsonb) from public, anon;
grant execute on function public.hr_scx_import_leaves(date, date, jsonb) to authenticated;

-- 6 the per-day result (spec "Per-day result"), computed on read, never stored. Not callable by users: the RPCs below decide whose codes.
-- Counted day = Mon–Fri, not hr_holidays, not an offday of kind break / event, inside some imported scan range (hr_scx_imports kind scan),
-- not after today (Bangkok), inside hr_scx_codes.first_day..last_day of the code, and the linked person active (an unlinked code counts on
-- its own window). Rows: every counted day, plus non-counted days that have a scan (st off, counted false); other days are not returned.
-- First match wins: full-day SCX leave (leave, flag scan_on_leave when scanned) → online offday (online) → scan_exempt (exempt) →
-- half-day / hourly SCX leave (flags half_am / half_pm / hours; no scan at all = half, today = wait; "เช้า" excuses late and a missing
-- scan-in, "บ่าย" excuses a missing scan-out, hourly excuses nothing) → scan-in (late when late_min > 0, else came; no scan-out = no_out,
-- today out_wait) → scan-out only (no_in) → approved TK HR leave of the linked person (tkhr, flag half_am / half_pm for a half day) →
-- today wait, else none. lv_*: the SCX leave of the day (full first), else the TK HR leave (lv_form null, lv_kind = hr_leaves.kind,
-- lv_amt = hr_leaves.days, lv_unit 'day'). late_min is SCX's number as printed (also on a day whose lateness a morning leave excuses).
-- p_today is for the rolled-back check only (null = private.hr_bkk_today()).
-- statuses: leave online exempt half late came no_in tkhr wait none off
-- flags: no_out out_wait scan_on_leave half_am half_pm hours
create or replace function private.hr_scx_grid(p_d1 date, p_d2 date, p_codes text[], p_today date default null)
returns table(code text, day date, counted boolean, st text, late_min int, in_time time, out_time time, in_dev text, out_dev text,
  lv_kind text, lv_form text, lv_amt numeric, lv_unit text, flags text[])
language sql stable set search_path = '' as $$
  with t as (select coalesce(p_today, private.hr_bkk_today()) today),
  cs as (
    select x.code, h.id person_id, h.user_id, coalesce(h.active, true) active, coalesce(h.scan_exempt, false) exempt, k.first_day, k.last_day
    from (select distinct u.c code from unnest(p_codes) u(c) where u.c is not null) x
    left join public.hr_people h on h.scx_code = x.code
    left join public.hr_scx_codes k on k.code = x.code
  ),
  ds as (
    select g.d as day,
      extract(isodow from g.d) <= 5
        and not exists (select 1 from public.hr_holidays ho where ho.day = g.d)
        and not exists (select 1 from public.hr_scx_offdays o where o.kind in ('break', 'event') and g.d between o.d1 and o.d2)
        and exists (select 1 from public.hr_scx_imports i where i.kind = 'scan' and g.d between i.d1 and i.d2)
        and g.d <= t.today as base,
      exists (select 1 from public.hr_scx_offdays o where o.kind = 'online' and g.d between o.d1 and o.d2) online,
      g.d = t.today is_today
    from t, lateral (select gs::date d from generate_series(p_d1, p_d2, interval '1 day') gs) g
  ),
  lv as (
    select l.code, g.d as day, l.id, l.d1, l.kind, l.form, l.amt, l.unit,
      (l.unit = 'hour' or l.form like '%ชั่วโมง%') hourly,
      (l.unit = 'day' and l.form not like '%ชั่วโมง%' and l.form like '%ครึ่งวัน%') half,
      case when l.unit = 'day' and l.form not like '%ชั่วโมง%' and l.form like '%ครึ่งวัน%' then
        case when l.form like '%เช้า%' then 'am' when l.form like '%บ่าย%' then 'pm' end end side
    from public.hr_scx_leaves l
    cross join lateral (select gs::date d from generate_series(greatest(l.d1, p_d1), least(l.d2, p_d2), interval '1 day') gs) g
    where l.code = any (p_codes) and l.d1 <= p_d2 and l.d2 >= p_d1
  ),
  fl as (select distinct on (v.code, v.day) v.* from lv v where not v.hourly and not v.half order by v.code, v.day, v.d1, v.id),
  pl as (select distinct on (v.code, v.day) v.* from lv v where v.hourly or v.half order by v.code, v.day, v.hourly, v.d1, v.id),
  tk as (
    select distinct on (c.code, g.d) c.code, g.d as day, l.kind, l.half, l.days
    from cs c
    join public.hr_leaves l on l.status = 'approved' and l.start_date <= p_d2 and l.end_date >= p_d1
      and (l.person_id = c.person_id or (c.user_id is not null and l.user_id = c.user_id))
    cross join lateral (select gs::date d from generate_series(greatest(l.start_date, p_d1), least(l.end_date, p_d2), interval '1 day') gs) g
    where c.person_id is not null
    order by c.code, g.d, l.start_date, l.id
  ),
  b as (
    select c.code, d.day, d.is_today, d.online, c.exempt,
      (d.base and c.active and c.first_day is not null and d.day between c.first_day and coalesce(c.last_day, c.first_day)) counted,
      s.in_time, s.late_min, s.out_time, s.in_dev, s.out_dev, (s.code is not null) has_scan,
      f.kind f_kind, f.form f_form, f.amt f_amt, f.unit f_unit,
      (p.code is not null) has_p, p.kind p_kind, p.form p_form, p.amt p_amt, p.unit p_unit, p.hourly p_hourly, p.side p_side,
      k.kind k_kind, k.half k_half, k.days k_days
    from cs c
    cross join ds d
    left join public.hr_scx_scans s on s.code = c.code and s.day = d.day
    left join fl f on f.code = c.code and f.day = d.day
    left join pl p on p.code = c.code and p.day = d.day
    left join tk k on k.code = c.code and k.day = d.day
  ),
  r as (
    select b.*,
      case
        when not b.counted then 'off'
        when b.f_kind is not null then 'leave'
        when b.online then 'online'
        when b.exempt then 'exempt'
        when b.has_p and not b.has_scan then case when b.is_today then 'wait' else 'half' end
        when b.in_time is not null then
          case when coalesce(b.late_min, 0) > 0 and b.p_side is distinct from 'am' then 'late' else 'came' end
        when b.out_time is not null then case when b.p_side = 'am' then 'came' else 'no_in' end
        when b.k_kind is not null then 'tkhr'
        when b.is_today then 'wait'
        else 'none'
      end st
    from b
    where b.counted or b.has_scan
  )
  select r.code, r.day, r.counted, r.st, r.late_min, r.in_time, r.out_time, r.in_dev, r.out_dev,
    coalesce(r.f_kind, r.p_kind, r.k_kind),
    case when r.f_kind is not null then r.f_form when r.has_p then r.p_form end,
    case when r.f_kind is not null then r.f_amt when r.has_p then r.p_amt else r.k_days end,
    case when r.f_kind is not null then r.f_unit when r.has_p then r.p_unit when r.k_kind is not null then 'day' end,
    case when not r.counted then '{}'::text[] else array_remove(array[
      case when r.st in ('came', 'late') and r.out_time is null and not r.is_today and r.p_side is distinct from 'pm' then 'no_out' end,
      case when r.st in ('came', 'late') and r.out_time is null and r.is_today and r.p_side is distinct from 'pm' then 'out_wait' end,
      case when r.st = 'leave' and r.has_scan then 'scan_on_leave' end,
      case when r.f_kind is null and ((r.has_p and r.p_side = 'am') or (not r.has_p and r.k_half = 'am')) then 'half_am' end,
      case when r.f_kind is null and ((r.has_p and r.p_side = 'pm') or (not r.has_p and r.k_half = 'pm')) then 'half_pm' end,
      case when r.f_kind is null and r.has_p and r.p_hourly then 'hours' end
    ], null) end
  from r
  order by r.code, r.day
$$;
revoke all on function private.hr_scx_grid(date, date, text[], date) from public, anon, authenticated;

-- 7 whose code: a reader (private.hr_leave_reader()) names it (null = nothing); everyone else gets their own registry row's scx_code
-- whatever they pass. Not callable by users.
create or replace function private.hr_scx_pick(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select case when private.hr_leave_reader() then case when p_code ~ '^[0-9]{5}$' then p_code end
    else (select h.scx_code from public.hr_people h where h.user_id = auth.uid() and h.scx_code is not null limit 1) end
$$;
revoke all on function private.hr_scx_pick(text) from public, anon, authenticated;

-- 8 one person's days (calendar): one json object per grid row, in day order.
-- {code, day 'YYYY-MM-DD', counted, st, late_min, in_time 'HH:MM'|null, out_time, in_dev, out_dev, lv_kind, lv_form, lv_amt, lv_unit, flags []}
create or replace function public.hr_scx_days(p_d1 date, p_d2 date, p_code text default null) returns setof json
language plpgsql stable security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.is_staff() then raise exception 'เฉพาะบุคลากร' using errcode = '42501'; end if;
  if p_d1 is null or p_d2 is null or p_d2 < p_d1 or p_d2 - p_d1 > 400 then
    raise exception 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 400 วัน)' using errcode = '22023'; end if;
  v_code := private.hr_scx_pick(p_code);
  if v_code is null then return; end if;
  return query
    select json_build_object('code', g.code, 'day', to_char(g.day, 'YYYY-MM-DD'), 'counted', g.counted, 'st', g.st, 'late_min', g.late_min,
      'in_time', to_char(g.in_time, 'HH24:MI'), 'out_time', to_char(g.out_time, 'HH24:MI'), 'in_dev', g.in_dev, 'out_dev', g.out_dev,
      'lv_kind', g.lv_kind, 'lv_form', g.lv_form, 'lv_amt', g.lv_amt, 'lv_unit', g.lv_unit, 'flags', to_json(g.flags))
    from private.hr_scx_grid(p_d1, p_d2, array[v_code]) g
    order by g.day;
end $$;
revoke all on function public.hr_scx_days(date, date, text) from public, anon;
grant execute on function public.hr_scx_days(date, date, text) to authenticated;

-- 9 one person's SCX leaves overlapping the range (the calendar's list; the detail text is never stored).
-- {id, form, d1, d2, amt, unit, kind, proof, filed, appr} (dates 'YYYY-MM-DD'), ordered by d1.
create or replace function public.hr_scx_leaves_of(p_code text, p_d1 date, p_d2 date) returns setof json
language plpgsql stable security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.is_staff() then raise exception 'เฉพาะบุคลากร' using errcode = '42501'; end if;
  if p_d1 is null or p_d2 is null or p_d2 < p_d1 or p_d2 - p_d1 > 400 then
    raise exception 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 400 วัน)' using errcode = '22023'; end if;
  v_code := private.hr_scx_pick(p_code);
  if v_code is null then return; end if;
  return query
    select json_build_object('id', l.id, 'form', l.form, 'd1', to_char(l.d1, 'YYYY-MM-DD'), 'd2', to_char(l.d2, 'YYYY-MM-DD'),
      'amt', l.amt, 'unit', l.unit, 'kind', l.kind, 'proof', l.proof,
      'filed', to_char(l.filed_on, 'YYYY-MM-DD'), 'appr', to_char(l.approved_on, 'YYYY-MM-DD'))
    from public.hr_scx_leaves l
    where l.code = v_code and l.d1 <= p_d2 and l.d2 >= p_d1
    order by l.d1, l.d2, l.id;
end $$;
revoke all on function public.hr_scx_leaves_of(text, date, date) from public, anon;
grant execute on function public.hr_scx_leaves_of(text, date, date) to authenticated;

-- 10 totals per person for a range (month / fiscal year). Readers: every code in hr_scx_codes + every linked person; others: own row only.
-- {last_day, people: [{code, person_id, name, dept, linked, exempt, counted, came, late, late_min, no_out, no_in, none, half, online,
--   leave: {kind: days}, leave_hours, tkhr}]}
-- counted = counted days; came = days with a scan-in (came + late); late / late_min = late days and their minutes; no_out = forgotten
-- scan-out (past days); no_in / none / half / online = days with that status. leave: SCX leave days per kind = counted days covered
-- (full-day 1, a form with "ครึ่งวัน" 0.5; a date under two leaves counts once; exempt and online days count too); leave_hours = hourly
-- leaves (unit hour or form "ชั่วโมง") summed once per leave whose first day is a counted day; tkhr = counted days under an approved TK HR
-- leave and no SCX leave (half day 0.5). last_day = the latest day of any imported scan range.
create or replace function public.hr_scx_summary(p_d1 date, p_d2 date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_codes text[]; v_people jsonb;
begin
  if not private.is_staff() then raise exception 'เฉพาะบุคลากร' using errcode = '42501'; end if;
  if p_d1 is null or p_d2 is null or p_d2 < p_d1 or p_d2 - p_d1 > 400 then
    raise exception 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 400 วัน)' using errcode = '22023'; end if;
  if private.hr_leave_reader() then
    v_codes := array(select k.code from public.hr_scx_codes k union select h.scx_code from public.hr_people h where h.scx_code is not null);
  else
    v_codes := array(select h.scx_code from public.hr_people h where h.user_id = auth.uid() and h.scx_code is not null limit 1);
  end if;

  with g as materialized (select * from private.hr_scx_grid(p_d1, p_d2, v_codes)),
  per as (
    select g.code,
      count(*) filter (where g.counted) counted,
      count(*) filter (where g.counted and g.st in ('came', 'late')) came,
      count(*) filter (where g.counted and g.st = 'late') late,
      coalesce(sum(g.late_min) filter (where g.counted and g.st = 'late'), 0) late_min,
      count(*) filter (where g.counted and 'no_out' = any (g.flags)) no_out,
      count(*) filter (where g.counted and g.st = 'no_in') no_in,
      count(*) filter (where g.counted and g.st = 'none') as none,
      count(*) filter (where g.counted and g.st = 'half') half,
      count(*) filter (where g.counted and g.st = 'online') online,
      coalesce(sum(case when g.flags && array['half_am', 'half_pm'] then 0.5 else 1 end)
        filter (where g.counted and g.lv_form is null and g.lv_kind is not null), 0) tkhr
    from g group by g.code
  ),
  lvd as (
    select x.code, jsonb_object_agg(x.kind, x.days) leave
    from (
      select g.code, g.lv_kind kind, sum(case when g.lv_form like '%ครึ่งวัน%' then 0.5 else 1 end) days
      from g
      where g.counted and g.lv_form is not null and not ('hours' = any (g.flags))
      group by g.code, g.lv_kind
    ) x group by x.code
  ),
  hrs as (
    select l.code, sum(l.amt) hours
    from public.hr_scx_leaves l
    where l.code = any (v_codes) and l.d1 between p_d1 and p_d2 and (l.unit = 'hour' or l.form like '%ชั่วโมง%')
      and exists (select 1 from g where g.code = l.code and g.day = l.d1 and g.counted)
    group by l.code
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'code', c.code, 'person_id', h.id,
      'name', case when h.id is not null then trim(coalesce(h.prefix, '') || coalesce(h.first_name, '') || ' ' || coalesce(h.last_name, '')) else coalesce(k.name, '') end,
      'dept', coalesce(nullif(h.dept, ''), k.dept, ''),
      'linked', h.id is not null, 'exempt', coalesce(h.scan_exempt, false),
      'counted', coalesce(p.counted, 0), 'came', coalesce(p.came, 0), 'late', coalesce(p.late, 0), 'late_min', coalesce(p.late_min, 0),
      'no_out', coalesce(p.no_out, 0), 'no_in', coalesce(p.no_in, 0), 'none', coalesce(p.none, 0), 'half', coalesce(p.half, 0),
      'online', coalesce(p.online, 0), 'leave', coalesce(v.leave, '{}'::jsonb), 'leave_hours', coalesce(x.hours, 0), 'tkhr', coalesce(p.tkhr, 0))
      order by coalesce(nullif(h.dept, ''), k.dept, ''), c.code), '[]'::jsonb)
    into v_people
  from unnest(v_codes) c(code)
  left join public.hr_people h on h.scx_code = c.code
  left join public.hr_scx_codes k on k.code = c.code
  left join per p on p.code = c.code
  left join lvd v on v.code = c.code
  left join hrs x on x.code = c.code;

  return jsonb_build_object('last_day', (select to_char(max(i.d2), 'YYYY-MM-DD') from public.hr_scx_imports i where i.kind = 'scan'), 'people', v_people);
end $$;
revoke all on function public.hr_scx_summary(date, date) from public, anon;
grant execute on function public.hr_scx_summary(date, date) to authenticated;
