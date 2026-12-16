# Internship: check rights, holidays, leave requests, score, reports — design

Date: 16 Dec 2026 · Site: TK HR (`js/intern.js`, Supabase `rkgieumuwmsfjczradir`) · Status: approved by the user ("เอาตามนั้นเลย ครับ สวยงาม")

## Intent and why
Student teachers (นักศึกษาฝึกประสบการณ์) check in / out with a live selfie; mentors and the intern job decide each day
(มา / มาสาย / ขาด / ลา, built earlier today). The personnel department now wants:
- the day decision to be trustworthy: a mentor must not quietly fix old days for "their" student;
- the school holiday list (already kept by งานการลา) to drive the internship calendar, one list for the whole of TK HR;
- student teachers to ask for leave themselves;
- one score out of 100 per student teacher, and reports to give the university / keep on file.

## Goals
1. **Check rights.** The intern job (and hr_admin, who has every job) decides any past day of the training period;
   a mentor decides **only today** (Bangkok). Applies to มา / มาสาย / ขาด / ลา, taking a decision back, and cancelling the
   arrival / departure. Nobody decides a future day.
2. **Holidays.** Use `public.hr_holidays` (งานการลา). Who edits stays as it is: the leave job and hr_admin (`hr_holiday_set`,
   unchanged). Internship calendars show a holiday as a grey cell with its name; it is not a day the student must come,
   never yellow, not counted in the score.
3. **Leave requests by the student teacher.** ลาป่วย / ลากิจ, one or more days in a row, reason, up to 3 optional
   attachments for either kind (medical certificate, a university letter for a university activity): a photo (shrunk JPEG)
   or a PDF ≤ 5 MB (user, 16 Dec 2026: "ลากิจ … แนบเอกสารของมหาลัยได้"). From 7 days back to 30 days ahead, inside the training period. Mentor or intern job approves /
   refuses (refusal needs a reason; any day — the today-only rule does not apply to leave requests). The student may
   cancel while pending. Approved → every workday of the range becomes status ลา on the calendar.
4. **Score 100 = attendance 50 + deductions 20 + follow-up evaluations 30**, computed in the database.
   - Attendance 50: every workday (Mon–Fri, not a holiday) of the training period up to today that has a decision:
     มา with check-out = 1 · มา without check-out = 0.75 · มาสาย = 0.5 · ลา = 1 · ขาด = 0. Score = 50 × sum ÷ decided days.
     Days still waiting are not counted until decided. No decided day yet = no attendance score.
   - Deductions 20: start 20; mentor or intern job deducts 1–5 points with a typed reason, any day, whenever the behaviour happens; never below 0; the student sees
     every deduction and its reason; entries are not deleted — the intern job can cancel a wrong one (kept, marked cancelled).
   - Mentor evaluations 30 = supervision (การนิเทศ) at the same time (user: "ประเมิน = นิเทศ ไปในตัว", keep the work light):
     2–5 per student teacher per training term, recorded by the mentor (or the intern job). Each = date, 5 areas scored 1–5
     after the usual university practicum forms: ด้านคุณลักษณะความเป็นครู (คุณธรรม จริยธรรม การแต่งกาย ตรงต่อเวลา) ·
     ด้านความรู้และวิชาการ · ด้านการจัดการเรียนรู้ (แผน สื่อ เทคนิค) · ด้านการวัดและประเมินผล · ด้านการบริหารจัดการชั้นเรียน,
     an optional note (ข้อเสนอแนะ) and up to 3 optional photos taken while observing. Score = 30 × average(item sum ÷ 25).
     A 6th is refused. Fewer than 2 = the score shows what exists and the report says "ยังประเมินไม่ครบ 2 ครั้ง".
   - Total = sum of the parts that exist; a missing part shows "—".
5. **Reports** (staff page, new tab รายงาน): one student (A4: details, training period, month tables of the days,
   counts มา / สาย / ขาด / ลา / รอเช็ค, the three scores + total, deductions, evaluations, weekly logs sent / reviewed,
   signature lines ครูพี่เลี้ยง and ผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ) · everyone (one row per student with the scores) ·
   one university (same table, filtered). Each = print / PDF (A4) and Excel.

6. **The student teacher sees their own score as a ring** (like the score ring of Student Life's student page) with the
   three parts under it.

## Non-goals
Late time rule (สาย stays a manual choice) · face recognition · copying pictures to Drive · editing a holiday from the
internship page · leave quotas · pushes to student teachers (they have no push device).

## Anti-goals
A mentor able to change an old day · a score that the page computes and the database trusts · holiday list split in two.

## Constraints
Shared-database agreement (TK-HR/docs/hr-shared-database-agreement.md): `hr_` names, RLS + RESTRICTIVE is_staff-or-own +
select-only grants + `zz_readonly_guard` on new tables, definer RPCs with `search_path ''`, no anon, pushes
`private.push_notify(..., 'hr-…')` with no names. Public repo (no real names). Responsive 375 / 768 / 1280.

## Approaches (for the score, the only real fork)
- **A. Computed in the database on read (chosen).** One function scores from the rows; always matches the data; no stored
  number to drift. Cost: a few ms per student (interns are tens, not thousands).
- B. Stored score updated by triggers — faster reads, but a missed trigger path (bin restore, holiday added later) leaves
  stale numbers. Rejected.
- C. Computed in the page — rejected by the rule "never trust a value the page fills in".

## Database (migration `hr_intern_score`)
- `hr_intern_mark` / `hr_intern_void`: `v_job := private.hr_job('intern')`; not job → day must equal `hr_bkk_today()`;
  job → any day ≤ today (the 60-day limit is dropped for the job; a NEW row still only inside the training period).
- `public.hr_intern_holidays(p_from, p_to)` → setof (day, name), for staff and for a student teacher (own range only);
  the internship page uses it for everyone (staff already read the table directly; one path keeps it simple).
- `public.hr_intern_leaves` (id, intern_id, kind sick|personal, start_date, end_date, reason ≤ 500, photo
  `<intern>/leave-<ms>.jpg`, status pending|approved|rejected|cancelled, decide_by / decide_name / decide_at / decide_note,
  by_* , created_at). RPC `hr_intern_leave_save(p)` (student teacher), `hr_intern_leave_act(id, approve|reject|cancel, note)`.
  Approve writes status leave (note = kind + reason, ok_* = approver) on each workday of the range that has no decision
  or ขาด; days already decided otherwise are left. Push `hr-intern-leave` to the mentor's account (else the intern job).
  `private.hr_intern_upload_ok` allows `leave-<ms>.(jpg|pdf)` (≤ 3 per request). Bucket hr-intern: 5 MB, image/jpeg +
  application/pdf (check-in / profile names stay `.jpg`, so those stay JPEG).
- `public.hr_intern_deductions` (id, intern_id, points 1–5, reason 1–300, by_*, at, cancelled_at / by / name).
  RPC `hr_intern_deduct(intern, points, reason)` (mentor or job), `hr_intern_deduct_cancel(id)` (job).
- `public.hr_intern_evals` (id, intern_id, eval_date ≤ today, scores jsonb {trait, know, teach, assess, manage} each 1–5,
  note ≤ 1000, photos text[] ≤ 3 `<intern>/eval-<ms>.jpg` uploaded by the recorder (new storage insert policy for the
  mentor / intern job), by_*, at, cancelled_at / by / name). RPC `hr_intern_eval_save(p)` (mentor or job; ≤ 5 active),
  `hr_intern_eval_cancel(id)` (the recorder or the job).
- `private.hr_intern_score(intern)` → jsonb {att:{days, present, late, absent, leave, noout, pending, score},
  ded:{points, score}, ev:{count, score}, total}; `public.hr_intern_scores()` → one row per student teacher the caller may
  see (`hr_intern_sees`), the student teacher only their own.
- Read policies of the three tables = `private.hr_intern_sees(intern_id)`; RESTRICTIVE `is_staff() or own`.
- Removal: cancel flags instead of the bin (history kept, nothing to restore) — the same choice as team rows.

## Page (js/intern.js, store.js)
- Day window / ขาด-ลา window: a mentor (no job) gets the choices and cancel buttons only for today; other days read-only
  with the note "ครูพี่เลี้ยงเช็คได้เฉพาะวันนี้".
- Calendars: holidays grey + name (`ic-day hol`), `expected()` skips holidays.
- Detail page (self and staff): score card (total + 3 parts), sections การลา (student: "ขอลา"), การหักคะแนน, การประเมินติดตาม (n / 5).
- Staff list page: card "ใบลารออนุมัติ", tab รายงาน (type รายคน / ทั้งหมด / มหาวิทยาลัย, print, Excel).
- Student bottom bar unchanged; "ขอลา" button on the self page.

## Left to the builder
Exact layout of the report sheet; chip shortcuts for deduction reasons; month grouping in the report.

## Claude's calls (user said "ตามนั้น")
ลาที่อนุมัติ = 1 · deduction reasons typed freely · evaluations recorded by the mentor or the intern job (the recorder is the evaluator, no typed name) · cancel flags instead of the bin · leave requests use their own table, not the staff `hr_leaves`.
