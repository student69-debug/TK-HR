/* TK HR — ช่องเลือกวันที่แบบ พ.ศ. (Buddhist-era date field), 2 Jan 2027.
   Pure helpers (tested in tests/run.mjs) + a runtime enhancer that upgrades every native
   <input type="date"> in place (no markup edits; keeps the native input as the ISO ค.ศ. carrier).
   Stored / submitted value stays ISO YYYY-MM-DD; only the picking/typing is พ.ศ. */
(function (root) {
  'use strict';
  const MONTHS = ['', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const MFULL = ['', 'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const be = (y) => Number(y) + 543;            // ค.ศ. → พ.ศ.
  const ce = (by) => Number(by) - 543;          // พ.ศ. → ค.ศ.
  const pad = (n) => String(n).padStart(2, '0');

  // is (y, m, d) a real calendar date? (rejects 30 Feb etc.)
  function valid(y, m, d) {
    if (!(y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function toISO(y, m, d) { y = Number(y); m = Number(m); d = Number(d); return valid(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : ''; }
  function fromISO(iso) {
    const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); if (!mt) return null;
    const y = +mt[1], m = +mt[2], d = +mt[3]; if (!valid(y, m, d)) return null;
    return { y, m, d, by: be(y) };
  }
  const fmtThai = (iso) => { const p = fromISO(iso); return p ? `${pad(p.d)}/${pad(p.m)}/${p.by}` : ''; };
  // datetime-local value (YYYY-MM-DDTHH:mm[:ss]) → { iso, time }
  const dtSplit = (v) => { const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(v == null ? '' : v)); return m ? { iso: m[1], time: m[2] } : { iso: '', time: '' }; };

  // accept: yyyy-mm-dd (ค.ศ., e.g. a paste) · d/m/byyyy, d-m-byyyy, d.m.byyyy (byyyy = พ.ศ. ≥ 2400) · "d <เดือน> byyyy"
  function parse(text) {
    const s = String(text == null ? '' : text).trim(); if (!s) return '';
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (iso) return toISO(+iso[1], +iso[2], +iso[3]);
    const wm = /^(\d{1,2})\s+([^\s\d]+?)\.?\s+(\d{4})$/.exec(s);
    if (wm) {
      const token = wm[2].replace(/\./g, ''); let mi = -1;
      for (let i = 1; i <= 12; i++) { if (MONTHS[i].replace(/\./g, '') === token || MFULL[i] === token) { mi = i; break; } }
      const by = +wm[3]; return (mi < 0 || by < 2400) ? '' : toISO(ce(by), mi, +wm[1]);
    }
    const dmy = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(s);
    if (dmy) { const by = +dmy[3]; return by < 2400 ? '' : toISO(ce(by), +dmy[2], +dmy[1]); }
    return '';
  }
  const inRange = (iso, min, max) => !!iso && !(min && iso < min) && !(max && iso > max);

  const BEDate = { be, ce, toISO, fromISO, fmtThai, dtSplit, parse, inRange, valid, pad, MONTHS, MFULL, WD };
  root.BEDate = BEDate;

  /* ---- DOM enhancer (browser only) ---- */
  if (typeof document === 'undefined') return; // tests / vm: helpers only

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CAL_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18M8 2v4M16 2v4"/></svg>';
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const rangeMsg = (min, max) => (min && max ? `เลือกได้ ${fmtThai(min)} – ${fmtThai(max)}` : min ? `ตั้งแต่ ${fmtThai(min)}` : max ? `ไม่เกิน ${fmtThai(max)}` : 'อยู่นอกช่วงที่กำหนด');

  let cal = null; // { el, anchor, close }
  function closeCal() {
    if (!cal) return;
    if (cal.el.parentNode) cal.el.parentNode.removeChild(cal.el);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('mousedown', onOutside, true);
    window.removeEventListener('resize', closeCal, true);
    window.removeEventListener('scroll', closeCal, true);
    cal = null;
  }
  function onKey(e) { if (e.key === 'Escape') closeCal(); }
  function onOutside(e) { if (cal && !cal.el.contains(e.target) && !cal.anchor.contains(e.target)) closeCal(); }

  function place(el, anchor) {
    const r = anchor.getBoundingClientRect();
    el.style.position = 'fixed';
    el.style.visibility = 'hidden'; document.body.appendChild(el);
    const w = el.offsetWidth, h = el.offsetHeight, vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    let left = Math.min(Math.max(8, r.left), vw - w - 8);
    let top = r.bottom + 6; if (top + h > vh - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
    top = Math.max(8, Math.min(top, vh - h - 8));
    el.style.left = left + 'px'; el.style.top = top + 'px'; el.style.visibility = '';
  }

  function openCalendar(anchor, opts, onPick) {
    closeCal();
    const min = opts.min || '', max = opts.max || '';
    const selISO = fromISO(opts.value) ? opts.value : '';
    const start = selISO || (inRange(todayISO(), min, max) ? todayISO() : (min || max || todayISO()));
    const sp = fromISO(start) || fromISO(todayISO());
    let vy = sp.y, vmo = sp.m;
    const el = document.createElement('div'); el.className = 'be-cal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'เลือกวันที่');
    const render = () => {
      const first = new Date(Date.UTC(vy, vmo - 1, 1)).getUTCDay();
      const days = new Date(Date.UTC(vy, vmo, 0)).getUTCDate();
      const tISO = todayISO();
      let cells = '';
      for (let i = 0; i < first; i++) cells += '<span class="be-day be-blank"></span>';
      for (let d = 1; d <= days; d++) {
        const iso = toISO(vy, vmo, d); const off = !inRange(iso, min, max);
        const cls = ['be-day', iso === selISO ? 'be-sel' : '', iso === tISO ? 'be-today' : '', off ? 'be-off' : ''].filter(Boolean).join(' ');
        cells += `<button type="button" class="${cls}" data-iso="${iso}"${off ? ' disabled' : ''}>${d}</button>`;
      }
      const todayOff = !inRange(tISO, min, max);
      el.innerHTML = `<div class="be-cal-head">
          <button type="button" class="be-nav" data-step="-12" aria-label="ปีก่อนหน้า">&laquo;</button>
          <button type="button" class="be-nav" data-step="-1" aria-label="เดือนก่อนหน้า">&lsaquo;</button>
          <span class="be-cal-t">${esc(MFULL[vmo])} ${be(vy)}</span>
          <button type="button" class="be-nav" data-step="1" aria-label="เดือนถัดไป">&rsaquo;</button>
          <button type="button" class="be-nav" data-step="12" aria-label="ปีถัดไป">&raquo;</button>
        </div>
        <div class="be-wd">${WD.map((w, i) => `<span class="${i === 0 || i === 6 ? 'be-we' : ''}">${w}</span>`).join('')}</div>
        <div class="be-grid">${cells}</div>
        <div class="be-cal-foot">
          <button type="button" class="be-foot" data-iso="${tISO}"${todayOff ? ' disabled' : ''}>วันนี้</button>
          <button type="button" class="be-foot be-clear" data-iso="">ล้าง</button>
        </div>`;
    };
    render();
    el.addEventListener('click', (e) => {
      const nav = e.target.closest('.be-nav');
      if (nav) { const s = +nav.dataset.step; vmo += s % 12; vy += Math.trunc(s / 12); while (vmo < 1) { vmo += 12; vy--; } while (vmo > 12) { vmo -= 12; vy++; } render(); return; }
      const day = e.target.closest('[data-iso]');
      if (day && !day.disabled) { onPick(day.dataset.iso); closeCal(); }
    });
    place(el, anchor);
    cal = { el, anchor };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onOutside, true);
    window.addEventListener('resize', closeCal, true);
    window.addEventListener('scroll', closeCal, true);
  }

  function upgrade(native) {
    if (native.dataset.be) return;
    native.dataset.be = '1';
    const lblEl = native.id ? document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(native.id) : native.id) + '"]') : null;
    const aria = native.getAttribute('aria-label') || (lblEl ? lblEl.textContent.replace(/\*/g, '').trim() : '') || 'วันที่';
    native.classList.add('be-native'); native.setAttribute('tabindex', '-1'); native.setAttribute('aria-hidden', 'true');

    const wrap = document.createElement('span'); wrap.className = 'bedate';
    const txt = document.createElement('input');
    txt.type = 'text'; txt.className = 'input be-text'; txt.setAttribute('inputmode', 'numeric'); txt.setAttribute('autocomplete', 'off');
    txt.placeholder = 'วว/ดด/ปปปป'; txt.setAttribute('aria-label', aria);
    if (native.required) txt.setAttribute('aria-required', 'true');
    if (native.disabled) txt.disabled = true;
    txt.value = fmtThai(native.value);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'be-btn'; btn.setAttribute('aria-label', 'เปิดปฏิทิน'); btn.innerHTML = CAL_SVG; if (native.disabled) btn.disabled = true;
    const hint = document.createElement('span'); hint.className = 'be-hint'; hint.hidden = true;
    wrap.appendChild(txt); wrap.appendChild(btn); wrap.appendChild(hint);
    native.parentNode.insertBefore(wrap, native.nextSibling);

    const showHint = (m) => { if (m) { hint.textContent = m; hint.hidden = false; txt.classList.add('be-bad'); } else { hint.hidden = true; txt.classList.remove('be-bad'); } };
    const setISO = (iso) => { if (native.value === iso) return; native.value = iso; native.dispatchEvent(new Event('input', { bubbles: true })); native.dispatchEvent(new Event('change', { bubbles: true })); };
    const commit = () => {
      const raw = txt.value.trim();
      const min = native.getAttribute('min') || '', max = native.getAttribute('max') || '';
      if (!raw) { setISO(''); showHint(native.required ? 'กรุณาเลือกวันที่' : ''); return; }
      const iso = parse(raw);
      if (!iso) { showHint('รูปแบบวันที่: วว/ดด/ปปปป (พ.ศ.)'); return; }
      if (!inRange(iso, min, max)) { showHint(rangeMsg(min, max)); return; }
      showHint(''); setISO(iso); txt.value = fmtThai(iso);
    };
    txt.addEventListener('blur', commit);
    txt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    txt.addEventListener('input', () => showHint(''));
    btn.addEventListener('click', () => {
      if (cal && cal.anchor === wrap) { closeCal(); return; }
      openCalendar(wrap, { value: native.value, min: native.getAttribute('min') || '', max: native.getAttribute('max') || '' }, (iso) => { showHint(''); setISO(iso); txt.value = fmtThai(iso); txt.focus(); });
    });
    wrap._beSync = () => { if (document.activeElement !== txt) txt.value = fmtThai(native.value); };
  }

  // <input type="datetime-local"> → a พ.ศ. date text + calendar + a native time picker; native stays the ISO carrier (YYYY-MM-DDTHH:mm)
  function upgradeDT(native) {
    if (native.dataset.be) return;
    native.dataset.be = '1';
    const lblEl = native.id ? document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(native.id) : native.id) + '"]') : null;
    const aria = native.getAttribute('aria-label') || (lblEl ? lblEl.textContent.replace(/\*/g, '').trim() : '') || 'วันที่และเวลา';
    native.classList.add('be-native'); native.setAttribute('tabindex', '-1'); native.setAttribute('aria-hidden', 'true');
    const cur = dtSplit(native.value);
    let dateISO = cur.iso;

    const wrap = document.createElement('span'); wrap.className = 'bedate bedate-dt';
    const txt = document.createElement('input');
    txt.type = 'text'; txt.className = 'input be-text'; txt.setAttribute('inputmode', 'numeric'); txt.setAttribute('autocomplete', 'off');
    txt.placeholder = 'วว/ดด/ปปปป'; txt.setAttribute('aria-label', aria + ' (วันที่)');
    if (native.required) txt.setAttribute('aria-required', 'true');
    if (native.disabled) txt.disabled = true;
    txt.value = fmtThai(dateISO);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'be-btn'; btn.setAttribute('aria-label', 'เปิดปฏิทิน'); btn.innerHTML = CAL_SVG; if (native.disabled) btn.disabled = true;
    const time = document.createElement('input');
    time.type = 'time'; time.className = 'input be-time'; time.setAttribute('aria-label', aria + ' (เวลา)');
    time.value = cur.time; if (native.disabled) time.disabled = true;
    const hint = document.createElement('span'); hint.className = 'be-hint'; hint.hidden = true;
    wrap.appendChild(txt); wrap.appendChild(btn); wrap.appendChild(time); wrap.appendChild(hint);
    native.parentNode.insertBefore(wrap, native.nextSibling);

    const showHint = (m) => { if (m) { hint.textContent = m; hint.hidden = false; txt.classList.add('be-bad'); } else { hint.hidden = true; txt.classList.remove('be-bad'); } };
    const setNative = () => { const val = dateISO && time.value ? dateISO + 'T' + time.value : ''; if (native.value === val) return; native.value = val; native.dispatchEvent(new Event('input', { bubbles: true })); native.dispatchEvent(new Event('change', { bubbles: true })); };
    const needTime = () => dateISO && !time.value ? 'กรุณาใส่เวลา' : '';
    const commit = () => {
      const raw = txt.value.trim();
      const min = (native.getAttribute('min') || '').slice(0, 10), max = (native.getAttribute('max') || '').slice(0, 10);
      if (!raw) { dateISO = ''; showHint(native.required ? 'กรุณาเลือกวันที่' : ''); setNative(); return; }
      const iso = parse(raw);
      if (!iso) { showHint('รูปแบบวันที่: วว/ดด/ปปปป (พ.ศ.)'); return; }
      if (!inRange(iso, min, max)) { showHint(rangeMsg(min, max)); return; }
      dateISO = iso; txt.value = fmtThai(iso); showHint(needTime()); setNative();
    };
    txt.addEventListener('blur', commit);
    txt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    txt.addEventListener('input', () => showHint(''));
    time.addEventListener('input', () => { showHint(needTime()); setNative(); });
    time.addEventListener('change', setNative);
    btn.addEventListener('click', () => {
      if (cal && cal.anchor === wrap) { closeCal(); return; }
      openCalendar(wrap, { value: dateISO, min: (native.getAttribute('min') || '').slice(0, 10), max: (native.getAttribute('max') || '').slice(0, 10) }, (iso) => { dateISO = iso; txt.value = fmtThai(iso); showHint(needTime()); setNative(); (iso && !time.value ? time : txt).focus(); });
    });
    wrap._beSync = () => { const c = dtSplit(native.value); if (document.activeElement !== txt) { dateISO = c.iso; txt.value = fmtThai(c.iso); } if (document.activeElement !== time) time.value = c.time; };
  }

  const up = (el) => (el.type === 'datetime-local' ? upgradeDT : upgrade)(el);
  function enhance(r) {
    const root = r || document;
    const sel = 'input[type="date"]:not([data-be]), input[type="datetime-local"]:not([data-be])';
    if (root.nodeType === 1 && root.matches && root.matches(sel)) up(root);
    if (root.querySelectorAll) root.querySelectorAll(sel).forEach(up);
  }
  function syncAll() { document.querySelectorAll('.bedate').forEach((w) => { if (w._beSync) w._beSync(); }); }

  let started = false, q = false;
  function start() {
    if (started) return; started = true;
    enhance(document);
    const tick = () => { if (q) return; q = true; setTimeout(() => { q = false; enhance(document); }, 30); };
    new MutationObserver(tick).observe(document.body, { childList: true, subtree: true });
    // a native date change (ours or another form's listener correcting a value) → refresh widget texts
    document.addEventListener('change', (e) => { if (e.target && e.target.matches && e.target.matches('input.be-native')) setTimeout(syncAll, 0); }, true);
  }
  BEDate.enhance = enhance; BEDate.start = start; BEDate.closeCal = closeCal;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
