# ช่องเลือกวันที่แบบ พ.ศ. (Buddhist-era date field) — design

**Date:** 2027-01-02
**Owner ask:** "ปรับ TK HR อะไรที่กรอกเกี่ยวกับปี ให้กรอก พ.ศ. ทั้งหมด" → chose **"ทำช่องวันที่เป็น พ.ศ. ทั้งเว็บ"** (2 Jan 2027).

## Why

Every **typed** year field in TK HR is already พ.ศ. (ปีการศึกษา 2560–2700, ปีที่จบ (พ.ศ.), ปี PA, ปีสารบรรณ) and every **displayed** date is already พ.ศ. (`UI.fmtDate` adds +543, fiscal-year selects show `be(y)`). The one surface left in ค.ศ. is the native `<input type="date">` calendar: its shown year follows the **device/browser locale**, which a web app cannot override. On a non-Thai phone a teacher picks a ค.ศ. year. The only real fix is to replace the native control with our own Buddhist-era date field.

## Goal

Everywhere in TK HR a user enters a date, they see and pick the year as พ.ศ., on any device, without changing what is stored (ISO `YYYY-MM-DD`, ค.ศ., so every RPC and existing read keeps working).

## Non-goals

- No change to what is stored or sent to the database (still ISO ค.ศ.).
- No change to any date **display** (already พ.ศ. via `UI.fmtDate`).
- `datetime-local` (1 field: saraban "รับวันที่", a timestamp) stays native this round — it is a cross-site shared page and a timestamp, not a "year you fill in". Noted as a known gap.
- No new database work, no migration.

## Constraints

- **Shared masters are not edited.** `js/ui.js` is copied from Student Life (kept in step by hand); `js/saraban.js` / `css/styles.css` are cross-site byte-identical masters (a test compares saraban with THK-Repair). The solution must not change any of them.
- 41 `type="date"` inputs are **hand-written** across 9 TK-HR-own files (attend, coach, develop, devreport, intern, internwork, leave, main, pa) + 3 in saraban (shared) + 0 elsewhere. Editing 44 markup sites would be error-prone and would touch the shared file.
- Responsive (375/768/1280) and dark mode, per the project rules.
- Many date inputs live inside `UI.dialog` popups, which are built after the main render.

## Approaches considered

1. **Rewrite every `<input type="date">` into a custom-field partial (44 sites).** Rejected: huge diff, touches the shared saraban.js, easy to miss one, every new date input later must remember the partial.
2. **Three selects วัน / เดือน / ปี(พ.ศ.).** Rejected: clunky for ~41 fields, loses the calendar convenience for birth dates etc., big markup.
3. **Runtime enhancer (chosen).** One new TK-HR-own file upgrades every native date input *in place* after it appears in the DOM, via a body-level `MutationObserver` (the same pattern `ui.js` already uses for accessibility and pagination). Touches **no** markup file and **no** shared master; saraban's date inputs get upgraded only when viewed inside TK HR (other sites never load the enhancer); any date input added in the future is upgraded automatically.

## Design (approach 3)

**New file `js/bedate.js`** (loaded in index.html after ui.js, before main.js) exposing `BEDate`:

- **Pure helpers (unit-tested):** `fromISO(iso)` → `{d,m,by}` (by = ค.ศ.+543); `toISO(d,m,by)` → `YYYY-MM-DD` or `''`; `parseThai(text)` accepts `5/1/2570`, `05/01/2570`, `05-01-2570`, `5 ม.ค. 2570`, and a pasted ISO `2027-01-05` (ค.ศ.) → ISO; `fmtThai(iso)` → `05/01/2570`; `beMonthName`. All reject out-of-range and return `''`/null on bad input. No `Date.now()` in pure helpers (passed in).
- **`enhance(root)`**: for each `input[type=date]:not([data-be])` in `root`: mark it `data-be`, **keep the original element** (so its `id`, `name`, `min`, `max`, `required`, and any listeners stay) but hide it (`.be-native{position:absolute;opacity:0;width:0;height:0}` — still in the form, still focusable by label? no: `tabindex=-1`), and insert a `.bedate` widget right after it: a visible text `<input class="input be-text">` (placeholder `วว/ดด/ปปปป`, `inputmode=numeric`) + a calendar button. The widget's value ↔ the original's value: on change it sets `native.value = ISO` and dispatches `input` + `change` on the native input (so existing listeners, e.g. leave `start_date`→`end_date` min, keep firing).
- **Calendar popover:** header `◀  <เดือน> <ปี พ.ศ.>  ▶` (tap the year → a small พ.ศ. year list / type), 7-column Sun–Sat grid, today ringed, days outside the native `min`/`max` disabled, `วันนี้` + `ล้าง`. Opens on the button or on focus of the text field; closes on pick / Esc / outside tap. Positioned so it stays inside dialogs and the viewport (z-index above `.dialog`).
- **Validation:** the text field mirrors `required`/`min`/`max`; an invalid or out-of-range entry shows a Thai hint and clears the native value; the native input keeps `type=date` while hidden so `form.checkValidity()` still participates where used; the server also validates (unchanged).
- **Start-up:** `BEDate.start()` called once at boot — `enhance(document)` now, then a debounced `MutationObserver(document.body,{childList,subtree})` enhances inputs that appear later (dialogs, re-renders). Guarded to attach once.

**`css/hr.css`** (TK-HR-own): `.bedate`, `.be-text`, `.be-cal` popover, day grid, disabled/today/selected states, light + dark (reuse the theme tokens), responsive (full-width field on phones, popover max-width within the screen), `.be-native` hidden. Print: the widget hidden, show the พ.ศ. text (forms are not printed, minor).

## What stays the same

- Stored values, RPC payloads, every `form`/`FormData`/`qs('[name=x]').value` read → still ISO ค.ศ..
- Date **display** everywhere (already พ.ศ.).
- `datetime-local` (saraban) and any `type=month` (none) — native.

## Testing

- `tests/run.mjs`: unit tests for `fromISO`/`toISO`/`parseThai`/`fmtThai`/clamp (พ.ศ.↔ค.ศ., the accepted input forms, bad input → '', min/max clamp). Run `bedate.js` in a `vm` like other pure helpers.
- `tests/layout.mjs`: the enhancer runs in the harness; add a check that on a page/dialog with a date field the `.bedate` widget renders, the native input is hidden and still carries ISO after a scripted pick, and nothing overflows at 375/768/1280, light + dark.
- Manual (noted if the pane is unavailable): open a date field on a non-Thai-locale headless Chrome and confirm the year shows พ.ศ.; pick a date and confirm the saved value is ISO.

## Files

- Create: `js/bedate.js`, this spec, a plan.
- Modify: `index.html` (one `<script>` tag + bump `?v=`), `css/hr.css` (styles), `tests/run.mjs` (unit tests), `tests/layout.mjs` (widget check), `CLAUDE.md`.
- Never touch: `js/ui.js`, `js/saraban.js`, `css/styles.css` (shared masters).

## Open gaps (stated, not blocking)

- `datetime-local` in saraban stays ค.ศ.-capable on non-Thai devices (1 field, shared page).
- A user could still paste an ISO string; the parser accepts it and converts.
