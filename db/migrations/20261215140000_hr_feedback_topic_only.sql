-- งานพัฒนาบุคลากร: ข้อเสนอแนะ = only "เสนอหัวข้ออบรมที่อยากเรียน" (user, 15 Dec 2026: "ฟังก์ชัน ข้อเสนอแนะต่อเว็บไซต์ … ให้เหลือแค่ เสนอหัวข้ออบรมที่อยากเรียน").
-- hr_feedback_send now refuses type 'web' (no web rows existed). The table keeps its columns / check unchanged (nothing dropped).
create or replace function public.hr_feedback_send(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.is_staff() then raise exception 'เฉพาะครูและบุคลากร' using errcode = '42501'; end if;
  if coalesce(p ->> 'type', 'topic') <> 'topic' then raise exception 'ข้อมูลไม่ถูกต้อง'; end if;
  if (select count(*) from public.hr_feedback f where f.user_id = auth.uid() and f.created_at > now() - interval '1 day') >= 10 then
    raise exception 'ส่งได้วันละไม่เกิน 10 ครั้ง'; end if;
  if nullif(btrim(coalesce(p ->> 'topic_title', '')), '') is null then raise exception 'กรอกชื่อหัวข้ออบรม'; end if;
  insert into public.hr_feedback (type, user_id, user_name, topic_title, topic_link, message)
    values ('topic', auth.uid(), private.hr_me_name(), left(btrim(p ->> 'topic_title'), 300),
      nullif(btrim(coalesce(p ->> 'topic_link', '')), ''), left(nullif(btrim(coalesce(p ->> 'message', '')), ''), 3000))
    returning id into v_id;
  begin perform private.push_notify(nullif(array_remove(private.hr_job_users('develop'), auth.uid()), '{}'::uuid[]), 'TK HR: มีหัวข้ออบรมที่เสนอใหม่',
    'งานพัฒนาบุคลากร · แตะเพื่ออ่าน', '#/dev?tab=admin&a=feedback', 'hr-dev-feedback');
  exception when others then null; end;
  return v_id;
end $$;
revoke all on function public.hr_feedback_send(jsonb) from public, anon;
grant execute on function public.hr_feedback_send(jsonb) to authenticated;
