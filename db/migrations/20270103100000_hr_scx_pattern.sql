-- TK HR: มา-ลา-สาย — นำเข้าแบบ pattern (วางข้อความรายวัน) + source marker on leaves.
-- Spec docs/specs/2027-01-03-leave-scx-revision-design.md. Rights = private.hr_job('leave'); history → hr_history.
-- The pattern paste records one person-day per line: scan (in / out, devices, late computed in the browser from 08:00) and an
-- optional full-day leave. Pattern leaves carry source='pattern' so the SCX .xlsx leave import never removes them (and vice versa).
-- The free-text "รายละเอียดเพิ่มเติม (การลา)" is never sent to the database (PDPA; there is no column for it).

-- 1 distinguish pattern leaves from .xlsx leaves
alter table public.hr_scx_leaves add column source text not null default 'scx' check (source in ('scx', 'pattern'));

-- 2 .xlsx leave import: re-create with one guard added — its removal only touches source='scx' rows (everything else identical
--   to db/migrations/20270101130000_hr_scx_read.sql §5).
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
    where coalesce(l.source, 'scx') = 'scx'
      and (l.d1 between p_d1 and p_d2 or l.d2 between p_d1 and p_d2)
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

-- 3 pattern import: p_rows [{c, d, i?, o?, di?, do?, lm?, lk?}] ≤ 3000, one per (c, d), span(max-min) ≤ 62 days.
--   c = 5-digit code, d = 'YYYY-MM-DD', i / o = 'HH:MM' (or absent), di / do = device text, lm = late minutes 0–600 (computed in
--   the browser from เวลามา vs 08:00), lk = ประเภทการลา 1–60 chars (absent = no leave). Each row carries a scan or a leave.
--   The paste is the COMPLETE daily record for each date: every pasted day is covered (one hr_scx_imports scan row per day) so a
--   linked person not in the paste shows ไม่พบการสแกน. Pattern leaves (source='pattern') are full-day, d1=d2=day.
create function public.hr_scx_import_pattern(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_days date[]; v_lo date; v_hi date; v_scans int; v_leaves int; v_people int; v_name text := private.hr_me_name();
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('hr_scx_import'));
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 3000 then
    raise exception 'ข้อมูลไม่ถูกต้อง (1–3,000 แถวต่อครั้ง)' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where not coalesce(
       jsonb_typeof(e) = 'object'
       and (e ->> 'c') ~ '^[0-9]{5}$'
       and (e ->> 'd') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and coalesce(jsonb_typeof(e -> 'i'), 'null') in ('null', 'string') and coalesce(jsonb_typeof(e -> 'o'), 'null') in ('null', 'string')
       and coalesce(e ->> 'i', '00:00') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       and coalesce(e ->> 'o', '00:00') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       and coalesce(jsonb_typeof(e -> 'lm'), 'null') in ('null', 'number')
       and (e ->> 'lm' is null or coalesce(case when e ->> 'lm' ~ '^[0-9]{1,3}$' then (e ->> 'lm')::int end, 601) <= 600)
       and coalesce(jsonb_typeof(e -> 'lk'), 'null') in ('null', 'string')
       and (nullif(e ->> 'lk', '') is null or char_length(e ->> 'lk') <= 60)
       and coalesce(jsonb_typeof(e -> 'di'), 'null') in ('null', 'string')
       and coalesce(jsonb_typeof(e -> 'do'), 'null') in ('null', 'string')
       and (e ->> 'i' is not null or e ->> 'o' is not null or nullif(e ->> 'lk', '') is not null), false)) then
    raise exception 'มีแถวที่รูปแบบไม่ถูกต้อง' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e group by e ->> 'c', e ->> 'd' having count(*) > 1) then
    raise exception 'มีรหัสและวันที่ซ้ำกัน' using errcode = '22023'; end if;
  select array_agg(distinct d), min(d), max(d) into v_days, v_lo, v_hi
    from (select (e ->> 'd')::date d from jsonb_array_elements(p_rows) e) s;
  if v_hi - v_lo > 62 then raise exception 'ช่วงวันที่กว้างเกินไป (ไม่เกิน 63 วันต่อครั้ง)' using errcode = '22023'; end if;

  delete from public.hr_scx_scans where day = any (v_days);
  insert into public.hr_scx_scans (code, day, in_time, late_min, out_time, in_dev, out_dev)
    select e ->> 'c', (e ->> 'd')::date, (e ->> 'i')::time, (e ->> 'lm')::int, (e ->> 'o')::time,
           nullif(left(coalesce(e ->> 'di', ''), 60), ''), nullif(left(coalesce(e ->> 'do', ''), 60), '')
    from jsonb_array_elements(p_rows) e where e ->> 'i' is not null or e ->> 'o' is not null;
  get diagnostics v_scans = row_count;

  delete from public.hr_scx_leaves where source = 'pattern' and d1 = any (v_days);
  insert into public.hr_scx_leaves (key, code, form, d1, d2, amt, unit, kind, proof, source)
    select md5(concat_ws('|', 'pat', e ->> 'c', e ->> 'd', e ->> 'lk')), e ->> 'c', 'เต็มวัน',
           (e ->> 'd')::date, (e ->> 'd')::date, 1, 'day', nullif(e ->> 'lk', ''), false, 'pattern'
    from jsonb_array_elements(p_rows) e where nullif(e ->> 'lk', '') is not null;
  get diagnostics v_leaves = row_count;

  insert into public.hr_scx_codes as x (code, first_day, last_day)
    select c, min(d), max(d) from (select e ->> 'c' c, (e ->> 'd')::date d from jsonb_array_elements(p_rows) e) s group by c
  on conflict (code) do update set first_day = least(x.first_day, excluded.first_day), last_day = greatest(x.last_day, excluded.last_day), updated_at = now();

  insert into public.hr_scx_imports (by_name, kind, d1, d2, rows, people, note)
    select v_name, 'scan', d, d,
      (select count(*) from jsonb_array_elements(p_rows) e where (e ->> 'd')::date = d and (e ->> 'i' is not null or e ->> 'o' is not null)),
      (select count(distinct e ->> 'c') from jsonb_array_elements(p_rows) e where (e ->> 'd')::date = d), 'pattern'
    from unnest(v_days) d;

  select count(distinct e ->> 'c') into v_people from jsonb_array_elements(p_rows) e;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานการลา', v_name, 'นำเข้าเวลาแบบ pattern',
      to_char(v_lo, 'DD/MM/') || (extract(year from v_lo)::int + 543)
      || case when v_hi <> v_lo then '–' || to_char(v_hi, 'DD/MM/') || (extract(year from v_hi)::int + 543) else '' end
      || ' · ' || array_length(v_days, 1) || ' วัน · ' || v_scans || ' สแกน · ' || v_leaves || ' ลา · ' || v_people || ' คน', null);
  return jsonb_build_object('days', array_length(v_days, 1), 'scans', v_scans, 'leaves', v_leaves, 'people', v_people);
end $$;
revoke all on function public.hr_scx_import_pattern(jsonb) from public, anon;
grant execute on function public.hr_scx_import_pattern(jsonb) to authenticated;
