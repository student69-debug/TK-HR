# For the Student Life team: TK HR now writes the name of student-teacher accounts (19 Dec 2026)

The TK HR owner asked: "เวลาแก้ไขชื่อต่าง ๆ ใน TK HR เปลี่ยนที่ student life ด้วยสิ" (screenshot of ทะเบียนครู with two
นักศึกษาฝึกประสบการณ์ accounts).

What changed (migration `hr_intern_name_sync`, TK HR repo `db/migrations/20261219140000_hr_intern_name_sync.sql`):

- Trigger `hr_intern_name_sync` on `public.hr_interns` (TK HR's own table) → `private.hr_intern_name_sync()`.
- On insert, on a change of prefix / first / last name, and when an account gets linked, it sets `public.profiles.name`
  to "prefix + first name + ' ' + last name" (≤ 120 characters).
- **Only** for the profile in `hr_interns.user_id` and **only** while that profile's role is `intern` or `pending`.
  Staff, parent and security accounts are never touched.
- Your `log_staff_profile` writes no registry_history line for these roles (checked). `profile_push` and
  `acad_member_auto` ignore a name change of these roles.
- The one account already linked had the same name, so nothing changed at install.

Check: `db/checks/check_hr_intern_name_sync.sql`, 4 PASS 0 FAIL (rolled back):
- link and edit change the name;
- no registry_history line;
- a staff account is never renamed;
- the function cannot be called by users.

No change is needed on your side. If you later rename intern accounts from Student Life, TK HR's name will win at the next edit.
