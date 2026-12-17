-- hr_intern_fix_act_out_only (17 Dec 2026): approving a departure-only request failed (check hr_intern_days_status_in): a CHECK is tested on the
-- proposed INSERT row before ON CONFLICT merges it, and that row had no arrival. The proposed row now carries the day's existing arrival / departure.
do $$
declare v_src text := pg_get_functiondef('public.hr_intern_fix_act(uuid,text,text)'::regprocedure); v_new text;
begin
  v_new := replace(v_src, 'values (v_x.intern_id, v_x.day, v_in, case when v_in is not null then ''fix'' end, v_out, case when v_out is not null then ''fix'' end,',
    'values (v_x.intern_id, v_x.day, coalesce(v_in, v_d.in_at), case when v_in is not null then ''fix'' else v_d.in_flag end,
              coalesce(v_out, v_d.out_at), case when v_out is not null then ''fix'' else v_d.out_flag end,');
  if v_new = v_src then raise exception 'fix_act patch did not apply'; end if;
  execute v_new;
end $$;
