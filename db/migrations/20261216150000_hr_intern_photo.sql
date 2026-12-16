-- hr_intern_photo (16 Dec 2026, user: "น้องสามารถเพิ่มภาพโปรไฟล์ แก้ไข ได้")
-- A student teacher sets / replaces / removes their own profile picture. File = bucket hr-intern (private, already readable by
-- the intern job, the mentor and the student teacher) `<intern id>/profile-<ms>.jpg`, uploaded by the student teacher.
-- Student Life's staff-photos bucket stays staff-only (student teachers are not staff).

alter table public.hr_interns add column photo text;
alter table public.hr_interns add constraint hr_interns_photo_check
  check (photo is null or photo ~ ('^' || id::text || '/profile-[0-9]{10,14}\.jpg$'));

-- upload: check-in pictures as before + the profile picture, own folder only, < 20 files a day
create or replace function private.hr_intern_upload_ok(p_name text)
 returns boolean
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_id uuid := private.hr_my_intern();
begin
  if v_id is null or p_name !~ ('^' || v_id::text || '/(in|out|profile)-[0-9]{10,14}\.jpg$') then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'hr-intern' and o.name like v_id::text || '/%'
          and o.created_at > now() - interval '1 day') < 20;
end $function$;

-- the student teacher may delete their own OLD profile files (never the one in use, never a check-in picture)
create policy "hr intern profile delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hr-intern' and owner_id = (select auth.uid())::text
         and name ~ '^[0-9a-f-]{36}/profile-[0-9]{10,14}\.jpg$'
         and split_part(name, '/', 1) = (select private.hr_my_intern())::text
         and name is distinct from (select i.photo from public.hr_interns i where i.id = (select private.hr_my_intern())));

-- set (a file the caller uploaded into their own folder) or remove (null); returns the previous path so the page can delete it
create or replace function public.hr_intern_photo(p_photo text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_id uuid := private.hr_my_intern(); v_old text;
begin
  if v_id is null then raise exception 'เฉพาะนักศึกษาฝึกประสบการณ์ที่ยังฝึกอยู่' using errcode = '42501'; end if;
  p_photo := nullif(btrim(coalesce(p_photo, '')), '');
  if p_photo is not null then
    if p_photo !~ ('^' || v_id::text || '/profile-[0-9]{10,14}\.jpg$') then raise exception 'ชื่อไฟล์รูปไม่ถูกต้อง'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = p_photo and o.owner_id = auth.uid()::text) then
      raise exception 'ยังไม่ได้อัปโหลดรูป'; end if;
  end if;
  select i.photo into v_old from public.hr_interns i where i.id = v_id for update;
  -- updated_at stays: the officer's edit form uses it as its "seen" check, a photo change must not block it
  update public.hr_interns set photo = p_photo where id = v_id;
  return v_old;
end $function$;
revoke all on function public.hr_intern_photo(text) from public, anon;
grant execute on function public.hr_intern_photo(text) to authenticated;
