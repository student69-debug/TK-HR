# Student-teacher app redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the student-teacher pages of TK HR into an app (one screen per bottom tab, red branded header with the school emblem, bell with announcements and help replies), add a help / suggestion channel and an announcement board for the internship staff, a show-password eye on sign-in, and remove weekly logs from every page.

**Architecture:** One new migration (`hr_intern_news_help`: two `hr_` tables, four definer RPCs, two storage policies) + page work in the existing plain-JS files. The student teacher's page `#/intern` gets a view parameter `v` (home | checkin | cal | eval); staff pages gain two tabs (help inbox, announcements). Data loads once in `Store.loadInterns` (two more selects, both tolerant of a missing table).

**Tech Stack:** Plain HTML / CSS / JS (no build), Supabase (Postgres RLS, storage, `private.push_notify`), lucide icons, node test runner `tests/run.mjs`, headless-Chrome layout check `tests/layout.mjs`.

**Spec:** `docs/specs/2026-12-16-intern-app-redesign-design.md` (read it first).

## Global Constraints

- Repo `C:\Big Projects\TK-HR`. Read `CLAUDE.md` (TK-HR) and `docs/hr-shared-database-agreement.md` before touching the database.
- Never edit shared Student Life objects (profiles, notices, push_subs, push_notify, readonly_guard, is_staff …); private helpers may be CALLED. New names start with `hr_` / `hr-`. Never write `registry_history`. No help_faq rows.
- Every new public table: RLS on, `grant select … to authenticated` only (no insert/update/delete grants), a RESTRICTIVE select policy, a permissive select policy, trigger `zz_readonly_guard before insert or update or delete … for each statement execute function private.readonly_guard()`.
- Every RPC: `security definer`, `set search_path = ''`, `revoke all … from public, anon`, `grant execute … to authenticated`, rights checked inside.
- Push only with `private.push_notify(users uuid[], title, body, url '#/…', tag 'hr-…')`, text without any person's name, wrapped in `begin … exception when others then null; end;`.
- Every value from the database or the user goes through `esc()` before it is put in HTML. Hiding a button is never the protection.
- `css/styles.css` and `js/ui.js` are copied from Student Life: never edit them; TK HR extras go in `css/hr.css`.
- js / tests files are CRLF: keep the file's line endings (check with `file` or a node script; the Edit tool may write LF — fix afterwards if so).
- Copy rule (Thai UI text, exact): header title `TK HR`, subtitle `งานฝึกประสบการณ์วิชาชีพ`; bottom tabs `หน้าแรก` · `ปฏิทิน` · `ลงเวลา` · `รูปของฉัน` · `นิเทศ`; help button `ขอความช่วยเหลือ / ข้อเสนอแนะ`; kinds `ขอความช่วยเหลือ` (help) / `ข้อเสนอแนะ` (suggest); staff tabs `ข้อความจากนักศึกษา` and `ประกาศ`.
- Limits (exact): announcement title 1–120 chars, body ≤ 3000, image = `news/<10–14 digits>.jpg` in bucket `hr-intern` or an https URL passing `private.hr_url_ok`, link optional https (`hr_url_ok`); help message 1–1000, reply ≤ 1000, ≤ 5 help messages per student teacher per Bangkok day; ≤ 20 announcement pictures uploaded per day (all uploads under `news/`).
- After each task: `node --check js/*.js`, `node tests/run.mjs` (NO pipe), and for page tasks `node tests/layout.mjs` (375 / 768 / 1280; 0 problems). Commit on the task branch with the last commit's author: `git -c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)" commit …`, message ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push, do NOT bump `?v=` (the controller does it at the end), do NOT apply migrations to the live database (the controller does).
- Public repo: no real names, e-mails, data or secrets in any file.

## Review Focus

1. **A brand-new student teacher with nothing yet** (no score parts, no days, no leaves, no evaluations, no announcements, no messages): every view (home, ลงเวลา, ปฏิทิน, นิเทศ), the score dialog and the bell must show calm empty states — never `undefined`, `NaN`, `null` or a thrown error. Tests in Task 3 and Task 4.
2. **The site runs before the migration is applied** (tables / RPCs missing): `Store.loadInterns` must still succeed (news / help = `[]`), the bell shows 0, staff tabs show an empty state. Test in Task 4 (store read with the two selects returning an error).
3. **Announcement content is hostile or broken**: title / body with `<script>` or quotes, an image link that 404s, a `javascript:` / `http:` link → database refuses non-https; page escapes everything and keeps the title when the picture fails. Tests in Task 1 (check) and Task 4 (escape test).
4. **Check-in history filter with odd input**: `from` after `to`, a malformed date, a month with no rows, `k` not in/out → swap or ignore silently, default = 1st of this month … today, empty state when nothing matches. Test in Task 3.
5. **localStorage unavailable or full** (private mode): bell count and seen-marking must not throw; count falls back to "everything unseen". Test in Task 4.

---

### Task 1: Database — announcements and help messages

**Files:**
- Create: `db/migrations/20261216230000_hr_intern_news_help.sql`
- Create: `db/checks/check_hr_intern_news_help.sql`

**Interfaces:**
- Produces (used by Task 4):
  - table `public.hr_intern_news` columns `id uuid pk default gen_random_uuid(), title text not null, body text not null default '', image text, link text, by_user uuid, by_name text, at timestamptz not null default now(), updated_at timestamptz not null default now(), hidden_at timestamptz`
  - table `public.hr_intern_help` columns `id uuid pk default gen_random_uuid(), intern_id uuid not null references public.hr_interns(id) on delete cascade, kind text not null check (kind in ('help','suggest')), message text not null, status text not null default 'new' check (status in ('new','done')), reply text, reply_by_user uuid, reply_by_name text, reply_at timestamptz, by_user uuid, at timestamptz not null default now()`
  - `public.hr_intern_news_save(p jsonb) returns uuid` — keys `id` (edit), `title`, `body`, `image`, `link`, `seen` (= updated_at text of the row being edited; mismatch → `raise exception … using errcode = '40001'`)
  - `public.hr_intern_news_hide(p_id uuid) returns void`
  - `public.hr_intern_help_send(p_kind text, p_message text) returns uuid`
  - `public.hr_intern_help_reply(p_id uuid, p_reply text, p_done boolean) returns void`
  - storage: insert policy `"hr intern news photo"` (bucket `hr-intern`, `private.hr_news_upload_ok(name)`), select policy `"hr intern news read"`.

- [ ] **Step 1: Write the check file first** — one `do $$ … $$` block, collects `PASS`/`FAIL` lines in a text variable, ends with `raise exception 'ROLLED BACK · % PASS · % FAIL%', …` (copy the shape of `db/checks/check_hr_intern_upload_cap.sql`). It impersonates users with `set local role authenticated` + `perform set_config('request.jwt.claims', json_build_object('sub', <uuid>, 'role','authenticated')::text, true)` the same way the existing intern checks do. Pick test actors from real rows (an hr_admin or intern-job user, a linked active student teacher, a plain teacher who is not mentor, a parent account) without printing any names. Checks (≥ 18):
  1. intern job saves an announcement (returns uuid, hr_history line, by_name filled from `private.hr_me_name()`)
  2. title '' / 121 chars refused; body 3001 refused
  3. image `javascript:alert(1)` and `http://x.jpg` refused; https URL accepted; link `http://…` refused
  4. image `news/1234567890.jpg` not present in storage.objects refused; present but owner ≠ caller refused (insert a storage.objects row inside the check)
  5. edit with stale `seen` → errcode 40001
  6. plain teacher calling save → refused (42501); student teacher calling save → refused
  7. student teacher reads the visible announcement (select count = 1) and does NOT read a hidden one
  8. staff (plain teacher) reads announcements; parent reads 0
  9. hide by intern job sets hidden_at; hide by teacher refused
  10. student teacher sends help (kind help, returns uuid); kind 'x' refused; message '' / 1001 chars refused
  11. 6th message the same Bangkok day refused
  12. plain teacher / parent calling help_send refused
  13. student teacher reads own help row; another student teacher's row not visible (if a second linked intern exists, else create one inside the check)
  14. mentor of that intern reads it; plain teacher (not mentor, no job) reads 0
  15. reply by intern job: reply text stored, reply_by_name, reply_at, status done when p_done
  16. reply by a teacher who is neither job nor mentor refused; reply 1001 chars refused; empty reply with p_done false refused
  17. catalog: all 4 public functions `prosecdef` true, `'search_path=""' = any(proconfig)`, anon has no EXECUTE (`has_function_privilege('anon', …, 'execute')` false)
  18. catalog: both tables RLS on, authenticated has no INSERT/UPDATE/DELETE privilege, `zz_readonly_guard` trigger exists on both
  19. storage: upload policy allows `news/1234567890.jpg` for the job (`private.hr_news_upload_ok` true) and refuses for a teacher / student teacher; `news/x.jpg` refused
- [ ] **Step 2: Write the migration** with exactly these parts (style = `db/migrations/20261216210000_hr_intern_score.sql`):
  - both tables as in Interfaces + `check (char_length(title) between 1 and 120)`, `check (char_length(body) <= 3000)`, `check (char_length(message) between 1 and 1000)`, `check (reply is null or char_length(reply) <= 1000)`; indexes `hr_intern_news (at desc)`, `hr_intern_help (intern_id, at desc)`; RLS on; `grant select … to authenticated`; guard triggers.
  - news policies: RESTRICTIVE `"staff or intern: hr intern news"` using `(select private.is_staff()) or (select private.hr_my_intern()) is not null`; permissive `"read: hr intern news"` using `(select private.is_staff()) or hidden_at is null`.
  - help policies: RESTRICTIVE `"staff or intern: hr intern help"` using `(select private.is_staff()) or intern_id = (select private.hr_my_intern())`; permissive `"hr intern sees: hr intern help"` using `private.hr_intern_sees(intern_id)`.
  - `private.hr_news_upload_ok(p_name text) returns boolean` (plpgsql stable definer, search_path ''): name matches `^news/[0-9]{10,14}\.jpg$`, `private.hr_job('intern')`, and fewer than 20 objects in bucket `hr-intern` named `news/%` with `owner_id = (select auth.uid())::text` created in the last day. Revoke from public, anon; grant to authenticated.
  - storage policies: insert `"hr intern news photo"` with check `bucket_id = 'hr-intern' and private.hr_news_upload_ok(name)`; select `"hr intern news read"` using `bucket_id = 'hr-intern' and name like 'news/%' and ((select private.is_staff()) or (select private.hr_my_intern()) is not null)`.
  - `hr_intern_news_save(p jsonb)`: require `private.hr_job('intern')` else `raise exception … using errcode = '42501'`; trim title/body/image/link (empty → null for image/link); validate limits; image: if it starts with `news/` it must match the path regex AND (when it differs from the row's current image) exist in `storage.objects` (bucket hr-intern) with `owner_id = auth.uid()::text`; otherwise `private.hr_url_ok(image)` and starts with `https://`; link `private.hr_url_ok(link)`. Edit (`p->>'id'`): row exists and `hidden_at is null`, `seen` must equal `updated_at::text` (compare as timestamptz: `(p->>'seen')::timestamptz is distinct from updated_at` → 40001); update fields + `updated_at = now()`. New: insert with `by_user = auth.uid()`, `by_name = private.hr_me_name()`. hr_history line `('ฝึกประสบการณ์วิชาชีพ', private.hr_me_name(), 'ประกาศงานฝึกประสบการณ์' | 'แก้ไขประกาศงานฝึกประสบการณ์', left(title,120), id::text)`. No push (student teachers have no device).
  - `hr_intern_news_hide(p_id)`: intern job; row must exist and not hidden; set `hidden_at = now()`; hr_history `'ลบประกาศงานฝึกประสบการณ์'`.
  - `hr_intern_help_send(p_kind, p_message)`: `v_id := private.hr_my_intern()` not null and the intern `active` else 42501; kind in help/suggest; message trimmed 1–1000; count of own rows with `(at at time zone 'Asia/Bangkok')::date = private.hr_bkk_today()` ≥ 5 → `raise exception 'ส่งข้อความได้วันละไม่เกิน 5 เรื่อง'`; insert (`by_user = auth.uid()`); recipients = `array(select distinct u from unnest(coalesce(array[(select h.user_id from public.hr_people h where h.id = <mentor_id>)], '{}') || coalesce(private.hr_job_users('intern'), '{}')) u where u is not null)`; push `'ฝึกประสบการณ์: ข้อความจากนักศึกษา'`, body `'นักศึกษาฝึกประสบการณ์ส่งข้อความ ขอความช่วยเหลือ / ข้อเสนอแนะ'`, url `'#/intern?tab=help'`, tag `'hr-intern-help'`. No hr_history line.
  - `hr_intern_help_reply(p_id, p_reply, p_done)`: row exists; caller `private.hr_job('intern') or intern_id in (select private.hr_my_mentees())` else 42501; reply trimmed, `nullif`; reply null and not p_done → `raise exception 'พิมพ์คำตอบ'`; > 1000 refused; update `reply = coalesce(v_reply, reply)`, when v_reply not null set `reply_by_user/auth.uid(), reply_by_name/private.hr_me_name(), reply_at/now()`; `status = case when p_done then 'done' else status end`; hr_history `'ตอบข้อความนักศึกษา'` with the intern's name only (no message text).
- [ ] **Step 3: Verify without applying** — run ONE `execute_sql` whose text is the whole migration followed by the whole check do-block (no begin / commit). The check ends with `raise exception 'ROLLED BACK …'`, which aborts the statement batch and rolls the migration back too. Expected: the error text `ROLLED BACK · n PASS · 0 FAIL`. Afterwards confirm nothing stayed (`select to_regclass('public.hr_intern_news')` is null). Fix until 0 FAIL. Never print names or e-mails from the database.
- [ ] **Step 4: Commit** both files (`git add -- <two paths>`), message `Intern announcements + help messages: migration and rolled-back check (not applied)`.

### Task 2: Shell — school emblem header, bottom bar, show-password eye

**Files:**
- Create: `img/school-logo.png`
- Modify: `index.html`, `js/main.js`, `css/hr.css`, `tests/run.mjs`

**Interfaces:**
- Consumes: none.
- Produces (used by Task 3 / 4):
  - header markup: `<div class="hr-ibrand">` (emblem + title + subtitle) and `<button class="icon-btn hr-ibell" data-action="intern-bell" aria-label="การแจ้งเตือน"><i data-lucide="bell"></i><span class="bell-n" hidden></span></button>` inside `.topbar`, both shown only in `body.intern-mode`.
  - bottom bar for student teachers: items carry `data-tv="home|cal|checkin|eval"`; hrefs `#/intern`, `#/intern?v=cal`, `#/intern?v=checkin` (the round `.tb-main` item — now an `<a>`, no longer `data-action="intern-checkin"`), `data-action="intern-photo"` (unchanged), `#/intern?v=eval` (new, icon `clipboard-check`, label `นิเทศ`). In intern mode the logout item of the bar is hidden; logout is the header `.hr-logout`.
  - `drawNav` in intern mode: sidebar links หน้าแรก `#/intern` · ลงเวลา `#/intern?v=checkin` · ปฏิทิน `#/intern?v=cal` · นิเทศ `#/intern?v=eval`, active by `q.v`; bar items get `.on` + `aria-current="page"` by `data-tv === (q.v || 'home')`.
  - `pwEye(root)` in main.js: every `input[type=password]` in the sign-in and recovery forms is wrapped so a button `.pw-eye` (type button, `aria-label` `แสดงรหัสผ่าน` / `ซ่อนรหัสผ่าน`, `aria-pressed`, icon `eye` / `eye-off`, ≥ 44 × 44 px hit area) toggles `type` password ↔ text.

- [ ] **Step 1: Make `img/school-logo.png`** from `C:\Users\KET_LAPTOP\AppData\Local\Temp\claude\68c6ccbf490ff1fc\a46e39c2-adb7-4564-8154-ce41b16d0c66\images\24.png` (1000 × 1000) with PowerShell System.Drawing (no Python on this PC): if the corner pixels are not transparent, clear every pixel outside the inscribed circle (centre 500,500, radius 498) to transparent; resize to 256 × 256 (HighQualityBicubic); save PNG. Look at the result (Read tool) — white emblem circle, transparent corners.
- [ ] **Step 2: Write the failing test** in `tests/run.mjs` `'intern app shell (16 Dec 2026): header emblem, bottom bar views, password eye'` — reads index.html / main.js / hr.css as text and asserts: `.hr-ibrand` with `img/school-logo.png?v=` and text `TK HR` + `งานฝึกประสบการณ์วิชาชีพ`; `data-action="intern-bell"`; tabbar hrefs `#/intern?v=checkin`, `#/intern?v=cal`, `#/intern?v=eval` and label `นิเทศ`; no `data-action="intern-checkin"` left in index.html; hr.css hides `.hr-ibrand` / `.hr-ibell` outside `.intern-mode` and hides the bar's logout item inside it; main.js has `pwEye` and calls it for the sign-in form and the recovery form; the eye button has `aria-pressed`.
- [ ] **Step 3: Run `node tests/run.mjs`** — the new test fails.
- [ ] **Step 4: Implement** — index.html markup (keep every existing `?v=` value as it is; give the new img the same `?v=` value as the others); main.js `drawNav` intern branch + active marking + `pwEye`; hr.css: in `body.intern-mode` the `.topbar` is a red gradient bar (`linear-gradient(135deg, #7a0000, #A60000 55%, #d32f2f)`, white text, 18–20 px radius at the bottom corners on phones is optional), emblem in a white rounded square (44 px, radius 12 px, small shadow), title `TK HR` bold 17 px + subtitle 12 px, `#page-title` visually hidden (screen readers keep it), `.menu-btn` hidden ≤ 820 px, bell and logout white round glass buttons 42 px with the red count pill on the bell; staff header unchanged. The `intern-checkin` ACTION in intern.js may stay (nothing calls it from the bar any more; Task 3 decides).
- [ ] **Step 5: Run** `node --check js/main.js`, `node tests/run.mjs` (all pass), `node tests/layout.mjs` (0 problems), then `node tests/layout.mjs shots=1 shotsonly=1 only=intern` and look at the 375 and 1280 screenshots of the intern header and the sign-in page.
- [ ] **Step 6: Commit** `Intern app shell: school emblem header with bell, bottom bar views (นิเทศ replaces ออก), show-password eye`.

### Task 3: Student-teacher views, score dialog, no weekly logs

**Files:**
- Modify: `js/intern.js`, `js/store.js`, `css/hr.css`, `tests/run.mjs`, `tests/layout.mjs`, `tests/fake-supabase.js`

**Interfaces:**
- Consumes: Task 2 routes (`q.v`).
- Produces (used by Task 4):
  - `page(q)` intern branch returns `{ title, html, after }` with `title` = `หน้าแรก` | `ลงเวลา` | `ปฏิทิน` | `ผลนิเทศ` by `v` (unknown `v` = home).
  - home view contains an element `<div class="card" id="in-help">` (the help card) that Task 4 fills with its button and own-messages list via a function `helpCard(x)` — Task 3 renders a placeholder `helpCard` returning the card with the button `<button class="btn primary" data-action="intern-help">… ขอความช่วยเหลือ / ข้อเสนอแนะ</button>` (exact label `ขอความช่วยเหลือ / ข้อเสนอแนะ`) and no list; Task 4 extends it.
  - `checkinHistory(x, q)` pure-ish: returns HTML of the history card; filter keys `k` (`''` | `in` | `out`), `from`, `to` (yyyy-mm-dd).
  - `histRange(q, today)` → `{ from, to, k }`: defaults `from` = first day of today's month, `to` = today; malformed dates ignored; from > to swapped; `k` not in/out → `''`.
  - ACTION `'intern-score'` → dialog titled `คะแนนของฉัน` with `scoreRing` + `dedSection(x)` (read-only for the student).
  - `window.Intern._test` adds `histRange`, `checkinHistory`, `selfView` (the function that builds one view: `selfView(x, v, q)`).

- [ ] **Step 1: Write failing tests** in `tests/run.mjs`:
  - `'intern self views (16 Dec 2026): one screen per tab, score dialog, no weekly logs'`: with a made-up intern + days + leaves + evals, `selfView(x,'home',{})` contains the name, nickname, `data-action="intern-score"`, `id="in-help"`, `ขอความช่วยเหลือ / ข้อเสนอแนะ`, and does NOT contain `intern-photo`, `in-ded`, `in-leave`, `in-cal`, `บันทึกรายสัปดาห์`; `'checkin'` contains `ลงเวลาวันนี้` and `ประวัติการลงเวลา` and nothing of the calendar; `'cal'` contains `id="in-cal"`, `วันที่มาฝึก`, `id="in-leave"`, and NOT `บันทึกที่ส่ง` / `รอครูพี่เลี้ยงตรวจ` / `ตรวจแล้ว`; `'eval'` contains `id="in-eval"`; a brand-new intern (no rows at all) renders every view without `undefined` / `NaN` / `null` text.
  - `'intern check-in history filter'`: `histRange({}, '2026-12-16')` = `{from:'2026-12-01', to:'2026-12-16', k:''}`; `{from:'2026-12-20', to:'2026-12-02'}` swapped; `{from:'x'}` ignored; `{k:'in'}` keeps only arrival rows; a day with both in and out gives two rows when `k = ''`; an empty range shows the empty state.
  - Update existing tests that mention weekly logs (`intern: Monday of the week…`, the store read-count test: `hr_intern_logs` must now be read 0 times, list table without the `บันทึก` column, Excel without `บันทึกที่ส่ง` / `บันทึกรอตรวจ`).
- [ ] **Step 2: Run `node tests/run.mjs`** — the new / changed tests fail.
- [ ] **Step 3: Implement in `js/intern.js`**:
  - `selfView(x, v, q)`: **home** = hero card `.ih-hero` (avatar lg, `fullName` + nickname, university · major, then the kv chips term / period / mentor / supervisor / subjects / contact, and the score ring wrapped in `<button type="button" class="ih-ring" data-action="intern-score" aria-label="ดูคะแนนและรายการหักคะแนน">`; on ≥ 768 px ring right of the details, on phones under the name) + `helpCard(x)`; no photo button. **checkin** = the existing today card (unchanged buttons `intern-in` / `intern-out`) + `checkinHistory(x, q)`. **cal** = `ownCal(x, monthOf(q), '#/intern?v=cal&', false)` + `stat('calendar-check','วันที่มาฝึก', …)` (same numbers as today) + `leaveSection(x, true)`. **eval** = `evalSection(x)`.
  - history card: `<form class="toolbar" data-filter>` with `<input type="hidden" name="v" value="checkin">`, select `k` (ทั้งหมด / มา / กลับ), date inputs `from` / `to`, count `พบ n รายการ`; table วันที่ · มา / กลับ · เวลา · รูป / ตำแหน่ง (reuse `dayCell` / `flagBadge`) · ผลการเช็ค (`stBadge`), newest first; `after` calls `App.bindFilter('#/intern')`.
  - `detailHtml(x,'staff')` stays the staff detail page minus weekly logs; the `self` branch of `detailHtml` is no longer used by `page` — remove it or leave `detailHtml` staff-only (your call, no dead self code left).
  - Remove weekly logs everywhere: `logs`, `waiting`, `weeks`/`weekLabel`/`monday` if nothing else uses them, the three log stat cards, the `#in-logs` card, `logDialog`, `reviewDialog`, ACTIONs `intern-log` / `intern-review`, staff card `บันทึกรอตรวจ` (replace with `stat('message-circle-question','ข้อความจากนักศึกษา', 0, 'เรื่อง', 'amber', 'ขอความช่วยเหลือ / ข้อเสนอแนะ', '#/intern?tab=help')` — Task 4 fills the number), list filter `wait`, list column `บันทึก`, Excel columns / sheets about logs, `_test` exports of removed functions.
  - `intern-checkin` ACTION: remove if unused.
  - In `js/store.js`: stop reading `hr_intern_logs` in `loadInterns`; remove `internLogs` and any log save / review methods.
  - `css/hr.css`: `.ih-hero` (red-glass hero like `.hr-hero`: white text on `--grad-red`, round photo 88 px, chips), `.ih-ring` (button reset, focus ring, ≥ 44 px), history toolbar wraps on phones.
- [ ] **Step 4: Layout** — `tests/layout.mjs`: intern routes `#/intern`, `#/intern?v=checkin`, `#/intern?v=cal`, `#/intern?v=eval`, and dialog `#/intern!intern-score` (as intern); `tests/fake-supabase.js` stays made-up data. Run `node tests/layout.mjs` → 0 problems; `shots=1 shotsonly=1 only=intern` and look at the four views at 375 and 1280.
- [ ] **Step 5: Run** `node --check js/*.js`, `node tests/run.mjs` → all pass.
- [ ] **Step 6: Commit** `Intern app views: home (profile + score + help), ลงเวลา (today + filtered history), ปฏิทิน, นิเทศ; deductions behind the ring; weekly logs removed`.

### Task 4: Bell, announcements, help messages (page side)

**Files:**
- Modify: `js/intern.js`, `js/store.js`, `css/hr.css`, `tests/run.mjs`, `tests/layout.mjs`, `tests/fake-supabase.js`

**Interfaces:**
- Consumes: Task 1 tables / RPCs, Task 2 bell button, Task 3 `helpCard(x)` placeholder and staff card.
- Produces:
  - `Store.internNews` (array, newest first, columns `id,title,body,image,link,by_name,at,updated_at,hidden_at`), `Store.internHelp` (array, columns `id,intern_id,kind,message,status,reply,reply_by_name,reply_at,at`), both filled in `loadInterns` by the same shared-promise pattern as leaves (`Promise.resolve(sb.from(…)…).then(r => r && !r.error && r.data || [], () => [])`, news `.order('at',{ascending:false}).limit(200)`, help `.limit(2000)`).
  - Store methods: `internNewsSave(p, file)` (file → `UI.shrinkImage` ≤ 1280 px JPEG → upload `news/<Date.now()>.jpg` to bucket `hr-intern` → `p.image = path`; then rpc `hr_intern_news_save`), `internNewsHide(id)`, `internHelpSend(kind, message)`, `internHelpReply(id, reply, done)`; each refreshes with `loadInterns(true)`.
  - `bellItems()` = visible announcements (`!hidden_at`) + the student teacher's own help rows with `reply_at` (newest first, by `at` / `reply_at`); seen state in localStorage `hr-bell-seen:<profile id>` = JSON object `{ 'n:<id>': updated_at, 'h:<id>': reply_at }`; `bellCount()` = items whose stored value differs; every localStorage call inside try/catch (no storage = all unseen, no throw).
  - `updateBell()` sets the header `.hr-ibell .bell-n` text / hidden; called in the intern view's `after` and after the bell dialog closes.

- [ ] **Step 1: Write failing tests** in `tests/run.mjs`:
  - `'intern bell (16 Dec 2026): announcements + replies, seen per device, no storage'`: two news + one replied help row → `bellCount() === 3`; after `markSeen()` → 0; an edited news (new updated_at) counts again; with a localStorage stub that throws, `bellCount()` returns the number of items and nothing throws; HTML of the bell dialog escapes `<script>` in title / body / reply.
  - `'intern announcements + help: page, store and database agree'`: source checks — store uses rpc names `hr_intern_news_save`, `hr_intern_news_hide`, `hr_intern_help_send`, `hr_intern_help_reply`; upload path `news/` + `Date.now()`; the migration file of Task 1 has the same names and the limits 120 / 3000 / 1000 / 5; staff tab `?tab=help` shown for readers and mentors, `?tab=news` only for `Store.job('intern')`.
  - store read test: news / help selects each read once; when both return `{ error }` the load still resolves with `[]` for both.
- [ ] **Step 2: Run `node tests/run.mjs`** — new tests fail.
- [ ] **Step 3: Implement**:
  - **Bell dialog** (ACTION `intern-bell`, student teachers only): `UI.dialog` titled `การแจ้งเตือน`, list of cards: announcement = optional picture (storage path → `UI.picImg('hr-intern', path)`; https URL → `<img src="${esc(url)}" loading="lazy" referrerpolicy="no-referrer">` that hides itself on error), bold title if unseen, first 160 chars of body, date `fmtDate(at)`; tap = full view dialog (title, picture, body with line breaks via `esc(…).replace(/\n/g,'<br>')`, link button `เปิดลิงก์` `target="_blank" rel="noopener"`). Help reply = `ข้อความของคุณ: …` + `คำตอบจาก <reply_by_name>: …`. Empty state `ยังไม่มีการแจ้งเตือน`. Opening marks every listed item seen; `updateBell()` on close.
  - **Help** (ACTION `intern-help`): dialog `ขอความช่วยเหลือ / ข้อเสนอแนะ` with radio kind (ขอความช่วยเหลือ / ข้อเสนอแนะ), textarea `maxlength="1000"` required, note `ข้อความถึงครูพี่เลี้ยงและผู้รับผิดชอบงานฝึกประสบการณ์`; submit → `Store.internHelpSend` → toast `ส่งข้อความแล้ว` → render. `helpCard(x)` adds the 5 newest own messages (kind badge, status `รอคำตอบ` / `ตอบแล้ว` / `ปิดเรื่องแล้ว`, reply under it).
  - **Staff tab `ข้อความจากนักศึกษา`** (`#/intern?tab=help`, for every staff reader of the page; rows come from RLS): table นักศึกษา · ประเภท · ข้อความ · วันที่ · สถานะ · action `ตอบ` (data-action `intern-help-reply`, shown when `Store.job('intern') || x.mentor_id === Store.me.id`) → dialog with the message, textarea reply (≤ 1000), tick `ปิดเรื่อง` → `Store.internHelpReply`. The staff card from Task 3 shows the count of `status === 'new'` rows.
  - **Staff tab `ประกาศ`** (`#/intern?tab=news`, only `Store.job('intern')`): button `เพิ่มประกาศ` (data-action `intern-news-new`); list of visible announcements (picture thumb, title, date, by_name) with `แก้ไข` (`intern-news-edit`) and `ลบ` (`intern-news-hide`, `UI.confirm` danger). Dialog fields: หัวข้อ (maxlength 120, required), เนื้อหา (textarea maxlength 3000), ภาพประกอบ: radio `อัปโหลดรูป` (file input accept image/*, preview) / `ลิงก์รูปภาพ` (url input) / `ไม่มีรูป`, ลิงก์เพิ่มเติม (url, optional); edit sends `seen = updated_at`; a 40001 error toasts `มีคนแก้ประกาศนี้ก่อน · โหลดใหม่แล้วลองอีกครั้ง`.
  - Staff page tabs bar: ปฏิทิน · รายชื่อนักศึกษา · รายงาน (readers) · ข้อความจากนักศึกษา (n) · ประกาศ (job).
  - Students never see staff tabs (the intern branch of `page` returns before them).
- [ ] **Step 4: Layout** — fake-supabase.js: made-up `hr_intern_news` (2 rows, one with an inline-SVG data URL is NOT allowed by the DB — use a storage path and let the fake return no signed URL) and `hr_intern_help` (2 rows, one replied); layout routes `#/intern?tab=help`, `#/intern?tab=news` (admin), dialogs `#/intern!intern-bell`, `#/intern!intern-help` (intern), `#/intern?tab=news!intern-news-new` (admin). `node tests/layout.mjs` → 0 problems; screenshots of bell dialog, help dialog, both staff tabs at 375 and 1280 looked at.
- [ ] **Step 5: Run** `node --check js/*.js`, `node tests/run.mjs` → all pass.
- [ ] **Step 6: Commit** `Intern bell with announcements and help replies; help messages; staff tabs ข้อความจากนักศึกษา and ประกาศ`.

### Task 5 (controller): apply, finish, deploy

- [ ] Apply the Task 1 migration with `apply_migration` (name `hr_intern_news_help`), re-run the check live → 0 FAIL, `get_advisors` security → accepted kinds only.
- [ ] Bump every `?v=` in index.html to `20261216l`; `node tests/run.mjs`, `node tests/layout.mjs`; merge to main, push, curl the live URL for the stamp.
- [ ] Update `CLAUDE.md` (TK-HR) internship bullet: views, header, bell, announcements, help, weekly logs removed, check counts.
