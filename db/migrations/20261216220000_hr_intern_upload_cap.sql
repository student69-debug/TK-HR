-- hr_intern_upload_cap (16 Dec 2026, final review of the internship score / leave / report work)
-- * the 24 h upload cap (20 files) now counts only files the student teacher uploaded themself (owner_id = auth.uid()),
--   so the mentor's evaluation pictures and orphan files in the folder never block a check-in picture.
-- * hr_intern_scores() gets the same "staff or own row" guard the tables have (the definer function skipped the RESTRICTIVE policies).

do $$
declare v_src text := pg_get_functiondef('private.hr_intern_upload_ok(text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'and o.created_at > now() - interval ''1 day''', 'and o.owner_id = (select auth.uid())::text and o.created_at > now() - interval ''1 day''');
  if v_new = v_src then raise exception 'upload cap patch did not apply'; end if;
  execute v_new;
end $$;

create or replace function public.hr_intern_scores() returns table(intern_id uuid, score jsonb)
language sql stable security definer set search_path = '' as $$
  select i.id, private.hr_intern_score(i.id) from public.hr_interns i
  where private.hr_intern_sees(i.id) and ((select private.is_staff()) or i.id = (select private.hr_my_intern())) order by i.id
$$;
revoke all on function public.hr_intern_scores() from public, anon;
grant execute on function public.hr_intern_scores() to authenticated;
