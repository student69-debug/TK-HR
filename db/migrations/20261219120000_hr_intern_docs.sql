-- hr_intern_docs (19 Dec 2026)
-- User: "ตอนกรอกเพิ่มชื่อน้อง เพิ่มระบบเก็บเอกสารด้วย เช่นเอกสารส่งตัว … น้องก็ดูได้ … นิเทศได้ป่ะ เอกสารที่เกี่ยวข้อง"
-- One row = one file (PDF or JPEG) of one student teacher. The intern job (hr_admin included) adds / removes; the student teacher,
-- the mentor and intern readers see them (same as the timetable). Files live in the private bucket hr-intern as <intern id>/doc-<ms>.(pdf|jpg),
-- so the existing hr-intern read policy (reader / own folder / mentees) already decides who opens a file.
-- Remove = removed_at (hidden, file kept; like announcements: no bin for a document list). Deleting the whole student teacher keeps the rows (bin).

create table public.hr_intern_docs (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.hr_interns (id) on delete cascade,
  kind text not null check (kind in ('refer', 'plan', 'eval', 'order', 'other')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  file text not null check (file ~ '^[0-9a-f-]{36}/doc-[0-9]{10,14}\.(pdf|jpg)$'),
  by_user uuid,
  by_name text,
  at timestamptz not null default now(),
  removed_at timestamptz,
  removed_name text,
  unique (file)
);
create index hr_intern_docs_intern on public.hr_intern_docs (intern_id);

alter table public.hr_intern_docs enable row level security;
revoke all on public.hr_intern_docs from anon, authenticated;
grant select on public.hr_intern_docs to authenticated;
create policy "staff or intern: hr intern docs" on public.hr_intern_docs as restrictive for select to authenticated
  using ((select private.is_staff()) or intern_id = (select private.hr_my_intern()));
create policy "hr intern sees: hr intern docs" on public.hr_intern_docs for select to authenticated
  using (private.hr_intern_sees(intern_id));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_docs
  for each statement execute function private.readonly_guard();

-- ---------------------------------------------------------------- storage: the intern job uploads into a student teacher's folder
create function private.hr_doc_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_intern uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/doc-[0-9]{10,14}\.(pdf|jpg)$' then return false; end if;
  v_intern := private.as_uuid(split_part(p_name, '/', 1));
  if v_intern is null or not private.hr_job('intern') or not exists (select 1 from public.hr_interns i where i.id = v_intern) then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'hr-intern' and o.name like v_intern::text || '/doc-%'
          and o.created_at > now() - interval '1 day') < 30;
end $$;
revoke all on function private.hr_doc_upload_ok(text) from public, anon;
grant execute on function private.hr_doc_upload_ok(text) to authenticated;
create policy "hr intern doc upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-intern' and private.hr_doc_upload_ok(name));

-- ---------------------------------------------------------------- add / remove
create function public.hr_intern_doc_add(p_intern uuid, p_kind text, p_title text, p_file text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name(); v_i public.hr_interns; v_name text; v_title text := btrim(coalesce(p_title, '')); v_id uuid;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select * into v_i from public.hr_interns where id = p_intern;
  if not found then raise exception 'ไม่พบนักศึกษาคนนี้'; end if;
  if p_kind is null or p_kind not in ('refer', 'plan', 'eval', 'order', 'other') then raise exception 'ประเภทเอกสารไม่ถูกต้อง'; end if;
  if char_length(v_title) not between 1 and 120 then raise exception 'ใส่ชื่อเอกสาร (ไม่เกิน 120 ตัวอักษร)'; end if;
  if p_file is null or p_file !~ ('^' || p_intern::text || '/doc-[0-9]{10,14}\.(pdf|jpg)$') then raise exception 'ไฟล์ไม่ถูกต้อง'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = p_file and o.owner_id = auth.uid()::text) then
    raise exception 'ไม่พบไฟล์ที่อัปโหลด ลองใหม่อีกครั้ง'; end if;
  if exists (select 1 from public.hr_intern_docs d where d.file = p_file) then raise exception 'ไฟล์นี้ใช้ไปแล้ว'; end if;
  if (select count(*) from public.hr_intern_docs d where d.intern_id = p_intern and d.removed_at is null) >= 30 then
    raise exception 'เก็บเอกสารได้ไม่เกิน 30 ไฟล์ต่อคน (ลบไฟล์ที่ไม่ใช้ก่อน)'; end if;
  insert into public.hr_intern_docs (intern_id, kind, title, file, by_user, by_name)
    values (p_intern, p_kind, v_title, p_file, auth.uid(), v_by) returning id into v_id;
  v_name := btrim(concat_ws(' ', coalesce(v_i.prefix, '') || v_i.first_name, v_i.last_name));
  insert into public.hr_history (menu, by_name, action, detail, ref)
  values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'เพิ่มเอกสารนักศึกษา', v_name || ' · ' || v_title, p_intern::text);
  -- tell the student teacher (no name in the text); a failed push never blocks the save
  begin
    if v_i.user_id is not null then
      perform private.push_notify(array[v_i.user_id], 'ฝึกประสบการณ์: มีเอกสารใหม่', 'งานฝึกประสบการณ์วิชาชีพเพิ่มเอกสารที่เกี่ยวข้องให้คุณ',
        '#/intern?v=eval&go=in-docs', 'hr-intern-doc');
    end if;
  exception when others then null;
  end;
  return v_id;
end $$;
revoke all on function public.hr_intern_doc_add(uuid, text, text, text) from public, anon;
grant execute on function public.hr_intern_doc_add(uuid, text, text, text) to authenticated;

create function public.hr_intern_doc_remove(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name(); v_d public.hr_intern_docs; v_name text;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  select * into v_d from public.hr_intern_docs where id = p_id for update;
  if not found or v_d.removed_at is not null then raise exception 'ไม่พบเอกสารนี้ (อาจถูกลบไปแล้ว)'; end if;
  update public.hr_intern_docs set removed_at = now(), removed_name = v_by where id = p_id;
  select btrim(concat_ws(' ', coalesce(i.prefix, '') || i.first_name, i.last_name)) into v_name from public.hr_interns i where i.id = v_d.intern_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
  values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'ลบเอกสารนักศึกษา', coalesce(v_name, '') || ' · ' || v_d.title, v_d.intern_id::text);
end $$;
revoke all on function public.hr_intern_doc_remove(uuid) from public, anon;
grant execute on function public.hr_intern_doc_remove(uuid) to authenticated;

-- ---------------------------------------------------------------- the bin keeps the documents (delete / restore a student teacher; checked replace)
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, '''_feedback'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_feedback v where v.intern_id = p_id), ''[]''::jsonb)),',
    '''_feedback'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_feedback v where v.intern_id = p_id), ''[]''::jsonb),
      ''_docs'', coalesce((select jsonb_agg(to_jsonb(v)) from public.hr_intern_docs v where v.intern_id = p_id), ''[]''::jsonb)),');
  if v_new = v_src then raise exception 'delete patch did not apply'; end if;
  execute v_new;
end $$;

do $$
declare v_src text := pg_get_functiondef('public.hr_restore(uuid)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'insert into public.hr_intern_fixes select',
    'insert into public.hr_intern_docs select (jsonb_populate_record(null::public.hr_intern_docs, e)).* from jsonb_array_elements(coalesce(v_t.row_data -> ''_docs'', ''[]''::jsonb)) e;
    insert into public.hr_intern_fixes select');
  if v_new = v_src then raise exception 'restore patch did not apply'; end if;
  execute v_new;
end $$;
