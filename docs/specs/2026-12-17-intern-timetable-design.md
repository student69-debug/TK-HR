# ตารางสอนของนักศึกษาฝึกประสบการณ์ — design (17 Dec 2026)

## Intent
The user: each student teacher has a teaching timetable in TK HR. The student, the mentor and admins see it; only the intern job
(กลุ่มงานฝึกประสบการณ์) and the TK HR admin add / remove periods. The student's bottom-bar item **นิเทศ** shows it in the look of
TK-Academic's timetable (rows = Mon–Fri, columns = periods with times, cell = subject, class, place).
Periods come from several teachers' classes, not only the mentor's → a picker: choose a teacher (the mentor first), tick periods, then add / remove by hand.

## Goals / non-goals
- Goals: own table per intern, view for intern / mentor / readers, edit for the intern job, copy ticked periods of any teacher's TK-Academic timetable.
- Non-goals: changing TK-Academic data, conflict checks between interns, periods outside Mon–Fri, notices when the timetable changes (interns have no push device).
- Anti-goal: an intern must never read TK-Academic tables directly (they are staff-only) — the intern gets only their own rows + period times through one RPC.

## Approaches
1. **Own table hr_intern_slots + read RPC + write RPC (chosen).** Same shape as TK-Academic cells; definer RPC gives periods (tt_periods is staff-only) and slots.
2. Store a link to tt_slots ids — breaks when TK-Academic reloads its timetable (rows are replaced), and hand-typed periods would need a second table.
3. Free text field on hr_interns — no grid, no per-cell edit.

## Design
- `public.hr_intern_slots` (id, intern_id → hr_interns cascade, year, term, day 1–5, period 0–15, subject 1–120, grade 1–6 | null, room 1–40 | null,
  place ≤ 60, src ≤ 80 = printed teacher name when copied, by_user, by_name, at); unique (intern_id, year, term, day, period); index intern_id.
  RLS restrictive `is_staff or own intern`, permissive `private.hr_intern_sees(intern_id)`; select grant only; zz_readonly_guard.
- Term = newest (year, term) of tt_periods (Claude's call: TK-Academic's current timetable term).
- `public.hr_intern_tt(p_intern)` (definer, search_path '', no anon): hr_intern_sees or null → {year, term, periods [{period, starts, ends}], slots [...]}.
- `public.hr_intern_slots_save(p_intern, p_add jsonb, p_remove uuid[])` (definer): `private.hr_job('intern')` only; add ≤ 60 rows, upsert on the cell (replaces);
  remove only rows of that intern; one hr_history line; returns {added, removed}.
- hr_intern_delete / hr_restore keep `_slots` like leaves / evaluations (checked replace).
- Page (js/intern.js): `ttHtml(tt, edit)` grid copied from TK-Academic's (periods 0–9 always, later only when used; break / homeroom not stored → empty cells).
  Student นิเทศ view: card ตารางสอน on top, evaluations below (view only). Staff detail page: same card; intern job gets "+" in empty cells, tap a filled cell = edit / delete,
  button "เพิ่มคาบจากตารางครู" → dialog: teacher search (datalist of tt_teachers printed names of that term; default = mentor's confirmed name), that teacher's class slots
  as a tickable grid (cells already in the intern's table marked "มีแล้ว · จะแทนที่"), "เพิ่ม n คาบ".
  Loaded only when the card shows (one RPC), cached per intern until a save.
- Phones: table scrolls inside `.tbl-wrap`, day column sticky; dialog = full-screen sheet; buttons 44 px.

## Left to the builder
CSS names (own `.itt-*`), message wording, cache details.
