-- ครั้งที่ 1–4 of พัฒนาอย่างเข้ม: one row per coaching record × round × committee member; the recruit job types what the member marked on paper.
create table public.hr_coach_evals (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.hr_records(id) on delete cascade,
  round int not null check (round between 1 and 4),
  member int not null check (member between 1 and 3),
  crit text not null check (crit in ('new', 'old')),
  member_name text not null check (char_length(member_name) between 1 and 120),
  member_pos text check (char_length(member_pos) <= 120),
  eval_date date not null,
  items jsonb not null,
  reasons jsonb not null default '{}'::jsonb check (jsonb_typeof(reasons) = 'object' and pg_column_size(reasons) <= 8000),
  notes jsonb not null default '{}'::jsonb check (jsonb_typeof(notes) = 'object' and pg_column_size(notes) <= 8000),
  result jsonb not null,
  by_name text,
  updated_at timestamptz not null default now(),
  unique (record_id, round, member)
);
create index hr_coach_evals_record on public.hr_coach_evals (record_id);
alter table public.hr_coach_evals enable row level security;
grant select on public.hr_coach_evals to authenticated;
create policy "staff only" on public.hr_coach_evals as restrictive for select to authenticated using ((select private.is_staff()));
create policy "recruit job or the assistant teacher" on public.hr_coach_evals for select to authenticated using (
  (select private.hr_job('recruit'))
  or record_id in (select r.id from public.hr_records r join public.hr_people h on h.id = r.person_id where r.kind = 'coaching' and h.user_id = (select auth.uid())));
create trigger zz_readonly_guard before insert or update or delete on public.hr_coach_evals for each statement execute function private.readonly_guard();

-- the two criteria: ว 19/2568 (tick items, count per domain) and ว 19/2561 + ว 26/2561 (levels 1–4, topic score = sum × full ÷ (items × 4))
create or replace function private.hr_coach_def()
returns jsonb language sql immutable set search_path = ''
as $$ select '{"new":{"p":["p1a","p1b","p1c","p2a","p2b","p2c","p3a","p3b","p4","p5","p6","p7","s1","s2","s3"],"c":["c1","c2","c3"],"k":["k1","k2","k3","k4","k5","k6","k7","k8","k9","k10","k11"],"d":["d1","d2","d3","d4","d5"]},"old":{"a":{"a1":[6,6],"a2":[6,6],"a3":[11,6],"a4":[5,6],"a5":[7,8],"a6":[5,8]},"b":{"b1":[6,24],"b2":[3,12],"b3":[2,8],"b4":[2,4],"b5":[1,8],"b6":[1,4]}}}'::jsonb $$;
revoke all on function private.hr_coach_def() from public, anon, authenticated;

create or replace function private.hr_coach_calc(p_crit text, p_round int, p_items jsonb, p_reasons jsonb)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  d jsonb := private.hr_coach_def();
  v_allowed text[]; v_ticks text[]; k text; side text; t text; n int; v_full numeric; lv int; s int;
  v_pro int; v_soc int; v_per int; v_p text[]; v_c text[]; v_k text[]; v_d text[]; v_sc numeric; v_side jsonb; v_topics jsonb := '{}'::jsonb; v_a numeric := 0; v_b numeric := 0;
begin
  if p_round not between 1 and 4 then raise exception 'ครั้งที่ต้องเป็น 1–4'; end if;
  if p_crit = 'new' then
    if jsonb_typeof(p_items) <> 'array' then raise exception 'ข้อมูลการประเมินไม่ถูกต้อง'; end if;
    select array_agg(x) into v_p from jsonb_array_elements_text(d -> 'new' -> 'p') x;
    select array_agg(x) into v_c from jsonb_array_elements_text(d -> 'new' -> 'c') x;
    select array_agg(x) into v_k from jsonb_array_elements_text(d -> 'new' -> 'k') x;
    select array_agg(x) into v_d from jsonb_array_elements_text(d -> 'new' -> 'd') x;
    v_allowed := v_p || v_k || case when p_round >= 3 then v_c || v_d else '{}'::text[] end;
    if exists (select 1 from jsonb_array_elements(p_items) e where jsonb_typeof(e) <> 'string') then raise exception 'ข้อมูลการประเมินไม่ถูกต้อง'; end if;
    select coalesce(array_agg(distinct x), '{}') into v_ticks from jsonb_array_elements_text(p_items) x;
    if exists (select 1 from unnest(v_ticks) x where not (x = any(v_allowed))) then raise exception 'มีรายการประเมินที่ไม่อยู่ในแบบของครั้งนี้'; end if;
    select count(*) filter (where x = any(v_p)), count(*) filter (where x = any(v_c)), count(*) filter (where x = any(v_k) or x = any(v_d))
      into v_pro, v_soc, v_per from unnest(v_ticks) x;
    if p_round <= 2 then
      return jsonb_build_object('pro', jsonb_build_object('n', v_pro, 'of', 15, 'need', 9, 'pass', v_pro >= 9), 'per', jsonb_build_object('n', v_per, 'of', 11, 'need', 7, 'pass', v_per >= 7),
        'pass', v_pro >= 9 and v_per >= 7);
    end if;
    return jsonb_build_object('pro', jsonb_build_object('n', v_pro, 'of', 15, 'need', 11, 'pass', v_pro >= 11), 'soc', jsonb_build_object('n', v_soc, 'of', 3, 'need', 3, 'pass', v_soc >= 3),
      'per', jsonb_build_object('n', v_per, 'of', 16, 'need', 11, 'pass', v_per >= 11), 'pass', v_pro >= 11 and v_soc >= 3 and v_per >= 11);
  elsif p_crit = 'old' then
    if jsonb_typeof(p_items) <> 'object' then raise exception 'ข้อมูลการประเมินไม่ถูกต้อง'; end if;
    if (select count(*) from jsonb_object_keys(p_items)) <> 55 then raise exception 'ให้ระดับคุณภาพให้ครบทุกข้อย่อย (55 ข้อ)'; end if;
    foreach side in array array['a', 'b'] loop
      for t, v_side in select * from jsonb_each(d -> 'old' -> side) loop
        n := (v_side ->> 0)::int; v_full := (v_side ->> 1)::numeric; s := 0;
        for i in 1 .. n loop
          k := t || '.' || i;
          if jsonb_typeof(p_items -> k) is distinct from 'number' then raise exception 'ให้ระดับคุณภาพให้ครบทุกข้อย่อย'; end if;
          lv := round((p_items ->> k)::numeric)::int;
          if lv not between 1 and 4 or (p_items ->> k)::numeric <> lv then raise exception 'ระดับคุณภาพต้องเป็น 1–4'; end if;
          if lv = 1 and nullif(trim(coalesce(p_reasons ->> k, '')), '') is null then raise exception 'ข้อที่ให้ระดับ 1 ต้องระบุเหตุผล'; end if;
          s := s + lv;
        end loop;
        v_sc := round(s * v_full / (n * 4), 2);
        v_topics := v_topics || jsonb_build_object(t, v_sc);
        if side = 'a' then v_a := v_a + v_sc; else v_b := v_b + v_sc; end if;
      end loop;
    end loop;
    return jsonb_build_object('topics', v_topics, 'a', v_a, 'b', v_b, 'total', v_a + v_b,
      'need_a', case when p_round <= 2 then 24 else 28 end, 'need_b', case when p_round <= 2 then 36 else 42 end,
      'pass', v_a >= case when p_round <= 2 then 24 else 28 end and v_b >= case when p_round <= 2 then 36 else 42 end);
  end if;
  raise exception 'เลือกเกณฑ์การประเมินของครูผู้ช่วยคนนี้ก่อน';
end $$;
revoke all on function private.hr_coach_calc(text, int, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.hr_coach_eval_save(p jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_by text := private.hr_me_name();
  v_rec public.hr_records;
  v_round int := (p ->> 'round')::int;
  v_member int := (p ->> 'member')::int;
  v_crit text; v_res jsonb; v_id uuid; v_old public.hr_coach_evals;
  v_notes jsonb := coalesce(p -> 'notes', '{}'::jsonb);
  v_reasons jsonb := coalesce(p -> 'reasons', '{}'::jsonb);
begin
  if not private.hr_job('recruit') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_rec from public.hr_records where id = (p ->> 'record_id')::uuid and kind = 'coaching' and status <> 'cancelled';
  if not found then raise exception 'ไม่พบครูผู้ช่วยรายการนี้'; end if;
  v_crit := v_rec.data ->> 'crit';
  if v_crit is null or v_crit not in ('new', 'old') then raise exception 'เลือกเกณฑ์การประเมินของครูผู้ช่วยคนนี้ก่อน (แก้ไขรายการครูผู้ช่วย)'; end if;
  if v_member is null or v_member not between 1 and 3 then raise exception 'เลือกกรรมการคนที่ 1–3'; end if;
  if nullif(trim(p ->> 'member_name'), '') is null then raise exception 'ใส่ชื่อกรรมการ'; end if;
  if nullif(p ->> 'eval_date', '') is null or (p ->> 'eval_date')::date > (now() at time zone 'Asia/Bangkok')::date then raise exception 'วันที่ประเมินต้องไม่เป็นวันในอนาคต'; end if;
  if jsonb_typeof(v_notes) <> 'object' or jsonb_typeof(v_reasons) <> 'object' then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if exists (select 1 from jsonb_each(v_notes) e where e.key not in ('suggest', 'strong', 'improve') or jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > 2000) then raise exception 'ข้อเสนอแนะยาวเกินไป'; end if;
  if exists (select 1 from jsonb_each(v_reasons) e where jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > 500) then raise exception 'เหตุผลยาวเกินไป'; end if;
  v_res := private.hr_coach_calc(v_crit, v_round, coalesce(p -> 'items', 'null'::jsonb), v_reasons);
  select * into v_old from public.hr_coach_evals where record_id = v_rec.id and round = v_round and member = v_member for update;
  if found and nullif(p ->> 'seen', '') is not null and v_old.updated_at <> (p ->> 'seen')::timestamptz then
    raise exception 'มีคนแก้ผลประเมินนี้หลังจากที่คุณเปิด · ปิดแล้วเปิดใหม่' using errcode = '40001';
  end if;
  insert into public.hr_coach_evals (record_id, round, member, crit, member_name, member_pos, eval_date, items, reasons, notes, result, by_name, updated_at)
  values (v_rec.id, v_round, v_member, v_crit, left(trim(p ->> 'member_name'), 120), nullif(left(trim(p ->> 'member_pos'), 120), ''), (p ->> 'eval_date')::date,
          p -> 'items', v_reasons, v_notes, v_res, v_by, now())
  on conflict (record_id, round, member) do update set crit = excluded.crit, member_name = excluded.member_name, member_pos = excluded.member_pos,
    eval_date = excluded.eval_date, items = excluded.items, reasons = excluded.reasons, notes = excluded.notes, result = excluded.result, by_name = v_by, updated_at = now()
  returning id into v_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('พัฒนาอย่างเข้ม', v_by, 'บันทึกผลประเมินพัฒนาอย่างเข้ม', 'ครั้งที่ ' || v_round || ' · กรรมการคนที่ ' || v_member, v_rec.id::text);
  return v_id;
end $$;

create or replace function public.hr_coach_eval_delete(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_by text := private.hr_me_name(); v_row public.hr_coach_evals;
begin
  if not private.hr_job('recruit') then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.hr_coach_evals where id = p_id returning * into v_row;
  if v_row.id is null then raise exception 'ไม่พบผลประเมินนี้'; end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('พัฒนาอย่างเข้ม', v_by, 'ลบผลประเมินพัฒนาอย่างเข้ม', 'ครั้งที่ ' || v_row.round || ' · กรรมการคนที่ ' || v_row.member, v_row.record_id::text);
end $$;

revoke all on function public.hr_coach_eval_save(jsonb) from public, anon;
revoke all on function public.hr_coach_eval_delete(uuid) from public, anon;
grant execute on function public.hr_coach_eval_save(jsonb) to authenticated;
grant execute on function public.hr_coach_eval_delete(uuid) to authenticated;

-- once a committee member has typed a result, the criteria of that assistant teacher can no longer be switched (the stored results would mean something else)
create or replace function private.hr_coach_crit_lock()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind = 'coaching' and (old.data ->> 'crit') is distinct from (new.data ->> 'crit')
     and exists (select 1 from public.hr_coach_evals e where e.record_id = new.id) then
    raise exception 'เปลี่ยนเกณฑ์การประเมินไม่ได้ เพราะมีผลประเมินของครูผู้ช่วยคนนี้แล้ว · ลบผลประเมินทุกครั้งก่อนเปลี่ยนเกณฑ์';
  end if;
  return new;
end $$;
revoke all on function private.hr_coach_crit_lock() from public, anon, authenticated;
create trigger hr_coach_crit_lock before update of data on public.hr_records for each row execute function private.hr_coach_crit_lock();
