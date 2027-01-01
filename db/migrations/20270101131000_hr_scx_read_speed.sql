-- TK HR: hr_scx_read, speed. private.hr_scx_grid again, with the day list (ds), today (t) and the per-day rows (r) as materialized CTEs.
-- Without that, the planner copied the day expressions (holiday / offday / import-range subqueries and private.hr_bkk_today()) into every
-- place they are used and ran them per row: hr_scx_summary for 300 codes × 31 days took ≈ 0.9 s; with it ≈ 50 ms. Same logic and results.
create or replace function private.hr_scx_grid(p_d1 date, p_d2 date, p_codes text[], p_today date default null)
returns table(code text, day date, counted boolean, st text, late_min int, in_time time, out_time time, in_dev text, out_dev text,
  lv_kind text, lv_form text, lv_amt numeric, lv_unit text, flags text[])
language sql stable set search_path = '' as $$
  with t as materialized (select coalesce(p_today, private.hr_bkk_today()) today),
  cs as (
    select x.code, h.id person_id, h.user_id, coalesce(h.active, true) active, coalesce(h.scan_exempt, false) exempt, k.first_day, k.last_day
    from (select distinct u.c code from unnest(p_codes) u(c) where u.c is not null) x
    left join public.hr_people h on h.scx_code = x.code
    left join public.hr_scx_codes k on k.code = x.code
  ),
  ds as materialized (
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
  r as materialized (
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
