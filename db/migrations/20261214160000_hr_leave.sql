-- TK HR: งานการลา (leave). Menu module "บริการตนเอง". User 14 Dec 2026: "ทำหมดเลย" (Claude's calls, told to the user):
-- staff member files → hr_officer checks (optional) → hr_approver / hr_admin approves or rejects; never the subject-group head.
-- Days = Mon–Fri minus hr_holidays (half day allowed for a one-day leave). Fiscal year starts 1 October.
-- Leave history is sensitive (agreement): the owner and TK HR rights holders only. No Student Life object is changed.

create table public.hr_holidays (
  day date primary key,
  name text not null check (length(name) between 1 and 120),
  by_name text);

create table public.hr_leaves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  person_id uuid references public.hr_people(id) on delete set null,
  kind text not null check (kind in ('sick', 'personal', 'maternity', 'paternity', 'ordination', 'vacation', 'study', 'other')),
  start_date date not null,
  end_date date not null,
  half text check (half in ('am', 'pm')),
  days numeric(5,1) not null check (days > 0 and days <= 400),
  fy int not null,
  reason text check (length(reason) <= 1000),
  contact text check (length(contact) <= 300),
  file text check (file ~ '^[0-9a-f-]{36}/[^/]+$'),
  status text not null default 'pending' check (status in ('pending', 'checked', 'approved', 'rejected', 'cancelled')),
  check_by uuid, check_name text, check_at timestamptz, check_note text check (length(check_note) <= 500),
  approve_by uuid, approve_name text, approve_at timestamptz, approve_note text check (length(approve_note) <= 500),
  log jsonb not null default '[]'::jsonb,
  by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (half is null or start_date = end_date));
create index hr_leaves_user on public.hr_leaves (user_id, fy);
create index hr_leaves_person on public.hr_leaves (person_id);
create index hr_leaves_status on public.hr_leaves (status) where status in ('pending', 'checked');
create index hr_leaves_dates on public.hr_leaves (start_date, end_date);

-- ---------------------------------------------------------------- helpers
create function private.hr_fy(d date) returns int language sql immutable set search_path = '' as $$
  select extract(year from d)::int + case when extract(month from d) >= 10 then 1 else 0 end
$$;
create function private.hr_workdays(p_from date, p_to date) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from generate_series(p_from, p_to, interval '1 day') g(d)
  where extract(isodow from g.d) < 6 and not exists (select 1 from public.hr_holidays h where h.day = g.d::date)
$$;
create function private.hr_approver() returns boolean language sql stable security definer set search_path = '' as $$
  select private.hr_has('hr_approver') or private.hr_has('hr_admin')
$$;
revoke all on function private.hr_fy(date), private.hr_workdays(date, date), private.hr_approver() from public, anon;
grant execute on function private.hr_approver() to authenticated;

-- ---------------------------------------------------------------- RLS (read only; writes through the RPCs)
alter table public.hr_holidays enable row level security;
alter table public.hr_leaves enable row level security;
revoke all on public.hr_holidays, public.hr_leaves from anon, authenticated;
grant select on public.hr_holidays, public.hr_leaves to authenticated;
create policy "staff only: hr holidays" on public.hr_holidays as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff read hr holidays" on public.hr_holidays for select to authenticated using (true);
create policy "staff only: hr leaves" on public.hr_leaves as restrictive for select to authenticated using ((select private.is_staff()));
create policy "own or hr readers: hr leaves" on public.hr_leaves for select to authenticated
  using (user_id = (select auth.uid()) or (select private.hr_reads()));
create trigger zz_readonly_guard before insert or update or delete on public.hr_holidays for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.hr_leaves for each statement execute function private.readonly_guard();

-- attachments (medical certificate etc.): private bucket, one folder per leave
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('hr-leave', 'hr-leave', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
  on conflict (id) do nothing;
create function private.hr_leave_file_ok(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_staff() and exists (select 1 from public.hr_leaves l
    where l.id::text = split_part(p_name, '/', 1)
      and (case when p_write then l.user_id = auth.uid() and l.status in ('pending', 'checked')
                else l.user_id = auth.uid() or private.hr_reads() end))
$$;
revoke all on function private.hr_leave_file_ok(text, boolean) from public, anon;
grant execute on function private.hr_leave_file_ok(text, boolean) to authenticated;
create policy "hr leave files read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-leave' and private.hr_leave_file_ok(name, false));
create policy "hr leave files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-leave' and private.hr_leave_file_ok(name, true));

-- ---------------------------------------------------------------- RPCs
create function public.hr_leave_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_from date := (p ->> 'start_date')::date; v_to date := coalesce(nullif(p ->> 'end_date', '')::date, (p ->> 'start_date')::date);
        v_half text := nullif(p ->> 'half', ''); v_days numeric; v_person uuid; v_by text := private.hr_me_name(); v_to_whom uuid[];
begin
  if not private.is_staff() then raise exception 'เฉพาะครูและบุคลากร' using errcode = '42501'; end if;
  if v_from is null or v_to < v_from then raise exception 'วันที่ลาไม่ถูกต้อง'; end if;
  if v_from < private.hr_bkk_today() - 60 or v_to > private.hr_bkk_today() + 365 then raise exception 'ยื่นย้อนหลังได้ไม่เกิน 60 วัน และล่วงหน้าไม่เกิน 1 ปี'; end if;
  if v_half is not null and v_from <> v_to then raise exception 'ลาครึ่งวันได้เฉพาะการลา 1 วัน'; end if;
  v_days := private.hr_workdays(v_from, v_to);
  if v_half is not null then v_days := v_days * 0.5; end if;
  if v_days <= 0 then raise exception 'ช่วงที่เลือกไม่มีวันทำการ (เสาร์-อาทิตย์ / วันหยุด)'; end if;
  if exists (select 1 from public.hr_leaves l where l.user_id = auth.uid() and l.status in ('pending', 'checked', 'approved')
             and l.start_date <= v_to and l.end_date >= v_from
             and not (v_half is not null and l.half is not null and l.half <> v_half)) then
    raise exception 'มีใบลาในช่วงวันนี้อยู่แล้ว'; end if;
  select h.id into v_person from public.hr_people h where h.user_id = auth.uid();
  insert into public.hr_leaves (user_id, person_id, kind, start_date, end_date, half, days, fy, reason, contact, by_name, log)
    values (auth.uid(), v_person, p ->> 'kind', v_from, v_to, v_half, v_days, private.hr_fy(v_from),
            left(nullif(btrim(p ->> 'reason'), ''), 1000), left(nullif(btrim(p ->> 'contact'), ''), 300), v_by,
            jsonb_build_array(jsonb_build_object('at', now(), 'action', 'file', 'by', v_by)))
    returning id into v_id;
  -- tell the officers (approvers when nobody is an officer); no names in the text
  select array_agg(distinct r.user_id) into v_to_whom from public.hr_roles r where r.role = 'hr_officer';
  if v_to_whom is null then select array_agg(distinct r.user_id) into v_to_whom from public.hr_roles r where r.role in ('hr_approver', 'hr_admin'); end if;
  if v_to_whom is not null then
    begin perform private.push_notify(v_to_whom, 'TK HR: มีใบลาใหม่', 'มีใบลารอตรวจ แตะเพื่อเปิด', '#/leave?tab=wait', 'hr-leave-new');
    exception when others then null; end;
  end if;
  return v_id;
end $$;

create function public.hr_leave_file(p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.hr_leaves l where l.id = p_id and l.user_id = auth.uid() and l.status in ('pending', 'checked')) then
    raise exception 'แนบไฟล์ได้เฉพาะใบลาของตัวเองที่ยังไม่อนุมัติ' using errcode = '42501'; end if;
  if split_part(p_path, '/', 1) <> p_id::text or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-leave' and o.name = p_path and o.owner = auth.uid()) then
    raise exception 'ไม่พบไฟล์ที่อัปโหลด'; end if;
  update public.hr_leaves set file = p_path, updated_at = now() where id = p_id;
end $$;

-- check | approve | reject | cancel
create function public.hr_leave_action(p_id uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.hr_leaves; v_by text := private.hr_me_name(); v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500); v_to uuid[];
begin
  select * into v from public.hr_leaves where id = p_id for update;
  if not found then raise exception 'ไม่พบใบลา'; end if;
  if p_action = 'cancel' then
    if not ((v.user_id = auth.uid() and v.status in ('pending', 'checked')) or (private.hr_officer() and v.status <> 'cancelled')) then
      raise exception 'ยกเลิกไม่ได้' using errcode = '42501'; end if;
    if v.user_id <> auth.uid() and v_note is null then raise exception 'ใส่เหตุผลที่ยกเลิก'; end if;
    update public.hr_leaves set status = 'cancelled', updated_at = now(),
      log = log || jsonb_build_object('at', now(), 'action', 'cancel', 'by', v_by, 'note', v_note) where id = p_id;
    return;
  end if;
  if v.user_id = auth.uid() then raise exception 'อนุมัติ / ตรวจใบลาของตัวเองไม่ได้' using errcode = '42501'; end if;
  if p_action = 'check' then
    if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
    if v.status <> 'pending' then raise exception 'ใบลานี้ไม่อยู่ในขั้นรอตรวจ'; end if;
    update public.hr_leaves set status = 'checked', check_by = auth.uid(), check_name = v_by, check_at = now(), check_note = v_note, updated_at = now(),
      log = log || jsonb_build_object('at', now(), 'action', 'check', 'by', v_by, 'note', v_note) where id = p_id;
    select array_agg(distinct r.user_id) into v_to from public.hr_roles r where r.role = 'hr_approver' and r.user_id <> v.user_id;
    if v_to is not null then
      begin perform private.push_notify(v_to, 'TK HR: ใบลารออนุมัติ', 'เจ้าหน้าที่บุคคลตรวจแล้ว แตะเพื่ออนุมัติ', '#/leave?tab=wait', 'hr-leave-check');
      exception when others then null; end;
    end if;
  elsif p_action in ('approve', 'reject') then
    if not private.hr_approver() then raise exception 'เฉพาะผู้อนุมัติ (ผอ. / รองฯ)' using errcode = '42501'; end if;
    if v.status not in ('pending', 'checked') then raise exception 'ใบลานี้ไม่อยู่ในขั้นรออนุมัติ'; end if;
    if p_action = 'reject' and v_note is null then raise exception 'ใส่เหตุผลที่ไม่อนุมัติ'; end if;
    update public.hr_leaves set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
      approve_by = auth.uid(), approve_name = v_by, approve_at = now(), approve_note = v_note, updated_at = now(),
      log = log || jsonb_build_object('at', now(), 'action', p_action, 'by', v_by, 'note', v_note) where id = p_id;
    begin perform private.push_notify(array[v.user_id], case when p_action = 'approve' then 'TK HR: ใบลาได้รับอนุมัติ' else 'TK HR: ใบลาไม่ได้รับอนุมัติ' end,
      'แตะเพื่อดูรายละเอียด', '#/leave', 'hr-leave-done');
    exception when others then null; end;
  else
    raise exception 'bad action';
  end if;
end $$;

create function public.hr_holiday_set(p_day date, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then
    delete from public.hr_holidays where day = p_day;
  else
    insert into public.hr_holidays (day, name, by_name) values (p_day, left(btrim(p_name), 120), private.hr_me_name())
      on conflict (day) do update set name = excluded.name, by_name = excluded.by_name;
  end if;
end $$;

revoke all on function public.hr_leave_save(jsonb), public.hr_leave_file(uuid, text), public.hr_leave_action(uuid, text, text), public.hr_holiday_set(date, text) from public, anon;
grant execute on function public.hr_leave_save(jsonb), public.hr_leave_file(uuid, text), public.hr_leave_action(uuid, text, text), public.hr_holiday_set(date, text) to authenticated;
