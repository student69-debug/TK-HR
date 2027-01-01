-- TK HR: มา-ลา-สาย จาก School Connex — storage and writes (spec docs/specs/2027-01-01-attendance-scx-design.md, Data / Import / Code matching / Rights).
-- The leave job imports the SCX time export (SCX_314) and leave export (SCX_122); the browser parses, these RPCs store.
-- Write rights = private.hr_job('leave') (hr_admin has every job). Read everyone = private.hr_leave_reader(); own = the hr_people row of auth.uid() and its scx_code.
-- The SCX column "รายละเอียดเพิ่มเติม" (free text, can hold illness details) is never stored: there is no column for it.
-- History lines go to hr_history (menu 'งานการลา'); never registry_history.

-- 1 registry: SCX code + "ไม่ต้องสแกน" (written only by hr_scx_link / hr_scx_exempt)
alter table public.hr_people
  add column scx_code text unique check (scx_code ~ '^[0-9]{5}$'),
  add column scan_exempt boolean not null default false;

-- 2 tables
create table public.hr_scx_codes (
  code text primary key check (code ~ '^[0-9]{5}$'),
  name text not null default '' check (char_length(name) <= 200),
  dept text not null default '' check (char_length(dept) <= 200),
  first_day date,
  last_day date,
  updated_at timestamptz not null default now(),
  check (last_day is null or first_day is null or last_day >= first_day)
);

create table public.hr_scx_scans (
  code text not null check (code ~ '^[0-9]{5}$'),
  day date not null,
  in_time time,
  late_min int check (late_min between 0 and 600),
  out_time time,
  in_dev text check (char_length(in_dev) <= 60),
  out_dev text check (char_length(out_dev) <= 60),
  import_id uuid,
  primary key (code, day),
  check (in_time is not null or out_time is not null)
);
create index hr_scx_scans_day on public.hr_scx_scans (day);

create table public.hr_scx_leaves (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  code text not null check (code ~ '^[0-9]{5}$'),
  form text not null check (char_length(form) between 1 and 40),
  d1 date not null,
  d2 date not null,
  amt numeric(6,2) not null check (amt >= 0),
  unit text not null check (unit in ('day', 'hour')),
  kind text not null check (char_length(kind) between 1 and 60),
  proof boolean not null default false,
  filed_on date,
  approved_on date,
  approvers text check (char_length(approvers) <= 300),
  import_id uuid,
  updated_at timestamptz not null default now(),
  check (d2 >= d1)
);
create index hr_scx_leaves_code on public.hr_scx_leaves (code, d1, d2);
create index hr_scx_leaves_dates on public.hr_scx_leaves (d1, d2);

create table public.hr_scx_imports (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  by_user uuid default auth.uid(),
  by_name text,
  kind text not null check (kind in ('scan', 'leave')),
  d1 date not null,
  d2 date not null,
  rows int not null default 0,
  people int not null default 0,
  removed int not null default 0,
  note text check (char_length(note) <= 200),
  check (d2 >= d1)
);
create index hr_scx_imports_range on public.hr_scx_imports (kind, d1, d2);

create table public.hr_scx_offdays (
  id uuid primary key default gen_random_uuid(),
  d1 date not null,
  d2 date not null,
  kind text not null check (kind in ('break', 'online', 'event')),
  note text not null default '' check (char_length(note) <= 200),
  by_name text,
  updated_at timestamptz not null default now(),
  check (d2 >= d1 and d2 - d1 < 200)
);
create index hr_scx_offdays_dates on public.hr_scx_offdays (d1, d2);

-- 3 RLS: select only, RESTRICTIVE staff, permissive read per table, readonly guard
alter table public.hr_scx_codes enable row level security;
alter table public.hr_scx_scans enable row level security;
alter table public.hr_scx_leaves enable row level security;
alter table public.hr_scx_imports enable row level security;
alter table public.hr_scx_offdays enable row level security;
revoke all on public.hr_scx_codes, public.hr_scx_scans, public.hr_scx_leaves, public.hr_scx_imports, public.hr_scx_offdays from anon, authenticated;
grant select on public.hr_scx_codes, public.hr_scx_scans, public.hr_scx_leaves, public.hr_scx_imports, public.hr_scx_offdays to authenticated;

create policy "staff only: hr scx codes" on public.hr_scx_codes as restrictive for select to authenticated using ((select private.is_staff()));
create policy "hr leave readers: hr scx codes" on public.hr_scx_codes for select to authenticated using ((select private.hr_leave_reader()));
create policy "staff only: hr scx imports" on public.hr_scx_imports as restrictive for select to authenticated using ((select private.is_staff()));
create policy "hr leave readers: hr scx imports" on public.hr_scx_imports for select to authenticated using ((select private.hr_leave_reader()));
create policy "staff only: hr scx offdays" on public.hr_scx_offdays as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff read hr scx offdays" on public.hr_scx_offdays for select to authenticated using (true);
create policy "staff only: hr scx scans" on public.hr_scx_scans as restrictive for select to authenticated using ((select private.is_staff()));
create policy "own or hr leave readers: hr scx scans" on public.hr_scx_scans for select to authenticated
  using ((select private.hr_leave_reader()) or code = (select h.scx_code from public.hr_people h where h.user_id = (select auth.uid()) limit 1));
create policy "staff only: hr scx leaves" on public.hr_scx_leaves as restrictive for select to authenticated using ((select private.is_staff()));
create policy "own or hr leave readers: hr scx leaves" on public.hr_scx_leaves for select to authenticated
  using ((select private.hr_leave_reader()) or code = (select h.scx_code from public.hr_people h where h.user_id = (select auth.uid()) limit 1));

create trigger zz_readonly_guard before insert or update or delete on public.hr_scx_codes for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_scx_scans for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_scx_leaves for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_scx_imports for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_scx_offdays for each statement execute function private.readonly_guard();

-- 4 import the time file: the days d1..d2 are replaced (delete then insert), other days untouched.
-- p_rows [{c, d, i, lm, o, di, do}] (i / o 'HH:MM' or null, lm 0–600 or null; a day with neither is not sent)
-- p_codes [{c, n, dp, f, l}] = every person in the file with the first / last day label seen (blank days included)
create function public.hr_scx_import_scans(p_d1 date, p_d2 date, p_rows jsonb, p_codes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_rows int; v_people int;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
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
       and coalesce(e ->> 'lm', '0') ~ '^[0-9]+$' and coalesce((e ->> 'lm')::int, 0) <= 600, false)) then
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
    select c, left(max(n), 200), left(max(dp), 200), min(f), max(l)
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

-- 5 import the leave file (approved leaves only, as SCX lists them).
-- p_rows [{c, form, d1, d2, amt, unit, kind, proof, filed, appr, by}]; p_d1 / p_d2 = the file's own title range.
-- key = md5(code | d1 | d2 | form | kind | amt | filed | n), n = occurrence number of an otherwise identical row in this batch
-- (two hourly leaves filed the same day stay two). Upsert by key; then remove stored leaves whose start OR end is inside
-- p_d1..p_d2 (SCX's own range rule) and whose key is not in this batch = cancelled in SCX. A leave that only overlaps the
-- range (starts before and ends after) is not listed by SCX for this range and is never removed here.
create function public.hr_scx_import_leaves(p_d1 date, p_d2 date, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_k jsonb; v_all int; v_kept int; v_removed int; v_people int;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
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

  select coalesce(jsonb_agg(to_jsonb(k) || jsonb_build_object('key', md5(concat_ws('|', k.c, k.d1, k.d2, k.form, k.kind, k.amt, k.filed, k.n)))), '[]'::jsonb)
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

-- 6 link registry people to SCX codes: p [{person, code|null}] ≤ 500; code null = unlink; a code held by another person is refused
-- (move = unlink first). One history line per change; returns the number of people changed.
create function public.hr_scx_link(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare e jsonb; v_person uuid; v_code text; v_row public.hr_people; v_n int := 0; v_name text;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 500 then
    raise exception 'ข้อมูลจับคู่ไม่ถูกต้อง (ไม่เกิน 500 รายการต่อครั้ง)' using errcode = '22023'; end if;
  for e in select x from jsonb_array_elements(p) x loop
    if jsonb_typeof(e) is distinct from 'object' or coalesce(e ->> 'person', '') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(jsonb_typeof(e -> 'code'), 'null') not in ('null', 'string')
       or (e ->> 'code' is not null and (e ->> 'code') !~ '^[0-9]{5}$') then
      raise exception 'ข้อมูลจับคู่ไม่ถูกต้อง' using errcode = '22023'; end if;
    v_person := (e ->> 'person')::uuid;
    v_code := e ->> 'code';
    select * into v_row from public.hr_people where id = v_person for update;
    if not found then raise exception 'ไม่พบบุคลากรในทะเบียน' using errcode = 'P0002'; end if;
    if v_row.scx_code is not distinct from v_code then continue; end if;
    if v_code is not null and exists (select 1 from public.hr_people h where h.scx_code = v_code and h.id <> v_person) then
      raise exception 'รหัสนี้จับคู่กับคนอื่นอยู่' using errcode = '23505'; end if;
    update public.hr_people set scx_code = v_code where id = v_person;
    v_n := v_n + 1;
    v_name := trim(coalesce(v_row.prefix, '') || coalesce(v_row.first_name, '') || ' ' || coalesce(v_row.last_name, ''));
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('งานการลา', private.hr_me_name(),
        case when v_code is null then 'ยกเลิกจับคู่รหัส School Connex' else 'จับคู่รหัส School Connex' end,
        left(v_name || ' · ' || coalesce(v_row.scx_code, '-') || ' → ' || coalesce(v_code, '-'), 200), v_person::text);
  end loop;
  return v_n;
end $$;
revoke all on function public.hr_scx_link(jsonb) from public, anon;
grant execute on function public.hr_scx_link(jsonb) to authenticated;

-- 7 "ไม่ต้องสแกน" (executives / exempt people)
create function public.hr_scx_exempt(p_person uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_row public.hr_people;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
  if p_on is null then raise exception 'ข้อมูลไม่ถูกต้อง' using errcode = '22023'; end if;
  select * into v_row from public.hr_people where id = p_person for update;
  if not found then raise exception 'ไม่พบบุคลากรในทะเบียน' using errcode = 'P0002'; end if;
  if v_row.scan_exempt = p_on then return; end if;
  update public.hr_people set scan_exempt = p_on where id = p_person;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานการลา', private.hr_me_name(), case when p_on then 'ตั้งเป็นไม่ต้องสแกน' else 'ยกเลิกไม่ต้องสแกน' end,
      left(trim(coalesce(v_row.prefix, '') || coalesce(v_row.first_name, '') || ' ' || coalesce(v_row.last_name, '')), 200), p_person::text);
end $$;
revoke all on function public.hr_scx_exempt(uuid, boolean) from public, anon;
grant execute on function public.hr_scx_exempt(uuid, boolean) to authenticated;

-- 8 off days: ปิดภาคเรียน (break), สอนออนไลน์ (online), งานอื่นที่ไม่ต้องสแกน (event). p {id?, d1, d2, kind, note}; span ≤ 200 days.
create function public.hr_scx_offday_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_d1 date; v_d2 date; v_kind text; v_note text; v_label text;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
  if jsonb_typeof(p) is distinct from 'object'
     or coalesce(p ->> 'd1', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(p ->> 'd2', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or coalesce(p ->> 'kind', '') not in ('break', 'online', 'event')
     or char_length(coalesce(p ->> 'note', '')) > 200
     or (nullif(p ->> 'id', '') is not null and (p ->> 'id') !~ '^[0-9a-fA-F-]{36}$') then
    raise exception 'ข้อมูลไม่ถูกต้อง' using errcode = '22023'; end if;
  v_d1 := (p ->> 'd1')::date; v_d2 := (p ->> 'd2')::date; v_kind := p ->> 'kind'; v_note := trim(coalesce(p ->> 'note', ''));
  if v_d2 < v_d1 or v_d2 - v_d1 >= 200 then raise exception 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 200 วัน)' using errcode = '22023'; end if;
  v_id := nullif(p ->> 'id', '')::uuid;
  if v_id is null then
    insert into public.hr_scx_offdays (d1, d2, kind, note, by_name) values (v_d1, v_d2, v_kind, v_note, private.hr_me_name()) returning id into v_id;
  else
    update public.hr_scx_offdays set d1 = v_d1, d2 = v_d2, kind = v_kind, note = v_note, by_name = private.hr_me_name(), updated_at = now() where id = v_id;
    if not found then raise exception 'ไม่พบรายการ' using errcode = 'P0002'; end if;
  end if;
  v_label := case v_kind when 'break' then 'ปิดภาคเรียน' when 'online' then 'สอนออนไลน์' else 'งานที่ไม่ต้องสแกน' end || ' · '
    || to_char(v_d1, 'DD/MM/') || (extract(year from v_d1)::int + 543) || '–' || to_char(v_d2, 'DD/MM/') || (extract(year from v_d2)::int + 543);
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานการลา', private.hr_me_name(), case when p ? 'id' and nullif(p ->> 'id', '') is not null then 'แก้ไขวันไม่ต้องสแกน' else 'เพิ่มวันไม่ต้องสแกน' end,
      left(v_label || case when v_note <> '' then ' · ' || v_note else '' end, 200), v_id::text);
  return v_id;
end $$;
revoke all on function public.hr_scx_offday_save(jsonb) from public, anon;
grant execute on function public.hr_scx_offday_save(jsonb) to authenticated;

create function public.hr_scx_offday_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_x public.hr_scx_offdays;
begin
  if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา' using errcode = '42501'; end if;
  delete from public.hr_scx_offdays where id = p_id returning * into v_x;
  if not found then raise exception 'ไม่พบรายการ' using errcode = 'P0002'; end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานการลา', private.hr_me_name(), 'ลบวันไม่ต้องสแกน',
      left(to_char(v_x.d1, 'DD/MM/') || (extract(year from v_x.d1)::int + 543) || '–' || to_char(v_x.d2, 'DD/MM/') || (extract(year from v_x.d2)::int + 543)
        || case when v_x.note <> '' then ' · ' || v_x.note else '' end, 200), p_id::text);
end $$;
revoke all on function public.hr_scx_offday_delete(uuid) from public, anon;
grant execute on function public.hr_scx_offday_delete(uuid) to authenticated;

-- 9 hr_restore: a restored person keeps their SCX code only if nobody else holds it (else restored unlinked);
-- a person deleted before these columns existed gets scan_exempt false (jsonb_populate_record leaves it null).
do $$
declare v_src text; v_new text;
begin
  v_src := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure);
  v_new := replace(v_src, $q$  insert into public.hr_people select v_row.*;$q$, $q$  if v_row.scx_code is not null and exists (select 1 from public.hr_people h where h.scx_code = v_row.scx_code) then v_row.scx_code := null; end if;
  v_row.scan_exempt := coalesce(v_row.scan_exempt, false);
  insert into public.hr_people select v_row.*;$q$);
  if v_new = v_src then raise exception 'patch spot not found: hr_restore person insert'; end if;
  execute v_new;
end $$;
