-- hr_intern_duty_window (22 Dec 2026, user: "น้องแนบรูปยืนเวรได้ตามเวลาที่ผมได้จัดเท่านั้น")
-- A duty picture may be attached only on the duty day, between its start and end time (Bangkok, minute precision,
-- the end minute still counts). Was: from the day up to 3 days later. Same for changing the picture.
create or replace function public.hr_intern_duty_done(p_id uuid, p_photo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_my_intern(); v_d public.hr_intern_duties; v_today date := private.hr_bkk_today();
        v_now time := (now() at time zone 'Asia/Bangkok')::time; v_m int; v_s int; v_e int; v_win text;
begin
  if v_id is null then raise exception 'บัญชีนี้ไม่ได้ลงทะเบียนเป็นนักศึกษาฝึกประสบการณ์' using errcode = '42501'; end if;
  select * into v_d from public.hr_intern_duties where id = p_id and intern_id = v_id for update;
  if not found then raise exception 'ไม่พบเวรของคุณ'; end if;
  v_m := (extract(hour from v_now) * 60 + extract(minute from v_now))::int;
  v_s := (extract(hour from v_d.start_time) * 60 + extract(minute from v_d.start_time))::int;
  v_e := (extract(hour from v_d.end_time) * 60 + extract(minute from v_d.end_time))::int;
  v_win := lpad((v_s / 60)::text, 2, '0') || ':' || lpad((v_s % 60)::text, 2, '0') || '–'
        || lpad((v_e / 60)::text, 2, '0') || ':' || lpad((v_e % 60)::text, 2, '0') || ' น.';
  if v_d.day > v_today or (v_d.day = v_today and v_m < v_s) then
    raise exception 'ยังไม่ถึงเวลาเวร · แนบรูปได้ %', v_win; end if;
  if v_d.day < v_today or v_m > v_e then
    raise exception 'หมดเวลาแนบรูปเวรนี้ · แนบได้เฉพาะ % ของวันเวร', v_win; end if;
  if p_photo is null or p_photo !~ ('^' || v_id::text || '/duty-[0-9]{10,14}\.jpg$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-intern' and o.name = p_photo and o.owner_id = auth.uid()::text)
     or exists (select 1 from public.hr_intern_duties x where x.photo = p_photo) then
    raise exception 'แนบรูปก่อนบันทึก'; end if;
  update public.hr_intern_duties set photo = p_photo, done_at = now() where id = p_id;
end $$;
revoke all on function public.hr_intern_duty_done(uuid, text) from public, anon;
grant execute on function public.hr_intern_duty_done(uuid, text) to authenticated;
