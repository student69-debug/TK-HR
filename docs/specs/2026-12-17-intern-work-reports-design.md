# Student teachers: reminders, watch list, department help, duty, feedback, official summary (17 Dec 2026)

## Request (user)
Picked from Claude's list: morning / evening reminder, weekly mentor summary, official end-of-training summary (PDF, TH SarabunPSK, "ปรับเป็นทางการ"), "who needs attention" overview, short end-of-training feedback (only the intern job sees it). Not wanted: portfolio.
Added by the user: helping the school's 5 departments (student teacher picks a teacher by typing, says how many periods, the teacher signs to approve, date / time automatic, goes into the report) and duty (student teacher attaches a picture, report). The intern job sets the duty roster (day, time) and which department each student teacher helps in a week.
Answers: reminders in the page only (TK HR has no phone notifications for student teachers; the shared push registration belongs to the Student Life team); departments = วิชาการ · งบประมาณ · บุคคล · บริหารทั่วไป · กิจการนักเรียน; the teacher signs on screen; duty = picture is enough (no approval).

## Why
Fewer back-dated requests, no chasing mentors by hand, one official sheet per student teacher to send to the university, and a record of the non-teaching work the school asks of student teachers.

## Parts (build order)
1. **In-page reminder** (page only): on the student teacher's pages a red bar 07:30–08:00 when today's arrival is missing ("อีก n นาทีปิดลงเวลามา"), 18:30–19:00 when the departure is missing — only on a workday (Mon–Fri, not a holiday, inside the period, no approved leave).
2. **"Who needs attention"** (page only, readers + mentors): card "นักศึกษาที่น่าห่วง" + list filter `watch=1` with reasons: late ≥ 3, absent ≥ 2, workdays without any record ≥ 3, total score < 60 after ≥ 10 counted days, fewer than 2 evaluations after half the period, a missed duty. Thresholds = Claude's call (constants in one place).
3. **Weekly summary to mentors** (database): pg_cron Friday 15:00 Bangkok → push to each mentor with work left (days waiting for a check, leave / back-dated requests waiting, student teachers with < 2 evaluations), to the intern job (totals), and to teachers with signature requests waiting. Counts only, no names. Skipped when nothing is waiting.
4. **Department week + help records** (database + page):
   - `hr_intern_dept_weeks` (student teacher × Monday → department), set by the intern job per week.
   - `hr_intern_helps`: student teacher files department, teacher (search by name: `hr_intern_teachers(q)` returns id + name of approved staff only), task, periods 1–20; date / time = server time at save; the teacher is notified, opens TK HR, approves with an on-screen signature (`<intern>/helpsign-<ms>.jpg`, uploaded by that teacher only) or rejects with a reason; the student teacher can cancel while waiting.
5. **Duty**: `hr_intern_duties` (student teacher, day, start, end, place) created by the intern job (several student teachers at once); the student teacher attaches a picture (`<intern>/duty-<ms>.jpg`) from the duty day up to 3 days later = done; a past duty without a picture = missed. No approval (user's choice).
6. **End-of-training feedback**: `hr_intern_feedback` (one per student teacher, 5 items 1–5 + comment), open from 14 days before the end; read only by the intern job (and the writer).
7. **Official summary**: report tab gets format "ใบสรุปผลการฝึก (ทางการ)" for one / all / one university: school emblem, title, certifying paragraph, attendance table, department help periods, duty, scores, supervision averages, signatures of the mentor, the intern-job head and the director (names / positions from `hr_intern_conf`, set by the intern job), date in Thai. Font: TH SarabunPSK when installed, else Sarabun (same design family, free web font), 16 pt. The day-by-day report also gets the help and duty sections; Excel gets their sheets.

## Rules shared by every new table
RLS on, select only to authenticated, RESTRICTIVE staff-or-own, `zz_readonly_guard`; RPCs security definer, `search_path = ''`, no anon, rights inside; delete / restore of a student teacher keeps the new rows. No bin for help / duty rows (cancelled, never deleted; duty rows without a picture may be removed by the intern job).

## Approaches considered
- Everything inside js/intern.js (one big file) vs a second file for the department / duty work (chosen: js/internwork.js, intern.js keeps the rest).
- Push reminders to student teachers: needs the Student Life team's shared function — not now (user chose page only).
- Duty approval by a teacher: dropped (picture = done).

## Left to the builder
Wording, layout, exact report table layout, grade words for the total score (≥ 80 ดีมาก, ≥ 70 ดี, ≥ 60 พอใช้, else ควรปรับปรุง — Claude's call, shown on the summary).
