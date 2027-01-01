alter table public.hr_people add column if not exists checked_at timestamptz, add column if not exists checked_by text;

do $mig$
declare s text; n text; f text;
begin
  select pg_get_functiondef('public.hr_person_save(jsonb)'::regprocedure) into s;
  n := s;
  -- create: the owner fills every work field too
  n := replace(n, $a$        case when v_off then coalesce(private.hr_txt(p, 'staff_type'), 'teacher_gov') else 'teacher_gov' end,
        case when v_off then private.hr_txt(p, 'position') end, case when v_off then private.hr_txt(p, 'academic_rank') end,
        case when v_off then private.hr_txt(p, 'dept') end, case when v_off then private.hr_txt(p, 'duty') end,
        case when v_off then v_start end, case when v_off then v_birth end, private.hr_edu(p),$a$,
    $b$        coalesce(private.hr_txt(p, 'staff_type'), 'teacher_gov'),
        private.hr_txt(p, 'position'), private.hr_txt(p, 'academic_rank'),
        private.hr_txt(p, 'dept'), private.hr_txt(p, 'duty'),
        v_start, v_birth, private.hr_edu(p),$b$);
  if n = s then raise exception 'patch create failed'; end if; s := n;
  -- edit: first name required for everyone
  n := replace(n, $a$if v_off and private.hr_txt(p, 'first_name') is null then raise exception 'กรอกชื่อ'; end if;$a$,
                  $b$if private.hr_txt(p, 'first_name') is null then raise exception 'กรอกชื่อ'; end if;$b$);
  if n = s then raise exception 'patch first name failed'; end if; s := n;
  -- edit: the owner changes every work field (link, active and the officer note stay with the people job)
  foreach f in array array['prefix', 'first_name', 'last_name', 'position', 'academic_rank', 'dept', 'duty'] loop
    n := replace(n, format($a$%1$s = case when v_off then %2$s else h.%1$s end,$a$, f,
                   case when f in ('prefix', 'last_name') then format($c$coalesce(private.hr_txt(p, '%s'), '')$c$, f) else format($c$private.hr_txt(p, '%s')$c$, f) end),
                 format($a$%1$s = %2$s,$a$, f,
                   case when f in ('prefix', 'last_name') then format($c$coalesce(private.hr_txt(p, '%s'), '')$c$, f) else format($c$private.hr_txt(p, '%s')$c$, f) end));
    if n = s then raise exception 'patch % failed', f; end if; s := n;
  end loop;
  n := replace(n, $a$staff_type = case when v_off then coalesce(private.hr_txt(p, 'staff_type'), h.staff_type) else h.staff_type end,$a$,
                  $b$staff_type = coalesce(private.hr_txt(p, 'staff_type'), h.staff_type),$b$);
  if n = s then raise exception 'patch staff_type failed'; end if; s := n;
  n := replace(n, $a$start_date = case when v_off then v_start else h.start_date end,
    birth_date = case when v_off then v_birth else h.birth_date end,$a$,
                  $b$start_date = v_start,
    birth_date = v_birth,$b$);
  if n = s then raise exception 'patch dates failed'; end if;
  execute n;
end $mig$;

-- the people job marks a person's data as checked (optional; the owner's edits apply at once)
create or replace function public.hr_person_confirm(p_id uuid)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare v_row public.hr_people; v_by text := private.hr_me_name(); v_at timestamptz := now();
begin
  if not private.hr_job('people') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_row from public.hr_people where id = p_id for update;
  if not found then raise exception 'ไม่พบข้อมูลบุคลากรนี้'; end if;
  update public.hr_people set checked_at = v_at, checked_by = v_by where id = p_id;
  insert into public.hr_history (menu, by_name, action, detail, ref)
    values ('ทะเบียนบุคลากร', v_by, 'ยืนยันข้อมูลบุคลากร', trim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), p_id::text);
  return v_at;
end $$;
revoke all on function public.hr_person_confirm(uuid) from public, anon;
grant execute on function public.hr_person_confirm(uuid) to authenticated;
