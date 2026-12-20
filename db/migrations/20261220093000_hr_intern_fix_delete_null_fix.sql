-- fix for hr_intern_fix_delete (20 Dec 2026): private.hr_intern_sees() returns NULL (not false) for a staff member who is neither the student teacher,
-- the mentor nor the intern job (p_intern = hr_my_intern() is NULL), and "if not NULL" does not raise. Found by check 1 of
-- db/checks/check_hr_intern_fix_delete.sql before any page used the function. hr_intern_tt already wraps it in coalesce; hr_intern_scores uses it in WHERE (safe).
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_fix_delete(uuid,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, $q$if not private.hr_intern_sees(v_x.intern_id) then$q$, $q$if not coalesce(private.hr_intern_sees(v_x.intern_id), false) then$q$);
  if v_new = v_src then raise exception 'patch spot not found'; end if;
  execute v_new;
end $$;
