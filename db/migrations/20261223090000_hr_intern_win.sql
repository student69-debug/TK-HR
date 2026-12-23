-- Check-in hours per student teacher (user, 23 Dec 2026: "กำหนดเวลาการมาและวงเวลากลับของนักศึกษารายบุคคลได้").
-- hr_interns.win = {in_from, in_to, out_from, out_to} 'HH:MM' (05:00–21:00, from < to); a missing key = the school default
-- (in 05:00–08:00, out 15:20–19:00). Set only by the intern job through hr_intern_win_set (one or several students);
-- hr_intern_check reads the student's own window.
alter table public.hr_interns add column if not exists win jsonb;
alter table public.hr_interns drop constraint if exists hr_interns_win_check;
alter table public.hr_interns add constraint hr_interns_win_check check (win is null or (jsonb_typeof(win) = 'object' and length(win::text) <= 200));

create or replace function public.hr_intern_win_set(p_ids uuid[], p_win jsonb) returns int language plpgsql security definer set search_path = '' as $f$
declare v_by text := private.hr_me_name(); k text; v jsonb := '{}'; v_n int; v_t text;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 500 then raise exception 'เลือกนักศึกษา 1–500 คน'; end if;
  if p_win is not null and jsonb_typeof(p_win) <> 'object' then raise exception 'เวลาไม่ถูกต้อง'; end if;
  foreach k in array array['in_from', 'in_to', 'out_from', 'out_to'] loop
    v_t := nullif(btrim(coalesce(p_win ->> k, '')), '');
    if v_t is not null then
      if v_t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or v_t not between '05:00' and '21:00' then raise exception 'เวลาต้องอยู่ระหว่าง 05:00–21:00 น.'; end if;
      v := v || jsonb_build_object(k, v_t);
    end if;
  end loop;
  if coalesce(v ->> 'in_from', '05:00') >= coalesce(v ->> 'in_to', '08:00') then raise exception 'เวลาเริ่มลงเวลามาต้องก่อนเวลาสิ้นสุด'; end if;
  if coalesce(v ->> 'out_from', '15:20') >= coalesce(v ->> 'out_to', '19:00') then raise exception 'เวลาเริ่มลงเวลากลับต้องก่อนเวลาสิ้นสุด'; end if;
  if coalesce(v ->> 'in_from', '05:00') >= coalesce(v ->> 'out_to', '19:00') then raise exception 'ช่วงลงเวลากลับต้องอยู่หลังช่วงลงเวลามา'; end if;
  update public.hr_interns set win = nullif(v, '{}'::jsonb), updated_at = now(), updated_by_name = v_by where id = any(p_ids);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'ไม่พบรายชื่อนักศึกษา'; end if;
  insert into public.hr_history (menu, by_name, action, detail)
    values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'กำหนดเวลาลงเวลา', v_n || ' คน · มา ' || coalesce(v ->> 'in_from', '05:00') || '–' || coalesce(v ->> 'in_to', '08:00')
      || ' · กลับ ' || coalesce(v ->> 'out_from', '15:20') || '–' || coalesce(v ->> 'out_to', '19:00') || case when v = '{}'::jsonb then ' (ค่าเริ่มต้น)' else '' end);
  return v_n;
end $f$;
revoke all on function public.hr_intern_win_set(uuid[], jsonb) from public, anon;
grant execute on function public.hr_intern_win_set(uuid[], jsonb) to authenticated;

-- hr_intern_check: the student's own window (checked patch)
do $do$
declare s text; o text;
begin
  select prosrc into s from pg_proc where oid = 'public.hr_intern_check(text,jsonb)'::regprocedure; o := s;
  s := replace(s, 'v_dist int; v_flag text := ''nogeo'';', 'v_dist int; v_flag text := ''nogeo''; v_w jsonb; v_hm text; v_a text; v_b text;');
  if s = o then raise exception 'hr_intern_check patch 1 failed'; end if; o := s;
  s := regexp_replace(s, '\s+if p_kind = ''in'' and to_char\(now\(\) at time zone ''Asia/Bangkok'', ''HH24:MI''\) not between ''05:00'' and ''08:00'' then\s+raise exception [^;]+; end if;\s+if p_kind = ''out'' and to_char\(now\(\) at time zone ''Asia/Bangkok'', ''HH24:MI''\) not between ''15:20'' and ''19:00'' then\s+raise exception [^;]+; end if;',
    E'\n  select coalesce(win, ''{}''::jsonb) into v_w from public.hr_interns where id = v_id;\n  v_hm := to_char(now() at time zone ''Asia/Bangkok'', ''HH24:MI'');\n  v_a := case p_kind when ''in'' then coalesce(v_w ->> ''in_from'', ''05:00'') else coalesce(v_w ->> ''out_from'', ''15:20'') end;\n  v_b := case p_kind when ''in'' then coalesce(v_w ->> ''in_to'', ''08:00'') else coalesce(v_w ->> ''out_to'', ''19:00'') end;\n  if v_hm not between v_a and v_b then\n    raise exception ''%ได้เฉพาะ %–% น. · ลืมสแกน%กด "ขอลงเวลาย้อนหลัง" แล้วแนบรูปหลักฐาน'', case p_kind when ''in'' then ''ลงเวลามา'' else ''ลงเวลากลับ'' end, v_a, v_b, case p_kind when ''in'' then ''หรือมาสาย '' else '' '' end; end if;');
  if s = o then raise exception 'hr_intern_check patch 2 failed'; end if;
  execute format('create or replace function public.hr_intern_check(p_kind text, p jsonb) returns jsonb language plpgsql security definer set search_path = '''' as $body$%s$body$', s);
end $do$;
revoke all on function public.hr_intern_check(text, jsonb) from public, anon;
grant execute on function public.hr_intern_check(text, jsonb) to authenticated;
