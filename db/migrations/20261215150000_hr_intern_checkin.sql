-- TK HR: student-teacher check-in with a live selfie + GPS inside the school area (user, 15 Dec 2026: "น้องสแกนหน้าในโรงเรียน ปักหมุดระยะได้",
-- chose ก = live camera selfie, no gallery, date / time on the picture; the mentor or the intern job sees the picture with the place and confirms).
-- * public.hr_intern_site: one row = the school pin + radius (set by the intern job). No row = no area check (flag 'nogeo').
-- * hr_intern_days: photo + lat / lng / accuracy / distance / flag for check-in and check-out.
--   flag ok = inside the radius · check = the point is outside but the GPS error reaches the area (mentor checks) · nogeo = no area set.
--   Clearly outside (distance − accuracy > radius) or accuracy worse than 150 m = refused.
-- * Bucket hr-intern (private, JPEG ≤ 2 MB): <intern id>/(in|out)-<ms>.jpg, uploaded by the student teacher into their own folder only;
--   read = the student teacher, their mentor, the intern job / HR readers.
-- * hr_intern_check(kind, p) replaces hr_intern_check(kind): a picture is required, the database computes the distance itself.
-- Shortcut: the database cannot tell a live shot from an uploaded JPEG; "live camera only" is enforced in the page.

-- ---------------------------------------------------------------- the school area
create table public.hr_intern_site (
  id int primary key default 1 check (id = 1),
  lat double precision not null check (lat between 5 and 21),
  lng double precision not null check (lng between 97 and 106),
  radius int not null check (radius between 50 and 2000),
  by_name text,
  updated_at timestamptz not null default now());
alter table public.hr_intern_site enable row level security;
revoke all on public.hr_intern_site from anon, authenticated;
grant select on public.hr_intern_site to authenticated;
create policy "staff only: hr_intern_site" on public.hr_intern_site as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff read: hr intern site" on public.hr_intern_site for select to authenticated using (true);
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_site for each statement execute function private.readonly_guard();

-- metres between two points (haversine)
create function private.hr_dist_m(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 2 * 6371000 * asin(least(1, sqrt(power(sin(radians(b_lat - a_lat) / 2), 2)
    + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2))))
$$;
revoke all on function private.hr_dist_m(double precision, double precision, double precision, double precision) from public, anon, authenticated;

-- set / remove the area (intern job). p_lat null = remove.
create function public.hr_intern_site_set(p_lat double precision, p_lng double precision, p_radius int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name();
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if p_lat is null then
    delete from public.hr_intern_site where id = 1;
    insert into public.hr_history (menu, by_name, action, detail) values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'ยกเลิกพื้นที่ลงเวลา', 'ลงเวลาได้ทุกที่');
    return;
  end if;
  if p_lng is null or p_radius is null then raise exception 'ระบุพิกัดและรัศมีให้ครบ'; end if;
  if p_lat not between 5 and 21 or p_lng not between 97 and 106 then raise exception 'พิกัดต้องอยู่ในประเทศไทย'; end if;
  if p_radius not between 50 and 2000 then raise exception 'รัศมีต้องอยู่ระหว่าง 50–2,000 เมตร'; end if;
  insert into public.hr_intern_site (id, lat, lng, radius, by_name, updated_at) values (1, p_lat, p_lng, p_radius, v_by, now())
    on conflict (id) do update set lat = excluded.lat, lng = excluded.lng, radius = excluded.radius, by_name = excluded.by_name, updated_at = now();
  insert into public.hr_history (menu, by_name, action, detail) values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'ตั้งพื้นที่ลงเวลา', 'รัศมี ' || p_radius || ' ม.');
end $$;
revoke all on function public.hr_intern_site_set(double precision, double precision, int) from public, anon;
grant execute on function public.hr_intern_site_set(double precision, double precision, int) to authenticated;

-- ---------------------------------------------------------------- picture + place of each check-in / out
alter table public.hr_intern_days
  add column in_photo text, add column in_lat double precision, add column in_lng double precision, add column in_acc int, add column in_dist int,
  add column in_flag text check (in_flag in ('ok', 'check', 'nogeo')),
  add column out_photo text, add column out_lat double precision, add column out_lng double precision, add column out_acc int, add column out_dist int,
  add column out_flag text check (out_flag in ('ok', 'check', 'nogeo')),
  add constraint hr_intern_days_in_photo check (in_photo is null or in_photo like intern_id::text || '/in-%'),
  add constraint hr_intern_days_out_photo check (out_photo is null or out_photo like intern_id::text || '/out-%');

-- ---------------------------------------------------------------- bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('hr-intern', 'hr-intern', false, 2097152, array['image/jpeg'])
  on conflict (id) do nothing;

-- upload: the student teacher, own folder, (in|out)-<ms>.jpg, at most 20 files a day
create function private.hr_intern_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern();
begin
  if v_id is null or p_name !~ ('^' || v_id::text || '/(in|out)-[0-9]{10,14}\.jpg$') then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'hr-intern' and o.name like v_id::text || '/%'
          and o.created_at > now() - interval '1 day') < 20;
end $$;
revoke all on function private.hr_intern_upload_ok(text) from public, anon;
grant execute on function private.hr_intern_upload_ok(text) to authenticated;

create policy "hr intern photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-intern' and private.hr_intern_upload_ok(name));
-- read: set-based (no helper call per file)
create policy "hr intern photos read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-intern' and (
    (select private.hr_intern_reader())
    or split_part(name, '/', 1) = (select private.hr_my_intern())::text
    or split_part(name, '/', 1) in (select m::text from private.hr_my_mentees() m)));

-- ---------------------------------------------------------------- check in / out
drop function public.hr_intern_check(text);
create function public.hr_intern_check(p_kind text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_i public.hr_interns; v_today date := private.hr_bkk_today(); v_d public.hr_intern_days;
        v_photo text := p ->> 'photo'; v_lat double precision; v_lng double precision; v_acc int; v_site public.hr_intern_site;
        v_dist int; v_flag text := 'nogeo';
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  if p_kind not in ('in', 'out') then raise exception 'bad kind'; end if;
  select * into v_i from public.hr_interns where id = v_id;
  if (v_i.start_date is not null and v_today < v_i.start_date) or (v_i.end_date is not null and v_today > v_i.end_date) then
    raise exception 'วันนี้อยู่นอกช่วงฝึกประสบการณ์'; end if;
  -- the picture: this student teacher's own upload, right name, not used before
  if v_photo is null or v_photo !~ ('^' || v_id::text || '/' || p_kind || '-[0-9]{10,14}\.jpg$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = v_photo and o.owner_id = auth.uid()::text)
     or exists (select 1 from public.hr_intern_days d where d.in_photo = v_photo or d.out_photo = v_photo) then
    raise exception 'ถ่ายรูปจากกล้องก่อนลงเวลา';
  end if;
  begin
    v_lat := nullif(p ->> 'lat', '')::double precision; v_lng := nullif(p ->> 'lng', '')::double precision;
    v_acc := round(nullif(p ->> 'acc', '')::numeric)::int;
  exception when others then raise exception 'พิกัดไม่ถูกต้อง';
  end;
  if v_lat is not null and (v_lat not between -90 and 90 or v_lng is null or v_lng not between -180 and 180) then raise exception 'พิกัดไม่ถูกต้อง'; end if;
  select * into v_site from public.hr_intern_site where id = 1;
  if found then
    if v_lat is null then raise exception 'เปิดตำแหน่ง (GPS) ของเครื่องก่อนลงเวลา'; end if;
    if v_acc is null or v_acc < 0 then raise exception 'อ่านความแม่นยำของตำแหน่งไม่ได้ ลองใหม่อีกครั้ง'; end if;
    if v_acc > 150 then raise exception 'สัญญาณตำแหน่งยังไม่แม่นพอ (คลาดได้ % ม.) ออกไปที่โล่งหรือเปิด "ตำแหน่งที่แม่นยำ" แล้วลองใหม่', v_acc; end if;
    v_dist := round(private.hr_dist_m(v_site.lat, v_site.lng, v_lat, v_lng));
    if v_dist <= v_site.radius then v_flag := 'ok';
    elsif v_dist - v_acc <= v_site.radius then v_flag := 'check';
    else raise exception 'อยู่นอกพื้นที่โรงเรียน (ห่างประมาณ % ม. · ลงเวลาได้ภายใน % ม.)', v_dist, v_site.radius;
    end if;
  elsif v_lat is not null then
    v_acc := greatest(v_acc, 0);
  end if;
  if p_kind = 'in' then
    insert into public.hr_intern_days (intern_id, day, in_at, in_photo, in_lat, in_lng, in_acc, in_dist, in_flag)
      values (v_id, v_today, now(), v_photo, v_lat, v_lng, v_acc, v_dist, v_flag)
      on conflict (intern_id, day) do nothing;
    if not found then raise exception 'ลงเวลามาวันนี้แล้ว'; end if;
  else
    update public.hr_intern_days set out_at = now(), out_photo = v_photo, out_lat = v_lat, out_lng = v_lng, out_acc = v_acc, out_dist = v_dist, out_flag = v_flag
      where intern_id = v_id and day = v_today and out_at is null and in_at is not null;
    if not found then raise exception 'ยังไม่ได้ลงเวลามา หรือลงเวลากลับแล้ว'; end if;
  end if;
  select * into v_d from public.hr_intern_days where intern_id = v_id and day = v_today;
  return to_jsonb(v_d);
end $$;
revoke all on function public.hr_intern_check(text, jsonb) from public, anon;
grant execute on function public.hr_intern_check(text, jsonb) to authenticated;
