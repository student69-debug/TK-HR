-- TK HR: import many student teachers at once (user, 16 Dec 2026: "นำเข้าข้อมูลได้ แบบ excel และ copy-paste แบบ pattern คำนำหน้า-ชื่อ-สกุล-…", "ทำเลย").
-- The page reads an Excel file or pasted lines (tab, | or - between fields), shows a check table, then sends only the good rows here.
-- hr_intern_import(rows) checks every row again: intern job only, 1–200 rows, one transaction, one hr_history line.
-- A row is skipped (with a reason, nothing raised) when: no first name, bad e-mail / phone / year / term / date, end before start,
-- same e-mail or same first + last name as an intern already registered, or the same person twice in this batch.
-- Mentor = a name from the staff registry: exactly one active person whose name matches (with or without the title), else left empty.
-- An e-mail links a pending account the same way hr_intern_save does. Existing interns are never changed.

create function public.hr_intern_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name(); e jsonb; i int := 0; v_added int := 0; v_nomentor int := 0;
  v_skip jsonb := '[]'; v_seen text[] := '{}'; v_first text; v_last text; v_email text; v_phone text; v_year int; v_term int;
  v_start date; v_end date; v_mentor uuid; v_mname text; v_n int; v_user uuid; v_key text; v_why text;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 200 then raise exception 'นำเข้าได้ครั้งละ 1–200 คน'; end if;
  for e in select * from jsonb_array_elements(p_rows) loop
    i := i + 1; v_why := null;
    v_first := left(btrim(coalesce(e ->> 'first_name', '')), 80);
    v_last := left(btrim(coalesce(e ->> 'last_name', '')), 80);
    v_email := nullif(lower(btrim(coalesce(e ->> 'email', ''))), '');
    v_phone := private.hr_phone(e ->> 'phone');
    v_year := null; v_term := null; v_start := null; v_end := null; v_mentor := null; v_user := null;
    begin
      v_year := nullif(btrim(coalesce(e ->> 'year', '')), '')::int;
      v_term := nullif(btrim(coalesce(e ->> 'term', '')), '')::int;
      v_start := nullif(btrim(coalesce(e ->> 'start_date', '')), '')::date;
      v_end := nullif(btrim(coalesce(e ->> 'end_date', '')), '')::date;
    exception when others then v_why := 'ปี / ภาคเรียน / วันที่ อ่านไม่ได้';
    end;
    v_key := coalesce(v_email, lower(v_first || ' ' || v_last));
    if v_why is not null then null;
    elsif v_first = '' then v_why := 'ไม่มีชื่อ';
    elsif v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200) then v_why := 'อีเมลไม่ถูกต้อง';
    elsif v_phone is not null and v_phone !~ '^0[0-9]{9}$' then v_why := 'เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0';
    elsif v_year is not null and v_year not between 2560 and 2700 then v_why := 'ปีการศึกษาต้องเป็น พ.ศ. 2560–2700';
    elsif v_term is not null and v_term not in (1, 2) then v_why := 'ภาคเรียนต้องเป็น 1 หรือ 2';
    elsif v_start is not null and v_end is not null and v_end < v_start then v_why := 'วันสิ้นสุดอยู่ก่อนวันเริ่มฝึก';
    elsif v_key = any (v_seen) then v_why := 'ซ้ำกับแถวก่อนหน้าในชุดนี้';
    elsif exists (select 1 from public.hr_interns h where (v_email is not null and lower(h.email) = v_email)
                  or (lower(h.first_name) = lower(v_first) and lower(h.last_name) = lower(v_last))) then v_why := 'มีนักศึกษาคนนี้ในระบบแล้ว';
    end if;
    if v_why is not null then
      v_skip := v_skip || jsonb_build_object('row', coalesce((e ->> 'row')::int, i), 'reason', v_why);
      continue;
    end if;
    v_seen := v_seen || v_key;
    -- mentor: exactly one active staff member with that name (title optional)
    v_mname := regexp_replace(btrim(coalesce(e ->> 'mentor', '')), '\s+', ' ', 'g');
    if v_mname <> '' then
      select count(*), min(h.id::text)::uuid into v_n, v_mentor from public.hr_people h where h.active
        and (regexp_replace(btrim(h.prefix || h.first_name || ' ' || h.last_name), '\s+', ' ', 'g') = v_mname
             or regexp_replace(btrim(h.first_name || ' ' || h.last_name), '\s+', ' ', 'g') = v_mname);
      if v_n <> 1 then v_mentor := null; v_nomentor := v_nomentor + 1; end if;
    end if;
    -- link a pending account with that e-mail (like hr_intern_save)
    if v_email is not null then
      select x.id into v_user from public.profiles x where lower(x.email) = v_email and x.role = 'pending'
        and not exists (select 1 from public.hr_interns h where h.user_id = x.id) limit 1;
    end if;
    insert into public.hr_interns (user_id, prefix, first_name, last_name, nick, email, phone, university, major, year, term,
        start_date, end_date, mentor_id, supervisor, subjects, updated_by_name)
      values (v_user, left(btrim(coalesce(e ->> 'prefix', '')), 40), v_first, v_last, left(private.hr_txt(e, 'nick'), 40), v_email, v_phone,
        left(private.hr_txt(e, 'university'), 160), left(private.hr_txt(e, 'major'), 160), v_year, v_term, v_start, v_end,
        v_mentor, left(private.hr_txt(e, 'supervisor'), 160), left(private.hr_txt(e, 'subjects'), 300), v_by);
    v_added := v_added + 1;
  end loop;
  if v_added > 0 then
    insert into public.hr_history (menu, by_name, action, detail)
      values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'นำเข้านักศึกษา', v_added || ' คน' || case when jsonb_array_length(v_skip) > 0 then ' · ข้าม ' || jsonb_array_length(v_skip) || ' แถว' else '' end);
  end if;
  return jsonb_build_object('added', v_added, 'skipped', v_skip, 'no_mentor', v_nomentor);
end $$;
revoke all on function public.hr_intern_import(jsonb) from public, anon;
grant execute on function public.hr_intern_import(jsonb) to authenticated;
