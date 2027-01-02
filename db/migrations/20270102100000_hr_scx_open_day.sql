create or replace function private.hr_scx_grid(p_d1 date, p_d2 date, p_codes text[], p_today date default null)
returns table(code text, day date, counted boolean, st text, late_min int, in_time time, out_time time, in_dev text, out_dev text,
  lv_kind text, lv_form text, lv_amt numeric, lv_unit text, flags text[])
language sql stable set search_path = '' as $$
  -- statuses: leave online exempt half late came no_in tkhr wait none off
  -- flags: no_out out_wait scan_on_leave half_am half_pm hours partial
  with t as materialized (select coalesce(p_today, private.hr_bkk_today()) today),
  cs as (
    select x.code, h.id person_id, h.user_id, coalesce(h.scan_exempt, false) exempt, k.first_day, k.last_day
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
      g.d = t.today is_today,
      g.d < t.today and coalesce((select (i.at at time zone 'Asia/Bangkok')::date from public.hr_scx_imports i
        where i.kind = 'scan' and g.d between i.d1 and i.d2 order by i.at desc limit 1) <= g.d, false) is_open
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
  ps as (select v.code, v.day, bool_or(v.side = 'am') am, bool_or(v.side = 'pm') pm from lv v where v.half group by v.code, v.day),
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
    select c.code, d.day, d.is_today, d.is_open, (d.is_today or d.is_open) live, d.online, c.exempt,
      (d.base and c.first_day is not null and d.day between c.first_day and coalesce(c.last_day, c.first_day)) counted,
      s.in_time, s.late_min, s.out_time, s.in_dev, s.out_dev, (s.code is not null) has_scan,
      f.kind f_kind, f.form f_form, f.amt f_amt, f.unit f_unit,
      (p.code is not null) has_p, p.kind p_kind, p.form p_form, p.amt p_amt, p.unit p_unit, p.hourly p_hourly, coalesce(q.am, false) p_am, coalesce(q.pm, false) p_pm,
      k.kind k_kind, k.half k_half, k.days k_days
    from cs c
    cross join ds d
    left join public.hr_scx_scans s on s.code = c.code and s.day = d.day
    left join fl f on f.code = c.code and f.day = d.day
    left join pl p on p.code = c.code and p.day = d.day
    left join ps q on q.code = c.code and q.day = d.day
    left join tk k on k.code = c.code and k.day = d.day
  ),
  r as materialized (
    select b.*,
      case
        when not b.counted then 'off'
        when b.f_kind is not null or (b.p_am and b.p_pm) then 'leave'
        when b.online then 'online'
        when b.exempt then 'exempt'
        when b.has_p and not b.p_hourly and not b.has_scan then case when b.live then 'wait' else 'half' end
        when b.in_time is not null then
          case when coalesce(b.late_min, 0) > 0 and not b.p_am then 'late' else 'came' end
        when b.out_time is not null then case when b.p_am then 'came' else 'no_in' end
        when b.k_kind is not null then 'tkhr'
        when b.live then 'wait'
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
      case when r.st in ('came', 'late') and r.out_time is null and not r.live and not r.p_pm then 'no_out' end,
      case when r.st in ('came', 'late') and r.out_time is null and r.live and not r.p_pm then 'out_wait' end,
      case when r.st = 'leave' and r.has_scan then 'scan_on_leave' end,
      case when r.f_kind is null and (r.p_am or (not r.has_p and r.k_half = 'am')) then 'half_am' end,
      case when r.f_kind is null and (r.p_pm or (not r.has_p and r.k_half = 'pm')) then 'half_pm' end,
      case when r.f_kind is null and r.has_p and r.p_hourly then 'hours' end,
      case when r.is_open then 'partial' end
    ], null) end
  from r
  order by r.code, r.day
$$;
revoke all on function private.hr_scx_grid(date, date, text[], date) from public, anon, authenticated;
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
      count(*) filter (where g.counted and g.st = 'came') on_time,
      coalesce(sum(g.late_min) filter (where g.counted and g.st = 'late'), 0) late_min,
      count(*) filter (where g.counted and 'no_out' = any (g.flags)) no_out,
      count(*) filter (where g.counted and g.st = 'no_in') no_in,
      count(*) filter (where g.counted and g.st = 'none') as none,
      count(*) filter (where g.counted and g.st = 'half') half,
      count(*) filter (where g.counted and g.st = 'online') online,
      count(*) filter (where g.counted and g.st = 'exempt') exempt_days,
      count(*) filter (where g.counted and g.st = 'wait') as wait,
      count(*) filter (where g.counted and 'partial' = any (g.flags)) as open,
      coalesce(sum(case when g.flags && array['half_am', 'half_pm'] then 0.5 else 1 end)
        filter (where g.counted and g.st = 'tkhr'), 0) tkhr
    from g group by g.code
  ),
  lvd as (
    select x.code, jsonb_object_agg(x.kind, x.days) leave
    from (
      select y.code, y.kind, sum(y.days) days
      from (
        -- full-day leave: 1 per counted day (the grid already picked one leave per day)
        select g.code, g.lv_kind kind, 1.0 days from g
        where g.counted and g.st = 'leave' and not (g.flags && array['half_am', 'half_pm'])
        union all
        -- half-day leaves on a counted day without a full-day leave: 0.5 each, one per side (morning / afternoon / side not named),
        -- at most 2 per day, so a morning and an afternoon half on one day = 1
        select h.code, h.kind, 0.5 from (
          select z.code, z.kind, row_number() over (partition by z.code, z.day order by z.side nulls last, z.d1, z.id) rn
          from (
            select distinct on (l.code, g.day, coalesce(w.side, '?')) l.code, g.day, l.kind, l.d1, l.id, w.side
            from g
            join public.hr_scx_leaves l on l.code = g.code and g.day between l.d1 and l.d2
            cross join lateral (select case when l.form like '%เช้า%' then 'am' when l.form like '%บ่าย%' then 'pm' end side) w
            where g.counted and (g.st <> 'leave' or g.flags && array['half_am', 'half_pm'])
              and l.unit = 'day' and l.form not like '%ชั่วโมง%' and l.form like '%ครึ่งวัน%'
            order by l.code, g.day, coalesce(w.side, '?'), l.d1, l.id
          ) z
        ) h where h.rn <= 2
      ) y group by y.code, y.kind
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
      'counted', coalesce(p.counted, 0), 'came', coalesce(p.came, 0), 'late', coalesce(p.late, 0), 'on_time', coalesce(p.on_time, 0), 'late_min', coalesce(p.late_min, 0),
      'no_out', coalesce(p.no_out, 0), 'no_in', coalesce(p.no_in, 0), 'none', coalesce(p.none, 0), 'half', coalesce(p.half, 0),
      'online', coalesce(p.online, 0), 'exempt_days', coalesce(p.exempt_days, 0), 'wait', coalesce(p.wait, 0), 'open', coalesce(p.open, 0), 'leave', coalesce(v.leave, '{}'::jsonb), 'leave_hours', coalesce(x.hours, 0), 'tkhr', coalesce(p.tkhr, 0))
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
