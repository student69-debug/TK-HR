# รายงานผลการอบรม (งานพัฒนาบุคลากร) — design

User, 1 Jan 2027: "สร้างฟอร์มรายงานผล … ให้คุณครูบันทึกข้อมูลไว้แล้ว export ไปใช้ในงาน PA ได้ด้วย · มี 2 อย่าง อบรมไปใช้เกี่ยวกับนักเรียน กับไม่มีนักเรียน". Claude proposed the design below and the user approved it ("ทำเลย ดีมาก").

## Intent
Teachers report each training once, in the system, and reuse it as PA evidence (ว PA, ก.ค.ศ.) without retyping: one official memo per training, an editable Word copy, and a year summary (PA round = fiscal year 1 Oct – 30 Sep).

## Goals / non-goals
- Goals: one form with two ways of using the knowledge (with students / with work), PA indicator ticks, certificate + up to 5 pictures, A4 memo (print / PDF), Word (.doc, editable, pictures inside), year summary (print, Word, Excel), an overview for the develop job.
- Non-goals: an approval step in the system (the school signs the printed memo), scoring, reminders.
- Anti-goal: hours kept in two places — reports are the same rows as the old ชั่วโมงอบรม register.

## Approaches
1. **Chosen:** store reports in `hr_records` kind `develop` (the ชั่วโมงอบรม register: self kind, own read, develop job reads / writes all, files in hr-files, bin). Report details go in `data` (≤ 16,000 chars, checked by the table). No database change.
2. A new table `hr_dev_reports` linked to `hr_trainings`: cleaner columns but a migration, new RPCs, and hours in two places. Rejected.

## Data (hr_records kind develop)
title = training name, d1 / d2 = dates, num = hours, data = `{ r: 1, tid, type (training|online|plc|visit — same keys as the register), organizer, place, learn [≤ 3], use student|work, subject, classes, n_students, used_on, work (key), work_other, what, result, share, share_note, problem, pa [codes], rdate }`. Files: `<id>/cert-*` = certificate (PDF or picture), `<id>/pic-*.jpg` = pictures (≤ 5). Older register rows without `data.r` show "ยังไม่ได้รายงานผล" and open in the same form.

## Rights (unchanged, database)
Teacher: own rows. Develop job, TK HR admin, approvers, office job: every row (existing hr_rec_read 'own' rule).

## Page
`#/dev?tab=report` (was a link to another site): `rv=mine` (default) own reports of a fiscal year `fy`; `rv=all` for readers of all: per-person table, people without a report, Excel of every report. PA indicators: ด้านที่ 3 always, ด้านที่ 1 for student use, ด้านที่ 2 for work use; 3.1 / 3.3 ticked by default, 3.2 when PLC or sharing.

## Left to the builder (Claude's calls)
PA indicator wording (ว PA for ครู without rank; the school may ask to change), work categories, memo wording and the 4 signature blocks (reporter, head of the learning area, deputy director for personnel, director), Word = MHTML .doc with embedded JPEGs.
