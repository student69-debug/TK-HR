-- hr_push_intern (17 Dec 2026, user: student teachers should receive TK HR notifications too — "เอา").
-- Shared function public.push_subscribe (Student Life team's) is patched in place with checked replace (the user asked for it; note for that team:
-- docs/requests/2026-12-17-intern-push.md): role intern may register a device ONLY for app 'hr' and only while linked to an active hr_interns row.
-- Every other app (life, academic, hub) still refuses intern, like pending.
do $$
declare v_src text := pg_get_functiondef('public.push_subscribe(text,text,text,text,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src,
    'if auth.uid() is null or r is null or r in (''pending'', ''intern'') then',
    'if auth.uid() is null or r is null or r = ''pending''
     or (r = ''intern'' and not (p_app = ''hr'' and exists (select 1 from public.hr_interns i where i.user_id = auth.uid() and i.active is not false))) then');
  if v_new = v_src then raise exception 'push_subscribe patch 1 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src,
    'if p_app = ''hr'' and not coalesce(private.is_staff(), false) then',
    'if p_app = ''hr'' and not (coalesce(private.is_staff(), false) or r = ''intern'') then');
  if v_new = v_src then raise exception 'push_subscribe patch 2 did not apply'; end if;
  execute v_new;
end $$;
