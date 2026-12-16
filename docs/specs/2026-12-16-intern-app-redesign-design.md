# Student-teacher app redesign, announcements, help messages — design

Date: 16 Dec 2026. Site: TK HR (`js/intern.js`, `js/store.js`, `js/main.js`, `index.html`, `css/hr.css`).
Requested by the user with 4 screenshots (our header, the old THK HUMAN red header, the school emblem, our long card page).
The user said "ลุย" (go): Claude made the open decisions below; they are listed so the user can correct them.

## Intent
Student teachers use TK HR on a phone. Today their page is one long scroll of every card. The user wants an app:
one screen per bottom-bar tab, a branded header with the school emblem, the profile and score together on the home
screen, an in-app bell with announcements from the internship staff, and a way to ask for help.

## Goals (user's words → decision)
1. **Header (intern mode only):** red gradient header like the THK HUMAN picture: the school emblem in a white rounded
   square, title **"TK HR"**, subtitle **"งานฝึกประสบการณ์วิชาชีพ"** (Claude's wording), bell button with a red count,
   sign-out button on the right. Staff pages keep their header. Emblem = the user's picture (`img/school-logo.png`,
   256 px PNG, transparent outside the circle; made from the attachment with System.Drawing; not the TK HR logo).
2. **Sign-in page:** an eye button in every password field (show / hide, aria-pressed, 44 px) — TK HR's own sign-in form
   (and the new-password / recovery form if it has one). `js/ui.js` is a copied file: do it in TK HR code.
3. **One screen per bottom-bar tab (phones and every width in intern mode).** Bottom bar for student teachers:
   หน้าแรก · ปฏิทิน · (round) ลงเวลา · รูปของฉัน · **นิเทศ** (replaces "ออก"; sign-out moves to the header).
   - **หน้าแรก** (`#/intern` / `?v=home`): one hero card = round photo, prefix + first + last name, nickname, university /
     major, training period, mentor, phone / e-mail, and the score ring with its three parts beside / under it (red
     theme, glass like the rest). Tap the ring → a dialog with the score parts **and the deduction list** (the
     deduction card is shown nowhere else on the student's page). Last card: **"ขอความช่วยเหลือ / ข้อเสนอแนะ"** button.
     The "เพิ่มรูปโปรไฟล์ / เปลี่ยนรูป" button in the page is removed (the bottom-bar รูปของฉัน still does it).
   - **ลงเวลา** tab (`?v=checkin`): card **"ลงเวลาวันนี้"** (today's arrival / departure, big buttons) and a separate card
     **"ประวัติการลงเวลา"** with filters: ทั้งหมด / มา / กลับ (arrival or departure entries) and a date range
     (from / to, default this month); rows = date, time, picture, place badge, status. The round bottom button opens this screen
     (the camera starts from the two big buttons in the card).
   - **ปฏิทิน** tab (`?v=cal`): the calendar, the "วันที่มาฝึก" number card (มา / สาย / ขาด / ลา) and the การลา card.
     The three weekly-log cards of the picture are NOT kept (see 4).
   - **นิเทศ** tab (`?v=eval`): the การประเมิน / นิเทศ card (read-only for the student, as today).
4. **No weekly logs.** The school has none: every weekly-log card, button, number, column and Excel column is removed
   from the student AND staff pages (list cards "รอตรวจบันทึก", detail section, report "logs sent / reviewed", Excel
   columns). Database tables and functions stay (no data deleted); the page simply stops reading / showing them
   (`hr_intern_logs` no longer loaded).
5. **Help / suggestions:** the button opens a dialog: type ขอความช่วยเหลือ / ข้อเสนอแนะ, message (≤ 1000). Sent to the
   internship staff: push `hr-intern-help` to the mentor's account AND the intern job, de-duplicated (text without names). Staff read
   them on the internship page (new tab **"ข้อความจากนักศึกษา"**, readers only: the intern job sees all, a mentor sees
   their mentees') and reply (≤ 1000) + mark done. The student sees their messages and replies in the bell.
6. **Announcements:** the intern job (and hr_admin) posts announcements from a new tab **"ประกาศ"** on the staff
   internship page: title (≤ 120), content (≤ 3000), optional picture — upload a JPEG (shrunk) **or** paste an https
   image link — and an optional https link. Edit / delete (soft: hidden, no bin). Student teachers see them in the bell
   popup (newest first, unread bold; read state per device in localStorage), tap = full announcement dialog with the
   picture. Count on the bell = unread announcements + unread help replies.

## Non-goals
Push to student teachers (they have no push device; the bell is in-page) · announcements to staff · targeting by
university / mentor · a bin for announcements · deleting weekly-log data · changes to Student Life objects.

## Database (one migration `hr_intern_news_help`)
- `public.hr_intern_news` (id, title, body, image text null — either `news/<digits>.jpg` in bucket hr-intern or an
  https URL, link text null https, by_user, by_name, at, updated_at, hidden_at). Read: staff (RESTRICTIVE is_staff or a
  linked student teacher: `private.hr_my_intern() is not null`) + permissive the same; rows with hidden_at not shown to
  student teachers. select-only grant, zz_readonly_guard.
- `hr_intern_news_save(p jsonb) returns uuid` (intern job; id = edit; URL checks with `private.hr_url_ok`; image path
  must be an object in hr-intern uploaded by the caller), `hr_intern_news_hide(id)` (intern job). hr_history lines.
- Storage: insert policy "hr intern news photo" (bucket hr-intern, name `news/<10–14 digits>.jpg`, intern job,
  ≤ 20 a day); read: extend with a separate SELECT policy for `news/…` = staff or a linked student teacher.
- `public.hr_intern_help` (id, intern_id, kind help|suggest, message, status new|done, reply, reply_by_name, reply_at,
  at). Read: own (student teacher) + `hr_intern_sees(intern_id)` for staff; RESTRICTIVE is_staff or own; select only;
  guard.
- `hr_intern_help_send(kind, message) returns uuid` (student teacher, ≤ 5 a day; push to mentor + intern job, tag
  `hr-intern-help`, url `#/intern?tab=help`), `hr_intern_help_reply(id, reply, done boolean)` (intern job or the mentor
  of that intern). hr_history lines without the message text.
- Every function: security definer, search_path '', no anon; checks in `db/checks/check_hr_intern_news_help.sql`.

## Claude's decisions (correct any)
Header title "TK HR" + subtitle "งานฝึกประสบการณ์วิชาชีพ" · last tab named **นิเทศ** (icon clipboard-check) · weekly logs
removed from staff pages too · the calendar tab keeps only วันที่มาฝึก + การลา from the 4th picture · help goes to the
mentor and the intern job (both pushed; the job sees all) · announcement read state per device · announcements are
hidden, not binned · help replies show in the student's bell.

Help messages are removed with the student (FK on delete cascade) and are not kept in the bin when a student teacher is
deleted (conversation, not a record) · staff detail pages keep the deduction card inline (staff manage it); only the
student's own page hides it behind the ring.
