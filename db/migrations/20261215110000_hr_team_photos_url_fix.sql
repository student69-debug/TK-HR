-- hr_team_photos: Postgres regex repetition counts stop at 255, so '{4,600}' failed on every save. Pattern + separate length check.
alter table public.hr_team_photos drop constraint hr_team_photos_url_check;
alter table public.hr_team_photos add constraint hr_team_photos_url_check check (url ~ '^https://[^[:space:]"''<>\\]+$' and length(url) between 12 and 600);

create or replace function public.hr_team_photo(p_person uuid, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text := nullif(btrim(coalesce(p_url, '')), ''); v_name text;
begin
  if not private.hr_has('hr_admin') then raise exception 'เฉพาะผู้ดูแล TK HR' using errcode = '42501'; end if;
  select trim(prefix || first_name || ' ' || last_name) into v_name from public.hr_people where id = p_person;
  if v_name is null then raise exception 'ไม่พบบุคลากร'; end if;
  if v_url is null then
    delete from public.hr_team_photos where person_id = p_person;
  else
    if v_url !~ '^https://[^[:space:]"''<>\\]+$' or length(v_url) not between 12 and 600 then raise exception 'ลิงก์รูปต้องขึ้นต้นด้วย https:// และไม่เกิน 600 ตัวอักษร'; end if;
    insert into public.hr_team_photos (person_id, url, by_user, by_name, updated_at) values (p_person, v_url, auth.uid(), private.hr_me_name(), now())
      on conflict (person_id) do update set url = excluded.url, by_user = excluded.by_user, by_name = excluded.by_name, updated_at = now();
  end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('แนะนำบุคลากรกลุ่มงาน', private.hr_me_name(), case when v_url is null then 'ลบรูปบุคลากร' else 'ตั้งรูปบุคลากร' end, v_name, p_person::text);
end $$;
revoke all on function public.hr_team_photo(uuid, text) from public, anon;
grant execute on function public.hr_team_photo(uuid, text) to authenticated;
