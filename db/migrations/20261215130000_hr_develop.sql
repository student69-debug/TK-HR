-- งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา (user, 15 Dec 2026: the THK HUMAN Apps Script site brought into TK HR; no separate admin password,
-- rights = the TK HR admin + people assigned to job 'develop' on แนะนำบุคลากรกลุ่มงาน; no staff table — that page already lists them; old data not imported).
-- Tables: hr_trainings, hr_news, hr_documents, hr_feedback, hr_settings. Every staff member reads trainings / news / documents / settings;
-- feedback = the sender's own rows + the develop job. Writes only through the RPCs below. Deletes go to private.hr_trash (kind 'dev').

create or replace function private.hr_url_ok(p text) returns boolean language sql immutable set search_path = '' as $$
  select p is null or (p ~ '^https://[^[:space:]"''<>\\]+$' and length(p) between 12 and 600)
$$;
grant execute on function private.hr_url_ok(text) to authenticated;

create table public.hr_trainings (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 300),
  instructor text check (length(instructor) <= 200),
  location text check (length(location) <= 300),
  category text check (length(category) <= 100),
  format text not null default 'onsite' check (format in ('online', 'onsite', 'hybrid', 'scholarship')),
  deadline timestamptz,
  pd_hours integer check (pd_hours between 0 and 1000),
  description text check (length(description) <= 10000),
  register_url text check (private.hr_url_ok(register_url)),
  cover_url text check (private.hr_url_ok(cover_url)),
  doc_urls jsonb not null default '[]' check (jsonb_typeof(doc_urls) = 'array' and jsonb_array_length(doc_urls) <= 10),
  is_pinned boolean not null default false,
  date_time_groups jsonb not null default '[]' check (jsonb_typeof(date_time_groups) = 'array' and jsonb_array_length(date_time_groups) <= 30),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  by_user uuid default auth.uid(), by_name text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.hr_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 300),
  content text check (length(content) <= 20000),
  image_url text check (private.hr_url_ok(image_url)),
  news_date date not null default (now() at time zone 'Asia/Bangkok')::date,
  is_pinned boolean not null default false,
  by_user uuid default auth.uid(), by_name text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.hr_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 300),
  url text not null check (url is not null and private.hr_url_ok(url)),
  doc_date date not null default (now() at time zone 'Asia/Bangkok')::date,
  by_user uuid default auth.uid(), by_name text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.hr_feedback (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('web', 'topic')),
  user_id uuid default auth.uid(),
  user_name text,
  rating integer check (rating between 1 and 5),
  topic_title text check (length(topic_title) <= 300),
  topic_link text check (private.hr_url_ok(topic_link)),
  message text check (length(message) <= 3000),
  created_at timestamptz not null default now());
create index hr_feedback_user on public.hr_feedback (user_id);
create table public.hr_settings (
  key text primary key check (key in ('dev_report_url')),
  value text check (length(value) <= 600),
  by_name text, updated_at timestamptz not null default now());

do $$
declare t text;
begin
  foreach t in array array['hr_trainings', 'hr_news', 'hr_documents', 'hr_feedback', 'hr_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "staff only: %s" on public.%I as restrictive for select to authenticated using ((select private.is_staff()))', t, t);
    execute format('create trigger zz_readonly_guard before insert or update or delete on public.%I for each statement execute function private.readonly_guard()', t);
  end loop;
end $$;
create policy "staff read: hr trainings" on public.hr_trainings for select to authenticated using (true);
create policy "staff read: hr news" on public.hr_news for select to authenticated using (true);
create policy "staff read: hr documents" on public.hr_documents for select to authenticated using (true);
create policy "staff read: hr settings" on public.hr_settings for select to authenticated using (true);
create policy "own or develop job: hr feedback" on public.hr_feedback for select to authenticated
  using (user_id = (select auth.uid()) or 'develop' = any ((select private.hr_jobs())::text[]));

-- save a training / news / document (develop job). p.id null = new; p.seen = updated_at when editing.
create or replace function public.hr_dev_save(p_kind text, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p ->> 'id', '')::uuid; v_by text := private.hr_me_name(); v_old timestamptz; v_title text;
        v_docs jsonb := coalesce(p -> 'doc_urls', '[]'); v_days jsonb := coalesce(p -> 'date_time_groups', '[]'); e jsonb;
begin
  if not private.hr_job('develop') then raise exception 'เฉพาะผู้รับผิดชอบงานพัฒนาบุคลากร' using errcode = '42501'; end if;
  if p_kind not in ('training', 'news', 'document') or jsonb_typeof(p) <> 'object' then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  v_title := nullif(btrim(coalesce(p ->> case when p_kind = 'training' then 'name' else 'title' end, '')), '');
  if v_title is null then raise exception 'กรอกชื่อ'; end if;
  if v_id is not null then
    execute format('select updated_at from public.%I where id = $1 for update', case p_kind when 'training' then 'hr_trainings' when 'news' then 'hr_news' else 'hr_documents' end)
      into v_old using v_id;
    if v_old is null then raise exception 'ไม่พบรายการ'; end if;
    if nullif(p ->> 'seen', '') is not null and (p ->> 'seen')::timestamptz <> v_old then
      raise exception 'มีคนแก้รายการนี้หลังจากที่คุณเปิด · ปิดแล้วเปิดใหม่' using errcode = '40001'; end if;
  end if;
  if p_kind = 'training' then
    if jsonb_typeof(v_docs) <> 'array' or jsonb_typeof(v_days) <> 'array' then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
    for e in select * from jsonb_array_elements(v_docs) loop
      if jsonb_typeof(e) <> 'object' or not private.hr_url_ok(nullif(e ->> 'url', '')) or nullif(e ->> 'url', '') is null or length(coalesce(e ->> 'title', '')) > 200 then
        raise exception 'ลิงก์เอกสารต้องขึ้นต้นด้วย https://'; end if;
    end loop;
    for e in select * from jsonb_array_elements(v_days) loop
      if jsonb_typeof(e) <> 'object' or (e ->> 'date') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(e ->> 'timeStart', '') !~ '^(\d{2}:\d{2})?$' or coalesce(e ->> 'timeEnd', '') !~ '^(\d{2}:\d{2})?$' then
        raise exception 'วัน-เวลาอบรมไม่ถูกต้อง'; end if;
    end loop;
    if v_id is null then
      insert into public.hr_trainings (name, instructor, location, category, format, deadline, pd_hours, description, register_url, cover_url,
          doc_urls, is_pinned, date_time_groups, tags, by_name)
        values (left(v_title, 300), private.hr_txt(p, 'instructor'), private.hr_txt(p, 'location'), private.hr_txt(p, 'category'),
          coalesce(nullif(p ->> 'format', ''), 'onsite'), nullif(p ->> 'deadline', '')::timestamptz, nullif(p ->> 'pd_hours', '')::int,
          left(nullif(btrim(coalesce(p ->> 'description', '')), ''), 10000), nullif(btrim(coalesce(p ->> 'register_url', '')), ''), nullif(btrim(coalesce(p ->> 'cover_url', '')), ''),
          v_docs, coalesce((p ->> 'is_pinned')::boolean, false), v_days,
          coalesce((select array_agg(left(btrim(x), 40)) from jsonb_array_elements_text(coalesce(p -> 'tags', '[]')) x where btrim(x) <> ''), '{}'), v_by)
        returning id into v_id;
    else
      update public.hr_trainings set name = left(v_title, 300), instructor = private.hr_txt(p, 'instructor'), location = private.hr_txt(p, 'location'),
          category = private.hr_txt(p, 'category'), format = coalesce(nullif(p ->> 'format', ''), 'onsite'), deadline = nullif(p ->> 'deadline', '')::timestamptz,
          pd_hours = nullif(p ->> 'pd_hours', '')::int, description = left(nullif(btrim(coalesce(p ->> 'description', '')), ''), 10000),
          register_url = nullif(btrim(coalesce(p ->> 'register_url', '')), ''), cover_url = nullif(btrim(coalesce(p ->> 'cover_url', '')), ''),
          doc_urls = v_docs, is_pinned = coalesce((p ->> 'is_pinned')::boolean, false), date_time_groups = v_days,
          tags = coalesce((select array_agg(left(btrim(x), 40)) from jsonb_array_elements_text(coalesce(p -> 'tags', '[]')) x where btrim(x) <> ''), '{}'),
          updated_at = now()
        where id = v_id;
    end if;
  elsif p_kind = 'news' then
    if v_id is null then
      insert into public.hr_news (title, content, image_url, news_date, is_pinned, by_name)
        values (left(v_title, 300), left(nullif(btrim(coalesce(p ->> 'content', '')), ''), 20000), nullif(btrim(coalesce(p ->> 'image_url', '')), ''),
          coalesce(nullif(p ->> 'news_date', '')::date, (now() at time zone 'Asia/Bangkok')::date), coalesce((p ->> 'is_pinned')::boolean, false), v_by)
        returning id into v_id;
    else
      update public.hr_news set title = left(v_title, 300), content = left(nullif(btrim(coalesce(p ->> 'content', '')), ''), 20000),
          image_url = nullif(btrim(coalesce(p ->> 'image_url', '')), ''), news_date = coalesce(nullif(p ->> 'news_date', '')::date, news_date),
          is_pinned = coalesce((p ->> 'is_pinned')::boolean, false), updated_at = now()
        where id = v_id;
    end if;
  else
    if v_id is null then
      insert into public.hr_documents (title, url, doc_date, by_name)
        values (left(v_title, 300), btrim(coalesce(p ->> 'url', '')), coalesce(nullif(p ->> 'doc_date', '')::date, (now() at time zone 'Asia/Bangkok')::date), v_by)
        returning id into v_id;
    else
      update public.hr_documents set title = left(v_title, 300), url = btrim(coalesce(p ->> 'url', '')),
          doc_date = coalesce(nullif(p ->> 'doc_date', '')::date, doc_date), updated_at = now()
        where id = v_id;
    end if;
  end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('งานพัฒนาบุคลากร', v_by, case when v_old is null then 'เพิ่ม' else 'แก้ไข' end || case p_kind when 'training' then 'การอบรม' when 'news' then 'ข่าว' else 'เอกสาร' end,
            left(v_title, 200), v_id::text);
  return v_id;
end $$;

-- pin / unpin (develop job)
create or replace function public.hr_dev_pin(p_kind text, p_id uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.hr_job('develop') then raise exception 'เฉพาะผู้รับผิดชอบงานพัฒนาบุคลากร' using errcode = '42501'; end if;
  if p_kind = 'training' then update public.hr_trainings set is_pinned = coalesce(p_pinned, false), updated_at = now() where id = p_id;
  elsif p_kind = 'news' then update public.hr_news set is_pinned = coalesce(p_pinned, false), updated_at = now() where id = p_id;
  else raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if not found then raise exception 'ไม่พบรายการ'; end if;
end $$;

-- delete (develop job, own password) -> bin; restore through hr_restore (kind 'dev')
create or replace function public.hr_dev_delete(p_kind text, p_id uuid, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_t text; v_row jsonb; v_chk text; v_title text;
begin
  if not private.hr_job('develop') then raise exception 'เฉพาะผู้รับผิดชอบงานพัฒนาบุคลากร' using errcode = '42501'; end if;
  v_t := case p_kind when 'training' then 'hr_trainings' when 'news' then 'hr_news' when 'document' then 'hr_documents' when 'feedback' then 'hr_feedback' end;
  if v_t is null then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  execute format('select to_jsonb(x) from public.%I x where x.id = $1', v_t) into v_row using p_id;
  if v_row is null then return 'not_found'; end if;
  v_chk := private.hr_check_password(p_password, 'ลบรายการงานพัฒนาบุคลากร');
  if v_chk <> 'ok' then return v_chk; end if;
  v_title := coalesce(v_row ->> 'name', v_row ->> 'title', v_row ->> 'topic_title', 'ข้อเสนอแนะ');
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    values (p_id, 'dev', v_row || jsonb_build_object('_table', v_t, 'kind', 'develop', 'prefix', '', 'first_name', v_title, 'last_name', ''), auth.uid(), private.hr_me_name())
    on conflict (id) do update set row_data = excluded.row_data, deleted_at = now(), deleted_by = excluded.deleted_by, deleted_by_name = excluded.deleted_by_name;
  execute format('delete from public.%I where id = $1', v_t) using p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref) values ('งานพัฒนาบุคลากร', private.hr_me_name(), 'ลบรายการ', left(v_title, 200), p_id::text);
  return 'ok';
end $$;

-- any staff member sends feedback; the name comes from the account, never from the page; 10 a day
create or replace function public.hr_feedback_send(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_type text := p ->> 'type'; v_id uuid; v_rating int := nullif(p ->> 'rating', '')::int;
begin
  if not private.is_staff() then raise exception 'เฉพาะครูและบุคลากร' using errcode = '42501'; end if;
  if v_type not in ('web', 'topic') then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if (select count(*) from public.hr_feedback f where f.user_id = auth.uid() and f.created_at > now() - interval '1 day') >= 10 then
    raise exception 'ส่งได้วันละไม่เกิน 10 ครั้ง'; end if;
  if v_type = 'web' and (v_rating is null or v_rating not between 1 and 5) then raise exception 'ให้คะแนน 1–5 ดาว'; end if;
  if v_type = 'topic' and nullif(btrim(coalesce(p ->> 'topic_title', '')), '') is null then raise exception 'กรอกชื่อหัวข้ออบรม'; end if;
  if v_type = 'web' and nullif(btrim(coalesce(p ->> 'message', '')), '') is null then raise exception 'กรอกข้อเสนอแนะ'; end if;
  insert into public.hr_feedback (type, user_id, user_name, rating, topic_title, topic_link, message)
    values (v_type, auth.uid(), private.hr_me_name(), case when v_type = 'web' then v_rating end,
      case when v_type = 'topic' then left(btrim(p ->> 'topic_title'), 300) end,
      case when v_type = 'topic' then nullif(btrim(coalesce(p ->> 'topic_link', '')), '') end,
      left(nullif(btrim(coalesce(p ->> 'message', '')), ''), 3000))
    returning id into v_id;
  begin perform private.push_notify(nullif(array_remove(private.hr_job_users('develop'), auth.uid()), '{}'::uuid[]), 'TK HR: มีข้อเสนอแนะใหม่',
    'งานพัฒนาบุคลากร · แตะเพื่ออ่าน', '#/dev?tab=admin&a=feedback', 'hr-dev-feedback');
  exception when others then null; end;
  return v_id;
end $$;

-- settings (develop job): only the report link for now
create or replace function public.hr_setting_set(p_key text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_value, '')), '');
begin
  if not private.hr_job('develop') then raise exception 'เฉพาะผู้รับผิดชอบงานพัฒนาบุคลากร' using errcode = '42501'; end if;
  if p_key <> 'dev_report_url' then raise exception 'ไม่รู้จักการตั้งค่านี้'; end if;
  if not private.hr_url_ok(v) then raise exception 'ลิงก์ต้องขึ้นต้นด้วย https://'; end if;
  insert into public.hr_settings (key, value, by_name, updated_at) values (p_key, v, private.hr_me_name(), now())
    on conflict (key) do update set value = excluded.value, by_name = excluded.by_name, updated_at = now();
  insert into public.hr_history (menu, by_name, action, detail) values ('งานพัฒนาบุคลากร', private.hr_me_name(), 'ตั้งลิงก์รายงานผล', coalesce(v, '(ลบลิงก์)'));
end $$;

revoke all on function public.hr_dev_save(text, jsonb), public.hr_dev_pin(text, uuid, boolean), public.hr_dev_delete(text, uuid, text),
  public.hr_feedback_send(jsonb), public.hr_setting_set(text, text), private.hr_url_ok(text) from public, anon;
grant execute on function public.hr_dev_save(text, jsonb), public.hr_dev_pin(text, uuid, boolean), public.hr_dev_delete(text, uuid, text),
  public.hr_feedback_send(jsonb), public.hr_setting_set(text, text), private.hr_url_ok(text) to authenticated;

-- bin: hr_restore learns kind 'dev' (the permission line added by hr_job_rights already maps row_data.kind 'develop' -> job develop)
do $patch$
declare v text := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure); n text;
begin
  n := replace(v, $q$v_t.kind not in ('person', 'intern', 'record')$q$, $q$v_t.kind not in ('person', 'intern', 'record', 'dev')$q$);
  n := replace(n, $q$  if v_t.kind = 'record' then$q$, $q$  if v_t.kind = 'dev' then
    if coalesce(v_t.row_data ->> '_table', '') not in ('hr_trainings', 'hr_news', 'hr_documents', 'hr_feedback') then raise exception 'ไม่พบรายการในถังขยะ'; end if;
    execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)', v_t.row_data ->> '_table', v_t.row_data ->> '_table') using v_t.row_data;
    delete from private.hr_trash where id = p_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('งานพัฒนาบุคลากร', private.hr_me_name(), 'กู้คืนรายการ', left(v_t.row_data ->> 'first_name', 200), p_id::text);
    return;
  end if;
  if v_t.kind = 'record' then$q$);
  if n = v or position($q$'record', 'dev')$q$ in n) = 0 or position('if v_t.kind = ''dev'' then' in n) = 0 then raise exception 'patch spot not found in hr_restore'; end if;
  execute n;
end $patch$;
