/* TK HR — มา-ลา-สาย from School Connex, tabs of งานการลา (js/leave.js calls Attend.tab).
   scx-import: the leave job picks the time export and / or the leave export; the browser parses them (js/scx.js), shows what will
   change, and the database replaces those days / leaves (hr_scx_import_*). Every value from a file or the database goes through esc(). */
(function () {
  const { esc, icon, fmtDate, toast } = UI;
  const LIMIT = { rows: 3000, days: 62, span: 400, leaves: 1000, codes: 2000 };  // the limits of hr_scx_import_scans / _leaves
  const WORD = 'ยืนยัน';
  const NOT_SCX = 'ไฟล์นี้ไม่ใช่รายงานของ School Connex';
  const dateTh = (d) => (d ? fmtDate(d + 'T00:00:00') : '—');
  const rangeTh = (x) => `${dateTh(x.d1)} – ${dateTh(x.d2)}`;
  const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const spanOf = (x) => (Date.parse(x.d2) - Date.parse(x.d1)) / 864e5;
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const errText = (e) => (e && e.message) || String(e);

  /* ---- what the import would do ---- */
  // the parts of a leave that hr_scx_import_leaves builds its key from; identical rows are counted (the key's n)
  const leaveKey = (c, d1, d2, form, kind, amt, filed) => [c, d1, d2, form, kind, Number(amt).toFixed(2), filed || ''].join('|');
  // stored leaves the import removes: start OR end inside the file's range, and no row of the file left to keep them
  function removals(leave, stored) {
    const left = new Map();
    for (const r of leave.rows) { const k = leaveKey(r.c, r.d1, r.d2, r.form, r.kind, r.amt, r.filed); left.set(k, (left.get(k) || 0) + 1); }
    const inside = (d) => d >= leave.d1 && d <= leave.d2;
    let n = 0;
    for (const x of stored) {
      if (!inside(x.d1) && !inside(x.d2)) continue;
      const k = leaveKey(x.code, x.d1, x.d2, x.form, x.kind, x.amt, x.filed_on);
      if (left.get(k) > 0) left.set(k, left.get(k) - 1); else n++;
    }
    return n;
  }
  const skippedOf = (parsed) => [['เวลา', parsed.time], ['ใบลา', parsed.leave]].flatMap(([file, p]) => (p ? p.skipped.map((s) => ({ file, ...s })) : []));

  // parsed {time, leave} (either may be missing); existing {codesInRange [codes], lastDay, leavesInRange [stored leaves]}
  function guard(parsed, existing) {
    const warn = [];
    const t = parsed.time;
    if (t) {
      const known = existing.codesInRange.length;
      if (t.codes.length < known * 0.9) warn.push(`ไฟล์เวลามี ${fmt(t.codes.length)} คน แต่ข้อมูลเดิมช่วงนี้มี ${fmt(known)} คน · ส่งออกแบบทุกแผนกหรือยัง (เวลาเดิมในช่วงวันที่นี้จะถูกแทนที่ทั้งหมด)`);
      if (existing.lastDay && t.d2 < existing.lastDay) warn.push(`ไฟล์เวลาสิ้นสุด ${dateTh(t.d2)} เก่ากว่าข้อมูลล่าสุดในระบบ (${dateTh(existing.lastDay)})`);
      if (!t.rows.length) warn.push('ไฟล์เวลาไม่มีการสแกนเลย · เวลาเดิมในช่วงวันที่นี้จะถูกลบ');
    }
    if (parsed.leave) {
      const gone = removals(parsed.leave, existing.leavesInRange);
      if (gone > 5) warn.push(`จะลบใบลาเดิม ${fmt(gone)} ใบ ที่ไม่มีในไฟล์นี้ (ระบบถือว่ายกเลิกใน School Connex แล้ว)`);
    }
    const sk = skippedOf(parsed).length;
    if (sk) warn.push(`มี ${fmt(sk)} แถวที่อ่านไม่ได้และจะไม่ถูกนำเข้า (ดูตารางด้านล่าง)`);
    return { warn, needTyped: warn.length > 0 };
  }

  /* ---- scans in day ranges: each call replaces its d1..d2, so a part is whole days and the parts cover the file ---- */
  function chunks(time) {
    const byDay = new Map();
    for (const r of time.rows) { if (!byDay.has(r.d)) byDay.set(r.d, []); byDay.get(r.d).push(r); }
    const parts = [];
    let cur = null;
    for (let d = time.d1; d <= time.d2; d = addDays(d, 1)) {
      const day = byDay.get(d) || [];
      if (day.length > LIMIT.rows) throw new Error(`วันที่ ${dateTh(d)} มีมากกว่า 3,000 แถว นำเข้าไม่ได้`);
      if (!cur || cur.rows.length + day.length > LIMIT.rows || spanOf({ d1: cur.d1, d2: d }) > LIMIT.days) parts.push(cur = { d1: d, d2: d, rows: [] });
      cur.d2 = d;
      cur.rows.push(...day);
    }
    // a person's first / last day stays inside the part (the database would stretch it); no day at all = sent with every part
    for (const p of parts) p.codes = time.codes.filter((c) => !c.f || (c.f <= p.d2 && c.l >= p.d1))
      .map((c) => (c.f ? { ...c, f: c.f > p.d1 ? c.f : p.d1, l: c.l < p.d2 ? c.l : p.d2 } : c));
    return parts;
  }

  // throws the reason a file cannot be sent at all
  function validate(parsed) {
    const { time, leave } = parsed;
    if (time) {
      if (!time.d1) throw new Error('ไม่พบวันที่ในไฟล์เวลา');
      if (spanOf(time) > LIMIT.span) throw new Error('ช่วงวันที่ของไฟล์เวลาเกิน 400 วัน · ส่งออกจาก School Connex ช่วงสั้นลง');
      if (time.codes.length > LIMIT.codes) throw new Error('ไฟล์เวลามีรายชื่อเกิน 2,000 คน');
      chunks(time);
    }
    if (leave) {
      if (!leave.d1 || !leave.d2 || leave.d2 < leave.d1) throw new Error('ไม่พบช่วงวันที่ "ข้อมูล ณ วันที่ … ถึง …" ในไฟล์ใบลา');
      if (spanOf(leave) > LIMIT.span) throw new Error('ช่วงวันที่ของไฟล์ใบลาเกิน 400 วัน · ส่งออกจาก School Connex ช่วงสั้นลง');
      if (leave.rows.length > LIMIT.leaves) throw new Error('ไฟล์ใบลามีเกิน 1,000 ใบ · ส่งออกช่วงสั้นลง');
    }
  }

  /* ---- the check card ---- */
  const kv = (label, value) => `<div class="kv"><span class="muted">${esc(label)}</span><b>${esc(value)}</b></div>`;
  const table = (heads, rows) => `<div class="tbl-wrap"><table class="tbl"><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  function unlinked(parsed, existing) {
    const linked = new Set(existing.linked || []);
    const all = new Map();
    if (parsed.time) parsed.time.codes.forEach((c) => all.set(c.c, [c.c, c.n, c.dp]));
    if (parsed.leave) parsed.leave.rows.forEach((r) => { if (!all.has(r.c)) all.set(r.c, [r.c, '', '']); });
    return [...all.values()].filter(([c]) => !linked.has(c));
  }
  function checkHtml(parsed, existing) {
    const { time, leave } = parsed;
    const g = guard(parsed, existing);
    const sk = skippedOf(parsed), un = unlinked(parsed, existing);
    let out = '';
    if (time) {
      const scans = time.rows.reduce((n, r) => n + (r.i ? 1 : 0) + (r.o ? 1 : 0), 0);
      out += `<h4>ไฟล์เวลาเข้า-ออก</h4><div class="kv-grid hr-kv-dialog">${kv('ช่วงวันที่', rangeTh(time))}${kv('บุคลากร', fmt(time.codes.length) + ' คน')}
        ${kv('แถวที่มีการสแกน (คน-วัน)', fmt(time.rows.length) + ' แถว')}${kv('จำนวนครั้งที่สแกน', fmt(scans) + ' ครั้ง')}${kv('มาสาย', fmt(time.rows.filter((r) => r.lm > 0).length) + ' ครั้ง')}</div>`;
    }
    if (leave) {
      const groups = new Map();
      leave.rows.forEach((r) => { const k = r.kind + '\n' + r.form; groups.set(k, (groups.get(k) || 0) + 1); });
      out += `<h4>ไฟล์ใบลา</h4><div class="kv-grid hr-kv-dialog">${kv('ช่วงวันที่', rangeTh(leave))}${kv('ใบลา', fmt(leave.rows.length) + ' ใบ')}
        ${kv('ใบลาเดิมที่จะถูกลบ', fmt(removals(leave, existing.leavesInRange)) + ' ใบ')}</div>
        ${groups.size ? table(['ประเภทการลา', 'รูปแบบ', 'จำนวนใบ'], [...groups].sort().map(([k, n]) => [...k.split('\n'), fmt(n)])) : ''}`;
    }
    out += un.length ? `<div class="notice warn">${icon('link', 'i16')}<span>ยังไม่จับคู่กับทะเบียนบุคลากร <b>${fmt(un.length)}</b> รหัส (นำเข้าได้ก่อน) · <a href="#/leave?tab=scx-link">ไปหน้าจับคู่รหัส</a></span></div>
      ${table(['รหัส', 'ชื่อในไฟล์', 'แผนก / กลุ่มสาระ'], un)}` : `<p class="muted small">ทุกรหัสในไฟล์จับคู่กับทะเบียนแล้ว</p>`;
    if (sk.length) out += `<h4>แถวที่ข้าม</h4>${table(['ไฟล์', 'แถวที่', 'เหตุผล'], sk.map((s) => [s.file, s.row, s.why]))}`;
    out += g.warn.map((w) => `<div class="notice warn">${icon('triangle-alert', 'i16')}<span>${esc(w)}</span></div>`).join('');
    if (g.needTyped) out += `<div class="field"><label for="scx-typed">ตรวจคำเตือนแล้วยังต้องการนำเข้า ให้พิมพ์คำว่า "${WORD}"</label><input class="input" id="scx-typed" name="scx-typed" autocomplete="off"></div>`;
    return `<div class="card"><div class="card-head"><h3>${icon('list-checks', 'i16')} ตรวจก่อนนำเข้า</h3></div><div class="card-body">${out}
      <p><button type="button" class="btn green" data-action="scx-confirm"${g.needTyped ? ' disabled' : ''}>${icon('upload', 'i16')} ยืนยันนำเข้า</button></p></div></div>`;
  }

  async function loadExisting(parsed) {
    const r = parsed.time || parsed.leave;
    const [sum, stored] = await Promise.all([Store.scxSummary(r.d1, r.d2), parsed.leave ? Store.scxLeavesInRange(parsed.leave.d1, parsed.leave.d2) : []]);
    return { codesInRange: sum.people.filter((p) => p.counted > 0).map((p) => p.code), linked: sum.people.filter((p) => p.linked).map((p) => p.code),
      lastDay: sum.last_day, leavesInRange: stored };
  }

  // scans first (part by part), then every leave in one call
  async function send(parsed, progress) {
    const out = { rows: 0, leaves: null };
    const parts = parsed.time ? chunks(parsed.time) : [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      progress(`กำลังบันทึกเวลา ช่วงที่ ${i + 1} จาก ${parts.length} (${rangeTh(p)})…`);
      out.rows += (await Store.scxImportScans(p.d1, p.d2, p.rows, p.codes)).rows;
    }
    if (parsed.leave) {
      progress('กำลังบันทึกใบลา…');
      out.leaves = await Store.scxImportLeaves(parsed.leave.d1, parsed.leave.d2, parsed.leave.rows);
    }
    return out;
  }

  /* ---- the tab ---- */
  let ready = null, picked = 0;  // the checked files waiting for "ยืนยันนำเข้า"; the newest file choice wins
  const notice = (tone, ic, html) => `<div class="notice ${tone}">${icon(ic, 'i16')}<span>${html}</span></div>`;
  const el = (id) => document.getElementById(id);
  function show(id, html) {
    const box = el(id);
    if (!box) return;
    box.innerHTML = html;
    if (window.lucide) window.lucide.createIcons();
  }

  async function read(files) {
    if (files.length > 2) throw new Error('เลือกได้ไม่เกิน 2 ไฟล์ (เวลา 1 ไฟล์ และใบลา 1 ไฟล์)');
    const parsed = {};
    for (const file of files) {
      let rows, kind;
      try { rows = await UI.readSheet(file); kind = SCX.detect(rows); } catch (e) { kind = null; }
      if (!kind) { toast(NOT_SCX); return null; }
      if (parsed[kind]) throw new Error('เลือกได้อย่างละ 1 ไฟล์ (เวลา และใบลา)');
      parsed[kind] = kind === 'time' ? SCX.parseTime(rows) : SCX.parseLeave(rows);
    }
    return parsed;
  }

  async function choose(files) {
    const mine = ++picked;
    ready = null;
    show('scx-result', '');
    show('scx-check', files.length ? notice('', 'loader', 'กำลังตรวจไฟล์…') : '');
    if (!files.length) return;
    try {
      const parsed = await read(files);
      if (!parsed) { if (mine === picked) show('scx-check', ''); return; }
      validate(parsed);
      const existing = await loadExisting(parsed);
      if (mine !== picked) return;
      ready = { parsed, needTyped: guard(parsed, existing).needTyped };
      show('scx-check', checkHtml(parsed, existing));
    } catch (e) { if (mine === picked) show('scx-check', notice('danger', 'circle-alert', esc(errText(e)))); }
  }

  function historyTable(list) {
    if (!list.length) return UI.empty('ยังไม่เคยนำเข้า', 'history');
    return table(['เมื่อ', 'โดย', 'ข้อมูล', 'ช่วงวันที่', 'แถว', 'คน', 'ลบ'],
      list.map((x) => [fmtDate(x.at, true), x.by_name || '—', x.kind === 'scan' ? 'เวลาเข้า-ออก' : 'ใบลา', rangeTh(x), fmt(x.rows), fmt(x.people), fmt(x.removed)]));
  }

  async function confirmImport() {
    const job = ready;
    if (!job) return;
    const typed = el('scx-typed');
    if (job.needTyped && (!typed || typed.value.trim() !== WORD)) { toast(`ยังไม่ได้พิมพ์คำว่า "${WORD}"`); return; }
    ready = null;
    const file = el('scx-file'), { time, leave } = job.parsed;
    if (file) file.disabled = true;
    const progress = (text) => show('scx-result', notice('', 'loader', esc(text)));
    show('scx-check', '');
    try {
      const done = await send(job.parsed, progress);
      let saved = [];
      if (time) {
        // read back what the database now holds for these days
        progress('กำลังตรวจข้อมูลที่บันทึก…');
        let people = '—';
        try { people = fmt((await Store.scxSummary(time.d1, time.d2)).people.filter((p) => p.counted > 0).length); } catch (e) { toast('อ่านข้อมูลกลับไม่ได้: ' + errText(e)); }
        saved.push(`เวลา ${esc(rangeTh(time))} · บันทึกแล้ว: <b>${esc(people)}</b> คน · <b>${fmt(done.rows)}</b> แถว (ในไฟล์: ${fmt(time.codes.length)} คน · ${fmt(time.rows.length)} แถว)`);
      }
      if (leave) {
        const r = done.leaves;
        saved.push(`ใบลา ${esc(rangeTh(leave))} · บันทึกแล้ว: ใหม่ <b>${fmt(r.added)}</b> · เดิม <b>${fmt(r.kept)}</b> · ลบ <b>${fmt(r.removed)}</b> (ในไฟล์: ${fmt(leave.rows.length)} ใบ)`);
      }
      show('scx-result', notice('success', 'circle-check', saved.join('<br>')));
      toast('นำเข้าแล้ว');
    } catch (e) {
      show('scx-result', notice('danger', 'circle-alert', `นำเข้าไม่สำเร็จ: ${esc(errText(e))}<br>บางช่วงอาจบันทึกไปแล้ว · เลือกไฟล์เดิมแล้วนำเข้าซ้ำได้`));
    }
    if (file) { file.disabled = false; file.value = ''; }
    try { show('scx-history', historyTable(await Store.scxImports())); } catch (e) { /* the list stays as it was */ }
  }

  async function importTab() {
    ready = null;
    picked++;
    const list = await Store.scxImports();
    const html = `<div class="card"><div class="card-head"><h3>${icon('upload', 'i16')} นำเข้าจาก School Connex</h3></div><div class="card-body">
        ${Store.scxMissing ? notice('warn', 'database', 'ฐานข้อมูลยังไม่ได้ติดตั้งระบบมา-ลา-สาย') : ''}
        <div class="field"><label for="scx-file">ไฟล์เวลาเข้า-ออก และ / หรือไฟล์ใบลา (.xlsx เลือกพร้อมกันได้ 2 ไฟล์)</label><input class="input" type="file" id="scx-file" accept=".xlsx" multiple></div>
        <p class="muted small">ส่งออกจาก School Connex แบบทุกแผนก ช่วงต้นเดือนถึงวันนี้ นำเข้าซ้ำได้</p></div></div>
      <div id="scx-check"></div><div id="scx-result" role="status" aria-live="polite"></div>
      <div class="card"><div class="card-head"><h3>${icon('history', 'i16')} การนำเข้าล่าสุด</h3></div><div id="scx-history">${historyTable(list)}</div></div>`;
    const after = () => {
      const file = el('scx-file');
      file.addEventListener('change', () => choose([...file.files]));
      el('scx-check').addEventListener('input', (e) => {
        const btn = el('scx-check').querySelector('[data-action="scx-confirm"]');
        if (e.target.id === 'scx-typed' && btn) btn.disabled = e.target.value.trim() !== WORD;
      });
    };
    return { html, after };
  }

  // {html, after} for the tabs att, att-all, scx-import, scx-link (js/leave.js decides who sees which)
  async function tab(q) {
    if (q.tab === 'scx-import') return importTab();
    return { html: `<div class="card">${UI.empty('กำลังจัดทำ', 'hammer')}</div>` };
  }

  const ACTIONS = { 'scx-confirm': () => confirmImport() };

  window.Attend = { tab, ACTIONS, _test: { guard, removals, chunks, validate, checkHtml, send } };
})();
