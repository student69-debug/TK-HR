-- สิทธิ์ตามงาน (user, 15 Dec 2026: "ให้แต่ละคนแก้ได้เฉพาะงานที่รับผิดชอบ" + chose "ข: ยกเลิก hr_officer ทุกคนได้สิทธิ์จากการจัดงานอย่างเดียว ยกเว้นแอดมิน"):
-- * hr_admin = every job; a person assigned to a job on the แนะนำบุคลากรกลุ่มงาน page (hr_records kind 'team', data.job) = that job only.
-- * hr_officer is gone (nobody had it on 15 Dec 2026). hr_approver stays (approves, reads, the secret discipline register).
-- * Assigning people (kind 'team') = admin only, because the assignment IS the right. hr_history = admin only.
-- * Readers: hr_reads() = admin, approver, or the 'office' job (สำนักงานกลุ่ม: pending work of every job).
--   Registry (hr_people) also for jobs people / manpower / evaluate / decoration (their dashboards use birth / start dates);
--   every leave also for jobs leave / evaluate; interns for job intern; a register kind for its own job.

-- 1. roles: nobody had hr_officer (checked 15 Dec 2026). hr_roles is written only through hr_set_roles, which from now on accepts
--    hr_admin / hr_approver only (patched below); the table's check constraint is left as it is (no destructive change).

-- 2. helpers
create or replace function private.hr_all_jobs() returns text[] language sql immutable set search_path = '' as $$
  select array['people', 'employees', 'manpower', 'recruit', 'intern', 'leave', 'develop', 'evaluate', 'rank', 'decoration', 'honor',
               'discipline', 'office', 'docs', 'project', 'supplies', 'news', 'welfare', 'meeting', 'guest']
$$;
-- which job a register kind belongs to ('admin' = nobody but hr_admin)
create or replace function private.hr_kind_job(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'employee' then 'employees' when 'license' then 'people' when 'frame' then 'manpower' when 'transfer' then 'manpower'
    when 'recruit' then 'recruit' when 'coaching' then 'recruit' when 'develop' then 'develop' when 'trip' then 'develop'
    when 'evaluate' then 'evaluate' when 'rank' then 'rank' when 'decoration' then 'decoration' when 'honor' then 'honor'
    when 'ethics' then 'discipline' when 'discipline' then 'discipline' when 'docs' then 'docs' when 'project' then 'project'
    when 'supplies' then 'supplies' when 'requisition' then 'supplies' when 'news' then 'news' when 'welfare' then 'welfare'
    when 'meeting' then 'meeting' when 'guest' then 'guest' else 'admin' end
$$;
-- the caller's jobs (admin: all)
create or replace function private.hr_jobs() returns text[] language sql stable security definer set search_path = '' as $$
  select case when not coalesce(private.is_staff(), false) then '{}'::text[]
              when private.hr_has('hr_admin') then private.hr_all_jobs()
              else coalesce((select array_agg(distinct r.data ->> 'job') from public.hr_records r join public.hr_people h on h.id = r.person_id
                              where r.kind = 'team' and r.status <> 'cancelled' and h.user_id = auth.uid() and r.data ->> 'job' <> 'lead'), '{}'::text[]) end
$$;
create or replace function private.hr_job(p_job text) returns boolean language sql stable security definer set search_path = '' as $$
  select private.hr_has('hr_admin') or coalesce(p_job = any (private.hr_jobs()), false)
$$;
-- accounts assigned to a job (for notices; admins are the callers' fallback)
create or replace function private.hr_job_users(p_job text) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct h.user_id), '{}'::uuid[]) from public.hr_records r join public.hr_people h on h.id = r.person_id
   where r.kind = 'team' and r.status <> 'cancelled' and r.data ->> 'job' = p_job and h.user_id is not null
$$;
create or replace function private.hr_officer() returns boolean language sql stable security definer set search_path = '' as $$
  select private.hr_has('hr_admin')  -- legacy name: no caller left after this migration
$$;
create or replace function private.hr_reads() returns boolean language sql stable security definer set search_path = '' as $$
  select private.hr_has('hr_admin') or private.hr_has('hr_approver') or coalesce('office' = any (private.hr_jobs()), false)
$$;
create or replace function private.hr_people_reader() returns boolean language sql stable security definer set search_path = '' as $$
  select private.hr_reads() or private.hr_jobs() && array['people', 'manpower', 'evaluate', 'decoration']
$$;
create or replace function private.hr_leave_reader() returns boolean language sql stable security definer set search_path = '' as $$
  select private.hr_reads() or private.hr_jobs() && array['leave', 'evaluate']
$$;
create or replace function private.hr_intern_reader() returns boolean language sql stable security definer set search_path = '' as $$
  select private.hr_reads() or coalesce('intern' = any (private.hr_jobs()), false)
$$;
create or replace function public.hr_my_jobs() returns text[] language sql stable security definer set search_path = '' as $$
  select private.hr_jobs()
$$;
revoke all on function private.hr_all_jobs(), private.hr_kind_job(text), private.hr_jobs(), private.hr_job(text), private.hr_job_users(text),
  private.hr_people_reader(), private.hr_leave_reader(), private.hr_intern_reader(), public.hr_my_jobs() from public, anon;
grant execute on function private.hr_kind_job(text), private.hr_jobs(), private.hr_job(text), private.hr_people_reader(), private.hr_leave_reader(),
  private.hr_intern_reader(), public.hr_my_jobs() to authenticated;

-- 3. policies
alter policy "hr officers read hr history" on public.hr_history using ((select private.hr_has('hr_admin')));
alter policy "own row or hr readers" on public.hr_people using (user_id = (select auth.uid()) or (select private.hr_people_reader()));
alter policy "own or hr readers: hr leaves" on public.hr_leaves using (user_id = (select auth.uid()) or (select private.hr_leave_reader()));
alter policy "hr readers, mentor or self: hr interns" on public.hr_interns
  using ((select private.hr_intern_reader()) or user_id = (select auth.uid()) or id in (select private.hr_my_mentees()));
alter policy "hr readers, mentor or self: hr intern days" on public.hr_intern_days
  using ((select private.hr_intern_reader()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));
alter policy "hr readers, mentor or self: hr intern logs" on public.hr_intern_logs
  using ((select private.hr_intern_reader()) or intern_id = (select private.hr_my_intern()) or intern_id in (select private.hr_my_mentees()));
alter policy "per kind: hr records" on public.hr_records using (
  case private.hr_rec_read(kind)
    when 'all' then true
    when 'secret' then (select private.hr_has('hr_approver'))
    when 'readers' then (select private.hr_reads()) or private.hr_kind_job(kind) = any ((select private.hr_jobs())::text[])
    else user_id = (select auth.uid()) or (select private.hr_reads()) or private.hr_kind_job(kind) = any ((select private.hr_jobs())::text[])
  end);

-- 4. functions: every hr_officer() check becomes the job's check (patched in place; each patch must change the text)
do $patch$
declare r record; v text; n text;
begin
  for r in select * from (values
    ('public.hr_accounts()', $q$if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if not private.hr_job('people') then raise exception 'เฉพาะผู้รับผิดชอบงานทะเบียนประวัติ'$q$),
    ('public.hr_holiday_set(date,text)', $q$if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if not private.hr_job('leave') then raise exception 'เฉพาะผู้รับผิดชอบงานการลา'$q$),
    ('public.hr_import(jsonb)', $q$if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if not private.hr_job('people') then raise exception 'เฉพาะผู้รับผิดชอบงานทะเบียนประวัติ'$q$),
    ('public.hr_person_delete(uuid,text)', $q$if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if not private.hr_job('people') then raise exception 'เฉพาะผู้รับผิดชอบงานทะเบียนประวัติ'$q$),
    ('public.hr_seed_from_accounts()', $q$if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if not private.hr_job('people') then raise exception 'เฉพาะผู้รับผิดชอบงานทะเบียนประวัติ'$q$),
    ('public.hr_person_save(jsonb)', $q$v_off boolean := private.hr_officer();$q$,
     $q$v_off boolean := private.hr_job('people');$q$),
    ('public.hr_intern_save(jsonb)', $q$if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ'$q$),
    ('public.hr_intern_delete(uuid,text)', $q$if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ'$q$),
    ('public.hr_intern_review(uuid,text)', $q$private.hr_officer() or v_l.intern_id$q$,
     $q$private.hr_job('intern') or v_l.intern_id$q$),
    ('public.hr_intern_day_ok(uuid,boolean)', $q$private.hr_officer() or v_d.intern_id$q$,
     $q$private.hr_job('intern') or v_d.intern_id$q$),
    ('private.hr_intern_sees(uuid)', $q$select private.hr_reads() or$q$,
     $q$select private.hr_intern_reader() or$q$),
    ('public.hr_leave_action(uuid,text,text)', $q$private.hr_officer()$q$,
     $q$private.hr_job('leave')$q$),
    ('private.hr_leave_file_ok(text,boolean)', $q$private.hr_reads()$q$,
     $q$private.hr_leave_reader()$q$),
    ('public.hr_leave_save(jsonb)', $q$select array_agg(distinct r.user_id) into v_to_whom from public.hr_roles r where r.role = 'hr_officer';$q$,
     $q$v_to_whom := nullif(private.hr_job_users('leave'), '{}'::uuid[]);$q$),
    ('public.hr_set_roles(uuid,text[])', $q$r not in ('hr_admin', 'hr_officer', 'hr_approver')$q$,
     $q$r not in ('hr_admin', 'hr_approver')$q$),
    ('public.hr_record_action(uuid,text,text)', $q$else private.hr_officer() end$q$,
     $q$else private.hr_job(private.hr_kind_job(v.kind)) end$q$),
    ('public.hr_record_save(jsonb)', $q$v_off boolean := private.hr_officer();$q$,
     $q$v_off boolean := false;$q$),
    ('public.hr_record_save(jsonb)', $q$  v_w := private.hr_rec_write(v_kind); v_appr := private.hr_rec_approval(v_kind);$q$,
     $q$  v_off := private.hr_job(private.hr_kind_job(v_kind));
  if v_kind = 'team' and coalesce(p -> 'data' ->> 'job', '') <> 'lead' and not coalesce((p -> 'data' ->> 'job') = any (private.hr_all_jobs()), false) then
    raise exception 'ไม่รู้จักงานนี้'; end if;
  v_w := private.hr_rec_write(v_kind); v_appr := private.hr_rec_approval(v_kind);$q$),
    ('public.hr_record_save(jsonb)', $q$if v_w = 'officer' and not v_off then raise exception 'เฉพาะเจ้าหน้าที่บุคคล'$q$,
     $q$if v_w = 'officer' and not v_off then raise exception 'เฉพาะผู้รับผิดชอบงานนี้'$q$),
    ('public.hr_record_save(jsonb)', $q$where r.role = case when v_appr = 'approver' then 'hr_approver' else 'hr_officer' end and r.user_id <> auth.uid();$q$,
     $q$where r.role = 'hr_approver' and v_appr = 'approver' and r.user_id <> auth.uid();
      if v_appr <> 'approver' then v_to := nullif(array_remove(private.hr_job_users(private.hr_kind_job(v_kind)), auth.uid()), '{}'::uuid[]); end if;$q$),
    ('public.hr_restore(uuid)', $q$  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  select * into v_t from private.hr_trash where id = p_id for update;
  if not found or v_t.kind not in ('person', 'intern', 'record') then raise exception 'ไม่พบรายการในถังขยะ'; end if;$q$,
     $q$  select * into v_t from private.hr_trash where id = p_id for update;
  if not found or v_t.kind not in ('person', 'intern', 'record') then raise exception 'ไม่พบรายการในถังขยะ'; end if;
  if not (case when v_t.kind = 'person' then private.hr_job('people') when v_t.kind = 'intern' then private.hr_job('intern')
               when v_t.row_data ->> 'kind' = 'discipline' then private.hr_has('hr_approver')
               else private.hr_job(private.hr_kind_job(v_t.row_data ->> 'kind')) end) then
    raise exception 'เฉพาะผู้รับผิดชอบงานนี้' using errcode = '42501'; end if;$q$)
  ) as t(fn, old, new) loop
    v := pg_get_functiondef(r.fn::regprocedure);
    n := replace(v, r.old, r.new);
    if n = v then raise exception 'patch spot not found in %: %', r.fn, left(r.old, 80); end if;
    execute n;
  end loop;
end $patch$;

create or replace function private.hr_rec_can(p_id uuid, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v public.hr_records; v_job boolean;
begin
  if not private.is_staff() then return false; end if;
  select * into v from public.hr_records where id = p_id;
  if not found then return false; end if;
  v_job := private.hr_job(private.hr_kind_job(v.kind));
  if p_write then
    return case private.hr_rec_write(v.kind)
      when 'secret' then private.hr_has('hr_approver')
      when 'self' then v_job or (v.user_id = auth.uid() and v.status in ('open', 'pending'))
      else v_job end;
  end if;
  return case private.hr_rec_read(v.kind)
    when 'all' then true when 'secret' then private.hr_has('hr_approver')
    when 'readers' then private.hr_reads() or v_job
    else v.user_id = auth.uid() or private.hr_reads() or v_job end;
end $$;

create or replace function public.hr_trash_list() returns table(id uuid, kind text, name text, deleted_at timestamptz, deleted_by_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select t.id, t.kind, trim(coalesce(t.row_data ->> 'prefix', '') || coalesce(t.row_data ->> 'first_name', '') || ' ' || coalesce(t.row_data ->> 'last_name', '')),
      t.deleted_at, t.deleted_by_name from private.hr_trash t
    where t.deleted_at > now() - interval '30 days'
      and (case when t.kind = 'person' then private.hr_job('people') when t.kind = 'intern' then private.hr_job('intern')
                when t.row_data ->> 'kind' = 'discipline' then private.hr_has('hr_approver')
                else private.hr_job(private.hr_kind_job(t.row_data ->> 'kind')) end)
    order by t.deleted_at desc;
end $$;
