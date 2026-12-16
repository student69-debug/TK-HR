# Internship rights, holidays, leave, score, reports — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mentor today-only checks, shared holidays on the internship calendar, leave requests by student teachers, a 100-point score (attendance 50 / deductions 20 / mentor evaluation 30) shown as a ring, and printable / Excel reports.

**Architecture:** Two migrations (`hr_intern_leave`, `hr_intern_score`) add tables + definer RPCs; the score is computed in the database on read (`hr_intern_scores()`). The page (`js/intern.js`, `js/store.js`, `css/hr.css`) adds sections to the existing detail page, a leave dialog, an evaluation dialog, a score ring and a รายงาน tab.

**Tech Stack:** Supabase Postgres (plpgsql, RLS, storage), plain JS / CSS, SheetJS via `UI.loadXlsx`, node tests (`tests/run.mjs`, `tests/layout.mjs`, `tests/fake-supabase.js`).

**Spec:** `docs/specs/2026-12-16-intern-score-leave-report-design.md`

## Global Constraints
- Every new table: RLS on, `grant select` to authenticated only, RESTRICTIVE policy `(select private.is_staff()) or intern_id = (select private.hr_my_intern())`, permissive read `private.hr_intern_sees(intern_id)`, trigger `zz_readonly_guard`.
- Every RPC: `security definer`, `set search_path = ''`, `revoke all … from public, anon`, `grant execute … to authenticated`.
- Rights: job = `private.hr_job('intern')`; mentor = `p_intern in (select private.hr_my_mentees())`; student teacher = `private.hr_my_intern()`.
- Today = `private.hr_bkk_today()`; workday = Mon–Fri and not in `public.hr_holidays`.
- Push only `private.push_notify(users, title, body, '#/intern?…', 'hr-intern-…')`, text without names.
- Migration files = exactly what was applied; checks = one do-block ending `raise exception 'ROLLED BACK · % PASS · % FAIL%'`.
- Every value through `esc()`; responsive 375 / 768 / 1280; bump every `?v=` in index.html together.
- Score values: attendance มา+กลับ 1 · มา ไม่กลับ 0.75 · มาสาย 0.5 · ลา 1 · ขาด 0 → 50 × sum ÷ decided workdays; deductions 20 − Σ active points (≥ 0), 1–5 per entry; evaluation 30 × avg(Σ5 items ÷ 25), 2–5 per student teacher, items `trait, know, teach, assess, manage` each 1–5.

## Review Focus
- A mentor who is ALSO in the intern job keeps any-day rights (job wins) — test in Task 1 check.
- An approved leave over a weekend / holiday writes only workdays, and leaves already-decided มา / มาสาย days alone — Task 1 check.
- Score with no decided day / no evaluation returns null parts, not 0 or a division error — Task 2 check + run.mjs.
- A 6th evaluation and deductions that would go below 0 — Task 2 check (6th refused; score floors at 0).
- A student teacher opens another student's leave file / evaluation photo — Task 1 / 2 checks (refused by storage policy).

---

### Task 1: Database — mentor today-only, holidays for interns, leave requests

**Files:**
- Create: `db/migrations/20261216200000_hr_intern_leave.sql`, `db/checks/check_hr_intern_leave.sql`

**Interfaces:**
- Produces: `public.hr_intern_holidays(p_from date, p_to date) returns table(day date, name text)`; table `public.hr_intern_leaves(id uuid, intern_id uuid, kind text sick|personal, start_date date, end_date date, reason text, files text[], status text pending|approved|rejected|cancelled, decide_name text, decide_at timestamptz, decide_note text, by_name text, created_at timestamptz)`; `public.hr_intern_leave_save(p jsonb) returns uuid` (p: id, kind, start_date, end_date, reason, files); `public.hr_intern_leave_act(p_id uuid, p_action text, p_note text) returns void`.

- [ ] **Step 1: Write the check** `db/checks/check_hr_intern_leave.sql`: mentor marks yesterday → refused; mentor marks today → ok; job (admin) marks a day 70 days back inside the period → ok; mentor voids yesterday → refused; intern reads `hr_intern_holidays` for own period only; leave save: start 8 days back refused, 31 ahead refused, outside period refused, > 3 files refused, a file not uploaded by the caller refused, a `.pdf` file accepted; another teacher approves → refused; mentor approves → workdays of the range get status leave, a weekend / holiday in the range gets no row, a day already มา stays มา; reject without note refused; student cancels an approved leave → refused; another student teacher cannot read the row or open its file; catalog (definer, search_path, no anon).
- [ ] **Step 2: Write the migration.** Patch `hr_intern_mark` / `hr_intern_void` with checked `replace()`: `v_job := private.hr_job('intern')`; not job and day ≠ today → raise 'ครูพี่เลี้ยงเช็คได้เฉพาะวันนี้'; drop the 60-day limit for the job (keep `p_day <= today`). Bucket `hr-intern`: `file_size_limit = 5242880`, `allowed_mime_types = '{image/jpeg,application/pdf}'`. `private.hr_intern_upload_ok`: also `leave-[0-9]{10,14}\.(jpg|pdf)`. Table + RPCs as in Interfaces; push `hr-intern-leave` to the mentor's `hr_people.user_id` (else `private.hr_job_users('intern')`), url `#/intern?id=<intern>&go=in-leave`.
- [ ] **Step 3: Apply** with `apply_migration` name `hr_intern_leave`; **run the check** with `execute_sql` → expect `0 FAIL`.
- [ ] **Step 4: Re-run** `db/checks/check_hr_intern_status.sql` (its mentor marks use today, still PASS; fix test 4/5 to use the job for yesterday if needed). Commit migration + checks.

### Task 2: Database — deductions, evaluations, score

**Files:**
- Create: `db/migrations/20261216210000_hr_intern_score.sql`, `db/checks/check_hr_intern_score.sql`

**Interfaces:**
- Produces: `public.hr_intern_deductions(id, intern_id, points int 1–5, reason text, by_name, at, cancelled_at, cancelled_name)`; `public.hr_intern_deduct(p_intern uuid, p_points int, p_reason text) returns uuid`; `public.hr_intern_deduct_cancel(p_id uuid) returns void` (job only); `public.hr_intern_evals(id, intern_id, eval_date date, scores jsonb, note text, photos text[], by_name, at, cancelled_at, cancelled_name)`; `public.hr_intern_eval_save(p jsonb) returns uuid` (p: id?, intern_id, eval_date, scores{trait,know,teach,assess,manage}, note, photos); `public.hr_intern_eval_cancel(p_id uuid) returns void` (recorder or job); `public.hr_intern_scores() returns table(intern_id uuid, score jsonb)` with score = `{att:{days,present,late,absent,leave,noout,pending,score}, ded:{points,score}, ev:{count,score}, total}`.

- [ ] **Step 1: Write the check**: teacher not mentor deducts → refused; mentor deducts 3 on any past day → ok; points 6 / empty reason refused; student cancels → refused; job cancels → excluded from score; eval with item 0 or 6 refused; 6th active eval refused; eval photo `<intern>/eval-<ms>.jpg` uploaded by the mentor accepted, by the student teacher refused; score for a fixture (2 มา+กลับ, 1 มา ไม่กลับ, 1 สาย, 1 ลา, 1 ขาด, 1 waiting, 1 holiday with a row) = att 50 × 4.25 / 6 = 35.42 (2 decimals), ded 20 − 3 = 17, ev for items all 4 = 24.00, total 76.42; no decided day → att null; student teacher sees only own row from `hr_intern_scores()`; catalog.
- [ ] **Step 2: Write the migration** (tables per Global Constraints; storage insert policy "hr intern eval photo" = name `<intern>/eval-…jpg` and (mentor of that intern or job); `private.hr_intern_score(p_intern uuid) returns jsonb` computes the values in Global Constraints, rounded to 2 decimals; `hr_intern_scores()` loops `hr_interns` filtered by `private.hr_intern_sees(id)`).
- [ ] **Step 3: Apply** (`hr_intern_score`) and run the check → `0 FAIL`; `get_advisors` security = accepted kinds. Commit.

### Task 3: Page — rights, holidays on the calendar, score ring

**Files:** Modify `js/store.js`, `js/intern.js`, `css/hr.css`, `tests/fake-supabase.js`, `tests/run.mjs`

**Interfaces:**
- Consumes: Task 1/2 RPCs.
- Produces: `Store.internHolidays` (array `{day,name}`), `Store.internScores` (Map intern_id → score), loaded by `Store.loadInterns(fresh)`; in intern.js `canDecide(x, day) -> boolean` (job any day ≤ today; mentor only today), `scoreRing(s) -> html`, `isHoliday(k) -> name|null`.

- [ ] **Step 1: Tests** in run.mjs: `canDecide` (mentor today true / yesterday false; job yesterday true; future false); calendar cell for a holiday has class `hol` and the escaped name and no button; `expected()` false on a holiday; `scoreRing({total: 76.42})` contains `76` and the three part labels, `scoreRing(null)` shows `—`.
- [ ] **Step 2: Implement.** Store: rpc `hr_intern_holidays` for the shown range and `hr_intern_scores` in loadInterns. intern.js: use `canDecide` in day window / markDialog / void buttons (otherwise read-only + "ครูพี่เลี้ยงเช็คได้เฉพาะวันนี้"); holiday cells `{cls:'hol', sub: name}`; ring copied from Student Life `js/parent.js ring()` (`.pv-ring` CSS already in css/styles.css — check, else copy lines 403–410) with parts under it, on the self page (top) and staff detail page.
- [ ] **Step 3:** `node tests/run.mjs` → all pass. Commit.

### Task 4: Page — leave requests

**Files:** Modify `js/intern.js`, `js/store.js`, `css/hr.css`, tests.

**Interfaces:** Produces `Store.internLeaves`, `Store.internLeaveSave(p, files)` (uploads images via `UI.shrinkImage` → `leave-<ms>.jpg`, PDFs ≤ 5 MB as `leave-<ms>.pdf`), `Store.internLeaveAct(id, action, note)`.

- [ ] **Step 1: Tests:** leave dialog markup has kind radios, from/to `min`/`max` = today−7 / today+30 clipped to the period, file input `accept="image/*,application/pdf"`; list row escapes the reason; files over 3 refused by the page.
- [ ] **Step 2: Implement** section "การลา" (`#in-leave`) on the detail page: student "ขอลา" button + own list (cancel while pending); staff list with อนุมัติ / ไม่อนุมัติ (reason dialog) for mentor / job; staff list page card "ใบลารออนุมัติ" (`?leave=1` filter). Files opened through signed links (`UI.picImg` for jpg, a link for pdf).
- [ ] **Step 3:** tests pass; commit.

### Task 5: Page — deductions and evaluations

**Files:** Modify `js/intern.js`, `js/store.js`, `css/hr.css`, tests.

**Interfaces:** Produces `Store.internDeduct(intern, points, reason)`, `Store.internDeductCancel(id)`, `Store.internEvalSave(p, photos)`, `Store.internEvalCancel(id)`; constant `EVAL_ITEMS = [['trait','ด้านคุณลักษณะความเป็นครู'],['know','ด้านความรู้และวิชาการ'],['teach','ด้านการจัดการเรียนรู้'],['assess','ด้านการวัดและประเมินผล'],['manage','ด้านการบริหารจัดการชั้นเรียน']]`.

- [ ] **Step 1: Tests:** eval dialog has 5 groups of radios 1–5, all required; evaluation list shows `n / 5` and the warning `ยังประเมินไม่ครบ 2 ครั้ง` when n < 2; deduction dialog has points 1–5 and a required reason; cancelled entries shown struck-through; text escaped.
- [ ] **Step 2: Implement** sections "การหักคะแนน" (`#in-ded`) and "การประเมิน / นิเทศ" (`#in-eval`) on the detail page (student sees both read-only); eval photos via the camera/file input → `UI.shrinkImage` 1280 → `eval-<ms>.jpg`.
- [ ] **Step 3:** tests pass; commit.

### Task 6: Page — reports tab

**Files:** Modify `js/intern.js`, tests.

**Interfaces:** Produces `reportHtml(type, list) -> html` (type `one|all|uni`), `reportXlsx(type, list)`.

- [ ] **Step 1: Tests:** `reportHtml('all', …)` has one row per student with the 4 numbers; `uni` filters by university; `one` contains the month tables, counts, deductions, evaluations, two signature lines; every name escaped.
- [ ] **Step 2: Implement** tab `?tab=report` (readers only): selects type / student / university, live preview `.rp-preview`, buttons พิมพ์ (`window.print` of the sheet like records.js) and Excel.
- [ ] **Step 3:** tests pass; commit.

### Task 7: Finish

- [ ] `node --check js/*.js`; `node tests/run.mjs`; `node tests/layout.mjs` (add routes `#/intern?tab=report`, dialogs intern-leave / intern-eval / intern-deduct) → all OK at 375 / 768 / 1280; screenshots of ring, leave dialog, eval dialog, report at 375 / 1280.
- [ ] Bump `?v=` to `20261216i`; update TK-HR/CLAUDE.md; commit; push; curl the live URL for the stamp.
