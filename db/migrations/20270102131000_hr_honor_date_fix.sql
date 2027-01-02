-- fix: hr_records.d1 is a date column; hr_honor_add_many passed the text v_d1 (42804). Cast to date.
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
      select 'honor', pp.id, pp.user_id, v_title, v_d1::date, jsonb_build_object('level', v_level, 'org', v_org), auth.uid(), v_name
      from public.hr_people pp where pp.id = pid;
    if found then n := n + 1; end if;
  end loop;
  insert into public.hr_history (menu, by_name, action, detail) values ('ยกย่องเชิดชูเกียรติ', v_name, 'เพิ่มผู้ได้รับการยกย่องหลายคน', v_title || ' · ' || n || ' คน');
  return n;
end $$;
revoke all on function public.hr_honor_add_many(jsonb, uuid[]) from public, anon;
grant execute on function public.hr_honor_add_many(jsonb, uuid[]) to authenticated;
