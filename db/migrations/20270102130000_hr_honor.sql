-- ยกย่องเชิดชูเกียรติ (user, 2 Jan 2027: "เพิ่มแบบหลายคนได้ … ทำแบบวางภาพ drag ได้ด้วย GAS เดะมีปุ่มตั้งค่าใหม่สำหรับครูกลุ่มงานนี้ โชว์แค่ครูกลุ่มงาน"):
-- (1) per-job Google-Drive config so each job can have its OWN photo store (honor uses a different Drive folder than แนะนำบุคลากร);
-- (2) add one award to many honorees at once; (3) set / clear the photo (lh3 public link) of a honor card.
-- The honor photo lives in hr_records.data.photo (a public Drive lh3 URL, like รูปบุคลากร) — the card shows it, else the staff avatar.

-- (1) per-job Drive config (private; only the job's staff read / write their own row)
create table if not exists private.hr_job_drive (
  job text primary key check (length(job) between 1 and 40),
  url text not null check (url ~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$'),
  secret text not null check (secret ~ '^[a-z2-9]{24,64}$'),
  set_by text, set_at timestamptz not null default now());
alter table private.hr_job_drive enable row level security;
revoke all on private.hr_job_drive from public, anon, authenticated;

create or replace function public.hr_job_drive_get(p_job text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r private.hr_job_drive;
begin
  if not coalesce(private.hr_job(p_job), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from private.hr_job_drive where job = p_job;
  if not found then return null; end if;
  return jsonb_build_object('url', r.url, 'secret', r.secret, 'set_by', r.set_by, 'set_at', r.set_at);
end $$;

create or replace function public.hr_job_drive_set(p_job text, p_url text, p_secret text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name();
begin
  if p_job is null or length(p_job) > 40 or not coalesce(private.hr_job(p_job), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if nullif(btrim(p_url), '') is null then
    delete from private.hr_job_drive where job = p_job;
    insert into public.hr_history (menu, by_name, action, detail) values ('ยกย่องเชิดชูเกียรติ', v_by, 'ยกเลิกที่เก็บรูป (Google Drive)', p_job);
    return;
  end if;
  if btrim(p_url) !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$' then raise exception 'URL ต้องเป็นเว็บแอป Apps Script ที่ลงท้ายด้วย /exec'; end if;
  if coalesce(p_secret, '') !~ '^[a-z2-9]{24,64}$' then raise exception 'รหัสลับไม่ถูกต้อง'; end if;
  insert into private.hr_job_drive (job, url, secret, set_by, set_at) values (p_job, btrim(p_url), p_secret, v_by, now())
    on conflict (job) do update set url = excluded.url, secret = excluded.secret, set_by = excluded.set_by, set_at = excluded.set_at;
  insert into public.hr_history (menu, by_name, action, detail) values ('ยกย่องเชิดชูเกียรติ', v_by, 'ตั้งค่าที่เก็บรูป (Google Drive)', p_job);
end $$;

-- (2) add one award to many honorees
create or replace function public.hr_honor_add_many(p_award jsonb, p_people uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare v_name text := private.hr_me_name(); n int := 0; pid uuid;
  v_title text := nullif(btrim(p_award->>'title'), '');
  v_level text := p_award->>'level';
  v_org text := nullif(btrim(coalesce(p_award->>'org', '')), '');
  v_d1 text := nullif(p_award->>'d1', '');
begin
  if not coalesce(private.hr_job('honor'), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_title is null then raise exception 'ต้องระบุชื่อรางวัล'; end if;
  if v_level not in ('school', 'area', 'province', 'nation', 'intl') then raise exception 'ระดับไม่ถูกต้อง'; end if;
  if v_d1 is not null and v_d1 !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'วันที่ไม่ถูกต้อง'; end if;
  if array_length(p_people, 1) is null or array_length(p_people, 1) > 100 then raise exception 'เลือกผู้ได้รับ 1–100 คน'; end if;
  foreach pid in array p_people loop
    insert into public.hr_records (kind, person_id, user_id, title, d1, data, by_user, by_name)
      select 'honor', pp.id, pp.user_id, v_title, v_d1, jsonb_build_object('level', v_level, 'org', v_org), auth.uid(), v_name
      from public.hr_people pp where pp.id = pid;
    if found then n := n + 1; end if;
  end loop;
  insert into public.hr_history (menu, by_name, action, detail) values ('ยกย่องเชิดชูเกียรติ', v_name, 'เพิ่มผู้ได้รับการยกย่องหลายคน', v_title || ' · ' || n || ' คน');
  return n;
end $$;

-- (3) set / clear a honor card photo (public Drive lh3 link)
create or replace function public.hr_honor_photo(p_id uuid, p_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text := nullif(btrim(coalesce(p_url, '')), ''); v_name text := private.hr_me_name(); v_kind text;
begin
  select kind into v_kind from public.hr_records where id = p_id;
  if v_kind is null then raise exception 'ไม่พบรายการ'; end if;
  if v_kind <> 'honor' then raise exception 'ไม่ใช่รายการยกย่องเชิดชูเกียรติ'; end if;
  if not coalesce(private.hr_job('honor'), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_url is not null and v_url !~ '^https://[^[:space:]"''<>\\]{4,600}$' then raise exception 'ลิงก์รูปต้องขึ้นต้นด้วย https:// และไม่เกิน 600 ตัวอักษร'; end if;
  update public.hr_records
    set data = case when v_url is null then (coalesce(data, '{}'::jsonb) - 'photo') else jsonb_set(coalesce(data, '{}'::jsonb), '{photo}', to_jsonb(v_url)) end
    where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ยกย่องเชิดชูเกียรติ', v_name, case when v_url is null then 'ลบรูปยกย่อง' else 'ตั้งรูปยกย่อง' end, null, p_id::text);
end $$;

revoke all on function public.hr_job_drive_get(text) from public, anon;
revoke all on function public.hr_job_drive_set(text, text, text) from public, anon;
revoke all on function public.hr_honor_add_many(jsonb, uuid[]) from public, anon;
revoke all on function public.hr_honor_photo(uuid, text) from public, anon;
grant execute on function public.hr_job_drive_get(text) to authenticated;
grant execute on function public.hr_job_drive_set(text, text, text) to authenticated;
grant execute on function public.hr_honor_add_many(jsonb, uuid[]) to authenticated;
grant execute on function public.hr_honor_photo(uuid, text) to authenticated;
