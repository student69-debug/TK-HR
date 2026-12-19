-- hr_intern_join (19 Dec 2026)
-- User: student teachers sign up by themselves ("อยากให้น้องเขาสมัครมาเอง เพราะบางข้อมูลน้องต้องกรอกเอง") with a registration code
-- that the intern job / hr_admin creates ("เพิ่มรหัสการสมัคร ซึ่งผมแอดมิน ครูดูแลสามารถสร้างได้").
-- * public.hr_intern_codes: one code per round (label, optional year / term / start / end given to every new student teacher,
--   expiry, max uses, on / off). Read + write = intern job only.
-- * public.hr_intern_join_check(code): ANON-callable (approved by the user 19 Dec 2026): says only valid / invalid / expired / full / closed
--   + the round label; never any person's data. Throttled: ≥ 200 wrong codes in 10 minutes (whole site) = 'busy'.
-- * private.hr_intern_join(email, meta): called by the shared public.handle_new_user (patched below on the user's explicit request) when the
--   sign-up carries meta 'hr_join'. Locks the code, checks it and the typed fields, creates the hr_interns row (join_pending = now) —
--   handle_new_user's existing lines then give the account role intern (not Student Life's pending queue) and link it. Wrong code = the
--   sign-up fails. Push to the intern job (no name).
-- * join_pending: a self-registered student teacher cannot check in until the intern job confirms (hr_intern_confirm); patched check below.

alter table public.hr_interns add column join_pending timestamptz, add column join_code_id uuid;

create table public.hr_intern_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{8}$'),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  year int check (year between 2560 and 2700),
  term int check (term in (1, 2)),
  start_date date,
  end_date date,
  expires_at timestamptz not null,
  max_uses int not null check (max_uses between 1 and 500),
  used int not null default 0 check (used >= 0),
  active boolean not null default true,
  by_user uuid,
  by_name text,
  created_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
alter table public.hr_intern_codes enable row level security;
revoke all on public.hr_intern_codes from anon, authenticated;
grant select on public.hr_intern_codes to authenticated;
create policy "staff only: hr intern codes" on public.hr_intern_codes as restrictive for select to authenticated
  using ((select private.is_staff()));
create policy "intern job: hr intern codes" on public.hr_intern_codes for select to authenticated
  using ((select private.hr_job('intern')));
create trigger zz_readonly_guard before insert or update or delete on public.hr_intern_codes
  for each statement execute function private.readonly_guard();

create table private.hr_join_tries (at timestamptz not null default now(), ok boolean not null);
create index hr_join_tries_at on private.hr_join_tries (at);
alter table private.hr_join_tries enable row level security;
revoke all on private.hr_join_tries from public, anon, authenticated;

create function private.hr_join_norm(p text) returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;
revoke all on function private.hr_join_norm(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- create / edit a code (intern job)
create function public.hr_intern_code_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name(); v_id uuid := nullif(p ->> 'id', '')::uuid; v_code text; v_label text := btrim(coalesce(p ->> 'label', ''));
  v_exp date; v_max int; v_y int := nullif(p ->> 'year', '')::int; v_t int := nullif(p ->> 'term', '')::int;
  v_s date := nullif(p ->> 'start_date', '')::date; v_e date := nullif(p ->> 'end_date', '')::date; v_on boolean := coalesce((p ->> 'active')::boolean, true);
  v_abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; i int;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  if char_length(v_label) not between 1 and 80 then raise exception 'ใส่ชื่อรุ่น / รอบ (ไม่เกิน 80 ตัวอักษร)'; end if;
  begin v_exp := (p ->> 'expires')::date; exception when others then v_exp := null; end;
  if v_exp is null or v_exp < private.hr_bkk_today() or v_exp > private.hr_bkk_today() + 366 then raise exception 'วันหมดอายุต้องตั้งแต่วันนี้ ถึงไม่เกิน 1 ปี'; end if;
  v_max := coalesce(nullif(p ->> 'max_uses', '')::int, 0);
  if v_max not between 1 and 500 then raise exception 'จำนวนคนที่สมัครได้ 1–500 คน'; end if;
  if v_y is not null and v_y not between 2560 and 2700 then raise exception 'ปีการศึกษาไม่ถูกต้อง'; end if;
  if v_t is not null and v_t not in (1, 2) then raise exception 'ภาคเรียนไม่ถูกต้อง'; end if;
  if v_s is not null and v_e is not null and v_e < v_s then raise exception 'วันสิ้นสุดต้องไม่ก่อนวันเริ่มฝึก'; end if;
  if v_id is null then
    loop
      b := extensions.gen_random_bytes(8); v_code := '';
      for i in 0..7 loop v_code := v_code || substr(v_abc, 1 + (get_byte(b, i) % 31), 1); end loop;
      exit when not exists (select 1 from public.hr_intern_codes c where c.code = v_code);
    end loop;
    insert into public.hr_intern_codes (code, label, year, term, start_date, end_date, expires_at, max_uses, active, by_user, by_name)
      values (v_code, v_label, v_y, v_t, v_s, v_e, ((v_exp + 1)::timestamp at time zone 'Asia/Bangkok'), v_max, v_on, auth.uid(), v_by) returning id into v_id;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'สร้างรหัสสมัคร', v_label || ' · ' || v_max || ' คน', v_id::text);
  else
    update public.hr_intern_codes set label = v_label, year = v_y, term = v_t, start_date = v_s, end_date = v_e,
      expires_at = ((v_exp + 1)::timestamp at time zone 'Asia/Bangkok'), max_uses = greatest(v_max, used), active = v_on
     where id = v_id returning code into v_code;
    if not found then raise exception 'ไม่พบรหัสสมัครนี้'; end if;
    insert into public.hr_history (menu, by_name, action, detail, ref)
      values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'แก้รหัสสมัคร', v_label || case when v_on then '' else ' · ปิดแล้ว' end, v_id::text);
  end if;
  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;
revoke all on function public.hr_intern_code_save(jsonb) from public, anon;
grant execute on function public.hr_intern_code_save(jsonb) to authenticated;

-- ---------------------------------------------------------------- check a code before signing up (anon; no personal data)
create function public.hr_intern_join_check(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text := private.hr_join_norm(p_code); c public.hr_intern_codes;
begin
  if (select count(*) from private.hr_join_tries t where not t.ok and t.at > now() - interval '10 minutes') >= 200 then
    return jsonb_build_object('ok', false, 'reason', 'busy'); end if;
  delete from private.hr_join_tries where at < now() - interval '1 day';
  select * into c from public.hr_intern_codes where code = v_code;
  if not found or v_code !~ '^[A-Z2-9]{8}$' then
    insert into private.hr_join_tries (ok) values (false);
    return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  insert into private.hr_join_tries (ok) values (true);
  if not c.active then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  if c.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if c.used >= c.max_uses then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  return jsonb_build_object('ok', true, 'label', c.label, 'year', c.year, 'term', c.term);
end $$;
revoke all on function public.hr_intern_join_check(text) from public;
grant execute on function public.hr_intern_join_check(text) to anon, authenticated;

-- ---------------------------------------------------------------- the sign-up itself (called only by handle_new_user)
create function private.hr_intern_join(p_email text, m jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.hr_intern_codes; v_id uuid; v_code text := private.hr_join_norm(m ->> 'hr_join');
  v_first text := btrim(coalesce(m ->> 'first_name', '')); v_last text := btrim(coalesce(m ->> 'last_name', ''));
  v_prefix text := btrim(coalesce(m ->> 'prefix', '')); v_nick text := nullif(btrim(coalesce(m ->> 'nick', '')), '');
  v_phone text := nullif(regexp_replace(coalesce(m ->> 'phone', ''), '[^0-9]', '', 'g'), '');
  v_uni text := nullif(btrim(coalesce(m ->> 'university', '')), ''); v_major text := nullif(btrim(coalesce(m ->> 'major', '')), '');
  v_sup text := nullif(btrim(coalesce(m ->> 'supervisor', '')), ''); v_to uuid[];
begin
  select * into c from public.hr_intern_codes where code = v_code for update;
  if not found or not c.active or c.expires_at <= now() or c.used >= c.max_uses then
    insert into private.hr_join_tries (ok) values (false);
    raise exception 'รหัสสมัครใช้ไม่ได้ (ไม่ถูกต้อง หมดอายุ หรือเต็มแล้ว)'; end if;
  if char_length(v_first) not between 1 and 80 or char_length(v_last) not between 1 and 80 or char_length(v_prefix) > 40
     or char_length(coalesce(v_nick, '')) > 40 or char_length(coalesce(v_uni, '')) > 160 or char_length(coalesce(v_major, '')) > 160
     or char_length(coalesce(v_sup, '')) > 160 or (v_phone is not null and v_phone !~ '^0[0-9]{9}$') then
    raise exception 'ข้อมูลการสมัครไม่ครบหรือไม่ถูกต้อง'; end if;
  insert into public.hr_interns (prefix, first_name, last_name, nick, email, phone, university, major, supervisor, year, term, start_date, end_date,
                                 active, join_pending, join_code_id, updated_by_name)
    values (v_prefix, v_first, v_last, v_nick, lower(p_email), v_phone, v_uni, v_major, v_sup, c.year, c.term, c.start_date, c.end_date,
            true, now(), c.id, 'สมัครเอง (รหัสสมัคร)') returning id into v_id;
  update public.hr_intern_codes set used = used + 1 where id = c.id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ฝึกประสบการณ์วิชาชีพ', 'ระบบ (สมัครเอง)', 'นักศึกษาสมัครด้วยรหัสสมัคร',
            btrim(concat_ws(' ', v_prefix || v_first, v_last)) || ' · ' || c.label, v_id::text);
  begin
    v_to := array(select u from unnest(coalesce(private.hr_job_users('intern'), '{}')) u where u is not null);
    if cardinality(v_to) > 0 then
      perform private.push_notify(v_to, 'ฝึกประสบการณ์: มีนักศึกษาสมัครใหม่', 'มีนักศึกษาสมัครด้วยรหัสสมัคร รอกำหนดครูพี่เลี้ยงและยืนยัน',
        '#/intern?tab=list&join=1', 'hr-intern-join');
    end if;
  exception when others then null;
  end;
  return v_id;
end $$;
revoke all on function private.hr_intern_join(text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- the intern job confirms a self-registered student teacher
create function public.hr_intern_confirm(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_by text := private.hr_me_name(); v_name text;
begin
  if not private.hr_job('intern') then raise exception 'เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' using errcode = '42501'; end if;
  update public.hr_interns set join_pending = null, updated_at = now(), updated_by_name = v_by where id = p_id and join_pending is not null
    returning btrim(concat_ws(' ', coalesce(prefix, '') || first_name, last_name)) into v_name;
  if not found then raise exception 'ไม่พบนักศึกษาที่รอยืนยัน (อาจยืนยันไปแล้ว)'; end if;
  insert into public.hr_history (menu, by_name, action, detail, ref) values ('ฝึกประสบการณ์วิชาชีพ', v_by, 'ยืนยันการสมัครนักศึกษา', v_name, p_id::text);
end $$;
revoke all on function public.hr_intern_confirm(uuid) from public, anon;
grant execute on function public.hr_intern_confirm(uuid) to authenticated;

-- ---------------------------------------------------------------- shared handle_new_user: sign-up with a registration code (checked patch)
do $$
declare v_src text := pg_get_functiondef('public.handle_new_user()'::regprocedure); v_new text;
begin
  v_new := regexp_replace(v_src, '(order by i\.created_at desc limit 1;\s*end if;)',
    E'\\1\n  -- TK HR self sign-up with a registration code (19 Dec 2026): creates the student teacher; the lines below give role intern and link it\n  if v_intern is null and not is_parent and coalesce(new.raw_user_meta_data->>''hr_join'', '''') <> '''' then\n    v_intern := private.hr_intern_join(new.email, new.raw_user_meta_data);\n  end if;');
  if v_new = v_src then raise exception 'handle_new_user patch did not apply'; end if;
  execute v_new;
end $$;

-- ---------------------------------------------------------------- no check-in while waiting for the intern job (checked patch)
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_check(text,jsonb)'::regprocedure); v_new text;
begin
  v_new := regexp_replace(v_src, '(raise exception ''วันนี้อยู่นอกช่วงฝึกประสบการณ์''; end if;)',
    E'\\1\n  if v_i.join_pending is not null then raise exception ''รอเจ้าหน้าที่งานฝึกประสบการณ์ยืนยันการสมัครก่อน จึงลงเวลาได้''; end if;');
  if v_new = v_src then raise exception 'hr_intern_check patch did not apply'; end if;
  execute v_new;
end $$;
