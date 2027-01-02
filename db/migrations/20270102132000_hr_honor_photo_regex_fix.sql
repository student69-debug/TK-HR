-- Fix: hr_honor_photo url check used {4,600} — Postgres rejects a repetition count over ~255
-- ("invalid repetition count(s)"). Use a separate length check + an unbounded regex, like hr_team_photos.
create or replace function public.hr_honor_photo(p_id uuid, p_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text := nullif(btrim(coalesce(p_url, '')), ''); v_name text := private.hr_me_name(); v_kind text;
begin
  select kind into v_kind from public.hr_records where id = p_id;
  if v_kind is null then raise exception 'ไม่พบรายการ'; end if;
  if v_kind <> 'honor' then raise exception 'ไม่ใช่รายการยกย่องเชิดชูเกียรติ'; end if;
  if not coalesce(private.hr_job('honor'), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_url is not null and (length(v_url) > 600 or v_url !~ '^https://[^[:space:]"''<>\\]+$') then
    raise exception 'ลิงก์รูปต้องขึ้นต้นด้วย https:// และไม่เกิน 600 ตัวอักษร';
  end if;
  update public.hr_records
    set data = case when v_url is null then (coalesce(data, '{}'::jsonb) - 'photo') else jsonb_set(coalesce(data, '{}'::jsonb), '{photo}', to_jsonb(v_url)) end
    where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ยกย่องเชิดชูเกียรติ', v_name, case when v_url is null then 'ลบรูปยกย่อง' else 'ตั้งรูปยกย่อง' end, null, p_id::text);
end $$;
revoke all on function public.hr_honor_photo(uuid, text) from public, anon;
grant execute on function public.hr_honor_photo(uuid, text) to authenticated;
