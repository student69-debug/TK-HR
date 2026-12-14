-- รูปบุคลากรในหน้าแนะนำบุคลากรกลุ่มงาน (user, 15 Dec 2026: cards like his picture, "รูปเดี๋ยวผมเอาลิงก์มาวาง · ใครเอาลิงก์ภาพมาวางได้ แอดมินของ TK-HR เท่านั้น"):
-- one https link per person (hr_people.id). Every staff member reads it; only hr_admin writes, through hr_team_photo().
-- No foreign key on purpose: a person moved to the bin and restored keeps the photo; rows of deleted people are simply not shown.
create table public.hr_team_photos (
  person_id uuid primary key,
  url text not null check (url ~ '^https://[^[:space:]"''<>\\]{4,600}$'),
  by_user uuid default auth.uid(),
  by_name text,
  updated_at timestamptz not null default now());
alter table public.hr_team_photos enable row level security;
revoke all on public.hr_team_photos from anon, authenticated;
grant select on public.hr_team_photos to authenticated;
create policy "staff only: hr team photos" on public.hr_team_photos as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff read: hr team photos" on public.hr_team_photos for select to authenticated using (true);
create trigger zz_readonly_guard before insert or update or delete on public.hr_team_photos for each statement execute function private.readonly_guard();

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
    if v_url !~ '^https://[^[:space:]"''<>\\]{4,600}$' then raise exception 'ลิงก์รูปต้องขึ้นต้นด้วย https:// และไม่เกิน 600 ตัวอักษร'; end if;
    insert into public.hr_team_photos (person_id, url, by_user, by_name, updated_at) values (p_person, v_url, auth.uid(), private.hr_me_name(), now())
      on conflict (person_id) do update set url = excluded.url, by_user = excluded.by_user, by_name = excluded.by_name, updated_at = now();
  end if;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('แนะนำบุคลากรกลุ่มงาน', private.hr_me_name(), case when v_url is null then 'ลบรูปบุคลากร' else 'ตั้งรูปบุคลากร' end, v_name, p_person::text);
end $$;
revoke all on function public.hr_team_photo(uuid, text) from public, anon;
grant execute on function public.hr_team_photo(uuid, text) to authenticated;
