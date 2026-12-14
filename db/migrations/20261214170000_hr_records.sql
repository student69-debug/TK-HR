-- TK HR: one register engine for the remaining jobs of the 5 modules (user 14 Dec 2026: "ทำหมดเลย").
-- Each row has a kind; the rights per kind live in private.hr_rec_read / hr_rec_write / hr_rec_approval (database, not the page):
--   read  all     = every staff member (news, honor, meeting, guest, docs, ethics)
--         own     = the person concerned / the filer + TK HR readers (develop, trip, welfare, rank, license, transfer, evaluate, decoration, coaching, requisition)
--         readers = TK HR readers only (employee, recruit, project, supplies)
--         secret  = hr_approver only (discipline — executives)
--   write self    = a staff member files for themself, officers for anyone; officer   = hr_officer only; secret = hr_approver only
--   approve       = trip / welfare / transfer by hr_approver; requisition by hr_officer
-- No Student Life object is changed.

create table public.hr_records (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('news', 'honor', 'meeting', 'guest', 'docs', 'ethics',
    'develop', 'trip', 'welfare', 'rank', 'license', 'transfer', 'evaluate', 'decoration', 'coaching', 'requisition',
    'employee', 'recruit', 'project', 'supplies', 'discipline')),
  user_id uuid references public.profiles(id) on delete set null,     -- who it is about / who filed (self kinds)
  person_id uuid references public.hr_people(id) on delete set null,  -- registry row it is about (optional)
  title text not null check (length(title) between 1 and 300),
  d1 date,                 -- main date (start / issue / meeting day …)
  d2 date,                 -- second date (end / expiry …)
  num numeric(14,2),       -- hours / amount / quantity (meaning per kind)
  status text not null default 'open' check (status in ('open', 'pending', 'approved', 'rejected', 'done', 'cancelled')),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 16000),
  files text[] not null default '{}' check (cardinality(files) <= 10),
  decide_by uuid, decide_name text, decide_at timestamptz, decide_note text check (length(decide_note) <= 500),
  by_user uuid default auth.uid(), by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (d2 is null or d1 is null or d2 >= d1 or kind in ('license', 'employee')));
create index hr_records_kind on public.hr_records (kind, d1 desc);
create index hr_records_user on public.hr_records (user_id);
create index hr_records_person on public.hr_records (person_id);
create index hr_records_wait on public.hr_records (kind) where status = 'pending';

create function private.hr_rec_read(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('news', 'honor', 'meeting', 'guest', 'docs', 'ethics') then 'all'
              when p_kind in ('employee', 'recruit', 'project', 'supplies') then 'readers'
              when p_kind = 'discipline' then 'secret' else 'own' end
$$;
create function private.hr_rec_write(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('develop', 'trip', 'welfare', 'rank', 'license', 'transfer', 'requisition') then 'self'
              when p_kind = 'discipline' then 'secret' else 'officer' end
$$;
create function private.hr_rec_approval(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('trip', 'welfare', 'transfer') then 'approver' when p_kind = 'requisition' then 'officer' end
$$;
revoke all on function private.hr_rec_read(text), private.hr_rec_write(text), private.hr_rec_approval(text) from public, anon;
grant execute on function private.hr_rec_read(text) to authenticated;

alter table public.hr_records enable row level security;
revoke all on public.hr_records from anon, authenticated;
grant select on public.hr_records to authenticated;
create policy "staff only: hr records" on public.hr_records as restrictive for select to authenticated using ((select private.is_staff()));
create policy "per kind: hr records" on public.hr_records for select to authenticated using (
  case private.hr_rec_read(kind)
    when 'all' then true
    when 'readers' then (select private.hr_reads())
    when 'secret' then (select private.hr_has('hr_approver'))
    else user_id = (select auth.uid()) or (select private.hr_reads()) end);
create trigger zz_readonly_guard before insert or update or delete on public.hr_records for each statement execute function private.readonly_guard();

-- files (certificates, documents, photos): private bucket, folder = record id, same read rule as the row
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('hr-files', 'hr-files', false, 10485760, array['image/jpeg', 'image/png', 'application/pdf'])
  on conflict (id) do nothing;
create function private.hr_rec_can(p_id uuid, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v public.hr_records;
begin
  if not private.is_staff() then return false; end if;
  select * into v from public.hr_records where id = p_id;
  if not found then return false; end if;
  if p_write then
    return case private.hr_rec_write(v.kind)
      when 'secret' then private.hr_has('hr_approver')
      when 'self' then private.hr_officer() or (v.user_id = auth.uid() and v.status in ('open', 'pending'))
      else private.hr_officer() end;
  end if;
  return case private.hr_rec_read(v.kind)
    when 'all' then true when 'readers' then private.hr_reads() when 'secret' then private.hr_has('hr_approver')
    else v.user_id = auth.uid() or private.hr_reads() end;
end $$;
revoke all on function private.hr_rec_can(uuid, boolean) from public, anon;
grant execute on function private.hr_rec_can(uuid, boolean) to authenticated;
create policy "hr files read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-files' and private.hr_rec_can(private.as_uuid(split_part(name, '/', 1)), false));
create policy "hr files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-files' and private.hr_rec_can(private.as_uuid(split_part(name, '/', 1)), true));

-- ---------------------------------------------------------------- save (create / edit)
create function public.hr_record_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p ->> 'id', '')::uuid; v_kind text := p ->> 'kind'; v_old public.hr_records; v_by text := private.hr_me_name();
        v_off boolean := private.hr_officer(); v_user uuid := nullif(p ->> 'user_id', '')::uuid; v_person uuid := nullif(p ->> 'person_id', '')::uuid;
        v_w text; v_appr text; v_status text; v_to uuid[];
begin
  if not private.is_staff() then raise exception 'เฉพาะครูและบุคลากร' using errcode = '42501'; end if;
  if v_id is not null then
    select * into v_old from public.hr_records where id = v_id for update;
    if not found then raise exception 'ไม่พบรายการ'; end if;
    v_kind := v_old.kind;
    if nullif(p ->> 'seen', '') is not null and (p ->> 'seen')::timestamptz <> v_old.updated_at then
      raise exception 'มีคนแก้รายการนี้หลังจากที่คุณเปิด · ปิดแล้วเปิดใหม่' using errcode = '40001'; end if;
  end if;
  if v_kind is null or v_kind not in ('news', 'honor', 'meeting', 'guest', 'docs', 'ethics', 'develop', 'trip', 'welfare', 'rank', 'license', 'transfer',
     'evaluate', 'decoration', 'coaching', 'requisition', 'employee', 'recruit', 'project', 'supplies', 'discipline') then raise exception 'ไม่รู้จักประเภทรายการ'; end if;
  v_w := private.hr_rec_write(v_kind); v_appr := private.hr_rec_approval(v_kind);
  -- who may write
  if v_w = 'secret' and not private.hr_has('hr_approver') then raise exception 'เฉพาะผู้บริหาร (ผู้อนุมัติ)' using errcode = '42501'; end if;
  if v_w = 'officer' and not v_off then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  if v_w = 'self' and not v_off then
    if v_old.id is not null and (v_old.user_id is distinct from auth.uid() or v_old.status not in ('open', 'pending')) then
      raise exception 'แก้ได้เฉพาะรายการของตัวเองที่ยังไม่อนุมัติ' using errcode = '42501'; end if;
    v_user := auth.uid(); v_person := (select h.id from public.hr_people h where h.user_id = auth.uid());
  end if;
  if v_person is not null and v_user is null then v_user := (select h.user_id from public.hr_people h where h.id = v_person); end if;
  if v_user is not null and v_person is null then v_person := (select h.id from public.hr_people h where h.user_id = v_user); end if;
  if nullif(btrim(coalesce(p ->> 'title', '')), '') is null then raise exception 'กรอกชื่อรายการ'; end if;
  -- status: approval kinds start pending; others keep what an officer sets (open / done / cancelled)
  v_status := case when v_appr is not null then coalesce(v_old.status, 'pending')
                   when v_off or v_w = 'secret' then coalesce(nullif(p ->> 'status', ''), v_old.status, 'open')
                   else coalesce(v_old.status, 'open') end;
  if v_status not in ('open', 'pending', 'approved', 'rejected', 'done', 'cancelled') then raise exception 'สถานะไม่ถูกต้อง'; end if;
  if v_id is null then
    insert into public.hr_records (kind, user_id, person_id, title, d1, d2, num, status, data, by_name)
      values (v_kind, v_user, v_person, left(btrim(p ->> 'title'), 300), nullif(p ->> 'd1', '')::date, nullif(p ->> 'd2', '')::date,
              nullif(p ->> 'num', '')::numeric, v_status, coalesce(p -> 'data', '{}'::jsonb), v_by)
      returning id into v_id;
    if v_appr is not null then
      select array_agg(distinct r.user_id) into v_to from public.hr_roles r
        where r.role = case when v_appr = 'approver' then 'hr_approver' else 'hr_officer' end and r.user_id <> auth.uid();
      if v_to is null then select array_agg(distinct r.user_id) into v_to from public.hr_roles r where r.role = 'hr_admin' and r.user_id <> auth.uid(); end if;
      if v_to is not null then
        begin perform private.push_notify(v_to, 'TK HR: มีคำร้องรออนุมัติ', 'แตะเพื่อเปิดรายการที่รอคุณ', '#/r?k=' || v_kind || '&tab=wait', 'hr-rec-' || v_kind);
        exception when others then null; end;
      end if;
    end if;
  else
    update public.hr_records set user_id = v_user, person_id = v_person, title = left(btrim(p ->> 'title'), 300),
        d1 = nullif(p ->> 'd1', '')::date, d2 = nullif(p ->> 'd2', '')::date, num = nullif(p ->> 'num', '')::numeric,
        status = v_status, data = coalesce(p -> 'data', '{}'::jsonb), updated_at = now(), by_name = coalesce(by_name, v_by)
      where id = v_id;
  end if;
  if v_w <> 'self' or v_off then
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('งานบุคคล · ' || v_kind, v_by, case when v_old.id is null then 'เพิ่มรายการ' else 'แก้ไขรายการ' end,
              case when v_kind = 'discipline' then 'รายการลับ' else left(btrim(p ->> 'title'), 200) end, v_id::text);
  end if;
  return v_id;
end $$;

-- attach an uploaded file (already in hr-files/<id>/…, uploaded by the caller)
create function public.hr_record_file(p_id uuid, p_path text, p_remove boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.hr_rec_can(p_id, true) then raise exception 'ไม่มีสิทธิ์แนบไฟล์' using errcode = '42501'; end if;
  if split_part(p_path, '/', 1) <> p_id::text then raise exception 'ไฟล์ไม่ถูกต้อง'; end if;
  if p_remove then
    update public.hr_records set files = array_remove(files, p_path), updated_at = now() where id = p_id;
  else
    if not exists (select 1 from storage.objects o where o.bucket_id = 'hr-files' and o.name = p_path and o.owner = auth.uid()) then
      raise exception 'ไม่พบไฟล์ที่อัปโหลด'; end if;
    update public.hr_records set files = array_append(array_remove(files, p_path), p_path), updated_at = now() where id = p_id;
  end if;
end $$;

-- approve | reject (approval kinds) · done | cancel (anyone who may write)
create function public.hr_record_action(p_id uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.hr_records; v_appr text; v_by text := private.hr_me_name(); v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
begin
  select * into v from public.hr_records where id = p_id for update;
  if not found then raise exception 'ไม่พบรายการ'; end if;
  v_appr := private.hr_rec_approval(v.kind);
  if p_action in ('approve', 'reject') then
    if v_appr is null or v.status <> 'pending' then raise exception 'รายการนี้ไม่ได้รออนุมัติ'; end if;
    if not (case when v_appr = 'approver' then private.hr_approver() else private.hr_officer() end) then raise exception 'ไม่มีสิทธิ์อนุมัติ' using errcode = '42501'; end if;
    if v.user_id = auth.uid() then raise exception 'อนุมัติคำร้องของตัวเองไม่ได้' using errcode = '42501'; end if;
    if p_action = 'reject' and v_note is null then raise exception 'ใส่เหตุผลที่ไม่อนุมัติ'; end if;
    update public.hr_records set status = case when p_action = 'approve' then 'approved' else 'rejected' end, decide_by = auth.uid(),
      decide_name = v_by, decide_at = now(), decide_note = v_note, updated_at = now() where id = p_id;
    if v.user_id is not null then
      begin perform private.push_notify(array[v.user_id], case when p_action = 'approve' then 'TK HR: คำร้องได้รับอนุมัติ' else 'TK HR: คำร้องไม่ได้รับอนุมัติ' end,
        'แตะเพื่อดูรายละเอียด', '#/r?k=' || v.kind, 'hr-rec-done');
      exception when others then null; end;
    end if;
  elsif p_action in ('done', 'cancel') then
    if not private.hr_rec_can(p_id, true) then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
    update public.hr_records set status = case when p_action = 'done' then 'done' else 'cancelled' end, decide_note = coalesce(v_note, decide_note), updated_at = now() where id = p_id;
  else
    raise exception 'bad action';
  end if;
end $$;

-- delete → TK HR bin (30 days), with the person's password
create function public.hr_record_delete(p_id uuid, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.hr_records; v_chk text;
begin
  select * into v from public.hr_records where id = p_id for update;
  if not found then return 'not_found'; end if;
  if not private.hr_rec_can(p_id, true) then raise exception 'ไม่มีสิทธิ์ลบ' using errcode = '42501'; end if;
  v_chk := private.hr_check_password(p_password, 'ลบรายการงานบุคคล');
  if v_chk <> 'ok' then return v_chk; end if;
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    values (v.id, 'record', to_jsonb(v) || jsonb_build_object('prefix', '', 'first_name', case when v.kind = 'discipline' then 'รายการลับ' else v.title end, 'last_name', ''),
            auth.uid(), private.hr_me_name());
  delete from public.hr_records where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานบุคคล · ' || v.kind, private.hr_me_name(), 'ลบรายการ', case when v.kind = 'discipline' then 'รายการลับ' else left(v.title, 200) end, p_id::text);
  return 'ok';
end $$;

-- restore now also handles records (people / interns as before)
create or replace function public.hr_restore(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_t private.hr_trash; v_row public.hr_people; v_in public.hr_interns; v_rec public.hr_records;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  select * into v_t from private.hr_trash where id = p_id for update;
  if not found or v_t.kind not in ('person', 'intern', 'record') then raise exception 'ไม่พบรายการในถังขยะ'; end if;
  if v_t.kind = 'record' then
    v_rec := jsonb_populate_record(null::public.hr_records, v_t.row_data);
    if v_rec.kind = 'discipline' and not private.hr_has('hr_approver') then raise exception 'รายการลับ กู้คืนได้เฉพาะผู้บริหาร' using errcode = '42501'; end if;
    if v_rec.user_id is not null and not exists (select 1 from public.profiles x where x.id = v_rec.user_id) then v_rec.user_id := null; end if;
    if v_rec.person_id is not null and not exists (select 1 from public.hr_people h where h.id = v_rec.person_id) then v_rec.person_id := null; end if;
    insert into public.hr_records select v_rec.*;
    delete from private.hr_trash where id = p_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('งานบุคคล · ' || v_rec.kind, private.hr_me_name(), 'กู้คืนรายการ', case when v_rec.kind = 'discipline' then 'รายการลับ' else left(v_rec.title, 200) end, p_id::text);
    return;
  end if;
  if v_t.kind = 'intern' then
    v_in := jsonb_populate_record(null::public.hr_interns, v_t.row_data);
    if v_in.user_id is not null and (exists (select 1 from public.hr_interns h where h.user_id = v_in.user_id)
       or not exists (select 1 from public.profiles x where x.id = v_in.user_id)) then v_in.user_id := null; end if;
    if v_in.mentor_id is not null and not exists (select 1 from public.hr_people h where h.id = v_in.mentor_id) then v_in.mentor_id := null; end if;
    insert into public.hr_interns select v_in.*;
    insert into public.hr_intern_days select (jsonb_populate_record(null::public.hr_intern_days, e)).* from jsonb_array_elements(v_t.row_data -> '_days') e;
    insert into public.hr_intern_logs select (jsonb_populate_record(null::public.hr_intern_logs, e)).* from jsonb_array_elements(v_t.row_data -> '_logs') e;
    delete from private.hr_trash where id = p_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'กู้คืนนักศึกษา', trim(v_in.prefix || v_in.first_name || ' ' || v_in.last_name), p_id::text);
    return;
  end if;
  v_row := jsonb_populate_record(null::public.hr_people, v_t.row_data);
  if v_row.user_id is not null and (exists (select 1 from public.hr_people h where h.user_id = v_row.user_id)
     or not exists (select 1 from public.profiles x where x.id = v_row.user_id)) then v_row.user_id := null; end if;
  insert into public.hr_people select v_row.*;
  delete from private.hr_trash where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ทะเบียนบุคลากร', private.hr_me_name(), 'กู้คืนบุคลากร', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), p_id::text);
end $$;

-- the bin list must not show a secret record's title to officers (name is replaced above; keep kind visible)
revoke all on function public.hr_record_save(jsonb), public.hr_record_file(uuid, text, boolean), public.hr_record_action(uuid, text, text),
  public.hr_record_delete(uuid, text), public.hr_restore(uuid) from public, anon;
grant execute on function public.hr_record_save(jsonb), public.hr_record_file(uuid, text, boolean), public.hr_record_action(uuid, text, text),
  public.hr_record_delete(uuid, text), public.hr_restore(uuid) to authenticated;
