# มา-ลา-สาย จาก School Connex Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the leave job imports the two School Connex exports (time SCX_314, leave SCX_122) into TK HR daily; every teacher sees their own มา / ลา / สาย, readers see everyone, with monthly and fiscal-year totals, Excel and an A4 print.

**Architecture:** the browser parses the files (pure module `js/scx.js`, testable in node) and sends rows to `hr_scx_*` definer RPCs that replace whole days / overlapping leaves. Per-day results are computed in the database on read (`private.hr_scx_grid`), exposed by `hr_scx_days` (one person, calendar) and `hr_scx_summary` (everyone, totals). Pages live in `js/attend.js` as new tabs of งานการลา.

**Tech Stack:** plain JS (no build), Supabase Postgres (RLS, security definer, search_path ''), SheetJS through `UI.readSheet`, node tests (`tests/run.mjs`), headless layout crawl (`tests/layout.mjs`).

**Spec:** `docs/specs/2027-01-01-attendance-scx-design.md`

## Global Constraints

- Every new public table: RLS on, `grant select` only to authenticated, RESTRICTIVE policy `(select private.is_staff())`, trigger `zz_readonly_guard` (`create trigger zz_readonly_guard before insert or update or delete on public.<t> for each statement execute function private.readonly_guard();`).
- Every RPC: `security definer`, `set search_path = ''`, `revoke … from public, anon`, grant to authenticated; rights checked inside.
- Write rights = `private.hr_job('leave')`; read-all = `private.hr_leave_reader()`; own = `hr_people.user_id = auth.uid()` → its `scx_code`.
- Never store the SCX column "รายละเอียดเพิ่มเติม". Never write `registry_history`; history lines go to `hr_history` (same insert shape as other hr_* RPCs).
- Migration names start with `hr_`; the file `db/migrations/<version>_<name>.sql` equals what was applied; checks = one do-block ending `raise exception 'ROLLED BACK …'`, reporting sqlstate only (never a name).
- Every value put in HTML goes through `esc()`; no `confirm/alert/prompt` (use `UI.confirm`).
- Public repo: no real names, codes of real people or file contents in git (tests use made-up rows).
- Bangkok dates everywhere (`private.hr_bkk_today()` in SQL, `bkk()` in JS). Fiscal year = `year + (month >= 10)`.
- Long leaves: tables count **working days**; SCX's own amount is shown beside each leave ("ตามใบลา n วัน") — confirmed by the owner (1 Jan 2027).
- Commit as ket20kantapong-ux, message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, `git pull --rebase` before push; bump every `?v=` (index.html, manifest.webmanifest, sw.js) to one new stamp.
- Never `git add` dist/, docs/tk-life-handoff/, docs/tk-life-kit/, tk-life-integration-kit/.

## Review Focus

1. The same file imported twice (or a monthly file after daily ones) must leave every total unchanged — test in Task 2 (check file) and Task 1 (parser gives identical keys).
2. A leave present in two monthly files counts once; a leave covering a whole month (absent from that month's file by SCX's start-or-end rule) is never removed by that month's import — Task 2 check.
3. Today: a scan-in without scan-out shows "ยังไม่สแกนออก", no scan shows "ยังไม่สแกน" — never "ลืม" / "ไม่พบ" — Task 3 check.
4. A teacher calling `hr_scx_days` / `hr_scx_summary` gets only their own code whatever they pass — Task 3 check.
5. A file exported for one department (few codes) must not silently wipe other people's days — Task 5 guard test.

---

### Task 1: Parser and name matching (`js/scx.js`)

**Files:**
- Create: `js/scx.js`
- Test: `tests/run.mjs` (new block "School Connex parser")

**Interfaces:**
- Produces (`window.SCX`):
  - `detect(rows: string[][]) -> 'time'|'leave'|null` — 'time' when a row within the first 20 contains "เวลาเข้า"; 'leave' when one contains "ประเภทการลา".
  - `thaiDate(s: string) -> 'YYYY-MM-DD'|''` — "1 ธันวาคม 2569" → "2026-12-01" (full Thai month names, พ.ศ. − 543).
  - `dmy(s) -> 'YYYY-MM-DD'|''` — "26/10/2026" (ค.ศ.).
  - `parseTime(rows) -> { d1, d2, codes: [{c, n, dp, f, l}], rows: [{c, d, i, lm, o, di, do}], skipped: [{row, why}] }` — person row `/^\d{5}$/` in col 0 + name col 1; department row = col 0 starts with "แผนก" or "กลุ่มสาระ" (kept as `dp` of following people); day row col 0 = Thai date; col 4 in "HH:MM น." or "-", col 5 late minutes (int) or "-", col 6 in device, col 10 out, col 12 out device (find the out / device columns from the header row, fall back to these indexes). `i`/`o` = "HH:MM" or null; a day with neither is NOT in `rows` but counts for the code's `f` (first day) / `l` (last day). `d1`/`d2` = min / max day label in the file.
  - `parseLeave(rows) -> { d1, d2, rows: [{c, form, d1, d2, amt, unit, kind, proof, filed, appr, by}], skipped }` — range from the title "ข้อมูล ณ วันที่ D1 ถึง D2" (Thai dates) ONLY; person row col 0 `/^(\d{5})\s+/`; leave row col 0 = number and col 7 non-empty; `amt`/`unit` from "1.00 วัน" / "2.33 ชั่วโมง" (unit 'day'|'hour'); `proof` = col 9 === 'มี'; `by` = approver text col 16 (≤ 300); col 8 (detail) is never read.
  - `norm(name) -> string` — strip one leading prefix (ว่าที่ร้อยตรี(หญิง) / ว่าที่ ร.ต.(หญิง) / นางสาว / นาง / นาย / น.ส. / ดร. / Mr / Mrs / Ms / Miss, case-insensitive), then "ครู " , lower-case, NFC, `\u0E4D\u0E32`→`\u0E33`, `เเ`→`แ`, remove `.` and zero-width, collapse spaces.
  - `suggest(codes: [{c, n}], people: [{id, prefix, first_name, last_name, scx_code}]) -> [{c, id|null, how: 'exact'|'parts'|'first'|'last'|'none'|'dup', ids: []}]` — same four passes, in order, as the 1 Jan hash check: exact full name unique both ways; first+last tokens; first token only; last token only; `dup` = exact but 2+ people (ids listed); codes already linked are returned `how: 'linked'`.

- [ ] **Step 1: Write the failing tests** — in `tests/run.mjs`, load `js/scx.js` in a vm (same pattern as devreport, line ~1207) and add:
  - `'SCX parser: time file'` — a made-up 20-row array with a title, header row containing "เวลาเข้า", department row "แผนก ทดสอบ", person `['69001','นายสมมติ ทดสอบ']`, day rows for "30 พฤศจิกายน 2569" (in "07:41 น.", late "-", out "15:32 น."), "1 ธันวาคม 2569" (in "08:12 น.", late "12", out "-"), "2 ธันวาคม 2569" (all "-"), second person with only an out time. Assert `detect = 'time'`, `d1 = '2026-11-30'`, `d2 = '2026-12-02'`, rows length 3 (blank day dropped), `rows[1]` = `{c:'69001', d:'2026-12-01', i:'08:12', lm:12, o:null}`, `codes[0]` = `{c:'69001', dp:'แผนก ทดสอบ', f:'2026-11-30', l:'2026-12-02'}`.
  - `'SCX parser: leave file'` — title "ข้อมูล ณ วันที่  01 พฤศจิกายน 2569 ถึง 30 พฤศจิกายน 2569", header with "ประเภทการลา", a leave 19/10/2026–27/02/2027 "90.00 วัน" ลาคลอด, a "ครึ่งวันบ่าย" "2.33 ชั่วโมง" ลาป่วย, detail column text "ไปหาหมอ <b>". Assert `d1 = '2026-11-01'`, `d2 = '2026-11-30'` (NOT the rows' min / max), units, `amt 2.33`, and that no parsed object contains the string "ไปหาหมอ".
  - `'SCX parser: bad rows are skipped with a reason'` — a day label "31 กุมภาพันธ์ 2569", time "25:99 น." → `skipped.length === 2`.
  - `'SCX name matching'` — `norm('นางสาวสมหญิง  ใจดี') === norm('สมหญิง ใจดี')`, `norm('Mr. John  Smith') === 'john smith'`, `norm('ว่าที่ร้อยตรีหญิงก ข') === 'ก ข'`; `suggest` over 4 codes / 5 people (one duplicate pair, one surname change) returns exact / dup / first / none.
- [ ] **Step 2: Run** `node tests/run.mjs` — Expected: the four new tests FAIL (SCX undefined).
- [ ] **Step 3: Implement `js/scx.js`** (IIFE, `window.SCX = { detect, thaiDate, dmy, parseTime, parseLeave, norm, suggest }`, no DOM, no Store).
- [ ] **Step 4: Run** `node --check js/scx.js && node tests/run.mjs` — Expected: all pass.
- [ ] **Step 5: Verify on the real files (counts only, files outside the repo):** `node` script in the scratchpad that loads `js/scx.js` and SheetJS (`…/scratchpad/xl`) on `…/scratchpad/attend/time-1x.xlsx` / `leave-1x.xlsx` printing only counts. Expected: time-12 → 289 codes; leave-11 → 101 rows, 85 codes, d1 2026-11-01; leave-12 → 74 / 64; leave-10 → 14 / 14; skipped 0.
- [ ] **Step 6: Commit** `git add js/scx.js tests/run.mjs && git commit -m "School Connex parser + name matching (js/scx.js)…"`

### Task 2: Storage and writes (migration `hr_scx`)

**Files:**
- Create: `db/migrations/20270101120000_hr_scx.sql`, `db/checks/check_hr_scx.sql`

**Interfaces:**
- Produces (SQL):
  - `alter table public.hr_people add column scx_code text unique check (scx_code ~ '^[0-9]{5}$'), add column scan_exempt boolean not null default false`.
  - Tables `hr_scx_codes`, `hr_scx_scans`, `hr_scx_leaves`, `hr_scx_imports`, `hr_scx_offdays` exactly as the spec's Data section (+ indexes listed there; `hr_scx_offdays` index (d1, d2)).
  - Read policies (permissive, after the RESTRICTIVE staff one): codes / imports / offdays = `private.hr_leave_reader()` (offdays: every staff member, needed for the calendar); scans / leaves = `private.hr_leave_reader() or code = (select scx_code from public.hr_people where user_id = (select auth.uid()) limit 1)`.
  - `public.hr_scx_import_scans(p_d1 date, p_d2 date, p_rows jsonb, p_codes jsonb) returns jsonb` — leave job; `p_d2 - p_d1 <= 62`; rows ≤ 3000, each `d` inside d1–d2, code `^[0-9]{5}$`, times `HH:MM` or null, `lm` 0–600; delete `hr_scx_scans where day between p_d1 and p_d2`, insert rows; upsert codes (name ≤ 200, dept ≤ 200, first_day = least, last_day = greatest); insert `hr_scx_imports` (kind 'scan'); one hr_history line; returns `{rows, people}`.
  - `public.hr_scx_import_leaves(p_d1 date, p_d2 date, p_rows jsonb) returns jsonb` — leave job; rows ≤ 1000; key = `md5(concat_ws('|', c, d1, d2, form, kind, amt, filed, n))` with n = row_number over identical rows in the batch; upsert by key; delete rows with `d1 between p_d1 and p_d2 or d2 between p_d1 and p_d2` (SCX's own range rule: start OR end inside) whose key is not in the batch — a row that only overlaps is never removed; import row (kind 'leave', removed = deleted count); returns `{added, kept, removed}`.
  - `public.hr_scx_link(p jsonb) returns int` — leave job; `[{person, code|null}]` ≤ 500; a code held by another person → 23505 message "รหัสนี้จับคู่กับคนอื่นอยู่"; history line per change.
  - `public.hr_scx_exempt(p_person uuid, p_on boolean) returns void` — leave job; history line.
  - `public.hr_scx_offday_save(p jsonb) returns uuid` / `public.hr_scx_offday_delete(p_id uuid) returns void` — leave job; kind break|online|event; d2 ≥ d1; span ≤ 200 days.
  - `hr_restore` patched (checked replace): a restored person's `scx_code` is set null when another person holds it.

- [ ] **Step 1: Write `db/checks/check_hr_scx.sql`** with checks (actors by role, sqlstate only): 1 teacher without the job is refused by each write RPC (42501); 2 the leave-job actor (hr_admin) imports 2 days × 3 codes → 5 scan rows (blank days absent) and codes first/last set; 3 the same import again → still 5 rows, 2 import rows; 4 leave 19 Oct–15 Nov imported in a Nov batch, then in a batch for 1–20 Nov again → 1 row; 5 a Dec batch without a leave 30 Nov–27 Feb (imported in Nov) → it stays (removed = 0), a Nov batch without it → removed = 1; 6 two identical hourly leaves same filed day → 2 rows; 7 link code twice to two people → 23505; 8 unlink with null; 9 exempt toggles; 10 catalog: all new functions definer, `'search_path=""' = any(proconfig)`, no anon execute, RLS on all new tables, guard trigger present.
- [ ] **Step 2: Apply the migration** with `apply_migration` (name `hr_scx`); if declined, ask the user to run the file in the SQL Editor. Then run the check with `execute_sql` — Expected: `ROLLED BACK … 10 PASS 0 FAIL`.
- [ ] **Step 3: Advisors** (`get_advisors` security) — Expected: new functions only in the accepted "authenticated definer" kind.
- [ ] **Step 4: Commit** the two files.

### Task 3: Per-day results and totals (migration `hr_scx_read`)

**Files:**
- Create: `db/migrations/20270101130000_hr_scx_read.sql`; extend `db/checks/check_hr_scx.sql` (checks 11–20)

**Interfaces:**
- Produces:
  - `private.hr_scx_grid(p_d1 date, p_d2 date, p_codes text[]) returns table(code text, day date, counted boolean, st text, late_min int, in_time time, out_time time, in_dev text, out_dev text, lv_kind text, lv_form text, lv_amt numeric, lv_unit text, flags text[])` — no user execute. Implements the spec's "Per-day result" exactly: counted day rule (Mon–Fri, not `hr_holidays`, not offday break/event, inside the union of `hr_scx_imports` scan ranges, ≤ today, inside `hr_scx_codes.first_day..last_day`, person active or unlinked); `st` ∈ `leave | online | exempt | half | late | came | no_in | tkhr | wait | none | off` (off = non-counted day that has a scan; non-counted days without scans are not returned); `flags` ⊂ `no_out | out_wait | scan_on_leave | half_am | half_pm | hours`. Half-day: form containing "เช้า" excuses late, "บ่าย" excuses missing scan-out; "ชั่วโมง" excuses nothing (st from scans, flag hours), with no scan at all → st `half`. Today without scan-in → `wait`; today scan-in without scan-out → flag `out_wait` (never `no_out`). `tkhr` = approved `hr_leaves` of the linked person covering the day when no SCX leave does.
  - `public.hr_scx_days(p_d1 date, p_d2 date, p_code text default null) returns setof json` (one object per grid row) — reader: `p_code` required, span ≤ 400; others: own code regardless of `p_code`, no code → empty.
  - `public.hr_scx_summary(p_d1 date, p_d2 date) returns jsonb` — `{last_day, people: [{code, person_id, name, dept, linked, exempt, counted, came, late, late_min, no_out, none, online, leave: {kind: days}, leave_hours, tkhr}]}`; readers: every code in `hr_scx_codes` + linked people; others: own row only; span ≤ 400; leave days = counted days covered (half 0.5), hourly in `leave_hours`; `last_day` = max imported scan day.
  - `public.hr_scx_leaves_of(p_code text, p_d1 date, p_d2 date) returns setof json` — the leave rows (form, d1, d2, amt, unit, kind, proof, filed, appr) for the calendar's list; same own / reader rule.

- [ ] **Step 1: Add checks 11–20** to the check file: 11 on-time scan → came; 12 late 12 → late, late_min 12; 13 in only (past) → came + no_out; 14 today in only → out_wait, not no_out; 15 today nothing → wait; 16 full leave + scan → leave + scan_on_leave; 17 "ครึ่งวันเช้า" with late → half_am, not late; 18 exempt person → exempt, offday online → online, break day → not returned; 19 gap day (no import covers it) → not counted; 20 teacher asking another code gets own rows only; summary for a teacher has 1 row; summary leave days of a leave spanning a weekend = working days.
- [ ] **Step 2: Apply** `hr_scx_read`, **run the check** — Expected: `20 PASS 0 FAIL`. Measure `explain analyze` of `hr_scx_summary` for a 31-day range on the imported test rows inside the check (report ms in the commit message; must be < 1 s for 300 codes × 23 days).
- [ ] **Step 3: Commit.**

### Task 4: Store methods + fake database

**Files:**
- Modify: `js/store.js`, `tests/fake-supabase.js`
- Test: `tests/run.mjs` (store source checks)

**Interfaces:**
- Produces on `Store`: `scxSummary(d1, d2)`, `scxDays(d1, d2, code?)`, `scxLeavesOf(code, d1, d2)`, `scxCodes(fresh)` (select `code,name,dept,first_day,last_day` of hr_scx_codes), `scxImports()` (newest 20), `scxOffdays(fresh)`, `scxImportScans(d1, d2, rows, codes)`, `scxImportLeaves(d1, d2, rows)`, `scxLink(pairs)`, `scxExempt(person, on)`, `scxOffdaySave(p)`, `scxOffdayDelete(id)`; `loadPeople` also selects `scx_code, scan_exempt`. Missing functions (before the SQL) → `Store.scxMissing = true` and empty results, never a thrown error.
- `tests/fake-supabase.js`: made-up codes 69001–69012 linked to p0–p11 (p0 = the signed-in teacher), a month of scans / leaves generated from today, one offday range, `rpc` answers for the four read RPCs built from those rows.

- [ ] **Step 1: Test** `'attendance store: every rpc name exists in the migration files'` — each `sb.rpc('hr_scx_…')` name in store.js appears in `db/migrations/*hr_scx*.sql`.
- [ ] **Step 2: Implement, run tests, commit.**

### Task 5: Import page (`#/leave?tab=scx-import`)

**Files:**
- Create: `js/attend.js` (`window.Attend = { tab, ACTIONS, _test }`)
- Modify: `js/leave.js` (tabs: `att` "มา-ลา-สาย ของฉัน" for everyone; `att-all` "มา-ลา-สาย ทั้งหมด" for readers; `scx-import` "นำเข้า School Connex" and `scx-link` "จับคู่รหัส" for the leave job; those tabs return `await Attend.tab(q)`), `js/main.js` (merge `Attend.ACTIONS`), `index.html` (scx.js and attend.js after leave.js, before main.js)
- Test: `tests/run.mjs`

**Interfaces:**
- Consumes: `SCX.*` (Task 1), `Store.scx*` (Task 4).
- Produces: `Attend._test.guard(parsed, existing) -> {warn: string[], needTyped: boolean}` — warn when the file's codes < 90 % of `existing.codesInRange`, when leave removal would exceed 5 (needs a dry count: `existing.leavesInRange` minus matching keys computed in the page with the same key rule), or when `d2 < existing.lastDay`; `needTyped` = any warning.

- [ ] **Step 1: Tests** — `'attendance import guard'`: 289 known codes, file with 30 → warn + needTyped; full file → none; older range → warn. `'attendance import page escapes file text'`: a parsed code name `<img src=x onerror=1>` renders escaped in the check table.
- [ ] **Step 2: Implement** the tab: file input (.xlsx, 1–2 files) → `UI.readSheet(file)` → `SCX.detect` (wrong file = toast "ไฟล์นี้ไม่ใช่รายงานของ School Connex") → check card (range, people, day rows, scans, lates, leave rows by kind / form, unlinked codes count with link to `scx-link`, skipped rows table, warnings) → "ยืนยันนำเข้า" (typed "ยืนยัน" input when `needTyped`) → scans in day-chunks ≤ 3000 rows, leaves in one call, progress text → read back `Store.scxSummary(d1, d2)` and show "บันทึกแล้ว: n คน · n แถว" beside the file's totals; list `Store.scxImports()`; help text "ส่งออกจาก School Connex แบบทุกแผนก ช่วงต้นเดือนถึงวันนี้ นำเข้าซ้ำได้".
- [ ] **Step 3: Run tests, commit.**

### Task 6: Code matching + offdays page (`#/leave?tab=scx-link`)

**Files:** Modify `js/attend.js`; Test `tests/run.mjs`

- [ ] **Step 1: Test** `'attendance link page: exact suggestions ticked, dup listed, exempt tick'` — render with 4 codes / fake people; assert ticked checkboxes = exact only, dup row lists 2 links, no unescaped name.
- [ ] **Step 2: Implement**: `SCX.suggest(Store.scxCodes, Store.people)`; table per code (SCX name, dept, suggestion, select search box over the registry (type to filter like team.js), tick); "ยืนยันที่เลือก" → `Store.scxLink`; linked list with "ยกเลิกการจับคู่"; "ไม่ต้องสแกน" tick per linked person → `Store.scxExempt`; "ชื่อซ้ำในทะเบียน" list (read only, links `#/people?q=`, note to keep the row with a Student Life account, "ให้ผู้ดูแลเลือก" when both or neither have one); card "วันไม่ต้องสแกน" (ranges list + add / delete dialog: d1, d2, kind ปิดภาคเรียน / สอนออนไลน์ / งานอื่น, note).
- [ ] **Step 3: Run tests, commit.**

### Task 7: My view, overview, person detail, Excel, print

**Files:** Modify `js/attend.js`, `css/hr.css`; Test `tests/run.mjs`

**Interfaces:**
- Produces: `Attend._test.STATUS` (key → [label, colour class]) covering every `st` and flag of Task 3; `Attend._test.fyRange(fy) -> [d1, d2]` (1 Oct – 30 Sep, d2 capped at today).

- [ ] **Step 1: Tests** — `'attendance status labels cover every database status'` (compare STATUS keys with the list in the migration comment), `'fiscal year range'`, `'attendance overview escapes names and lists unlinked codes as ยังไม่จับคู่'`.
- [ ] **Step 2: Implement**
  - `att` (own): month calendar (`?m=YYYY-MM`, same `.ic-*` calendar classes as intern.js: tinted day + dot, label above 640 px), tap a day = dialog (times, devices, leave, flags), FY totals card (`?fy=`), leave list with "ตามใบลา n วัน/ชม.", "ข้อมูลล่าสุดถึง …", no code → notice "ยังไม่ได้เชื่อมรหัส School Connex — ติดต่องานการลา".
  - `att-all` (readers): range chips เดือนนี้ / เดือนก่อน / ปีงบประมาณนี้ + from / to, dept select, search; cards มาครบ / สายบ่อย (≥ 3) / ไม่พบการสแกน / ลืมสแกนออก (links filter `f=`); table per person (name, dept, มา, สาย ครั้ง / นาที, ลา per kind, ไม่พบการสแกน, ลืมสแกนออก) with `?who=<code>` → person detail = the `att` view for that code; unlinked codes listed under "ยังไม่จับคู่"; Excel (sheets สรุป, รายวัน via `Store.scxDays` per code only for the chosen month) via `UI.loadXlsx`; print A4 "รายงานการมาปฏิบัติราชการ ประจำเดือน …" (`.rp-official`, signatures ผู้รายงาน / หัวหน้ากลุ่มบริหารงานบุคคล / ผู้อำนวยการ) via the existing print helper used by devreport.
- [ ] **Step 3: Run tests, commit.**

### Task 8: Layout, stamp, docs, deploy, real-data check

**Files:** Modify `tests/layout.mjs` (routes `#/leave?tab=att`, `#/leave?tab=att-all`, `#/leave?tab=att-all&who=69001`, `#/leave?tab=scx-import`, `#/leave?tab=scx-link`), `index.html`, `manifest.webmanifest`, `sw.js` (stamp), `CLAUDE.md` (new bullet: tables, RPCs, rules, checks, not tried).

- [ ] **Step 1:** `node --check js/*.js`, `node tests/run.mjs`, `MSYS_NO_PATHCONV=1 node tests/layout.mjs` (background, 375 / 768 / 1280) + `dark=1` shots of the five routes — Expected: 0 new problems; screenshots looked at.
- [ ] **Step 2:** bump stamps, commit, `git pull --rebase`, push, check the live `js/attend.js?v=…` returns 200.
- [ ] **Step 3:** ask the user to import Oct–Dec in the page; then aggregate SQL only: leaves Nov 101 rows / 85 codes, Dec 74 / 64, Oct 14 / 14; scans = 289 codes; report the comparison.
