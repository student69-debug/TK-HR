# ช่องเลือกวันที่แบบ พ.ศ. — Implementation Plan

> **For agentic workers:** Implement task-by-task. Steps use `- [ ]`.

**Goal:** Every date a user enters in TK HR is picked/typed in พ.ศ. on any device; stored value stays ISO ค.ศ.

**Architecture:** One new TK-HR-own file `js/bedate.js` upgrades every native `input[type=date]` in place at runtime (initial `enhance(document)` + a debounced body `MutationObserver`). Pure helpers handle พ.ศ.↔ค.ศ. and parsing; a DOM layer hides the native input (keeps it as the ISO carrier under its `name`, dispatches `input`/`change` on change) and shows a Thai text field + a พ.ศ. calendar popover. Styling in `css/hr.css`.

**Tech Stack:** Plain JS (IIFE exposing `window.BEDate`), same as the rest of the site. No deps.

**Spec:** docs/specs/2027-01-02-be-date-field-design.md

## Global Constraints

- Never edit shared masters: `js/ui.js`, `js/saraban.js`, `css/styles.css`.
- Stored / submitted value stays ISO `YYYY-MM-DD` (ค.ศ.); every existing `FormData`/`[name]`/`#id` read must keep getting ISO.
- No `Date.now()`/`new Date()` inside pure helpers under test (pass today in).
- Responsive 375/768/1280 and dark mode. Popover stays inside dialogs + viewport.
- `datetime-local` (saraban, 1) and `type=month` (0) left native this round.
- After the change: `node --check`, `node tests/run.mjs` (no pipe), `node tests/layout.mjs`, bump every `?v=` to one stamp, update CLAUDE.md, commit, push, curl live.

## Review Focus

- A form that reads the value before the user reopens the widget still gets the pre-filled ISO (enhancer must copy the native value into the widget, not blank it).
- A date input inside a dialog that opens after first render is still upgraded (MutationObserver, not a one-shot).
- `min`/`max` on the native input are honoured (calendar disables out-of-range; typed out-of-range rejected).
- A listener bound to the original input (e.g. leave `start_date`→`end_date` min) still fires (dispatch `input`+`change`).
- Re-enhancing the same input twice does nothing (`data-be` guard) — the MutationObserver fires on our own inserted nodes too.

---

## Task 1: Pure พ.ศ. helpers + unit tests

**Files:** Create `js/bedate.js` (helpers only first); Test: add a block to `tests/run.mjs`.

**Interfaces — Produces:** `BEDate.be(y)`, `BEDate.ce(by)`, `BEDate.fromISO(iso)`→`{y,m,d,by}|null`, `BEDate.toISO(y,m,d)`→`'YYYY-MM-DD'|''` (rejects impossible dates), `BEDate.fmtThai(iso)`→`'DD/MM/BBBB'|''`, `BEDate.parse(text)`→`ISO|''` (accepts `d/m/พ.ศ.`, `dd-mm-พ.ศ.`, `d ม.ค. พ.ศ.`, pasted ISO ค.ศ.), `BEDate.inRange(iso,min,max)`→bool, `BEDate.MONTHS` (13-long, index 1–12).

- [ ] Write failing unit tests in `tests/run.mjs`: `be(2027)===2570`, `ce(2570)===2027`; `fromISO('2027-01-05')` → `{y:2027,m:1,d:5,by:2570}`, `fromISO('')`/bad → null; `toISO(2025,2,30)===''`, `toISO(2027,1,5)==='2027-01-05'`; `fmtThai('2027-01-05')==='05/01/2570'`, `fmtThai('')===''`; `parse('5/1/2570')==='2027-01-05'`, `parse('05-01-2570')==='2027-01-05'`, `parse('5 ม.ค. 2570')==='2027-01-05'`, `parse('2027-01-05')==='2027-01-05'`, `parse('31/2/2570')===''`, `parse('x')===''`, `parse('5/1/1999')===''` (year not พ.ศ.); `inRange('2027-01-05','2027-01-01','2027-01-31')===true`, out-of-range false.
- [ ] Run `node tests/run.mjs` → the new test FAILS (BEDate undefined).
- [ ] Implement the helpers in `js/bedate.js` as an IIFE setting `window.BEDate`.
- [ ] Run `node tests/run.mjs` → PASS. `node --check js/bedate.js`.
- [ ] Commit.

## Task 2: Enhancer + calendar widget (DOM)

**Files:** Modify `js/bedate.js`; Modify `index.html` (script tag after ui.js, before main.js; bump `?v=`).

**Interfaces — Consumes:** Task 1 helpers. **Produces:** `BEDate.enhance(root=document)`, `BEDate.start()` (idempotent: initial enhance + one body MutationObserver, debounced).

- [ ] `enhance(root)`: for each `input[type=date]:not([data-be])` — set `data-be`, read `{name,id,value,min,max,required,disabled}`; hide the native input (`be-native`, `tabindex=-1`, `aria-hidden`); insert after it a `.bedate` = `<input class="input be-text" inputmode="numeric" placeholder="วว/ดด/ปปปป">` (prefilled `fmtThai(value)`, id moved to the text field so labels' `for` still focus it, `aria-label` from the native or its label) + a calendar `<button>`. Wire: on commit (blur/Enter/pick) set `native.value = ISO` (or '' ) and dispatch `input`+`change` on the native; reflect invalid/out-of-range with a small Thai hint and clear.
- [ ] Calendar popover: header `◀ <เดือน> <ปี พ.ศ.> ▶` (prev/next month; the year shown is พ.ศ.), a year quick-jump (prev/next year buttons or a typeable พ.ศ. year), Sun–Sat grid, today ringed, out-of-`min`/`max` days disabled, `วันนี้` (respects range) + `ล้าง`; pick fills + closes; Esc / outside-tap closes; only one open at a time. Positioned fixed/absolute so it stays within the dialog and viewport.
- [ ] `start()`: `enhance(document)` then attach ONE debounced `MutationObserver(document.body,{childList:true,subtree:true})` that re-runs `enhance` (guarded by a flag so it attaches once); auto-run `start()` on script load (DOM ready).
- [ ] Add `<script src="js/bedate.js?v=...">` in index.html after ui.js and before main.js; bump all `?v=`.
- [ ] `node --check js/bedate.js`; `node tests/run.mjs` (helpers still pass).
- [ ] Commit.

## Task 3: Styling (light / dark / responsive)

**Files:** Modify `css/hr.css` (TK-HR-own; append near the theme block, keep the dark block working).

- [ ] `.be-native{position:absolute;width:0;height:0;opacity:0;pointer-events:none}`; `.bedate` flex (text field grows + calendar button); `.be-cal` popover (glass card, z-index above `.dialog`/`.scrim`, max-width within screen), `.be-grid` 7-col, `.be-day` states (today/selected/disabled/out-of-month), `.be-hint` small red. Dark-mode values via the existing theme tokens; `prefers-reduced-transparency` solid. Phones: field full width, popover max-width `calc(100vw-…)`, day cells ≥ 40px tap target.
- [ ] Commit.

## Task 4: Tests + deploy

**Files:** Modify `tests/layout.mjs`, `CLAUDE.md`.

- [ ] `tests/layout.mjs`: after a render/dialog with a date field, assert a `.bedate` widget exists, the `.be-native` is hidden and still carries the prefilled ISO, nothing overflows at 375/768/1280 (light + dark). Pick a date by script and assert the native value is ISO + a `change` fired. (If the harness can't easily script a pick, at least assert presence + hidden native + no overflow, and note the manual check.)
- [ ] `node tests/run.mjs` (no pipe) → all pass. `node tests/layout.mjs` → clean (only the known-OK intern-mark messages).
- [ ] Bump every `?v=` to one new stamp (index.html, manifest.webmanifest, sw.js).
- [ ] Update CLAUDE.md (What exists + Changes-since). Commit.
- [ ] `git pull --rebase` then `git push`; wait ~60s; `curl` the live stamp.
