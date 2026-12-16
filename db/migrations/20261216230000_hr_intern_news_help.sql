-- hr_intern_news_help (16 Dec 2026, user: student teachers get an app; announcements from the intern job + a help / suggestion channel to the mentor)
-- * public.hr_intern_news + hr_intern_news_save / hr_intern_news_hide: the intern job (hr_job('intern')) posts, edits and hides announcements
--   (title, text, one picture = news/<ms>.jpg in hr-intern or an https link, one https link). Student teachers and staff read the visible ones. Hidden = never shown again, row kept.
-- * public.hr_intern_help + hr_intern_help_send / hr_intern_help_reply: a student teacher sends a help request or a suggestion (5 a Bangkok day);
--   the mentor and the intern job get a push; they (or the intern job) reply and may mark it done. No bin: nothing is deleted.
-- * Storage: the intern job may upload news/<ms>.jpg into hr-intern (20 a day); staff and student teachers may read news/*;
--   the uploader may delete an own news/* file that no announcement uses (a save that failed after the upload).

-- ---------------------------------------------------------------- announcements
create table public.hr_intern_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 3000),
  image text,
  link text,
  by_user uuid,
  by_name text,
  at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  hidden_at timestamptz
);
create index hr_intern_news_at on public.hr_intern_news (at desc);
alter table public.hr_intern_news enable row level security;
revoke all on public.hr_intern_news from anon, authenticated;
grant select on public.hr_intern_news to authenticated;
create policy "staff or intern: hr intern news" on public.hr_intern_news as restrictive for select to authenticated
  using ((select private.is_staff()) or (select private.hr_my_intern()) is not null);
create policy "read: hr intern news" on public.hr_intern_news for select to authenticated
  using ((select private.is_staff()) or hidden_at is null);
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_news for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- help / suggestion messages
create table public.hr_intern_help (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns(id) on delete cascade,
  kind text not null check (kind in ('help', 'suggest')),
  message text not null check (char_length(message) between 1 and 1000),
  status text not null default 'new' check (status in ('new', 'done')),
  reply text check (reply is null or char_length(reply) <= 1000),
  reply_by_user uuid,
  reply_by_name text,
  reply_at timestamptz,
  by_user uuid,
  at timestamptz not null default now()
);
create index hr_intern_help_intern on public.hr_intern_help (intern_id, at desc);
alter table public.hr_intern_help enable row level security;
revoke all on public.hr_intern_help from anon, authenticated;
grant select on public.hr_intern_help to authenticated;
create policy "staff or intern: hr intern help" on public.hr_intern_help as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr intern sees: hr intern help" on public.hr_intern_help for select to authenticated
  using (private.hr_intern_sees(intern_id));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_help for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- storage: announcement pictures (intern job only)
-- Note: the 20-a-day cap below is a soft cap (parallel uploads can each count fewer than 20 before any of them is stored).
create function private.hr_news_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_name is null or p_name !~ '^news/[0-9]{10,14}\.jpg$' or not private.hr_job('intern') then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'hr-intern' and o.name like 'news/%'
          and o.owner_id = (select auth.uid())::text and o.created_at > now() - interval '1 day') < 20;
end $$;
revoke all on function private.hr_news_upload_ok(text) from public, anon;
grant execute on function private.hr_news_upload_ok(text) to authenticated;
create policy "hr intern news photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-intern' and private.hr_news_upload_ok(name));
create policy "hr intern news read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-intern' and name like 'news/%' and ((select private.is_staff()) or (select private.hr_my_intern()) is not null));
create policy "hr intern news photo delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hr-intern' and name like 'news/%' and owner_id = (select auth.uid())::text
         and not exists (select 1 from public.hr_intern_news n where n.image = objects.name));

-- ---------------------------------------------------------------- announcements: save / hide
-- p: id (edit a visible one), title, body, image, link, seen (= updated_at of the row being edited)
create function public.hr_intern_news_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_edit uuid; v_row public.hr_intern_news; v_title text := btrim(coalesce(p ->> 'title', '')); v_body text := btrim(coalesce(p ->> 'body', ''));
        v_image text := nullif(btrim(coalesce(p ->> 'image', '')), ''); v_link text := nullif(btrim(coalesce(p ->> 'link', '')), ''); v_new uuid;
begin
  if not private.hr_job('intern') then
    raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  begin
    v_edit := nullif(p ->> 'id', '')::uuid;
  exception when others then raise exception 'ข้อมูลไม่ถูกต้อง';
  end;
  if v_edit is not null then
    select * into v_row from public.hr_intern_news where id = v_edit for update;
    if not found or v_row.hidden_at is not null then raise exception 'ไม่พบประกาศนี้'; end if;
    begin
      if (p ->> 'seen')::timestamptz is distinct from v_row.updated_at then
        raise exception 'มีคนแก้ประกาศนี้ไปแล้ว · เปิดใหม่แล้วลองอีกครั้ง' using errcode = '40001'; end if;
    exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation then
      raise exception 'มีคนแก้ประกาศนี้ไปแล้ว · เปิดใหม่แล้วลองอีกครั้ง' using errcode = '40001';
    end;
  end if;
  if char_length(v_title) not between 1 and 120 then raise exception 'ชื่อประกาศต้องมี 1–120 ตัวอักษร'; end if;
  if char_length(v_body) > 3000 then raise exception 'ข้อความยาวเกิน 3000 ตัวอักษร'; end if;
  if char_length(v_image) > 600 then raise exception 'ลิงก์รูปยาวเกิน 600 ตัวอักษร'; end if;
  if char_length(v_link) > 600 then raise exception 'ลิงก์ยาวเกิน 600 ตัวอักษร'; end if;
  if v_image is not null then
    if v_image like 'news/%' then
      if v_image !~ '^news/[0-9]{10,14}\.jpg$' then raise exception 'รูปประกาศไม่ถูกต้อง'; end if;
      if v_image is distinct from v_row.image
         and not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = v_image and o.owner_id = auth.uid()::text
                        and coalesce(o.metadata ->> 'mimetype', 'image/jpeg') = 'image/jpeg') then
        raise exception 'รูปประกาศไม่ถูกต้อง · อัปโหลดรูปใหม่แล้วลองอีกครั้ง'; end if;
    elsif not (private.hr_url_ok(v_image) and v_image like 'https://%') then
      raise exception 'ลิงก์รูปต้องขึ้นต้นด้วย https://';
    end if;
  end if;
  if v_link is not null and not (private.hr_url_ok(v_link) and v_link like 'https://%') then
    raise exception 'ลิงก์ต้องขึ้นต้นด้วย https://'; end if;
  if v_edit is not null then
    update public.hr_intern_news set title = v_title, body = v_body, image = v_image, link = v_link, updated_at = now() where id = v_edit;
    v_new := v_edit;
  else
    insert into public.hr_intern_news (title, body, image, link, by_user, by_name)
      values (v_title, v_body, v_image, v_link, auth.uid(), private.hr_me_name()) returning id into v_new;
  end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(),
      case when v_edit is not null then 'แก้ไขประกาศงานฝึกประสบการณ์' else 'ประกาศงานฝึกประสบการณ์' end, left(v_title, 120), v_new::text);
  return v_new;
end $$;
revoke all on function public.hr_intern_news_save(jsonb) from public, anon;
grant execute on function public.hr_intern_news_save(jsonb) to authenticated;

create function public.hr_intern_news_hide(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_row public.hr_intern_news;
begin
  if not private.hr_job('intern') then
    raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select * into v_row from public.hr_intern_news where id = p_id for update;
  if not found or v_row.hidden_at is not null then raise exception 'ไม่พบประกาศนี้'; end if;
  update public.hr_intern_news set hidden_at = now() where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ลบประกาศงานฝึกประสบการณ์', left(v_row.title, 120), p_id::text);
end $$;
revoke all on function public.hr_intern_news_hide(uuid) from public, anon;
grant execute on function public.hr_intern_news_hide(uuid) to authenticated;

-- ---------------------------------------------------------------- help messages: send / reply
create function public.hr_intern_help_send(p_kind text, p_message text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_msg text := btrim(coalesce(p_message, '')); v_new uuid; v_to uuid[];
begin
  if v_id is null then
    if exists (select 1 from public.hr_interns i where i.user_id = auth.uid() and not i.active) then
      raise exception 'สิ้นสุดการฝึกแล้ว · ส่งข้อความไม่ได้' using errcode = '42501'; end if;
    raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = v_id and active for update;  -- serializes one student teacher's sends (5-a-day cap)
  if not found then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('help', 'suggest') then raise exception 'เลือกประเภทข้อความ'; end if;
  if char_length(v_msg) = 0 then raise exception 'พิมพ์ข้อความ'; end if;
  if char_length(v_msg) > 1000 then raise exception 'ข้อความยาวเกิน 1000 ตัวอักษร'; end if;
  if (select count(*) from public.hr_intern_help h where h.intern_id = v_id and (h.at at time zone 'Asia/Bangkok')::date = private.hr_bkk_today()) >= 5 then
    raise exception 'ส่งข้อความได้วันละไม่เกิน 5 เรื่อง'; end if;
  insert into public.hr_intern_help (intern_id, kind, message, by_user) values (v_id, p_kind, v_msg, auth.uid()) returning id into v_new;
  -- the mentor and the intern job (text carries no name)
  v_to := array(select distinct u from unnest(
    coalesce(array[(select h.user_id from public.hr_people h where h.id = v_i.mentor_id)], '{}') || coalesce(private.hr_job_users('intern'), '{}')) u
    where u is not null);
  begin
    if cardinality(v_to) > 0 then
      perform private.push_notify(v_to, 'ฝึกประสบการณ์: ข้อความจากนักศึกษา', 'นักศึกษาฝึกประสบการณ์ส่งข้อความ ขอความช่วยเหลือ / ข้อเสนอแนะ',
        '#/intern?tab=help', 'hr-intern-help');
    end if;
  exception when others then null;
  end;
  return v_new;
end $$;
revoke all on function public.hr_intern_help_send(text, text) from public, anon;
grant execute on function public.hr_intern_help_send(text, text) to authenticated;

create function public.hr_intern_help_reply(p_id uuid, p_reply text, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_h public.hr_intern_help; v_i public.hr_interns; v_reply text := nullif(btrim(coalesce(p_reply, '')), '');
begin
  select * into v_h from public.hr_intern_help where id = p_id for update;
  if not found then raise exception 'ไม่พบข้อความนี้'; end if;
  if not (private.hr_job('intern') or v_h.intern_id in (select private.hr_my_mentees())) then
    raise exception 'เฉพาะครูพี่เลี้ยงหรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if v_reply is null and not coalesce(p_done, false) then raise exception 'พิมพ์คำตอบ'; end if;
  if char_length(v_reply) > 1000 then raise exception 'คำตอบยาวเกิน 1000 ตัวอักษร'; end if;
  update public.hr_intern_help set
    reply = coalesce(v_reply, reply),
    reply_by_user = case when v_reply is not null then auth.uid() else reply_by_user end,
    reply_by_name = case when v_reply is not null then private.hr_me_name() else reply_by_name end,
    reply_at = case when v_reply is not null then now() else reply_at end,
    status = case when coalesce(p_done, false) then 'done' else status end
    where id = p_id;
  select * into v_i from public.hr_interns where id = v_h.intern_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ตอบข้อความนักศึกษา',
      trim(coalesce(v_i.prefix, '') || coalesce(v_i.first_name, '') || ' ' || coalesce(v_i.last_name, '')), v_h.intern_id::text);
end $$;
revoke all on function public.hr_intern_help_reply(uuid, text, boolean) from public, anon;
grant execute on function public.hr_intern_help_reply(uuid, text, boolean) to authenticated;

-- Not idempotent: must run after 20261216200000_hr_intern_leave.sql (re-running that older file would restore the old url).
-- ---------------------------------------------------------------- leave decision push opens the student's ปฏิทิน view (the leave card moved there with the app redesign)
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_leave_act(uuid,text,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '''#/intern'', ''hr-intern-leave''', '''#/intern?v=cal&go=in-leave'', ''hr-intern-leave''');
  if v_new = v_src then raise exception 'leave push url patch did not apply'; end if;
  execute v_new;
end $$;
