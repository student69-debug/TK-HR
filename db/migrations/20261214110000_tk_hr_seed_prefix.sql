-- TK HR: "ครู" in an account name is not a title — drop it and leave the prefix for the officer to fill
create or replace function public.hr_seed_from_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  with src as (
    select p.id, p.email,
           regexp_match(btrim(coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))),
             '^(นางสาว|นาง|นาย|ว่าที่\s*ร\.?\s*ต\.?\s*(?:หญิง)?|ดร\.|ครู)?\s*(\S+)\s*(.*)$') m
      from public.profiles p
     where p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive')
       and not exists (select 1 from public.hr_people h where h.user_id = p.id))
  insert into public.hr_people (user_id, prefix, first_name, last_name, email, updated_by_name)
  select id, case when m[1] = 'ครู' then '' else coalesce(m[1], '') end, left(coalesce(m[2], '?'), 80), left(coalesce(m[3], ''), 80), email, private.hr_me_name() from src;
  get diagnostics n = row_count;
  insert into public.hr_history (menu, by_name, action, detail) values ('ทะเบียนบุคลากร', private.hr_me_name(), 'สร้างจากบัญชีผู้ใช้', n || ' คน');
  return n;
end $$;
