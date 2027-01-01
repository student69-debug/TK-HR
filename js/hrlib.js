/* TK HR pure helpers (no DOM, no database): tested in tests/run.mjs */
(function (root) {
  const STAFF_TYPES = { teacher_gov: 'ข้าราชการครู', gov_employee: 'พนักงานราชการ', contract_teacher: 'ครูอัตราจ้าง', perm_employee: 'ลูกจ้างประจำ', temp_employee: 'ลูกจ้างชั่วคราว', other: 'อื่น ๆ' };
  // fiscal year (ค.ศ.) of a date: 1 October starts the next year
  const fyOf = (d) => (d.getMonth() >= 9 ? d.getFullYear() + 1 : d.getFullYear());
  // retirement: the fiscal year in which the person turns 60 (by law the age is reached the day before the birthday,
  // so someone born on 1 October retires on 30 September of that year, someone born on 2 October a year later)
  function retireFY(birth) {
    if (!birth) return null;
    const b = new Date(birth + 'T00:00:00');
    if (isNaN(b)) return null;
    return fyOf(new Date(b.getFullYear() + 60, b.getMonth(), b.getDate() - 1));
  }
  // the retirement day: 30 September of the retirement fiscal year (ISO) — null without a birth date
  const retireDate = (birth) => { const fy = retireFY(birth); return fy ? `${fy}-09-30` : null; };
  // time from `from` to `to` (both ISO dates): whole years, months, days + total days; negative days = passed
  function timeLeft(to, from) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to || '') || !/^\d{4}-\d{2}-\d{2}$/.test(from || '')) return null;
    const u = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    const days = Math.round((u(to) - u(from)) / 864e5);
    if (days < 0) return { y: 0, m: 0, d: 0, days };
    let y = +to.slice(0, 4) - +from.slice(0, 4), m = +to.slice(5, 7) - +from.slice(5, 7), d = +to.slice(8, 10) - +from.slice(8, 10);
    if (d < 0) { m -= 1; d += new Date(Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, 0)).getUTCDate(); }
    if (m < 0) { y -= 1; m += 12; }
    return { y, m, d, days };
  }
  // whole years from a date to `now`
  function yearsSince(d, now = new Date()) {
    if (!d) return null;
    const a = new Date(d + 'T00:00:00');
    if (isNaN(a)) return null;
    let y = now.getFullYear() - a.getFullYear();
    if (now.getMonth() < a.getMonth() || (now.getMonth() === a.getMonth() && now.getDate() < a.getDate())) y--;
    return y;
  }
  // a date cell from Excel: 2026-12-14, 14/12/2569, 14/12/2026, 14.12.2569 or an Excel serial number → ISO; anything else = ''
  function isoDate(v) {
    v = String(v == null ? '' : v).trim();
    const ok = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
    const out = (y, m, d) => (ok(y, m, d) ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '');
    let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) { let y = +m[1]; if (y > 2400) y -= 543; return out(y, +m[2], +m[3]); }
    m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) { let y = +m[3]; if (y > 2400) y -= 543; return out(y, +m[2], +m[1]); }
    if (/^\d{4,5}(\.\d+)?$/.test(v)) { const n = Math.floor(Number(v)); if (n < 10000) return ''; return new Date(Date.UTC(1899, 11, 30) + n * 864e5).toISOString().slice(0, 10); }
    return '';
  }
  // the staff type column: Thai label or key → key; unknown text → other; blank → '' (keep)
  const typeKey = (v) => { v = String(v == null ? '' : v).trim(); if (!v) return ''; const k = Object.entries(STAFF_TYPES).find(([key, l]) => l === v || key === v); return k ? k[0] : 'other'; };
  // a phone cell → 10 digits (Excel drops the leading 0 of a number cell)
  const phoneDigits = (v) => { const d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length === 9 ? '0' + d : d; };
  root.HR = { STAFF_TYPES, fyOf, retireFY, retireDate, timeLeft, yearsSince, isoDate, typeKey, phoneDigits };
})(typeof window !== 'undefined' ? window : globalThis);
