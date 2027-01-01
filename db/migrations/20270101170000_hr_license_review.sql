create or replace function private.hr_rec_approval(p_kind text)
returns text language sql immutable set search_path = ''
as $$ select case when p_kind in ('trip', 'welfare', 'transfer') then 'approver' when p_kind in ('requisition', 'license') then 'officer' end $$;

do $mig$
declare s text; n text;
begin
  -- 1. a rejected licence is editable (and may take files) by its owner
  select pg_get_functiondef('private.hr_rec_can(uuid, boolean)'::regprocedure) into s;
  n := replace(s, $a$when 'self' then v_job or (v.user_id = auth.uid() and v.status in ('open', 'pending'))$a$,
                  $b$when 'self' then v_job or (v.user_id = auth.uid() and (v.status in ('open', 'pending') or (v.kind = 'license' and v.status = 'rejected')))$b$);
  if n = s then raise exception 'patch hr_rec_can failed'; end if; execute n;

  -- 2. hr_record_save: owner may edit a rejected licence; saving it sends it back to the people job (pending + notice)
  select pg_get_functiondef('public.hr_record_save(jsonb)'::regprocedure) into s;
  n := replace(s, $a$(v_old.user_id is distinct from auth.uid() or v_old.status not in ('open', 'pending'))$a$,
                  $b$(v_old.user_id is distinct from auth.uid() or (v_old.status not in ('open', 'pending') and not (v_kind = 'license' and v_old.status = 'rejected')))$b$);
  if n = s then raise exception 'patch hr_record_save 1 failed'; end if; s := n;
  n := replace(s, $a$v_status := case when v_appr is not null then coalesce(v_old.status, 'pending')$a$,
                  $b$v_status := case when v_appr is not null and v_kind = 'license' and v_old.status = 'rejected' and not v_off then 'pending'
                   when v_appr is not null then coalesce(v_old.status, 'pending')$b$);
  if n = s then raise exception 'patch hr_record_save 2 failed'; end if; s := n;
  n := replace(s, $a$        status = v_status, data = coalesce(p -> 'data', '{}'::jsonb), updated_at = now(), by_name = coalesce(by_name, v_by)
      where id = v_id;
$a$, $b$        status = v_status, data = coalesce(p -> 'data', '{}'::jsonb), updated_at = now(), by_name = coalesce(by_name, v_by)
      where id = v_id;
    if v_kind = 'license' and v_old.status = 'rejected' and v_status = 'pending' then
      v_to := nullif(array_remove(private.hr_job_users(private.hr_kind_job(v_kind)), auth.uid()), '{}'::uuid[]);
      if v_to is null then select array_agg(distinct r.user_id) into v_to from public.hr_roles r where r.role = 'hr_admin' and r.user_id <> auth.uid(); end if;
      if v_to is not null then
        begin perform private.push_notify(v_to, 'TK HR: ใบอนุญาตแก้ไขแล้ว รอตรวจทาน', 'แตะเพื่อเปิดรายการที่รอคุณ', '#/r?k=license&tab=wait', 'hr-rec-license');
        exception when others then null; end;
      end if;
    end if;
$b$);
  if n = s then raise exception 'patch hr_record_save 3 failed'; end if; execute n;

  -- 3. hr_record_action: a licence is approved only with a file; licence wording in the notice
  select pg_get_functiondef('public.hr_record_action(uuid, text, text)'::regprocedure) into s;
  n := replace(s, $a$    if p_action = 'reject' and v_note is null then raise exception 'ใส่เหตุผลที่ไม่อนุมัติ'; end if;
$a$, $b$    if p_action = 'reject' and v_note is null then raise exception 'ใส่เหตุผลที่ไม่อนุมัติ'; end if;
    if p_action = 'approve' and v.kind = 'license' and coalesce(cardinality(v.files), 0) = 0 then
      raise exception 'ยังไม่มีไฟล์ใบอนุญาต · ส่งกลับให้เจ้าของแนบไฟล์'; end if;
$b$);
  if n = s then raise exception 'patch hr_record_action 1 failed'; end if; s := n;
  n := replace(s, $a$case when p_action = 'approve' then 'TK HR: คำร้องได้รับอนุมัติ' else 'TK HR: คำร้องไม่ได้รับอนุมัติ' end$a$,
                  $b$case when v.kind = 'license' then (case when p_action = 'approve' then 'TK HR: ใบอนุญาตตรวจทานแล้ว ถูกต้อง' else 'TK HR: ใบอนุญาตถูกส่งกลับแก้ไข' end)
             when p_action = 'approve' then 'TK HR: คำร้องได้รับอนุมัติ' else 'TK HR: คำร้องไม่ได้รับอนุมัติ' end$b$);
  if n = s then raise exception 'patch hr_record_action 2 failed'; end if; execute n;
end $mig$;

-- 4. existing open licences (none on 1 Jan 2027) wait for review
update public.hr_records set status = 'pending' where kind = 'license' and status = 'open';

-- 5. reminder 180 days before expiry, once per record + expiry date
create table if not exists private.hr_license_reminded (record_id uuid not null, d2 date not null, at timestamptz not null default now(), primary key (record_id, d2));
alter table private.hr_license_reminded enable row level security;
revoke all on private.hr_license_reminded from public, anon, authenticated;

create or replace function private.hr_license_remind()
returns integer language plpgsql security definer set search_path = ''
as $$
declare r record; n integer := 0; v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  for r in select x.id, x.user_id, x.d2 from public.hr_records x
            where x.kind = 'license' and x.status not in ('cancelled', 'rejected') and x.user_id is not null
              and x.d2 is not null and x.d2 between v_today and v_today + 180
              and not exists (select 1 from private.hr_license_reminded m where m.record_id = x.id and m.d2 = x.d2) loop
    insert into private.hr_license_reminded (record_id, d2) values (r.id, r.d2) on conflict do nothing;
    begin
      perform private.push_notify(array[r.user_id], 'TK HR: ใบอนุญาตประกอบวิชาชีพใกล้หมดอายุ',
        'หมดอายุภายใน 6 เดือน · แตะเพื่อดูวันหมดอายุ', '#/r?k=license', 'hr-license-exp');
    exception when others then null; end;
    n := n + 1;
  end loop;
  delete from private.hr_license_reminded where d2 < v_today - 400;
  return n;
end $$;
revoke all on function private.hr_license_remind() from public, anon, authenticated;

select cron.schedule('hr-license-remind', '0 1 * * *', 'select private.hr_license_remind()');
