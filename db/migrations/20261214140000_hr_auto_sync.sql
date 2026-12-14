-- TK HR: add approved staff accounts to the registry automatically (user, 14 Dec 2026: "ต้องการให้เพิ่มเข้าทะเบียนอัตโนมัติ").
-- No trigger on public.profiles (shared table, agreement §1): a cron job of our own (hr-sync-accounts, every 10 minutes)
-- adds a row for each approved staff account that has none.
-- private.hr_synced remembers every account already added or linked once, so a person an officer deleted (bin)
-- or unlinked on purpose is never added back by the job.

create table private.hr_synced (
  user_id uuid primary key,
  at timestamptz not null default now());
alter table private.hr_synced enable row level security;
revoke all on private.hr_synced from public, anon, authenticated;

-- accounts already linked count as synced
insert into private.hr_synced (user_id) select user_id from public.hr_people where user_id is not null on conflict do nothing;

-- a link made by hand (save / import / restore) counts too
create function private.hr_mark_synced() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null then
    insert into private.hr_synced (user_id) values (new.user_id) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function private.hr_mark_synced() from public, anon, authenticated;
create trigger hr_people_synced after insert or update of user_id on public.hr_people
  for each row execute function private.hr_mark_synced();

create function private.hr_sync_accounts(p_by text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with src as (
    select p.id, p.email,
           regexp_match(btrim(coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))),
             '^(นางสาว|นาง|นาย|ว่าที่\s*ร\.?\s*ต\.?\s*(?:หญิง)?|ดร\.|ครู)?\s*(\S+)\s*(.*)$') m
      from public.profiles p
     where p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive')
       and not exists (select 1 from public.hr_people h where h.user_id = p.id)
       and not exists (select 1 from private.hr_synced s where s.user_id = p.id))
  insert into public.hr_people (user_id, prefix, first_name, last_name, email, updated_by_name)
  select id, case when m[1] = 'ครู' then '' else coalesce(m[1], '') end, left(coalesce(m[2], '?'), 80), left(coalesce(m[3], ''), 80), email, p_by from src;
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.hr_history (menu, by_name, action, detail) values ('ทะเบียนบุคลากร', p_by, 'เพิ่มจากบัญชีผู้ใช้อัตโนมัติ', n || ' คน');
  end if;
  return n;
end $$;
revoke all on function private.hr_sync_accounts(text) from public, anon, authenticated;

-- the button does the same (and keeps its history line even when nobody is new)
create or replace function public.hr_seed_from_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.hr_officer() then raise exception 'เฉพาะเจ้าหน้าที่บุคคล' using errcode = '42501'; end if;
  n := private.hr_sync_accounts(private.hr_me_name());
  if n = 0 then
    insert into public.hr_history (menu, by_name, action, detail) values ('ทะเบียนบุคลากร', private.hr_me_name(), 'สร้างจากบัญชีผู้ใช้', '0 คน (ไม่มีบัญชีใหม่)');
  end if;
  return n;
end $$;
revoke all on function public.hr_seed_from_accounts() from public, anon;
grant execute on function public.hr_seed_from_accounts() to authenticated;

select cron.schedule('hr-sync-accounts', '*/10 * * * *', $c$select private.hr_sync_accounts('ระบบ (อัตโนมัติ)')$c$);

-- first fill now
select private.hr_sync_accounts('ระบบ (อัตโนมัติ)');
