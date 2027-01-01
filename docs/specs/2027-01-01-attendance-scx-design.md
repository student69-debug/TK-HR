# มา-ลา-สาย จาก School Connex — design

User, 1 Jan 2027: sent the School Connex exports of Oct–Dec 2569 ("ข้อมูลการมา ลา ของครู … ต่อไปทำงานวันลากัน"), earlier "การ มา ลา สาย แยกอีก report", chose approach ก ("ส่วนต่อไปผมจะนำข้อมูลลงเว็บเองครับ รายวัน"), asked to match the School Connex codes with the teachers ("เอาแมตกับชื่อครูเลยครับ") and "อย่าผิดนะ". Term 2/2569 began 26 Oct 2569 (data starts there on purpose).

## Intent
Teachers keep scanning their face and filing leave in School Connex (SCX). The personnel department brings the two SCX exports into TK HR (daily) so that every teacher sees their own มา / ลา / สาย and the department sees everyone, with monthly and fiscal-year totals (1 Oct – 30 Sep) for PA / salary evaluation — without retyping and without counting anything twice.

## Goals / non-goals / anti-goals
- Goals: import the two SCX files (any date range, as often as wanted, same days replace), match SCX codes to the registry once, a per-day result for every person, own calendar + totals for each teacher, overview / person detail / Excel / A4 print for the department, a check screen before anything is saved.
- Non-goals: pulling from SCX automatically (no API; we never store an SCX password), changing anything in SCX, penalties or warning letters, leave quotas by law, replacing TK HR's own online leave (hr_leaves stays as it is; SCX leaves are kept apart and labelled).
- Anti-goals: a day counted twice because a file was imported twice; a leave counted in two months because it appears in two monthly files; exempt staff (about 10 who never scan) shown as absent every day; a closed-term day or an online-teaching day shown as "ไม่สแกน" for everyone; health details stored in TK HR.

## Approaches
1. **Chosen (ก):** the leave job downloads the two exports from SCX and uploads them on a TK HR page; the browser reads them (SheetJS, already used), shows totals to compare with the file, then saves through RPCs.
2. TK HR fetches from SCX by itself — rejected: no API, would need an SCX password stored in our system.
3. Files dropped in a Drive folder and read by a server job — rejected: still a manual download, more moving parts, the folder must be opened to the system.

## What the files contain (checked on Oct–Dec 2569, counts only)
- **SCX_314 (time):** header rows, then per person a row `69xxx | name`, then one row per calendar day `"1 ธันวาคม 2569" | … | in "HH:MM น." or "-" | late minutes (number) or "-" | in device | … | out "HH:MM น." or "-" | early-leave "-" | out device`; department rows "แผนก …". 289 people, codes 69001–69323, one row per person per day (weekends included). Office hours printed 08:00–15:20.
- **SCX_122 (leave):** title "ข้อมูล ณ วันที่ D1 ถึง D2" (Thai dates), header row 10: ลำดับ, รูปแบบการลา (เต็มวัน / ครึ่งวันบ่าย / ชั่วโมง; ครึ่งวันเช้า expected), ตั้งแต่ / ถึง (d/m/yyyy ค.ศ.), จำนวน ("1.00 วัน" / "2.33 ชั่วโมง"), ประเภทการลา (ลาป่วย, ลากิจ, ลาคลอด …), รายละเอียดเพิ่มเติม, หลักฐาน (มี / ไม่มี), วันที่ยื่น, ผู้ยื่น, วันที่อนุมัติ, ผู้อนุมัติ. Rows grouped under `69xxx  name` and department rows. Only approved leaves (every row has an approver). **The range means "leaves whose start OR end date is inside D1–D2"** (checked 1 Jan 2027: the Nov file has a sick leave 19 Oct–15 Nov and a maternity leave 30 Nov–27 Feb; the Oct file (26–31 Oct) does not list the first, the Dec file does not list the second) — so a leave appears in the file of its start and of its end, and a leave covering a whole month appears in neither of that month's files.
- Matching (done 1 Jan 2027 with name hashes, nothing saved): 289 SCX codes vs 261 registry rows → 228 exact unique, 3 partial (need a person), 12 exact but the registry has that person 2–3 times (12 groups, 25 rows), 46 not in the registry (foreign teachers with English names, staff without accounts, spelling). 17 registry people have no SCX code.

## Data (all new tables `hr_scx_*`; RLS, select-only grant, RESTRICTIVE is_staff, zz_readonly_guard; writes only through RPCs)
- `hr_people` + `scx_code text unique check (^[0-9]{5}$)` + `scan_exempt boolean not null default false` (ผู้บริหาร / ได้รับยกเว้น). Written only by `hr_scx_link`.
- `hr_scx_codes` (code pk, name ≤ 200, dept ≤ 200, first_day date, last_day date): the name / department as SCX prints them and the first / last day the code appears in any imported time file (blank rows included), updated by every import, so the matching page works without the file and a person's counting window is known.
- `hr_scx_scans` (code, day, in_time time, late_min int 0–600, out_time time, in_dev ≤ 60, out_dev ≤ 60, import_id) pk (code, day); index (day). Rows with neither in nor out are not stored (absence = no row).
- `hr_scx_leaves` (id, key text unique = md5 of code | d1 | d2 | form | kind | amount | filed_on | n, where n = the occurrence number of an otherwise identical row in the same file (two hourly leaves filed the same day stay two), code, form text ≤ 40, d1, d2, amount numeric(6,2), unit day|hour, kind text ≤ 60, proof boolean, filed_on, approved_on, approvers ≤ 300, import_id); index (code, d1, d2), (d1, d2). **The free-text detail column is never stored** (it can hold illness details).
- `hr_scx_imports` (id, at, by_user, by_name, kind scan|leave, d1, d2, rows, people, removed, note): history + "ข้อมูลล่าสุดถึงวันที่ …".
- `hr_scx_offdays` (id, d1, d2, kind break|online|event, note ≤ 200): ปิดภาคเรียน, สอนออนไลน์, งานอื่นที่ไม่ต้องสแกน. Plus the existing `hr_holidays`.

## Import (page `#/leave?tab=scx-import`, leave job)
1. Pick one or both files (.xlsx). The page recognises the kind from its header row ("เวลาเข้า" = time, "ประเภทการลา" = leave); a wrong file is refused before anything else.
2. Check screen: date range found, people, day rows, scans, lates, leave rows by kind and form, codes not linked yet (link there or later), rows skipped with the reason (bad date / time / code), warnings (file range older than what is already imported, a person with scans on a full-day leave).
3. "ยืนยันนำเข้า" → `hr_scx_import_scans(d1, d2, rows)` in chunks of whole days (≤ 3,000 rows per call): for the days in the chunk, delete then insert = same days replace, other days untouched. `hr_scx_import_leaves(d1, d2, rows)` in ONE call (a month is ~100 rows): upsert by key; leaves whose start or end date is inside d1–d2 (the same rule SCX uses) that are not in this file are removed (cancelled in SCX); a leave only overlapping the range is left alone and counted in `removed`. d1 / d2 come from the file's own range (leave title "ข้อมูล ณ วันที่ … ถึง …", the day rows of the time file), never from the rows' min / max. One `hr_scx_imports` row + one `hr_history` line per file.
   Guards against an incomplete export (department-filtered, cut short, old): the check screen warns and asks the user to type **ยืนยัน** when the file has fewer than 90 % of the codes already imported for those days, when the import would remove more than 5 leaves, or when its range ends before data already imported. The page text says: always export "ทุกแผนก".
4. Daily habit: export "1st of the month → today" and import; today's missing scan-out is shown as "ยังไม่สแกนออก (วันนี้)", not as forgotten.
5. After import the page shows the totals saved (read back from the database) next to the file's totals.

## Code matching (page `#/leave?tab=scx-link`, leave job)
- Suggestions computed in the browser from `hr_scx_codes` and the registry (same normalisation as the 1 Jan check: prefixes removed, spaces / dots ignored, ำ and เเ tidied): exact unique = ticked, "ยืนยันที่เลือก" saves them in one call (`hr_scx_link(p [{person, code}])`, ≤ 500).
- Partial / none: search box over the registry, or "ไม่ต้องจับคู่" (left unlinked; their rows stay stored by code and join the person the day they are linked). Adding a new registry person stays with the people job / admin (existing rights); the page links to ทะเบียนประวัติบุคลากร when the user has that job, else says whom to ask.
- `hr_scx_link(p [{person, code}])`: code null = unlink; a code already on another person is refused (move = unlink first); history line per change. `hr_scx_exempt(person, on)`: the "ไม่ต้องสแกน" tick, history line. A deleted person who is restored gets their code back only if no one else holds it (else restored unlinked).
- Duplicate registry rows: a list "ชื่อซ้ำในทะเบียน" (read only) with links to each row and a note to keep the row with a Student Life account; deleting the extra row stays with the people job / admin (existing password delete). When both or neither rows have an account, the page says "ให้ผู้ดูแลเลือก".
- Unlinked codes are still listed in the overview, Excel and print under "ยังไม่จับคู่" (SCX name), so no report is silently short.

## Per-day result (computed on read in the database, never stored)
**Which days count (a "counted day"):** Mon–Fri, not in `hr_holidays`, not in an offday range of kind break / event, **covered by an imported scan range** (the d1–d2 of some `hr_scx_imports` scan row — gaps between imports never count as absent), not in the future, and inside the person's window: `hr_scx_codes.first_day` … `last_day` (first / last day the code appears in any imported time file, blank days included). Whether the registry person is active does not matter (ruling 8): a person is counted while SCX keeps exporting their code; for someone who has left but is still exported, the leave job ticks "ไม่ต้องสแกน" on the link page. Online offdays are counted days (see 2). A past day whose newest covering scan import was made on that same Bangkok date is counted but open (flag `partial`, status wait / came + out_wait, migration hr_scx_open_day): never "ลืมสแกนออก" or "ไม่พบการสแกน" until a later import covers it; the import page tells the leave job to start each file from the last imported day (overlap one day).
Then, first match wins:
1. A full-day SCX leave covers the day → **ลา<kind>** (a scan the same day adds the flag "มีสแกนในวันลา"). Leave wins over exempt and online.
2. Online offday → **สอนออนไลน์** (worked, no scan needed; scans still shown).
3. Person is `scan_exempt` → **ไม่ต้องสแกน** (their leaves still show and count).
4. Half-day / hourly leave that day → **ลาครึ่งวัน / ลา n ชม.** + what the scans show; the side the leave covers is never flagged (morning leave: late minutes ignored; afternoon leave: no scan-out is fine; no scan at all with a half-day leave = **ลาครึ่งวัน, มาครึ่งวันไม่พบสแกน** only if neither side has a scan).
5. Scan in with late_min > 0 → **สาย n นาที**; scan in (late "-") → **มา**. No scan out → **ลืมสแกนออก** (today: **ยังไม่สแกนออก**).
6. Only scan out → **ไม่พบสแกนเข้า**.
7. An approved TK HR online leave (`hr_leaves`) covers the day and no SCX leave does → **ลา (ยื่นใน TK HR)**, counted once.
8. Nothing → today: **ยังไม่สแกน**; earlier: **ไม่พบการสแกน (ไม่มีใบลา)** — the list the department follows up.
Scans on a non-counted day (weekend duty, holiday, break) stay visible in the person's detail, marked "นอกวันทำการ", and count nowhere. Lateness minutes come from SCX as printed (not recomputed from 08:00).

**Totals** (range or fiscal year): counted days, มา, สาย (times + minutes), ลา per kind, ลืมสแกนออก, ไม่พบการสแกน. Leave days in a range = the leave's covered **counted days** inside the range (a date covered by two overlapping leaves counts once); full-day leaves in days, half-day 0.5, hourly leave in hours shown apart (never converted). Long leaves (e.g. ลาคลอด) are also shown with SCX's own amount ("ตามใบลา n วัน") so calendar-day rules can be read off the leave itself — see Open.

## Rights (database)
- Import, link, offdays: `private.hr_job('leave')` (hr_admin has every job).
- Read everyone: `private.hr_leave_reader()` (leave job, evaluate job, office job, approvers, admin — the same readers as งานการลา). Readers see the leave kind, never a detail text (not stored).
- Own: the registry row whose `user_id = auth.uid()` and its `scx_code`; a teacher never reads another person's rows. Reads go through RPCs `hr_scx_me(d1, d2)` and `hr_scx_days(d1, d2, person?)` / `hr_scx_summary(d1, d2)`; tables have read policies only for readers (and own rows) as a second lock.

## Pages (inside งานการลา)
- **มา-ลา-สาย ของฉัน** (every staff member with a linked code): month calendar with a colour per status (same calendar style as the rest of TK HR), tap a day = times / devices / leave; fiscal-year totals card; "ข้อมูลล่าสุดถึง …". No code linked = a notice "ยังไม่ได้เชื่อมรหัส School Connex — ติดต่องานการลา".
- **มา-ลา-สาย ทั้งหมด** (readers): month / range / fiscal year, department filter, search, cards (มาครบ, สายบ่อย ≥ 3, ไม่พบการสแกน, ลืมสแกนออก — counts only, no quota judgement), table per person → person detail (same calendar + list), Excel (summary sheet + daily sheet), A4 print "รายงานการมาปฏิบัติราชการ ประจำเดือน …" with signature lines (ผู้รายงาน / หัวหน้ากลุ่มบริหารงานบุคคล / ผู้อำนวยการ).
- **นำเข้า School Connex** and **จับคู่รหัส / วันไม่ต้องสแกน** (leave job).

## Checks before it is called done
- Rolled-back check `db/checks/check_hr_scx.sql` (teacher reads own only, other teacher nothing, parent nothing, import / link refused without the job, same days replace, a leave in two files counted once, removed leave, exempt, offday, catalog: definer, search_path '', no anon).
- Tests on a made-up SCX file of the same shape (parser: dates, Thai months, "-", "2.33 ชั่วโมง", department rows, a leave across months) + the status rules.
- The real Oct–Dec files parsed in the browser must give: Nov 101 leave rows / 85 people, Dec 74 / 64, Oct 14 / 14, 289 people in the time file; after the user imports them, the database totals are compared with these numbers (aggregate SQL only).
- Layout 375 / 768 / 1280, light + dark.

## Left to the builder (Claude's calls, marked so the owner can check them)
Status colours and wording; "สายบ่อย" = 3 times in the range; chunk sizes; Excel columns; print layout; half-day rules (rule 4); TK HR online leaves counted when SCX has none (rule 7); counted days need an imported range (no gap = absent); the 90 % / 5-leave / typed-confirmation guard; unlinked codes listed as "ยังไม่จับคู่"; inactive people are counted while SCX exports their code (ruling 8; leavers get "ไม่ต้องสแกน"); holidays = `hr_holidays` + our own offday ranges (the student-teacher academic calendar layer is not used for staff: it is the intern job's view).

## Open (ask the user)
- Long leaves (answered by the owner, 1 Jan 2027: "ได้ครับ"): the tables count **working days** (Mon–Fri minus holidays and break); SCX's own amount (e.g. ลาคลอด in calendar days) is shown beside each leave.
- Who is exempt from scanning (about 10 people never scan) — set by the leave job on the matching page before totals are shared.
