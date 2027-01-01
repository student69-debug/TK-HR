create table if not exists private.hr_team_drive (
  id int primary key default 1 check (id = 1),
  url text not null check (url ~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$'),
  secret text not null check (secret ~ '^[a-z2-9]{24,64}$'),
  set_by text, set_at timestamptz not null default now()
);
alter table private.hr_team_drive enable row level security;
revoke all on private.hr_team_drive from public, anon, authenticated;

create or replace function public.hr_team_drive_get()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare r private.hr_team_drive;
begin
  if not coalesce(private.hr_has('hr_admin'), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from private.hr_team_drive where id = 1;
  if not found then return null; end if;
  return jsonb_build_object('url', r.url, 'secret', r.secret, 'set_by', r.set_by, 'set_at', r.set_at);
end $$;

create or replace function public.hr_team_drive_set(p_url text, p_secret text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_by text := private.hr_me_name();
begin
  if not coalesce(private.hr_has('hr_admin'), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if nullif(trim(p_url), '') is null then
    delete from private.hr_team_drive where id = 1;
    insert into public.hr_history (menu, by_name, action, detail) values ('แนะนำบุคลากรกลุ่มงาน', v_by, 'ยกเลิกที่เก็บรูปบุคลากร (Google Drive)', null);
    return;
  end if;
  if trim(p_url) !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$' then
    raise exception 'URL ต้องเป็นเว็บแอป Apps Script ที่ลงท้ายด้วย /exec';
  end if;
  if coalesce(p_secret, '') !~ '^[a-z2-9]{24,64}$' then raise exception 'รหัสลับไม่ถูกต้อง'; end if;
  insert into private.hr_team_drive (id, url, secret, set_by, set_at) values (1, trim(p_url), p_secret, v_by, now())
    on conflict (id) do update set url = excluded.url, secret = excluded.secret, set_by = excluded.set_by, set_at = excluded.set_at;
  insert into public.hr_history (menu, by_name, action, detail) values ('แนะนำบุคลากรกลุ่มงาน', v_by, 'ตั้งค่าที่เก็บรูปบุคลากร (Google Drive)', null);
end $$;

revoke all on function public.hr_team_drive_get() from public, anon;
revoke all on function public.hr_team_drive_set(text, text) from public, anon;
grant execute on function public.hr_team_drive_get() to authenticated;
grant execute on function public.hr_team_drive_set(text, text) to authenticated;
