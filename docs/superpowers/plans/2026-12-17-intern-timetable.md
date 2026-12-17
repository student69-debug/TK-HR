# Intern timetable Implementation Plan

> Executed natively (user's standing "ทำหมดเลยไม่ต้องถาม"; subagents stalled overnight on 16 Dec).

**Goal:** per-intern teaching timetable in TK HR, viewed by intern / mentor / readers, edited by the intern job, in TK-Academic's grid look.
**Spec:** docs/specs/2026-12-17-intern-timetable-design.md

## Global Constraints
- Shared-database agreement: only `hr_` objects; private helpers called, never edited; no registry_history; no help_faq.
- New table: RLS, select-only grant, RESTRICTIVE staff-or-own, zz_readonly_guard. RPCs: definer, search_path '', no anon, rights inside.
- Every value through esc(); 375 / 768 / 1280 no overflow; buttons 44 px on phones; UI.dialog only.

## Review Focus
1. An intern / mentor calls the save RPC → refused (42501).
2. An intern reads another intern's slots (RLS) → 0 rows; hr_intern_tt of another intern → null.
3. Adding to an occupied cell replaces it (no unique violation).
4. A teacher with no class slots / no confirmed mentor name → dialog still opens with an empty grid + hint.
5. Deleting then restoring an intern brings the slots back.

### Task 1: Database
- Create `db/migrations/20261217110000_hr_intern_timetable.sql` (table, policies, guard, hr_intern_tt, hr_intern_slots_save, checked patches of hr_intern_delete / hr_restore).
- Create `db/checks/check_hr_intern_timetable.sql` covering Review Focus 1–3, 5 + catalog. Run migration + check rolled back → 0 FAIL, then apply_migration.

### Task 2: Store + page
- store.js: `internTt(id, fresh)` (rpc hr_intern_tt, cache Map), `internSlotsSave(id, add, remove)`, `ttTeachers()` (tt_teachers names of the term), `ttTeacherSlots(name, year, term)`.
- intern.js: `ttHtml(tt, edit)`, `ttCard(x)` placeholder filled after render, eval view + detail page include it; actions intern-tt-cell / intern-tt-pick; dialogs cellDialog / pickDialog.
- hr.css: `.itt-*` copied from TK-Academic `.tt-grid`.
- tests/run.mjs: ttHtml escapes, periods 0–9 always shown, edit buttons only in edit mode, pick grid marks existing cells.
- tests/layout.mjs: routes for intern eval view + detail with the card.

### Task 3: Ship
- node --check, tests, layout 375 / 768 / 1280 + screenshots, bump ?v=, commit, push, live check, CLAUDE.md.
