-- hr_intern_shared_docs (19 Dec 2026)
-- User: "การเพิ่มเอกสารที่กลุ่มงาน อยากให้มีเมนู เอกสาร … เลือกได้ว่าเอกสารนี้ให้ใครเห็นได้บ้าง ถ้ามีน้องฝึกสอน 60 คน ผมตายเลย มาเพิ่มให้ทีละคน"
-- One row = one file the intern job shares with many student teachers at once: audience all (every student teacher, also later ones),
-- uni (student teachers of the listed universities, exact name as typed in their record) or pick (chosen people).
-- Files live in bucket hr-intern as shared/doc-<ms>.(pdf|jpg). Readers of a row: the intern job (hr_admin included), a student teacher it reaches,
-- a mentor of a student teacher it reaches. Remove = removed_at (hidden, file kept; like hr_intern_docs). Push to the student teachers newly reached.

create table public.hr_intern_shared_docs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('refer', 'plan', 'eval', 'order', 'other')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  file text not null unique check (file ~ '^shared/doc-[0-9]{10,14}\.(pdf|jpg)$'),
  audience text not null check (audience in ('all', 'uni', 'pick')),
  unis text[] not null default '{}' check (cardinality(unis) <= 50),
  ids uuid[] not null default '{}' check (cardinality(ids) <= 500),
  by_user uuid,
  by_name text,
  at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_name text,
  check ((audience = 'uni') = (cardinality(unis) > 0) and (audience = 'pick') = (cardinality(ids) > 0))
);
create index hr_intern_shared_docs_at on public.hr_intern_shared_docs (at desc);

-- does a share reach the caller (student teacher) or one of the caller's mentees? (the intern job sees every row)
create function private.hr_shared_reach(p_aud text, p_unis text[], p_ids uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_job('intern'), false) or exists (
    select 1 from public.hr_interns i
    where (i.id = private.hr_my_intern() or i.id in (select m from private.hr_my_mentees() m))
      and (p_aud = 'all' or (p_aud = 'uni' and btrim(coalesce(i.university, '')) = any (p_unis)) or (p_aud = 'pick' and i.id = any (p_ids))));
$$;
revoke all on function private.hr_shared_reach(text, text[], uuid[]) from public, anon;
grant execute on function private.hr_shared_reach(text, text[], uuid[]) to authenticated;

alter table public.hr_intern_shared_docs enable row level security;
revoke all on public.hr_intern_shared_docs from anon, authenticated;
grant select on public.hr_intern_shared_docs to authenticated;
create policy "staff or intern: hr intern shared docs" on public.hr_intern_shared_docs as restrictive for select to authenticated
  using ((select private.is_staff()) or (select private.hr_my_intern()) is not null);
create policy "reach: hr intern shared docs" on public.hr_intern_shared_docs for select to authenticated
  using (removed_at is null and private.hr_shared_reach(audience, unis, ids));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_shared_docs
  for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- storage: upload = intern job; read = whoever a live share reaches
create function private.hr_shared_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_name !~ '^shared/doc-[0-9]{10,14}\.(pdf|jpg)$' or not coalesce(private.hr_job('intern'), false) then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'hr-intern' and o.name like 'shared/%'
          and o.created_at > now() - interval '1 day') < 100;
end $$;
revoke all on function private.hr_shared_upload_ok(text) from public, anon;
grant execute on function private.hr_shared_upload_ok(text) to authenticated;
create policy "hr intern shared doc upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-intern' and private.hr_shared_upload_ok(name));

create function private.hr_shared_file_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hr_intern_shared_docs d
                 where d.file = p_name and d.removed_at is null and private.hr_shared_reach(d.audience, d.unis, d.ids));
$$;
revoke all on function private.hr_shared_file_ok(text) from public, anon;
grant execute on function private.hr_shared_file_ok(text) to authenticated;
create policy "hr intern shared doc read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-intern' and name like 'shared/%' and private.hr_shared_file_ok(name));

-- ---------------------------------------------------------------- save (new or edit: title, kind, who sees) / remove
create function public.hr_intern_shared_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_by text := private.hr_me_name(); v_id uuid := private.as_uuid(p ->> 'id'); v_old public.hr_intern_shared_docs;
  v_kind text := p ->> 'kind'; v_title text := btrim(coalesce(p ->> 'title', '')); v_aud text := p ->> 'audience';
  v_unis text[]; v_ids uuid[]; v_file text := p ->> 'file'; v_users uuid[]; v_who text;
begin
  if not coalesce(private.hr_job('intern'), false) then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if v_kind is null or v_kind not in ('refer', 'plan', 'eval', 'order', 'other') then raise exception 'ประเภทเอกสารไม่ถูกต้อง'; end if;
  if char_length(v_title) not between 1 and 120 then raise exception 'ใส่ชื่อเอกสาร (ไม่เกิน 120 ตัวอักษร)'; end if;
  if v_aud is null or v_aud not in ('all', 'uni', 'pick') then raise exception 'เลือกว่าใครเห็นเอกสารนี้'; end if;
  select coalesce(array_agg(distinct u), '{}') into v_unis from (
    select btrim(x) u from jsonb_array_elements_text(case when jsonb_typeof(p -> 'unis') = 'array' then p -> 'unis' else '[]' end) x) s
    where v_aud = 'uni' and u <> '';
  select coalesce(array_agg(distinct i.id), '{}') into v_ids from jsonb_array_elements_text(case when jsonb_typeof(p -> 'ids') = 'array' then p -> 'ids' else '[]' end) x
    join public.hr_interns i on i.id = private.as_uuid(x) where v_aud = 'pick';
  if v_aud = 'uni' and cardinality(v_unis) = 0 then raise exception 'เลือกมหาวิทยาลัยอย่างน้อย 1 แห่ง'; end if;
  if v_aud = 'uni' and (cardinality(v_unis) > 50 or exists (select 1 from unnest(v_unis) u where char_length(u) > 120)) then raise exception 'รายชื่อมหาวิทยาลัยไม่ถูกต้อง'; end if;
  if v_aud = 'pick' and cardinality(v_ids) = 0 then raise exception 'เลือกนักศึกษาอย่างน้อย 1 คน'; end if;
  if v_aud = 'pick' and cardinality(v_ids) > 500 then raise exception 'เลือกได้ไม่เกิน 500 คน'; end if;

  if v_id is not null then
    select * into v_old from public.hr_intern_shared_docs where id = v_id for update;
    if not found or v_old.removed_at is not null then raise exception 'ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)'; end if;
    update public.hr_intern_shared_docs set kind = v_kind, title = v_title, audience = v_aud, unis = v_unis, ids = v_ids, updated_at = now() where id = v_id;
  else
    if v_file is null or v_file !~ '^shared/doc-[0-9]{10,14}\.(pdf|jpg)$' then raise exception 'ไฟล์ไม่ถูกต้อง'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = v_file and o.owner_id = auth.uid()::text) then
      raise exception 'ไม่พบไฟล์ที่อัปโหลด ลองใหม่อีกครั้ง'; end if;
    if exists (select 1 from public.hr_intern_shared_docs d where d.file = v_file) then raise exception 'ไฟล์นี้ใช้ไปแล้ว'; end if;
    if (select count(*) from public.hr_intern_shared_docs d where d.removed_at is null) >= 300 then raise exception 'เก็บเอกสารรวมได้ไม่เกิน 300 ไฟล์ (ลบไฟล์ที่ไม่ใช้ก่อน)'; end if;
    insert into public.hr_intern_shared_docs (kind, title, file, audience, unis, ids, by_user, by_name)
      values (v_kind, v_title, v_file, v_aud, v_unis, v_ids, auth.uid(), v_by) returning id into v_id;
  end if;

  v_who := case v_aud when 'all' then 'นักศึกษาทุกคน' when 'uni' then 'มหาวิทยาลัย ' || array_to_string(v_unis, ', ') else 'เลือก ' || cardinality(v_ids) || ' คน' end;
  insert into public.hr_history (menu, by_name, action, detail, ref)
  values ('ฝึกประสบการณ์วิชาชีพ', v_by, case when v_old.id is null then 'เพิ่มเอกสารรวม' else 'แก้เอกสารรวม' end, v_title || ' · ' || left(v_who, 300), v_id::text);

  -- tell the student teachers this share newly reaches (no names in the text); a failed push never blocks the save
  begin
    select array_agg(i.user_id) into v_users from public.hr_interns i
    where i.user_id is not null and i.active
      and (v_aud = 'all' or (v_aud = 'uni' and btrim(coalesce(i.university, '')) = any (v_unis)) or (v_aud = 'pick' and i.id = any (v_ids)))
      and not (v_old.id is not null and (v_old.audience = 'all' or (v_old.audience = 'uni' and btrim(coalesce(i.university, '')) = any (v_old.unis))
               or (v_old.audience = 'pick' and i.id = any (v_old.ids))));
    if cardinality(v_users) > 0 then
      perform private.push_notify(v_users, 'ฝึกประสบการณ์: มีเอกสารใหม่', 'งานฝึกประสบการณ์วิชาชีพแชร์เอกสารให้คุณ', '#/intern?v=eval&go=in-docs', 'hr-intern-doc');
    end if;
  exception when others then null;
  end;
  return v_id;
end $$;
revoke all on function public.hr_intern_shared_save(jsonb) from public, anon;
grant execute on function public.hr_intern_shared_save(jsonb) to authenticated;

create function public.hr_intern_shared_remove(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name(); v_d public.hr_intern_shared_docs;
begin
  if not coalesce(private.hr_job('intern'), false) then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select * into v_d from public.hr_intern_shared_docs where id = p_id for update;
  if not found or v_d.removed_at is not null then raise exception 'ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)'; end if;
  update public.hr_intern_shared_docs set removed_at = now(), removed_name = v_by where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref) values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'ลบเอกสารรวม', v_d.title, p_id::text);
end $$;
revoke all on function public.hr_intern_shared_remove(uuid) from public, anon;
grant execute on function public.hr_intern_shared_remove(uuid) to authenticated;
