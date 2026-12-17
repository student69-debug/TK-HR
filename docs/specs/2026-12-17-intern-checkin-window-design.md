# Check-in hours + back-dated check-in requests for student teachers (17 Dec 2026)

## Request (user)
"น้องนักศึกษา สามารถสแกนหน้าเข้าโรงเรียนได้เวลา 05.00 - 08.00 ออกได้ช่วง 15.20-19.00 น. กรณีลืมสแกนหน้า มีปุ่มย้อนหลังให้แนบหลักฐานเป็นภาพได้ … น้องฝึกสอนไม่ต้องมีเมนู คำขอภาพวงจรปิด … ให้เขาไปหาเอง"
Late arrival (after 08:00): user chose ก = the arrival button closes; the student teacher files a back-dated request with pictures and the mentor decides มา or สาย.

## Why
Arrival / departure times follow the school's rule, and a student teacher who forgot to scan takes care of it with their own evidence instead of asking the mentor or the CCTV team.

## Rules
- `hr_intern_check`: arrival only 05:00–08:00 (until 08:00:59), departure only 15:20–19:00 (until 19:00:59), Bangkok time, checked in the database.
- New request "ขอลงเวลาย้อนหลัง" (`public.hr_intern_fixes`):
  - by the student teacher themself; day = today … 7 days back, inside the training period;
  - kind: arrival / departure / both, with the real time(s) (05:00–21:00; departure after arrival);
  - arrival may be asked only when the day has no arrival yet, departure only when it has no departure (departure alone needs an arrival on that day);
  - reason 1–500 characters, 1–3 pictures (jpg, own uploads `fix-<ms>.jpg`), one waiting request per day, at most 10 waiting;
  - the student teacher can cancel a waiting request.
- Decision: the mentor or the intern job (admin included) — approve as **มา** or **สาย**, or reject with a reason. Approving writes the time(s) into `hr_intern_days` (flag `fix` = "ขอย้อนหลัง"), sets the status, note "ขอลงเวลาย้อนหลัง: <reason>", one `hr_history` line. A day already marked ขาด is changed (the student was there).
- Notifications: new request → mentor (else the intern job); decision → the student teacher (push + bell).
- Trash: deleting a student teacher keeps the requests (`_fixes`), restore puts them back.
- CCTV menu: nothing to do — TK HR has none and student teachers cannot open Student Life.

## Approaches considered
1. Request + mentor decision (chosen): the mentor keeps control of มา / สาย, the student brings the evidence.
2. Self-service back-dating without approval: fastest but anyone could fill any time.
3. Scan allowed late and auto-marked สาย: rejected by the user (choice ก).

## Left to the builder
Wording, layout (inside the ลงเวลา view under today's buttons; staff detail page under การลา), bell wording.
