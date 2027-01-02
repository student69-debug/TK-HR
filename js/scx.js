// School Connex exports (time SCX_314, leave SCX_122) → rows, and SCX code → registry suggestions.
// Pure: string[][] from UI.readSheet in, plain objects out; no DOM, no Store, no network.
(function () {
  'use strict';
  const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const cell = (r, k) => String((r && r[k]) ?? '').trim();
  const iso = (y, m, d) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : '';
  };
  // "1 ธันวาคม 2569", optionally followed by a note in brackets (weekend / holiday rows)
  const DAY = /^(\d{1,2})\s+([ก-๙]+)\s+(\d{4})(\s*\(.*\))?$/;
  const DATEISH = new RegExp(`^\\d+\\s+(${MONTHS.join('|')})`);  // meant as a date, whatever follows
  function thaiDate(s) {
    const m = DAY.exec(String(s ?? '').trim());
    if (!m) return '';
    const mo = MONTHS.indexOf(m[2]) + 1;
    return mo ? iso(m[3] - 543, mo, +m[1]) : '';
  }
  function dmy(s) {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s ?? '').trim());
    return m ? iso(+m[3], +m[2], +m[1]) : '';
  }

  function detect(rows) {
    const head = rows.slice(0, 20);
    const has = (word) => head.some((r) => r.some((c) => String(c).includes(word)));
    // leave first: a leave file's free text can mention เวลาเข้า
    return has('ประเภทการลา') ? 'leave' : has('เวลาเข้า') ? 'time' : null;
  }

  // columns from the header row of the time file; the fixed places are the fallback
  function timeCols(rows) {
    const col = { i: 4, di: 7, o: 10, do: 12 };
    const head = rows.slice(0, 20).map((r) => r.map((c) => String(c).trim())).find((r) => r.includes('เวลาเข้า') && r.includes('เวลาออก'));
    if (head) {
      col.i = head.indexOf('เวลาเข้า');
      col.o = head.indexOf('เวลาออก');
      const dev = head.map((c, k) => (c === 'เครื่องสแกน' ? k : -1)).filter((k) => k >= 0);
      col.di = dev.find((k) => k > col.i && k < col.o) ?? col.di;
      col.do = dev.find((k) => k > col.o) ?? col.do;
    }
    col.lm = col.i + 1;
    return col;
  }
  // "07:41 น." → "07:41"; "-" or blank → null; anything else → undefined (bad)
  function clock(s) {
    if (s === '' || s === '-') return null;
    const m = /^(\d{1,2}):(\d{2})\s*(น\.)?$/.exec(s);
    return m && +m[1] < 24 && +m[2] < 60 ? m[1].padStart(2, '0') + ':' + m[2] : undefined;
  }
  const device = (s) => (s === '' || s === '-' ? null : s.slice(0, 60));

  function parseTime(rows) {
    const col = timeCols(rows);
    const codes = new Map(), seen = new Set();
    const out = [], skipped = [];
    let d1 = '', d2 = '', dp = '', cur = null;
    rows.forEach((r, k) => {
      const a = cell(r, 0);
      const skip = (why) => skipped.push({ row: k + 1, why });
      if (/^\d{5}$/.test(a)) {
        if (!codes.has(a)) codes.set(a, { c: a, n: cell(r, 1), dp, f: '', l: '' });
        cur = codes.get(a);
        return;
      }
      if (/^(แผนก|กลุ่มสาระ)/.test(a)) { dp = a; cur = null; return; }
      if (!DAY.test(a)) {
        if (DATEISH.test(a)) return skip('รูปแบบวันที่ไม่ถูกต้อง');
        if (/^\d/.test(a)) { cur = null; skip('รหัสไม่ถูกต้อง'); }  // its days must not go to the person above
        return;
      }
      const d = thaiDate(a);
      if (!d) return skip('วันที่ไม่ถูกต้อง');
      if (!cur) return skip('ไม่พบรหัสของแถววันนี้');
      if (!d1 || d < d1) d1 = d;
      if (!d2 || d > d2) d2 = d;
      if (!cur.f || d < cur.f) cur.f = d;
      if (!cur.l || d > cur.l) cur.l = d;
      const i = clock(cell(r, col.i)), o = clock(cell(r, col.o));
      if (i === undefined || o === undefined) return skip('เวลาไม่ถูกต้อง');
      const late = cell(r, col.lm);
      const lm = late === '' || late === '-' ? null : /^\d+$/.test(late) && +late <= 600 ? +late : undefined;
      if (lm === undefined) return skip('นาทีที่สายไม่ถูกต้อง');
      if (!i && !o) return;
      if (seen.has(cur.c + d)) return skip('รหัสและวันที่ซ้ำในไฟล์');
      seen.add(cur.c + d);
      out.push({ c: cur.c, d, i, lm, o, di: device(cell(r, col.di)), do: device(cell(r, col.do)) });
    });
    return { d1, d2, codes: [...codes.values()], rows: out, skipped };
  }

  // column 8 (รายละเอียดเพิ่มเติม) can hold illness details: it is never read
  function parseLeave(rows) {
    const out = [], skipped = [];
    let d1 = '', d2 = '', code = '';
    for (const r of rows.slice(0, 8)) {
      const m = /ข้อมูล ณ วันที่\s*(\d{1,2}\s+[ก-๙]+\s+\d{4})\s*ถึง\s*(\d{1,2}\s+[ก-๙]+\s+\d{4})/.exec(r.join(' '));
      if (m) { d1 = thaiDate(m[1]); d2 = thaiDate(m[2]); break; }
    }
    rows.forEach((r, k) => {
      const a = cell(r, 0);
      const person = /^(\d{5})\s+/.exec(a);
      if (person) { code = person[1]; return; }
      if (/^(แผนก|กลุ่มสาระ)/.test(a)) { code = ''; return; }
      if (!/^\d/.test(a)) return;
      const skip = (why) => skipped.push({ row: k + 1, why });
      // neither a person nor a numbered leave: later leaves must not go to the person above
      if (!/^\d+$/.test(a) || !cell(r, 7)) { code = ''; return skip('รหัสหรือแถวใบลาไม่ถูกต้อง'); }
      if (!code) return skip('ไม่พบรหัสของใบลานี้');
      const from = dmy(cell(r, 4)), to = dmy(cell(r, 5));
      if (!from || !to || to < from) return skip('วันที่ลาไม่ถูกต้อง');
      const amt = /^(\d+(?:\.\d+)?)\s*(วัน|ชั่วโมง)$/.exec(cell(r, 6));
      if (!amt) return skip('จำนวนวันลาไม่ถูกต้อง');
      out.push({
        c: code, form: cell(r, 1), d1: from, d2: to, amt: +amt[1], unit: amt[2] === 'วัน' ? 'day' : 'hour',
        kind: cell(r, 7), proof: cell(r, 9) === 'มี', filed: dmy(cell(r, 12)) || null, appr: dmy(cell(r, 15)) || null,
        by: cell(r, 16).slice(0, 300),
      });
    });
    return { d1, d2, rows: out, skipped };
  }

  // manual daily paste (one line per person-day, date first):
  // วันที่-รหัส(5 หลัก)-เวลามา-เครื่องเข้า-เวลากลับ-เครื่องออก-ประเภทการลา-[รายละเอียด(ไม่อ่าน)]
  // separator tab (from a sheet) else | else - (ISO yyyy-mm-dd at the start stays intact when splitting by -); a header line on row 1 is skipped.
  // late is computed here from เวลามา vs 08:00 (the paste has no late field). The detail column is never read.
  function patDate(s) {
    s = String(s ?? '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (!m) return '';
    const y = +m[3];
    return iso(y >= 2400 ? y - 543 : y, +m[2], +m[1]);
  }
  const lateFrom = (hhmm) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
    return m ? Math.min(600, Math.max(0, +m[1] * 60 + +m[2] - 480)) : 0;
  };
  const splitPat = (line) => {
    if (line.includes('\t')) return line.split('\t');
    if (line.includes('|')) return line.split('|');
    const m = /^(\d{4}-\d{2}-\d{2})\s*-(.*)$/.exec(line);
    return m ? [m[1], ...m[2].split('-')] : line.split('-');
  };
  function parsePattern(text) {
    const out = [], skipped = [], seen = new Set();
    const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    lines.forEach((line, k) => {
      const skip = (why) => skipped.push({ row: k + 1, why });
      const p = splitPat(line).map((s) => s.trim());
      const d = patDate(p[0]);
      if (!d) { if (k > 0) skip('วันที่ไม่ถูกต้อง'); return; }  // a header line on the first row is skipped silently
      const c = p[1];
      if (!/^\d{5}$/.test(c)) return skip('รหัสไม่ถูกต้อง (ต้อง 5 หลัก)');
      const i = clock(p[2] ?? ''), o = clock(p[4] ?? '');
      if (i === undefined || o === undefined) return skip('เวลาไม่ถูกต้อง (ใช้ HH:MM)');
      const lk = String(p[6] ?? '').slice(0, 60).trim();
      if (!i && !o && !lk) return skip('ไม่มีทั้งเวลาและการลา');
      if (seen.has(c + d)) return skip('รหัสและวันที่ซ้ำกัน');
      seen.add(c + d);
      const row = { c, d };
      if (i) { row.i = i; row.lm = lateFrom(i); }
      if (o) row.o = o;
      const di = device(p[3] ?? ''), dout = device(p[5] ?? '');
      if (di) row.di = di;
      if (dout) row.do = dout;
      if (lk) row.lk = lk;
      out.push(row);
    });
    return { rows: out, skipped, codes: [...new Set(out.map((r) => r.c))].map((c) => ({ c, n: '', dp: '' })) };
  }

  const PREFIX = /^(ว่าที่\s*(ร้อยตรี|ร\.\s*ต\.)\s*(\(หญิง\)|หญิง)?|นางสาว|นาง|นาย|น\.ส\.|ดร\.|(mrs|mr|miss|ms)(?![a-z])\.?)\s*/i;
  function norm(name, strip = true) {
    return String(name ?? '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
      .replace(strip ? PREFIX : '', '').replace(/^ครู /, '')
      .toLowerCase().normalize('NFC')
      .replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, '$1\u0E33').replace(/เเ/g, 'แ')
      .replace(/\./g, '').replace(/\s+/g, ' ').trim();
  }

  // same four passes as the 1 Jan 2027 hash check; a later pass only sees what is still unmatched
  function suggest(codes, people) {
    const res = new Map();
    const linked = new Map(people.filter((p) => p.scx_code).map((p) => [p.scx_code, p.id]));
    for (const { c } of codes) if (linked.has(c)) res.set(c, { c, id: linked.get(c), how: 'linked', ids: [] });
    let left = codes.filter((x) => !res.has(x.c)).map((x) => ({ c: x.c, name: norm(x.n) }));
    let free = people.filter((p) => !p.scx_code).map((p) => {
      // strip only a real prefix: without the prefix column, "นาง…" at the front is part of the first name
      const pre = String(p.prefix || '').trim();
      return { id: p.id, name: norm(`${pre} ${p.first_name || ''} ${p.last_name || ''}`, !!pre) };
    });
    const group = (list, key) => {
      const m = new Map();
      for (const x of list) {
        const k = key(x.name);
        if (k) m.set(k, [...(m.get(k) || []), x]);
      }
      return m;
    };
    const words = (n) => n.split(' ');
    const passes = [
      ['exact', (n) => n],
      ['parts', (n) => (words(n).length > 1 ? words(n)[0] + ' ' + words(n).at(-1) : '')],
      ['first', (n) => words(n)[0]],
      ['last', (n) => (words(n).length > 1 ? words(n).at(-1) : '')],
    ];
    for (const [how, key] of passes) {
      const byCode = group(left, key), byPerson = group(free, key), used = new Set();
      for (const [k, cs] of byCode) {
        const ps = byPerson.get(k) || [];
        if (how === 'exact' && ps.length > 1) {  // the same person twice in the registry: someone has to choose
          for (const x of cs) res.set(x.c, { c: x.c, id: null, how: 'dup', ids: ps.map((p) => p.id) });
        } else if (cs.length === 1 && ps.length === 1) {
          res.set(cs[0].c, { c: cs[0].c, id: ps[0].id, how, ids: [] });
        } else continue;
        ps.forEach((p) => used.add(p.id));
      }
      left = left.filter((x) => !res.has(x.c));
      free = free.filter((p) => !used.has(p.id));
    }
    return codes.map(({ c }) => res.get(c) || { c, id: null, how: 'none', ids: [] });
  }

  window.SCX = { detect, thaiDate, dmy, parseTime, parseLeave, parsePattern, norm, suggest };
})();
