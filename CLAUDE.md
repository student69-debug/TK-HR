# TK HR — เว็บกลุ่มบริหารงานบุคคล

Separate site of the personnel department (กลุ่มบริหารงานบุคคล) of โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม. Plain HTML / CSS / JS, no build.
Live: https://student69-debug.github.io/TK-HR/ (GitHub Pages, branch main, folder root, `.nojekyll`). Design: docs/specs/2026-12-14-tk-hr-design.md.

**Same Supabase project as Student Life** (`rkgieumuwmsfjczradir`), same accounts (profiles), same sign-in storage (`sa-remember`, same github.io origin → one sign-in for both). Student Life's own rules (`../student-affairs-web`, its CLAUDE.md in `C:\Big Projects\CLAUDE.md`) apply here too: security, responsive, performance, dialogs, bin, help_faq.

## Rules for this site
- **TK HR has its own admins** (`hr_roles`: hr_admin, hr_officer, hr_approver). A Student Life admin is NOT a TK HR admin. Never put TK HR rights in `profiles.app_access`.
- **Own history** `hr_history` (never write `registry_history`; only `check_delete_password` logs a wrong password there, action 'ลบไม่สำเร็จ').
- **Own bin** `private.hr_trash` (30 days, cron purge-hr-trash 19:40 UTC = 02:40 Bangkok).
- Every new public table: RLS, select-only grant to authenticated, RESTRICTIVE `is_staff` policy, `zz_readonly_guard` trigger. Every RPC: security definer, `search_path = ''`, no anon, rights checked inside (`private.hr_has / hr_officer / hr_reads`).
- Copied files from Student Life: `css/styles.css`, `js/ui.js` (header names the commit), `js/config.js`, `js/version.js`, `google.html`. Keep in step by hand; TK HR extras go in `css/hr.css`.
- After every change: `node --check js/*.js`, `node tests/run.mjs` (no pipe), `node tests/layout.mjs` (375 / 768 / 1280 × admin / teacher / parent / signed-out, made-up data; `shots=1` saves screenshots to tests/shots/), bump every `?v=` in index.html (all the same), commit, push, check the live URL, help_faq answers for things users notice (test with `private.help_find`).
- Migrations: `db/migrations/<version>_<name>.sql` = exactly what was applied (a later fix is a new file). Behaviour checks: `db/checks/*.sql` = one do-block ending `raise exception 'ROLLED BACK …'` (runs in the SQL Editor too).
- Public repo: no e-mails, names of real staff, spreadsheets or secrets in git. The first hr_admin was set by a one-off SQL statement, not a migration.

## What exists (round 1, 14 Dec 2026)
- **Tables:** `hr_roles` (user_id, role), `hr_history`, `hr_people` (one row per person; user_id nullable = staff without an account; prefix / names / nick, staff_type teacher_gov|gov_employee|contract_teacher|perm_employee|temp_employee|other, position, academic_rank, dept, duty, start_date, birth_date, education jsonb [{level, degree, major, school, year}] ≤10, phone 10 digits, email, address, emergency_name / phone, note, active). No national ID, no salary (user may ask later).
- **Read:** hr_people = own row, or hr_reads() (admin / officer / approver). hr_roles = own or hr_admin. hr_history = officers. Colleagues: `hr_directory()` = work details only (name, nick, type, position, rank, dept, user_id for the photo).
- **RPCs:** `hr_person_save(p)` (officers: all fields + link account; a staff member: own row only, contact fields + education, names only when creating; `seen` = updated_at check), `hr_seed_from_accounts()` (officers: a row for every approved staff account without one; prefix split from the account name, "ครู" dropped), `hr_import(rows)` (officers, ≤500, match by account e-mail then first+last name, blank keeps), `hr_person_delete(id, password)` → bin, `hr_trash_list()`, `hr_restore(id)`, `hr_set_roles(user, roles)` (hr_admin; cannot drop own admin), `hr_accounts()` (officers: approved accounts + TK HR roles).
- **Site:** js/store.js (sign-in, data), js/hrlib.js (pure: fiscal year, retirement FY = fiscal year in which the person turns 60, the day before the birthday counts; Excel date / phone / type parsing), js/main.js (routes `#/`, `#/me`, `#/people` (?tab=history|trash, filters q / type / dept / active / retire / acc), `#/admin`; sign-in, recovery, not-staff screen).
- **First hr_admin:** the user's own Student Life admin account (user's choice 14 Dec 2026). The registry is still EMPTY: an officer presses "สร้างจากบัญชีผู้ใช้" (245 accounts on 14 Dec; 99 names have no title in the account name — fill prefix by import / edit).
- **Checked:** db/checks/check_tk_hr_r1.sql 18 PASS (rolled back); advisors = accepted kinds only (authenticated definer RPCs, private.hr_trash RLS without policy); tests 11 pass; layout 0 problems at 375 / 768 / 1280.
- **Not done / not tried:** a real sign-in on the live site, Google sign-in (needs `https://student69-debug.github.io/TK-HR/**` in Supabase → Authentication → Redirect URLs; password-reset links too), real Excel import, staff photo upload (uses Student Life's own photo; TK HR only shows it), PWA / push / bell (round 2 with leave).

## Next rounds (design doc §4–7)
2 ระบบการลา (+ approved leave → `ss_leaves` for THK-Academic substitution; executive approvers need a readonly_guard allowlist entry; push_notify url routing for `#/…` of this site) · 3 ไปราชการ / คำสั่ง · 4 อบรม · 5 ฝึกประสบการณ์วิชาชีพ (student teachers with own accounts: design sign-up so it does not enter Student Life's pending queue and never sees student data).
