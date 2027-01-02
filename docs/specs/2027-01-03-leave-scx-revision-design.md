# งานการลา — เลิกยื่นใบลาออนไลน์ · ปฏิทิน/สรุปจาก School Connex · นำเข้าแบบ pattern (design)

User, 3 Jan 2027 (รีวิวฟีเจอร์ attendance-scx): "งานการลา ลบ · ยื่นใบลา ... ให้ดูแค่เวลามา และลาหรือไม่ · รอดำเนินการ ลบออก · ปฏิทินการลา ให้แอดมิน/กลุ่มงานดูแบบปฏิทินว่าใครลากี่คน เป็นตัวเลขขึ้นที่ปฏิทิน กดเข้าไปเห็นรายชื่อคนลาวันนั้น · สรุปการลา สรุปจากข้อมูลที่นำเข้าจาก school connex · วันหยุดราชการ ดีแล้ว ไม่เชื่อมกับปฏิทินใด ๆ · มา ลา สาย ของฉัน/ทั้งหมด ดีแล้ว · นำเข้า เพิ่มแบบ pattern เลข-เวลามา-เครื่องสแกน-เวลากลับ-เครื่องสแกน-ประเภทการลา-รายละเอียดเพิ่มเติม(การลา) · จับคู่รหัส ดีแล้ว". Answers (AskUserQuestion, 3 Jan): (1) pattern detail = **ไม่เก็บ** (PDPA); (2) เอาระบบยื่นใบลาออนไลน์ออก = **ซ่อนเมนู เก็บ hr_leaves ไว้**; (3) pattern date = **คอลัมน์แรกของแต่ละบรรทัด**.

## Intent
Teachers no longer file leave in TK HR; everything (arrival + whether on leave) comes from School Connex, imported by the leave job. The online-leave request/approval system (hr_leaves) is hidden from the menu but its data is kept. ปฏิทินการลา and สรุปการลา are rebuilt from the imported SCX leaves. The importer gains a paste-pattern mode for a quick daily entry.

## Decisions
- **Remove (UI only, data kept):** tabs ใบลาของฉัน (mine) + รอดำเนินการ (wait), button ยื่นใบลา. The hr_leaves table, bucket hr-leave and RPCs (leaveSave / leaveAction) stay; putting the UI back is a few lines. Attendance rule 7 (an approved TK HR leave → สถานะ tkhr) is unchanged (works for any existing hr_leaves rows; none new are filed).
- **ปฏิทินการลา → SCX:** readers only (hr_leave_reader). Month grid (the .ic-* calendar of attend.js): each day shows the count of people whose SCX leave covers it; tap a day → dialog with names (SCX/registry name) + leave kind. Data = hr_scx_leaves (Store.scxLeavesInRange) + hr_scx_codes names (Store.scxCodes). No new RPC.
- **สรุปการลา → SCX:** readers only. Range (เดือนนี้ / เดือนก่อน / ปีงบประมาณ). Per-person leave days per kind + hourly, from Store.scxSummary (people[].leave / leave_hours); a school-wide per-kind total on top; Excel export. No new RPC. (Overlaps มา-ลา-สาย ทั้งหมด but leave-only, which is what the user asked.)
- **วันหยุดราชการ, มา-ลา-สาย ของฉัน/ทั้งหมด, จับคู่รหัส:** unchanged.
- **Tabs order (งานการลา):** มา-ลา-สาย ของฉัน (default, everyone) · มา-ลา-สาย ทั้งหมด (readers) · ปฏิทินการลา (readers) · สรุปการลา (readers) · วันหยุดราชการ (leave job) · นำเข้า School Connex (leave job) · จับคู่รหัส (leave job). A plain teacher with a linked code sees only มา-ลา-สาย ของฉัน.

## นำเข้าแบบ pattern (new)
One **line per person per day**, fields in order: `วันที่ - รหัส(5 หลัก) - เวลามา - เครื่องเข้า - เวลากลับ - เครื่องออก - ประเภทการลา - [รายละเอียด(ไม่เก็บ)]`. Separator tab (copied from a sheet) else `|` else `-` per line (a header line is skipped). วันที่ = dd/mm/yyyy (พ.ศ. or ค.ศ.) or yyyy-mm-dd. เวลา = HH:MM or blank/`-`. **มาสาย = computed in the browser from เวลามา vs 08:00** (pattern has no late field; office start 08:00 per spec). ประเภทการลา present → a **one-day full-day leave** that day (form 'เต็มวัน', unit day, amt 1). รายละเอียด column is parsed but **never sent to the database**.
- The paste is treated as the **complete daily record** for each date (like the xlsx "ทุกแผนก"); a day in the paste becomes a counted day for everyone in their window, so a linked person not in the paste shows ไม่พบการสแกน. The check screen warns + asks for the typed word ยืนยัน when the paste has far fewer codes than are already linked (same 90 % guard idea as the file import).
- Check screen like the xlsx one: date range, people, scans, leaves by kind, unlinked codes, skipped rows with reasons. Then ยืนยันนำเข้า.

## Database (migration hr_scx_pattern)
- `hr_scx_leaves.source text not null default 'scx' check (source in ('scx','pattern'))`. Pattern leaves are source='pattern'; the .xlsx importer's removal is guarded with `and coalesce(l.source,'scx')='scx'` (re-create hr_scx_import_leaves, only that line added) so the two sources never delete each other.
- `public.hr_scx_import_pattern(p_rows jsonb)` (definer, search_path '', no anon, hr_job('leave'), advisory lock hashtext('hr_scx_import')). p_rows [{c, d, i?, o?, di?, do?, lm?, lk?}] ≤ 3000, one per (c,d), span(max-min) ≤ 62. Per distinct day D:
  - `delete hr_scx_scans where day = any(D)`; insert rows that have i or o.
  - `delete hr_scx_leaves where source='pattern' and d1 = any(D)`; insert one-day leaves for rows with lk (key = md5('pat|'||c||'|'||d||'|'||lk), form 'เต็มวัน', d1=d2=d, amt 1, unit day, source 'pattern').
  - upsert hr_scx_codes (widen first_day/last_day to the day; name '' for new, keep existing name).
  - one `hr_scx_imports` row **per distinct day** (kind 'scan', d1=d2=day, note 'pattern') so exactly the pasted days are covered (no gap day wrongly marked absent).
  - one hr_history line. Returns {days, scans, leaves, people}.

## Rights / security
- Import pattern, calendar, summary read: existing helpers (hr_job('leave') for write; hr_leave_reader() for read). No new anon. New column + RPC → security catalog: RLS unchanged (column on an RLS table), guard unchanged, RPC definer + search_path '' + no anon.

## Checks
- db/checks/check_hr_scx_pattern.sql (rolled back): teacher refused; pattern import writes scans + a one-day leave (status 'leave'); re-paste same day replaces; an .xlsx leave import on the same day does NOT remove the pattern leave and vice versa; late computed; catalog (source column, function definer/search_path/no anon).
- tests/run.mjs: SCX.parsePattern (tab/`|`/`-`, พ.ศ./ค.ศ. date, blank time, no leave, skipped rows); late-from-08:00; tab list has no mine/wait and no ยื่นใบลา; leave-cal / leave-sum build from a fake summary.
- node tests/layout.mjs 375/768/1280 light+dark.

## Left to the builder
Calendar tint/count styling; สรุปการลา columns + Excel; the 90 % paste guard threshold; pattern separator precedence (tab › `|` › `-`); late = minutes after 08:00 (0 if ≤ 08:00); keeping hr_leaves/bucket/RPCs in place (hidden).
