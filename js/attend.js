/* TK HR — มา-ลา-สาย from School Connex, tabs of งานการลา (js/leave.js calls Attend.tab).
   scx-import: the leave job picks the time export and / or the leave export; the browser parses them (js/scx.js), shows what will
   change, and the database replaces those days / leaves (hr_scx_import_*).
   scx-link: SCX code → registry person (hr_scx_link), "ไม่ต้องสแกน" (hr_scx_exempt), off days (hr_scx_offday_*).
   Every value from a file or the database goes through esc(). */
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
  // warn = needs the typed word; info = advice only (hr_scx_open_day: a day imported on that same day stays "ยังไม่ครบ" until a later import covers it)
  function guard(parsed, existing, today = bkk()) {
    const warn = [], info = [];
    const t = parsed.time;
    if (t) {
      if (t.d2 >= today) info.push(`ไฟล์เวลาสิ้นสุดวันนี้ (${dateTh(t.d2)}) · วันนี้จะขึ้น "ข้อมูลวันนี้ยังไม่ครบ" ไม่นับเป็นลืมสแกนออกหรือไม่พบการสแกน จนกว่าจะนำเข้าไฟล์ที่ครอบคลุมวันนี้อีกครั้ง · ครั้งหน้าให้ส่งออกเริ่มจากวันนี้`);
      if (existing.lastDay && t.d1 > existing.lastDay) info.push(`ไฟล์เวลาเริ่ม ${dateTh(t.d1)} หลังวันที่นำเข้าล่าสุด (${dateTh(existing.lastDay)}) · ให้ส่งออกเริ่มจากวันที่นำเข้าล่าสุด (ทับ 1 วัน) เพื่อให้วันนั้นครบ และไม่มีวันที่ขาดหาย`);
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
    return { warn, info, needTyped: warn.length > 0 };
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
  function checkHtml(parsed, existing, today = bkk()) {
    const { time, leave } = parsed;
    const g = guard(parsed, existing, today);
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
    out += g.info.map((w) => `<div class="notice">${icon('info', 'i16')}<span>${esc(w)}</span></div>`).join('');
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
      await UI.loadXlsx();  // a network failure says so itself, not "not a School Connex file"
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
        saved.push(`เวลา ${esc(rangeTh(time))} · ในระบบช่วงนี้มี <b>${esc(people)}</b> คน · <b>${fmt(done.rows)}</b> แถว (ในไฟล์: ${fmt(time.codes.length)} คน · ${fmt(time.rows.length)} แถว)`);
      }
      if (leave) {
        const r = done.leaves;
        saved.push(`ใบลา ${esc(rangeTh(leave))} · บันทึกแล้ว: ใหม่ <b>${fmt(r.added)}</b> · เดิม <b>${fmt(r.kept)}</b> · ลบ <b>${fmt(r.removed)}</b> (ในไฟล์: ${fmt(leave.rows.length)} ใบ)`);
      }
      show('scx-result', notice('success', 'circle-check', saved.join('<br>')));
      toast('นำเข้าแล้ว');
    } catch (e) {
      toast('นำเข้าไม่สำเร็จ: ' + errText(e));  // the person may have left the tab during a multi-part import
      show('scx-result', notice('danger', 'circle-alert', `นำเข้าไม่สำเร็จ: ${esc(errText(e))}<br>บางช่วงอาจบันทึกไปแล้ว · เลือกไฟล์เดิมแล้วนำเข้าซ้ำได้`));
    }
    if (file) { file.disabled = false; file.value = ''; }
    try { show('scx-history', historyTable(await Store.scxImports())); } catch (e) { /* the list stays as it was */ }
  }

  async function importTab() {
    ready = null;
    picked++;
    const list = await Store.scxImports();
    const last = list.filter((x) => x.kind === 'scan').map((x) => x.d2).sort().pop();
    const html = `<div class="card"><div class="card-head"><h3>${icon('upload', 'i16')} นำเข้าจาก School Connex</h3></div><div class="card-body">
        ${Store.scxMissing ? notice('warn', 'database', 'ฐานข้อมูลยังไม่ได้ติดตั้งระบบมา-ลา-สาย') : ''}
        <div class="field"><label for="scx-file">ไฟล์เวลาเข้า-ออก และ / หรือไฟล์ใบลา (.xlsx เลือกพร้อมกันได้ 2 ไฟล์)</label><input class="input" type="file" id="scx-file" accept=".xlsx" multiple></div>
        <p class="muted small">ส่งออกจาก School Connex แบบทุกแผนก ${last ? `เริ่มจากวันที่นำเข้าล่าสุด (<b>${esc(dateTh(last))}</b> · ทับ 1 วัน)` : 'ช่วงต้นเดือน'} ถึงวันนี้ นำเข้าซ้ำได้ · วันที่ส่งออกระหว่างวันจะขึ้น "ข้อมูลวันนี้ยังไม่ครบ" จนกว่าจะนำเข้าครั้งถัดไป</p></div></div>
      <div id="scx-check"></div><div id="scx-result" role="status" aria-live="polite"></div>
      <div class="card"><div class="card-head"><h3>${icon('clipboard-paste', 'i16')} วางข้อความรายวัน (pattern)</h3></div><div class="card-body">
        <p class="muted small">บรรทัดละ 1 คน คั่นแต่ละช่องด้วย <b>-</b> เรียงตามลำดับ: <b>วันที่-รหัส(5 หลัก)-เวลามา-เครื่องเข้า-เวลากลับ-เครื่องออก-ประเภทการลา-รายละเอียด(ไม่บันทึก)</b><br>
          ช่องไหนไม่มีให้เว้นว่างคั่นด้วย <code>-</code> ต่อกัน (หรือวางจาก Excel แบบ Tab / คั่นด้วย <code>|</code> ก็ได้) · วันที่ใช้ <code>10/11/2569</code> หรือ <code>2026-11-10</code> · มาสายคำนวณจาก 08:00 ให้อัตโนมัติ · ควรวางให้ครบทุกคนของวันนั้น (คนที่ไม่อยู่ในรายการจะถือว่าไม่พบการสแกน)</p>
        <p class="muted small"><b>ตัวอย่าง:</b>
          <code>10/11/2569-69001-07:55-ประตู1-16:20-ประตู1</code> (มาปกติ) ·
          <code>10/11/2569-69002-08:15-ประตู1-16:30-ประตู1</code> (มาสาย) ·
          <code>10/11/2569-69003-----ลาป่วย-ไข้หวัด</code> (ลา)</p>
        <div class="field"><textarea class="textarea" id="scx-pat" rows="6" aria-label="วางข้อความรายวัน" placeholder="10/11/2569-69001-07:55-ประตู1-16:20-ประตู1
10/11/2569-69002-08:15-ประตู1-16:30-ประตู1
10/11/2569-69003-----ลาป่วย-ไข้หวัด
10/11/2569-69004-08:00-ประตู1"></textarea></div>
        <p><button type="button" class="btn blue" data-action="scx-pat-check">${icon('list-checks', 'i16')} ตรวจข้อมูล</button></p></div></div>
      <div id="scx-pat-check"></div><div id="scx-pat-result" role="status" aria-live="polite"></div>
      <div class="card"><div class="card-head"><h3>${icon('history', 'i16')} การนำเข้าล่าสุด</h3></div><div id="scx-history">${historyTable(list)}</div></div>`;
    const after = () => {
      const file = el('scx-file');
      file.addEventListener('change', () => choose([...file.files]));
      el('scx-check').addEventListener('input', (e) => {
        const btn = el('scx-check').querySelector('[data-action="scx-confirm"]');
        if (e.target.id === 'scx-typed' && btn) btn.disabled = e.target.value.trim() !== WORD;
      });
      el('scx-pat-check').addEventListener('input', (e) => {
        const btn = el('scx-pat-check').querySelector('[data-action="scx-pat-confirm"]');
        if (e.target.id === 'scx-pat-typed' && btn) btn.disabled = e.target.value.trim() !== WORD;
      });
    };
    return { html, after };
  }

  /* ---- จับคู่รหัส: SCX code → registry person, "ไม่ต้องสแกน", off days ---- */
  const KINDS = { break: 'ปิดภาคเรียน', online: 'สอนออนไลน์', event: 'งานอื่น' };
  const HOW = { exact: ['b-success', 'ชื่อตรงกัน'], parts: ['b-warning', 'ใกล้เคียง: ชื่อและสกุลตรง'], first: ['b-warning', 'ใกล้เคียง: ชื่อตรง ตรวจก่อน'],
    last: ['b-warning', 'ใกล้เคียง: สกุลตรง ตรวจก่อน'], dup: ['b-danger', 'ชื่อซ้ำในทะเบียน'], none: ['b-neutral', 'ไม่พบชื่อ'] };
  const RANK = { exact: 0, parts: 1, first: 1, last: 1, dup: 2, none: 3 };
  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const findKey = (v) => String(v || '').toLowerCase().replace(/\s+/g, '');
  const opt = (p, sel) => `<option value="${esc(p.id)}"${sel ? ' selected' : ''}>${esc(pname(p))}${p.position ? ' · ' + esc(p.position) : ''}${p.active === false ? ' (ไม่ได้ปฏิบัติงาน)' : ''}</option>`;
  let view = { free: [], people: [], offs: [], codes: [] };

  // what to send to hr_scx_link: unlinks first (the function stops at the first taken code); one person holds one code
  function pairsOf(picks) {
    const seen = new Map();
    const out = [];
    for (const { code, person } of picks) {
      if (!person) continue;
      if (seen.has(person)) throw new Error(`รหัส ${seen.get(person) || '-'} และ ${code || '-'} เลือกคนเดียวกัน · คนหนึ่งมีได้รหัสเดียว`);
      seen.set(person, code);
      out.push({ person, code });
    }
    return out.sort((a, b) => (a.code ? 1 : 0) - (b.code ? 1 : 0));
  }
  const linkError = (e) => (e && e.code === '23505' ? 'มีรหัสที่จับคู่กับคนอื่นอยู่แล้ว ชุดนี้จึงยังไม่ถูกบันทึก · ตรวจรายการล่าสุด หรือยกเลิกการจับคู่เดิมก่อน' : errText(e));

  // a row's select holds only the chosen person until it is used: hundreds of codes × hundreds of names is too much to draw at once
  function unlinkedHtml(rows) {
    const byId = new Map(view.free.map((p) => [p.id, p]));
    if (!rows.length) return UI.empty('ทุกรหัสจับคู่แล้ว (หรือยังไม่ได้นำเข้าไฟล์เวลา)', 'link');
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>เลือก</th><th>รหัส / ชื่อใน School Connex</th><th>คำแนะนำ</th><th>บุคลากรในทะเบียน</th></tr></thead><tbody>${rows.map(({ x, s }) => {
      const p = byId.get(s.id), [tone, label] = HOW[s.how];
      return `<tr data-code="${esc(x.code)}"><td><label class="check"><input type="checkbox" data-scx-tick${p && s.how === 'exact' ? ' checked' : ''} aria-label="เลือกรหัส ${esc(x.code)}"></label></td>
        <td><b>${esc(x.code)}</b> ${esc(x.name)}<div class="muted small">${esc(x.dept)}</div></td>
        <td><span class="badge ${tone}">${esc(label)}</span></td>
        <td><input class="input" type="search" data-scx-find autocomplete="off" placeholder="พิมพ์ชื่อเพื่อค้นหา" aria-label="ค้นหาชื่อสำหรับรหัส ${esc(x.code)}">
          <select class="select" data-scx-person aria-label="บุคลากรของรหัส ${esc(x.code)}"><option value="">— เลือกชื่อ —</option>${p ? opt(p, true) : ''}</select>
          <span class="muted small" data-scx-count></span></td></tr>`;
    }).join('')}</tbody></table></div>
    <p><button type="button" class="btn green" data-action="scx-link-confirm">${icon('link', 'i16')} ยืนยันที่เลือก <span id="scx-n"></span></button></p>`;
  }
  function linkedHtml(codes, people) {
    const names = new Map(codes.map((x) => [x.code, x.name]));
    const list = people.filter((p) => p.scx_code).sort((a, b) => a.scx_code.localeCompare(b.scx_code));
    if (!list.length) return UI.empty('ยังไม่มีรหัสที่จับคู่', 'link-2-off');
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>รหัส</th><th>ชื่อในทะเบียน</th><th>ชื่อใน School Connex</th><th>ไม่ต้องสแกน</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>${list.map((p) => `<tr>
      <td>${esc(p.scx_code)}</td><td>${esc(pname(p))}${p.active === false ? ' <span class="badge b-neutral">ไม่ได้ปฏิบัติงาน</span>' : ''}</td><td>${esc(names.get(p.scx_code) || '—')}</td>
      <td><label class="check"><input type="checkbox" data-scx-exempt data-id="${esc(p.id)}"${p.scan_exempt ? ' checked' : ''} aria-label="ไม่ต้องสแกน ${esc(pname(p))}"> <span>ไม่ต้องสแกน</span></label></td>
      <td><button type="button" class="btn sm ghost" data-action="scx-unlink" data-id="${esc(p.id)}">${icon('link-2-off', 'i16')} ยกเลิกการจับคู่</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  // read only: the same name twice in the registry; the row with the Student Life account is the one to keep
  function dupHtml(dups, codes, people) {
    if (!dups.length) return '';
    const byId = new Map(people.map((p) => [p.id, p])), names = new Map(codes.map((x) => [x.code, x.name]));
    const items = dups.map((s) => {
      const rows = s.ids.map((id) => byId.get(id)).filter(Boolean);
      const keep = rows.filter((p) => p.user_id).length === 1;
      return `<li><b>${esc(s.c)}</b> ${esc(names.get(s.c) || '')} · ${keep ? 'เก็บแถวที่มีบัญชี Student Life' : '<b>ให้ผู้ดูแลเลือก</b>'}<ul>${rows.map((p) => `<li>
        <a href="#/people?q=${encodeURIComponent(`${p.first_name || ''} ${p.last_name || ''}`.trim())}">${esc(pname(p))}</a> <span class="muted small">${p.user_id ? 'มีบัญชี Student Life' : 'ไม่มีบัญชี'}${p.active === false ? ' · ไม่ได้ปฏิบัติงาน' : ''}</span></li>`).join('')}</ul></li>`;
    }).join('');
    return `<div class="card"><div class="card-head"><h3>${icon('users', 'i16')} ชื่อซ้ำในทะเบียน</h3></div><div class="card-body">
      <p class="muted small">แก้ในทะเบียนประวัติให้เหลือแถวเดียว โดยเก็บแถวที่มีบัญชี Student Life ไว้ แล้วกลับมาจับคู่</p><ul>${items}</ul></div></div>`;
  }
  function offHtml(offs) {
    return `<div class="card"><div class="card-head"><h3>${icon('calendar-off', 'i16')} วันไม่ต้องสแกน</h3><button type="button" class="btn sm ghost" data-action="scx-off-add">${icon('plus', 'i16')} เพิ่ม</button></div>
      ${offs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ช่วงวันที่</th><th>ประเภท</th><th>หมายเหตุ</th><th>ผู้บันทึก</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>${offs.map((o) => `<tr>
        <td class="nowrap">${esc(rangeTh(o))}</td><td>${esc(KINDS[o.kind] || o.kind)}</td><td>${esc(o.note || '')}</td><td>${esc(o.by_name || '—')}</td>
        <td><button type="button" class="btn sm ghost" data-action="scx-off-del" data-id="${esc(o.id)}">${icon('trash-2', 'i16')} ลบ</button></td></tr>`).join('')}</tbody></table></div>` : UI.empty('ยังไม่มีวันไม่ต้องสแกน', 'calendar-off')}</div>`;
  }

  const countTicks = () => {
    const n = [...document.querySelectorAll('tr[data-code]')].filter((tr) => tr.querySelector('[data-scx-tick]').checked && tr.querySelector('[data-scx-person]').value).length;
    const box = el('scx-n');
    if (box) box.textContent = n ? `(${n} คน)` : '';
  };
  // type to filter, like แนะนำบุคลากร: one match = chosen
  function fill(tr) {
    const sel = tr.querySelector('[data-scx-person]'), q = findKey(tr.querySelector('[data-scx-find]').value), cur = sel.value;
    const hit = q ? view.free.filter((p) => findKey([pname(p), p.nick, p.position, p.dept].join(' ')).includes(q)) : view.free;
    sel.innerHTML = `<option value="">${hit.length ? '— เลือกชื่อ —' : '— ไม่พบชื่อนี้ —'}</option>${hit.map((p) => opt(p)).join('')}`;
    sel.value = q && hit.length === 1 ? hit[0].id : hit.some((p) => p.id === cur) ? cur : '';
    sel.dataset.full = q ? '' : '1';
    tr.querySelector('[data-scx-count]').textContent = q ? `พบ ${hit.length} คน` : '';
    return sel.value !== cur;
  }
  const tick = (tr) => { tr.querySelector('[data-scx-tick]').checked = !!tr.querySelector('[data-scx-person]').value; };

  function bindLink() {
    const box = el('scx-unlinked');
    if (box) {
      const full = (e) => { const s = e.target.closest('[data-scx-person]'); if (s && !s.dataset.full && !s.closest('tr').querySelector('[data-scx-find]').value) fill(s.closest('tr')); };
      box.addEventListener('focusin', full);
      box.addEventListener('pointerdown', full);
      box.addEventListener('input', (e) => { if (!e.target.matches('[data-scx-find]')) return; const tr = e.target.closest('tr'); if (fill(tr)) tick(tr); countTicks(); });
      box.addEventListener('change', (e) => { if (e.target.matches('[data-scx-person]')) tick(e.target.closest('tr')); countTicks(); });
      countTicks();
    }
    const linked = el('scx-linked');
    if (linked) linked.addEventListener('change', async (e) => {
      const c = e.target.closest('[data-scx-exempt]');
      if (!c) return;
      const on = c.checked;
      c.disabled = true;
      try {
        await Store.scxExempt(c.dataset.id, on);
        const p = view.people.find((x) => x.id === c.dataset.id);
        if (p) p.scan_exempt = on;
        toast(on ? 'ตั้งเป็นไม่ต้องสแกนแล้ว' : 'ยกเลิกไม่ต้องสแกนแล้ว');
      } catch (err) { c.checked = !on; toast('ไม่สำเร็จ: ' + errText(err)); }
      c.disabled = false;
    });
  }

  // RLS gives full registry rows to registry readers only. The leave job alone takes the names from the staff directory (active people)
  // and who holds which code from the summary, which lists every code whatever the range (so one day is asked for).
  async function registry() {
    if (Store.peopleReader()) return Store.loadPeople(true);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    const [dir, sum] = await Promise.all([Store.loadDirectory(), Store.scxSummary(today, today)]);
    const links = new Map(sum.people.filter((x) => x.person_id).map((x) => [x.person_id, x]));
    const held = (id) => ({ scx_code: links.get(id)?.code || null, scan_exempt: !!links.get(id)?.exempt });
    const listed = new Set(dir.map((p) => p.id));
    // linked but not in the directory = no longer working: the summary still has the name
    return [...dir.map((p) => ({ ...p, ...held(p.id) })),
      ...[...links.values()].filter((x) => !listed.has(x.person_id)).map((x) => ({ id: x.person_id, first_name: x.name, active: false, ...held(x.person_id) }))];
  }

  async function linkTab() {
    const [codes, people, offs] = await Promise.all([Store.scxCodes(true), registry(), Store.scxOffdays(true)]);
    const missing = Store.scxMissing ? notice('warn', 'database', 'ฐานข้อมูลยังไม่ได้ติดตั้งระบบมา-ลา-สาย') : '';
    // new matches: active people only (ruling 14); someone already linked keeps showing (and can be unlinked) after leaving
    const pick = people.filter((p) => p.scx_code || p.active !== false);
    view = { people, offs, codes, free: pick.filter((p) => !p.scx_code).sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '', 'th')) };
    const how = new Map(SCX.suggest(codes.map((x) => ({ c: x.code, n: x.name })), pick).map((s) => [s.c, s]));
    const rows = codes.map((x) => ({ x, s: how.get(x.code) })).filter((r) => r.s.how !== 'linked').sort((a, b) => RANK[a.s.how] - RANK[b.s.how]);
    const html = `${missing}<div class="card"><div class="card-head"><h3>${icon('link', 'i16')} ยังไม่จับคู่ ${esc(fmt(rows.length))} รหัส</h3></div>
        <div class="card-body"><p class="muted small">ติ๊กไว้ให้เฉพาะชื่อที่ตรงกัน ตรวจรายการอื่นก่อนติ๊ก</p><div id="scx-unlinked">${unlinkedHtml(rows)}</div></div></div>
      ${dupHtml(rows.filter((r) => r.s.how === 'dup').map((r) => r.s), codes, people)}
      <div class="card"><div class="card-head"><h3>${icon('check-check', 'i16')} จับคู่แล้ว ${esc(fmt(people.filter((p) => p.scx_code).length))} คน</h3></div><div id="scx-linked">${linkedHtml(codes, people)}</div></div>
      ${offHtml(offs)}`;
    return { html, after: bindLink };
  }

  // the pairs about to be saved, each code with the SCX name and the registry name, so a wrong match is seen before it is saved
  function linkConfirmHtml(pairs) {
    const scx = new Map((view.codes || []).map((x) => [x.code, x.name])), byId = new Map(view.people.map((p) => [p.id, p]));
    return `<p>ตรวจว่าทุกคู่เป็นคนเดียวกันก่อนบันทึก</p><ul class="at-pairs">${pairs.map(({ code, person }) => `<li><b>${esc(code || 'ยกเลิกรหัส')}</b> ${esc(scx.get(code) || '')} → <b>${esc(pname(byId.get(person)) || '—')}</b></li>`).join('')}</ul>`;
  }

  async function confirmLinks(btn) {
    const picks = [...document.querySelectorAll('tr[data-code]')].filter((tr) => tr.querySelector('[data-scx-tick]').checked)
      .map((tr) => ({ code: tr.dataset.code, person: tr.querySelector('[data-scx-person]').value }));
    let pairs;
    try { pairs = pairsOf(picks); } catch (e) { toast(e.message); return; }
    if (!pairs.length) { toast('ยังไม่ได้เลือกรายการ'); return; }
    if (!(await UI.confirm(linkConfirmHtml(pairs), { title: `ยืนยันการจับคู่ ${fmt(pairs.length)} คน`, ok: 'จับคู่', html: true }))) return;
    if (btn) btn.disabled = true;
    try {
      let n = 0;
      for (let i = 0; i < pairs.length; i += 500) n += await Store.scxLink(pairs.slice(i, i + 500));  // 500 = the limit of hr_scx_link
      toast(`จับคู่แล้ว ${fmt(n)} คน`);
    } catch (e) { toast('จับคู่ไม่สำเร็จ: ' + linkError(e)); }
    await App.render();
  }

  async function unlink(btn) {
    const p = view.people.find((x) => x.id === btn.dataset.id);
    if (!p) return;
    const ok = await UI.confirm(`ยกเลิกการจับคู่รหัส ${p.scx_code} ของ ${pname(p)}?`, { title: 'ยกเลิกการจับคู่', ok: 'ยกเลิกการจับคู่', cancel: 'ไม่ใช่ตอนนี้', tone: 'danger',
      run: () => Store.scxLink([{ person: p.id, code: null }]) });
    if (!ok) return;
    toast('ยกเลิกการจับคู่แล้ว');
    await App.render();
  }

  function offAdd() {
    UI.dialog({
      title: 'เพิ่มวันไม่ต้องสแกน', size: 'sm', submitLabel: 'เพิ่ม',
      body: `<div class="field"><label>ตั้งแต่วันที่ <span class="req">*</span></label><input class="input" type="date" name="d1" required></div>
        <div class="field"><label>ถึงวันที่ <span class="req">*</span></label><input class="input" type="date" name="d2" required></div>
        <div class="field"><label>ประเภท <span class="req">*</span></label><select class="select" name="kind" required>${Object.entries(KINDS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
        <div class="field"><label>หมายเหตุ</label><input class="input" name="note" maxlength="200"></div>`,
      onSubmit: async (v) => {
        if (v.d2 < v.d1 || spanOf(v) >= 200) throw new Error('ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 200 วัน)');
        await Store.scxOffdaySave({ d1: v.d1, d2: v.d2, kind: v.kind, note: v.note.trim() });
        toast('เพิ่มแล้ว');
        App.render();
      },
    });
  }

  async function offDelete(btn) {
    const o = view.offs.find((x) => x.id === btn.dataset.id);
    if (!o) return;
    const ok = await UI.confirm(`ลบ ${KINDS[o.kind] || o.kind} ${rangeTh(o)}?`, { title: 'ลบวันไม่ต้องสแกน', ok: 'ลบ', tone: 'danger', run: () => Store.scxOffdayDelete(o.id) });
    if (!ok) return;
    toast('ลบแล้ว');
    await App.render();
  }

  /* ==== มา-ลา-สาย ของฉัน (att) · ทั้งหมด (att-all, readers) · person detail (?who=<code>) ====
     The database computes every day (hr_scx_days) and the totals (hr_scx_summary); the page only words and draws them.
     Long leaves are counted in working days (the tables); SCX's own amount is shown beside each leave ("ตามใบลา n วัน / ชม."). */
  const SCHOOL = 'โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม';
  const bkk = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const fyOf = (d) => Number(d.slice(0, 4)) + (Number(d.slice(5, 7)) >= 10 ? 1 : 0);
  const be = (y) => Number(y) + 543;
  // fiscal year = 1 October – 30 September; the current one stops at today
  function fyRange(fy, today = bkk()) { const end = `${fy}-09-30`; return [`${fy - 1}-10-01`, end < today ? end : today]; }
  const shiftM = (m, n) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return m + '-' + String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0'); };
  const thMonth = (m) => new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'));
  const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));
  const num = (n) => String(Number(Number(n || 0).toFixed(2)));

  // every st and flag of hr_scx_days (the "-- statuses:" / "-- flags:" lines of the newest hr_scx migration that has them,
  // db/migrations/20270102100000_hr_scx_open_day.sql) → [label, calendar colour (.ic-day classes)].
  // Today, and a past day whose newest covering import was made that same day (flag partial), give wait / out_wait, never none / no_out.
  const STATUS = {
    leave: ['ลา', 'leave'], online: ['สอนออนไลน์', 'evt'], exempt: ['ไม่ต้องสแกน', 'none'], half: ['ลาครึ่งวัน · อีกครึ่งวันไม่พบการสแกน', 'absent'],
    late: ['มาสาย', 'late'], came: ['มา', 'ok'], no_in: ['ไม่พบสแกนเข้า', 'absent'], tkhr: ['ลา (ยื่นใน TK HR)', 'leave'], wait: ['ยังไม่สแกน', 'wait'],
    none: ['ไม่พบการสแกน (ไม่มีใบลา)', 'absent'], off: ['นอกวันทำการ', 'none'],
    no_out: ['ลืมสแกนออก', 'wait'], out_wait: ['ยังไม่สแกนออก', 'wait'], scan_on_leave: ['มีสแกนในวันลา', 'none'],
    half_am: ['ลาครึ่งวันเช้า', 'leave'], half_pm: ['ลาครึ่งวันบ่าย', 'leave'], hours: ['ลาเป็นชั่วโมง', 'leave'],
    partial: ['ข้อมูลวันนี้ยังไม่ครบ · นำเข้าใหม่', 'wait'],
  };
  const LEGEND = [['ok', 'มา'], ['late', 'มาสาย'], ['leave', 'ลา'], ['wait', 'ยังไม่สแกน / ลืมสแกนออก / ข้อมูลยังไม่ครบ'], ['absent', 'ไม่พบการสแกน'], ['evt', 'สอนออนไลน์'], ['none', 'ไม่ต้องสแกน / นอกวันทำการ']]
    .map(([c, l]) => `<span><i class="ic-dot ${c}"></i>${esc(l)}</span>`).join('');

  // hourly = unit hour or a form with "ชั่วโมง" (as in the database); never called วัน
  const isHourly = (unit, form) => unit === 'hour' || String(form || '').includes('ชั่วโมง');
  const lvAmount = (amt, unit, form) => (amt == null || amt === '' ? '' : `${num(amt)} ${isHourly(unit, form) ? 'ชม.' : 'วัน'}`);
  const twoHalves = (r) => (r.flags || []).includes('half_am') && (r.flags || []).includes('half_pm');
  // SCX kinds are Thai words (ลาป่วย); TK HR kinds are codes (sick)
  const lvName = (k) => { const s = String(k || ''); const tk = window.Leave && window.Leave.KINDS && window.Leave.KINDS[s]; if (tk || s.startsWith('ลา')) return tk || s; return !s || /^[a-z_]+$/.test(s) ? 'ลา' : 'ลา' + s; };
  const leaveLine = (l) => `<b>${esc(lvName(l.kind))}</b> · ${esc(l.form || '')} · <span class="nowrap">${esc(l.d1 === l.d2 ? dateTh(l.d1) : rangeTh(l))}</span> · ตามใบลา ${esc(lvAmount(l.amt, l.unit, l.form))}${l.proof ? ' · มีหลักฐาน' : ''}`;

  // one line for a day; a day with a morning AND an afternoon half leave is a full day (its lv_* describe only one half)
  function dayLabel(r, today = bkk()) {
    const f = r.flags || [], open = f.includes('partial'), now = r.day === today || open, out = [];
    const half = f.includes('half_am') ? 'ลาครึ่งวันเช้า' : f.includes('half_pm') ? 'ลาครึ่งวันบ่าย' : '';
    if (r.st === 'leave') out.push(twoHalves(r) ? 'ลาเต็มวัน (ลาครึ่งวันเช้า + ลาครึ่งวันบ่าย)' : lvName(r.lv_kind));
    else if (r.st === 'tkhr') out.push(`${lvName(r.lv_kind)} (ยื่นใน TK HR)${half ? ' ' + half.slice(2) : ''}`);
    else if (r.st === 'late') out.push(`มาสาย ${r.late_min || 0} นาที`);
    else if (r.st === 'wait' && open) out.push(STATUS.partial[0]);
    else if (r.st === 'none') out.push(now ? 'ยังไม่สแกน' : f.includes('hours') ? 'ไม่พบการสแกน (มีใบลาเป็นชั่วโมง)' : STATUS.none[0]);
    else if (r.st === 'no_in') out.push(now ? 'ยังไม่สแกนเข้า' : STATUS.no_in[0]);
    else if (r.st === 'half') out.push(`${half || 'ลาครึ่งวัน'} · ${now ? 'ยังไม่สแกน' : 'อีกครึ่งวันไม่พบการสแกน'}`);
    else out.push(STATUS[r.st] ? STATUS[r.st][0] : String(r.st || ''));
    if (half && !['leave', 'tkhr', 'half'].includes(r.st)) out.push(half);
    if (f.includes('hours')) out.push(r.lv_amt != null ? `ลา ${lvAmount(r.lv_amt, 'hour')}` : 'ลาเป็นชั่วโมง');
    if (f.includes('no_out')) out.push(now ? 'ยังไม่สแกนออก' : 'ลืมสแกนออก');
    if (f.includes('out_wait')) out.push('ยังไม่สแกนออก');
    if (f.includes('scan_on_leave')) out.push('มีสแกนในวันลา');
    if (open && r.st !== 'wait') out.push(STATUS.partial[0]);
    return out.join(' · ');
  }
  // the short text under the day number (shown above 640 px)
  function cellSub(r, today) {
    const f = r.flags || [], now = r.day === today || f.includes('partial');
    if (r.st === 'wait' && f.includes('partial')) return 'ยังไม่ครบ';
    if (r.st === 'leave') return twoHalves(r) ? 'ลาเต็มวัน' : lvName(r.lv_kind);
    if (r.st === 'tkhr') return 'ลา (TK HR)';
    if (r.st === 'late') return `สาย ${r.late_min || 0} น.`;
    if (r.st === 'came') return f.includes('no_out') ? (now ? 'ยังไม่ออก' : 'ลืมออก') : f.includes('out_wait') ? 'ยังไม่ออก' : f.includes('half_am') || f.includes('half_pm') ? 'มา · ลาครึ่งวัน' : f.includes('hours') ? 'มา · ลา ชม.' : 'มา';
    return { half: now ? 'ยังไม่สแกน' : 'ลาครึ่งวัน', none: now ? 'ยังไม่สแกน' : 'ไม่พบสแกน', no_in: now ? 'ยังไม่สแกน' : 'ไม่พบเข้า', wait: 'ยังไม่สแกน', online: 'ออนไลน์', exempt: 'ไม่ต้องสแกน', off: 'นอกวันทำการ' }[r.st] || '';
  }
  const cellCls = (r) => (r.st === 'came' && (r.flags || []).some((x) => x === 'no_out' || x === 'out_wait') ? 'wait' : (STATUS[r.st] || ['', 'none'])[1]);
  const kvh = (label, html) => `<div class="kv"><span class="muted">${esc(label)}</span><b>${html}</b></div>`;

  // the day dialog; leaves = that day's SCX leaves (null = not read yet: the row's own leave is shown)
  function dayHtml(r, leaves, today = bkk()) {
    const open = (r.flags || []).includes('partial'), now = r.day === today || open;
    const t = (time, dev, miss) => (time ? `<span class="nowrap">${esc(time)} น.</span>${dev ? ` <span class="muted small">· ${esc(dev)}</span>` : ''}` : esc(miss));
    let lv = '';
    if (leaves && leaves.length) lv = `<ul class="at-lvlist">${leaves.map((l) => `<li>${leaveLine(l)}</li>`).join('')}</ul>`;
    else if (r.lv_form) lv = `<ul class="at-lvlist"><li><b>${esc(lvName(r.lv_kind))}</b> · ${esc(r.lv_form)} · ตามใบลา ${esc(lvAmount(r.lv_amt, r.lv_unit, r.lv_form))}</li></ul>`;
    else if (r.lv_kind) lv = `<ul class="at-lvlist"><li><b>${esc(lvName(r.lv_kind))}</b> · ยื่นใน TK HR${r.lv_amt != null ? ' · ' + esc(lvAmount(r.lv_amt, 'day')) : ''}</li></ul>`;
    return `<div class="kv-grid hr-kv-dialog">${kvh('ผล', esc(dayLabel(r, today)))}${r.counted === false ? kvh('วันทำการ', 'ไม่ใช่ (ไม่นับรวม)') : ''}
        ${kvh('เวลาเข้า', t(r.in_time, r.in_dev, now ? 'ยังไม่สแกน' : '—'))}${kvh('เวลาออก', t(r.out_time, r.out_dev, now ? 'ยังไม่สแกนออก' : '—'))}
        ${r.late_min ? kvh('สาย (ตาม School Connex)', esc(r.late_min + ' นาที')) : ''}</div>
      ${open ? notice('warn', 'database', 'ข้อมูลวันนี้ยังไม่ครบ · นำเข้าใหม่ — ไฟล์ล่าสุดที่ครอบคลุมวันนี้ส่งออกระหว่างวัน ผลของวันนี้จะสรุปเมื่อนำเข้าไฟล์ที่ครอบคลุมวันนี้อีกครั้ง') : ''}
      ${twoHalves(r) ? notice('', 'info', 'มีใบลาครึ่งวันเช้าและครึ่งวันบ่ายในวันเดียวกัน · นับเป็นลาเต็มวัน 1 วัน') : ''}
      ${lv ? `<h4>ใบลาของวันนี้</h4>${lv}` : ''}`;
  }

  const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  // same look as the student teachers' calendar (js/intern.js): tinted day + 6 px dot, small text above 640 px, today = red outline
  function calHtml(m, base, byDay, title, today = bkk()) {
    const first = new Date(m + '-01T00:00:00Z'), n = Number(monthEnd(m).slice(8));
    const cells = '<span class="ic-day blank" aria-hidden="true"></span>'.repeat(first.getUTCDay()) + Array.from({ length: n }, (_, i) => {
      const k = m + '-' + String(i + 1).padStart(2, '0'), r = byDay.get(k), wd = new Date(k + 'T00:00:00Z').getUTCDay();
      const cls = `ic-day${r ? ' has ' + cellCls(r) : ''}${k === today ? ' today' : ''}${wd === 0 || wd === 6 ? ' we' : ''}`;
      if (!r) return `<span class="${cls}"><b>${i + 1}</b></span>`;
      return `<button type="button" class="${cls}" data-action="att-day" data-day="${esc(k)}" aria-label="${esc(dateTh(k) + ' · ' + dayLabel(r, today))}"><b>${i + 1}</b><i class="ic-cdot" aria-hidden="true"></i><small>${esc(cellSub(r, today))}</small></button>`;
    }).join('');
    return `<div class="ic-head"><h3>${esc(title)}</h3><div class="ic-nav"><a class="icon-btn" href="${esc(base + 'm=' + shiftM(m, -1))}" aria-label="เดือนก่อน">${icon('chevron-left')}</a>
        <b>${esc(thMonth(m))}</b><a class="icon-btn" href="${esc(base + 'm=' + shiftM(m, 1))}" aria-label="เดือนถัดไป">${icon('chevron-right')}</a></div></div>
      <div class="ic-grid">${WD.map((w, i) => `<span class="ic-wd${i === 0 || i === 6 ? ' we' : ''}">${w}</span>`).join('')}${cells}</div>
      <div class="ic-foot"><div class="ic-legend">${LEGEND}</div>
      ${m !== today.slice(0, 7) ? `<a class="btn sm ghost at-sm" href="${esc(base + 'm=' + today.slice(0, 7))}">${icon('calendar-check', 'i16')} เดือนปัจจุบัน</a>` : ''}</div>`;
  }

  function stat(ic, label, val, unit, tone, hint, href, on) {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="card stat${href ? ' link' : ''}${on ? ' on' : ''}"${href ? ` href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone || ''}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(String(val))}<small> ${esc(unit)}</small></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</${tag}>`;
  }
  const leaveDays = (p) => Object.values(p.leave || {}).reduce((s, v) => s + Number(v || 0), 0) + Number(p.tkhr || 0);
  const onTime = (p) => (p.on_time != null ? p.on_time : p.came - p.late);
  const leaveText = (p) => [...Object.entries(p.leave || {}).map(([k, v]) => `${lvName(k)} ${num(v)} วัน`),
    ...(Number(p.leave_hours) ? [`ลาเป็นชั่วโมง ${num(p.leave_hours)} ชม.`] : [])].join(' · ');

  function totalsHtml(p) {
    if (!p) return UI.empty('ยังไม่มีข้อมูลในปีงบประมาณนี้', 'calendar-x');
    const kinds = [...Object.entries(p.leave || {}).map(([k, v]) => [lvName(k), `${num(v)} วัน`]),
      ...(Number(p.leave_hours) ? [['ลาเป็นชั่วโมง', `${num(p.leave_hours)} ชม.`]] : []), ...(Number(p.tkhr) ? [['ลา (ยื่นใน TK HR)', `${num(p.tkhr)} วัน`]] : [])];
    const other = [p.no_in ? `ไม่พบสแกนเข้า ${p.no_in} วัน` : '', p.half ? `ลาครึ่งวันแต่ไม่พบสแกน ${p.half} วัน` : '', p.online ? `สอนออนไลน์ ${p.online} วัน` : '', p.wait ? `ข้อมูลยังไม่ครบ ${p.wait} วัน` : '', p.exempt ? 'ได้รับยกเว้นการสแกน' : ''].filter(Boolean);
    return `<div class="grid g3">${stat('calendar-days', 'วันทำการ', p.counted, 'วัน', '', '')}${stat('user-check', 'มา', p.came, 'วัน', 'green', `ตรงเวลา ${onTime(p)} วัน`)}
        ${stat('clock', 'มาสาย', p.late, 'ครั้ง', 'amber', `รวม ${p.late_min || 0} นาที`)}${stat('calendar-x', 'ลา', num(leaveDays(p)), 'วัน', 'blue', Number(p.leave_hours) ? `และลาเป็นชั่วโมง ${num(p.leave_hours)} ชม.` : 'นับเฉพาะวันทำการ')}
        ${stat('scan-line', 'ไม่พบการสแกน', p.none, 'วัน', 'red', 'ไม่มีใบลา')}${stat('log-out', 'ลืมสแกนออก', p.no_out, 'วัน', 'red', '')}</div>
      ${kinds.length ? `<div class="kv-grid hr-kv-dialog">${kinds.map(([k, v]) => kv(k, v)).join('')}</div>` : ''}
      ${other.length ? `<p class="muted small">${esc(other.join(' · '))}</p>` : ''}`;
  }

  // the calendar + fiscal-year totals + leaves of one code (own, or a reader's person detail)
  let att = { code: null, days: new Map(), list: null, range: null, last: null };
  async function personView(code, q, back) {
    const today = bkk(), hasM = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.m || '');
    const cur = fyOf(today), fy = Math.max(cur - 4, Math.min(Number(q.fy) || cur, cur));
    const [a, b] = fyRange(fy, today);
    const [sum, leaves] = await Promise.all([Store.scxSummary(a, b), Store.scxLeavesOf(code, a, b)]);
    const p = (sum.people || []).find((x) => x.code === code) || null;
    // first view (no month chosen): open the calendar on the latest month that has data, not an empty current month
    const m = hasM ? q.m : (sum.last_day && sum.last_day.slice(0, 7) < today.slice(0, 7) ? sum.last_day.slice(0, 7) : today.slice(0, 7));
    const days = await Store.scxDays(m + '-01', monthEnd(m), code);
    att = { ...att, code, days: new Map(days.map((r) => [r.day, r])) };
    const keep = back ? rangeQuery(q, { who: code }) : { tab: 'att' };
    const base = '#/leave?' + new URLSearchParams({ ...keep, fy: String(fy) }).toString() + '&';
    const name = back ? (p ? p.name : 'รหัส ' + code) : 'มา-ลา-สาย ของฉัน';
    const fys = [cur, cur - 1, cur - 2];
    const hidden = Object.entries({ ...keep, m }).filter(([k]) => k !== 'tab').map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
    const html = `${Store.scxMissing ? notice('warn', 'database', 'ฐานข้อมูลยังไม่ได้ติดตั้งระบบมา-ลา-สาย') : ''}
      ${back ? `<p class="no-print"><a class="btn sm ghost at-sm" href="${esc('#/leave?' + new URLSearchParams(rangeQuery(q)).toString())}">${icon('arrow-left', 'i16')} กลับไปภาพรวม</a>
        <span class="muted small">${esc(code)}${p && p.dept ? ' · ' + esc(p.dept) : ''}${p && p.linked === false ? ' · ยังไม่จับคู่' : ''}</span></p>` : ''}
      <div class="card ic-cal">${calHtml(m, base, att.days, name, today)}</div>
      <div class="card"><div class="card-head"><h3>${icon('chart-bar', 'i16')} สรุปปีงบประมาณ ${esc(be(fy))}</h3>
        <form class="toolbar" data-filter>${hidden}<select class="select" name="fy" aria-label="ปีงบประมาณ">${fys.map((y) => `<option value="${y}"${y === fy ? ' selected' : ''}>ปีงบประมาณ ${esc(be(y))}</option>`).join('')}</select></form></div>
        <div class="card-body">${totalsHtml(p)}<p class="muted small">${esc(dateTh(a))} – ${esc(dateTh(b))} · ลานับเฉพาะวันทำการ · ข้อมูลล่าสุดถึง ${esc(sum.last_day ? dateTh(sum.last_day) : 'ยังไม่มีการนำเข้า')}</p></div></div>
      <div class="card"><div class="card-head"><h3>${icon('calendar-x', 'i16')} ใบลาใน School Connex · ปีงบประมาณ ${esc(be(fy))}</h3></div>
        <div class="card-body">${leaves.length ? `<ul class="at-lvlist">${leaves.map((l) => `<li>${leaveLine(l)}</li>`).join('')}</ul>
          <p class="muted small">ตามใบลา = จำนวนที่บันทึกใน School Connex (บางประเภท เช่น ลาคลอด นับวันปฏิทิน) · ยอดรวมด้านบนนับเฉพาะวันทำการ</p>` : UI.empty('ไม่มีใบลาในปีงบประมาณนี้', 'calendar-check')}</div></div>`;
    return { html, after: () => { if (window.App) App.bindFilter('#/leave'); } };
  }

  async function openDay(btn) {
    const day = btn.dataset.day, r = att.days.get(day);
    if (!r) return;
    const d = UI.dialog({ title: 'มา-ลา-สาย · ' + dateTh(day), size: 'sm', body: `<div data-att-day>${dayHtml(r, null)}</div>`, footer: '<button type="button" class="btn ghost" data-close>ปิด</button>' });
    const f = r.flags || [];
    if (!r.lv_form && !f.some((x) => x === 'half_am' || x === 'half_pm' || x === 'hours')) return;
    try {
      const list = await Store.scxLeavesOf(att.code, day, day);  // every SCX leave of the day (two halves = two leaves)
      const box = d.form.querySelector('[data-att-day]');
      if (box && list.length) box.innerHTML = dayHtml(r, list);
    } catch (e) { /* the row's own leave stays */ }
  }

  /* ---- ทั้งหมด (readers): range, department, search, cards, table, Excel, print ---- */
  const KEEP = ['r', 'from', 'to', 'dept', 'q', 'f'];
  const rangeQuery = (q, over = {}) => {
    const v = { tab: 'att-all' };
    for (const k of KEEP) if (q[k]) v[k] = q[k];
    for (const [k, x] of Object.entries(over)) { if (x) v[k] = x; else delete v[k]; }
    return v;
  };
  const allHref = (q, over) => '#/leave?' + new URLSearchParams(rangeQuery(q, over)).toString();
  function rangeOf(q, today = bkk()) {
    if (isDay(q.from) && isDay(q.to) && q.from <= q.to) {
      let d2 = q.to > today ? today : q.to;
      if (d2 < q.from) d2 = q.from;
      if ((Date.parse(d2) - Date.parse(q.from)) / 864e5 > 400) d2 = addDays(q.from, 400);  // hr_scx_summary reads at most about a year at a time
      return { key: 'custom', d1: q.from, d2 };
    }
    if (q.r === 'prev') { const m = shiftM(today.slice(0, 7), -1); return { key: 'prev', d1: m + '-01', d2: monthEnd(m) }; }
    if (q.r === 'fy') { const [d1, d2] = fyRange(fyOf(today), today); return { key: 'fy', d1, d2 }; }
    return { key: 'month', d1: today.slice(0, 7) + '-01', d2: today };
  }
  // counts only, no quota judgement (spec); มาครบ = every counted day has a scan-in or is covered (late is counted apart)
  const FILT = {
    full: ['มาครบ', 'user-check', 'green', (p) => p.counted > 0 && !p.exempt && !p.none && !p.no_in && !p.half],
    late: ['สายบ่อย (3 ครั้งขึ้นไป)', 'clock', 'amber', (p) => p.late >= 3],
    none: ['ไม่พบการสแกน', 'scan-line', 'red', (p) => p.none > 0],
    no_out: ['ลืมสแกนออก', 'log-out', 'red', (p) => p.no_out > 0],
  };
  // every counted day is in exactly one of: มา, a full leave day, ไม่พบสแกนเข้า, ลาครึ่งวัน ไม่พบสแกน, ไม่พบการสแกน, อื่น ๆ;
  // a half-day leave also adds 0.5 to ลา while its day sits in มา or ลาครึ่งวัน ไม่พบสแกน (the print says so under the table)
  const HEADS = ['ชื่อ-สกุล', 'แผนก / กลุ่มสาระ', 'วันทำการ', 'มา', 'ตรงเวลา', 'สาย (ครั้ง / นาที)', 'ลา (วันทำการ)', 'ลา TK HR', 'ไม่พบสแกนเข้า', 'ลาครึ่งวัน ไม่พบสแกน', 'ไม่พบการสแกน', 'ลืมสแกนออก', 'อื่น ๆ'];
  // days that are in วันทำการ but in none of the columns: online teaching, no scan needed, data not complete yet
  const otherNote = (p) => [p.online ? `สอนออนไลน์ ${p.online}` : '', p.exempt_days ? `ไม่ต้องสแกน ${p.exempt_days}` : '', p.wait ? `ข้อมูลยังไม่ครบ ${p.wait}` : ''].filter(Boolean).join(' · ');
  function personRow(q, p, R) {
    const n = (v) => `<td class="num">${esc(String(v || 0))}</td>`;
    const at = R ? { m: R.d2.slice(0, 7), fy: String(fyOf(R.d2)) } : {};  // the person view opens on the range's end, not on today
    return `<tr><td><a href="${esc(allHref(q, { who: p.code, ...at }))}"><b>${esc(p.name || '—')}</b></a><div class="muted small">${esc(p.code)}${p.exempt ? ' · ไม่ต้องสแกน' : ''}${p.linked === false ? ' · ยังไม่จับคู่' : ''}</div></td>
      <td><div class="hr-cellw">${esc(p.dept || '—')}</div></td>${n(p.counted)}${n(p.came)}${n(onTime(p))}<td class="num">${esc(`${p.late || 0} / ${p.late_min || 0}`)}</td>
      <td><div class="hr-cellw">${esc(leaveText(p) || '—')}</div></td>${n(p.tkhr)}${n(p.no_in)}${n(p.half)}${n(p.none)}${n(p.no_out)}<td>${esc(otherNote(p) || '—')}</td></tr>`;
  }
  const peopleTable = (q, list, R) => `<div class="tbl-wrap"><table class="tbl at-ptbl"><thead><tr>${HEADS.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${list.map((p) => personRow(q, p, R)).join('')}</tbody></table></div>`;

  // a date box fires change while the year is typed digit by digit (0002, 0020 …): wait for a real year
  const dateReady = (v) => isDay(v) && v >= '2000';
  async function overview(q) {
    const today = bkk(), R = rangeOf(q, today);
    const sum = await Store.scxSummary(R.d1, R.d2);  // one call per range: every total comes from here
    const all = sum.people || [], term = findKey(q.q);
    const base = all.filter((p) => (!q.dept || p.dept === q.dept) && (!term || findKey(`${p.name} ${p.code}`).includes(term)));
    const list = FILT[q.f] ? base.filter(FILT[q.f][3]) : base;
    att = { ...att, list, range: R, last: sum.last_day || null };
    const linked = list.filter((p) => p.linked !== false), un = list.filter((p) => p.linked === false);
    const depts = [...new Set(all.map((p) => p.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const chip = (k, label) => `<a class="chip${R.key === k ? ' on' : ''}" href="${esc(allHref(q, { r: k === 'month' ? '' : k, from: '', to: '' }))}">${esc(label)}</a>`;
    const cards = `<div class="grid g4">${Object.entries(FILT).map(([k, [label, ic, tone, fn]]) => stat(ic, label, base.filter(fn).length, 'คน', tone, '', allHref(q, { f: q.f === k ? '' : k }), q.f === k)).join('')}</div>`;
    const custom = R.key === 'custom';
    const html = `${Store.scxMissing ? notice('warn', 'database', 'ฐานข้อมูลยังไม่ได้ติดตั้งระบบมา-ลา-สาย') : ''}
      <div class="chips no-print">${chip('month', 'เดือนนี้')}${chip('prev', 'เดือนก่อน')}${chip('fy', 'ปีงบประมาณนี้')}</div>
      <p class="muted small">${esc(dateTh(R.d1))} – ${esc(dateTh(R.d2))} · ข้อมูลล่าสุดถึง ${esc(sum.last_day ? dateTh(sum.last_day) : 'ยังไม่มีการนำเข้า')}</p>
      ${cards}
      <div class="card"><form class="toolbar no-print" data-filter>${q.f ? `<input type="hidden" name="f" value="${esc(q.f)}">` : ''}${q.r && !custom ? `<input type="hidden" name="r" value="${esc(q.r)}">` : ''}
          <label class="muted small" for="att-from">ตั้งแต่</label><input class="input" type="date" id="att-from" name="from" value="${custom ? esc(R.d1) : ''}" max="${esc(today)}">
          <label class="muted small" for="att-to">ถึง</label><input class="input" type="date" id="att-to" name="to" value="${custom ? esc(R.d2) : ''}" max="${esc(today)}">
          <select class="select" name="dept" aria-label="แผนก / กลุ่มสาระ"><option value="">ทุกแผนก / กลุ่มสาระ</option>${depts.map((d) => `<option value="${esc(d)}"${d === q.dept ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select>
          <input class="input" name="q" placeholder="ค้นหาชื่อหรือรหัส" value="${esc(q.q || '')}" aria-label="ค้นหาชื่อหรือรหัส"><span class="muted small">พบ ${esc(fmt(list.length))} คน</span></form>
        <div class="at-bar no-print"><button type="button" class="btn green" data-action="att-xlsx">${icon('file-down', 'i16')} ส่งออก Excel</button>
          <button type="button" class="btn blue" data-action="att-print">${icon('printer', 'i16')} พิมพ์รายงาน</button><span class="muted small" id="att-prog" role="status" aria-live="polite"></span></div>
        ${linked.length ? peopleTable(q, linked, R) : UI.empty('ไม่พบบุคลากรตามเงื่อนไข', 'users')}</div>
      ${un.length ? `<div class="card"><div class="card-head"><h3>${icon('link-2-off', 'i16')} ยังไม่จับคู่ ${esc(fmt(un.length))} รหัส</h3>${Store.job && Store.job('leave') ? `<a class="btn sm ghost at-sm" href="#/leave?tab=scx-link">${icon('link', 'i16')} ไปหน้าจับคู่รหัส</a>` : ''}</div>
        <div class="card-body"><p class="muted small">ชื่อตาม School Connex · นับรวมในรายงานและ Excel แล้ว</p>${peopleTable(q, un, R)}</div></div>` : ''}`;
    const after = () => {
      if (window.App) App.bindFilter('#/leave');
      const f = document.querySelector('form[data-filter]');
      if (f) f.querySelectorAll('input[type=date]').forEach((i) => i.addEventListener('change', () => { if (dateReady(f.from.value) && dateReady(f.to.value)) f.requestSubmit(); }));
    };
    return { html, after };
  }

  // Excel: สรุป (everyone in the list) + รายวัน (one hr_scx_days call per code, 4 at a time, only for the month of the range's end)
  function summaryAoa(list) {
    const kinds = [...new Set(list.flatMap((p) => Object.keys(p.leave || {})))].sort((a, b) => a.localeCompare(b, 'th'));
    const head = ['รหัส', 'ชื่อ-สกุล', 'แผนก / กลุ่มสาระ', 'หมายเหตุ', 'วันทำการ', 'มา', 'มาตรงเวลา', 'มาสาย (ครั้ง)', 'สาย (นาที)', ...kinds.map((k) => lvName(k) + ' (วัน)'),
      'ลาเป็นชั่วโมง (ชม.)', 'ลา ยื่นใน TK HR (วัน)', 'ไม่พบการสแกน', 'ไม่พบสแกนเข้า', 'ลาครึ่งวัน ไม่พบสแกน', 'ลืมสแกนออก', 'สอนออนไลน์', 'ไม่ต้องสแกน (วัน)', 'ข้อมูลยังไม่ครบ (วัน)'];
    return [head, ...list.map((p) => [p.code, p.name || '', p.dept || '', [p.linked === false ? 'ยังไม่จับคู่' : '', p.exempt ? 'ไม่ต้องสแกน' : ''].filter(Boolean).join(' · '),
      p.counted || 0, p.came || 0, onTime(p), p.late || 0, p.late_min || 0, ...kinds.map((k) => Number((p.leave || {})[k] || 0)),
      Number(p.leave_hours || 0), Number(p.tkhr || 0), p.none || 0, p.no_in || 0, p.half || 0, p.no_out || 0, p.online || 0, p.exempt_days || 0, p.wait || 0])];
  }
  const DAY_HEAD = ['รหัส', 'ชื่อ-สกุล', 'วันที่', 'ผล', 'เวลาเข้า', 'เครื่องเข้า', 'เวลาออก', 'เครื่องออก', 'สาย (นาที)', 'ใบลา', 'ตามใบลา'];
  const dayRow = (p, r) => [p.code, p.name || '', r.day, dayLabel(r), r.in_time || '', r.in_dev || '', r.out_time || '', r.out_dev || '', r.late_min || '',
    r.lv_kind ? `${lvName(r.lv_kind)}${r.lv_form ? ' · ' + r.lv_form : ' (ยื่นใน TK HR)'}` : '', r.lv_form ? lvAmount(r.lv_amt, r.lv_unit, r.lv_form) : ''];
  async function exportXlsx(btn) {
    const { list, range: R } = att;
    if (!list || !R) return;
    if (btn) btn.disabled = true;
    const say = (t) => { const p = el('att-prog'); if (p) p.textContent = t; };
    try {
      const X = await UI.loadXlsx(), wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(summaryAoa(list)), 'สรุป');
      const m = R.d2.slice(0, 7), d1 = R.d1 > m + '-01' ? R.d1 : m + '-01', rows = [DAY_HEAD];
      for (let i = 0; i < list.length; i += 4) {
        const part = await Promise.all(list.slice(i, i + 4).map((p) => Store.scxDays(d1, R.d2, p.code).then((ds) => [p, ds])));
        part.forEach(([p, ds]) => ds.forEach((r) => rows.push(dayRow(p, r))));
        say(`กำลังดึงข้อมูลรายวัน ${fmt(Math.min(i + 4, list.length))} / ${fmt(list.length)} คน…`);
      }
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), 'รายวัน');
      X.writeFile(wb, `มา-ลา-สาย ${R.d1} ถึง ${R.d2}.xlsx`);
      if (R.d1.slice(0, 7) !== m) toast(`แผ่น "รายวัน" มีเฉพาะเดือน${thMonth(m)} · แผ่นสรุปครบทั้งช่วง`);
    } catch (e) { toast('ส่งออกไม่สำเร็จ: ' + errText(e)); }
    say('');
    if (btn) btn.disabled = false;
  }

  // A4: รายงานการมาปฏิบัติราชการ (.rp-official, TH SarabunPSK), signatures ผู้รายงาน / หัวหน้ากลุ่มบริหารงานบุคคล / ผู้อำนวยการ
  function printHtml(list, R, last) {
    const m = R.d1.slice(0, 7), whole = R.d1 === m + '-01' && R.d2.slice(0, 7) === m;
    // coverage comes from the last imported day, not from the range: counts leave out days not imported yet
    const upto = last && last < R.d2 ? last : R.d2;
    const cover = !last ? '<div>(ยังไม่มีการนำเข้าข้อมูลในช่วงนี้)</div>'
      : last < R.d2 || (whole && R.d2 < monthEnd(m)) ? `<div>(ข้อมูลถึงวันที่ ${esc(dateTh(upto))})</div>` : '';
    const title = whole ? `รายงานการมาปฏิบัติราชการ ประจำเดือน${thMonth(m)}` : `รายงานการมาปฏิบัติราชการ ระหว่างวันที่ ${dateTh(R.d1)} ถึง ${dateTh(R.d2)}`;
    const dots = '..................................................';
    const sign = (role) => `<div>ลงชื่อ ${dots}<br>(${dots})<br>${esc(role)}</div>`;
    return `<div class="rp-official at-print"><div class="ro-head"><img src="img/school-logo.png" alt="" class="ro-logo" width="56" height="56"><h1>${esc(title)}</h1>
        <div>กลุ่มบริหารงานบุคคล ${esc(SCHOOL)}</div>${cover}</div>
      <table class="ro-tbl" data-no-page><thead><tr><th>ที่</th><th>ชื่อ-สกุล</th><th>วันทำการ</th><th>มา</th><th>สาย (ครั้ง)</th><th>ลา (วัน)</th><th>ไม่พบสแกนเข้า</th><th>ลาครึ่งวัน ไม่พบสแกน</th><th>ไม่พบการสแกน</th><th>ลืมสแกนออก</th><th>หมายเหตุ</th></tr></thead><tbody>
      ${list.length ? list.map((p, i) => `<tr><td>${i + 1}</td><td class="ro-l">${esc(p.name || '—')}</td><td>${esc(String(p.counted || 0))}</td><td>${esc(String(p.came || 0))}</td><td>${esc(String(p.late || 0))}</td>
        <td>${esc(num(leaveDays(p)))}</td><td>${esc(String(p.no_in || 0))}</td><td>${esc(String(p.half || 0))}</td><td>${esc(String(p.none || 0))}</td><td>${esc(String(p.no_out || 0))}</td>
        <td class="ro-l">${esc([p.linked === false ? 'ยังไม่จับคู่ (รหัส ' + p.code + ')' : '', p.exempt ? 'ไม่ต้องสแกน' : '', Number(p.leave_hours) ? `ลา ${num(p.leave_hours)} ชม.` : '', otherNote(p) ? otherNote(p) + ' วัน' : ''].filter(Boolean).join(' · '))}</td></tr>`).join('')
        : '<tr><td colspan="11">ไม่มีข้อมูล</td></tr>'}</tbody></table>
      <p>ที่มา: ข้อมูลการสแกนและใบลาจาก School Connex · วันทำการ = วันจันทร์–ศุกร์ที่ไม่ใช่วันหยุด · ลานับเฉพาะวันทำการ · วันทำการ = มา + วันลา + ไม่พบสแกนเข้า + ลาครึ่งวัน ไม่พบสแกน + ไม่พบการสแกน + วันในหมายเหตุ · ลาครึ่งวันนับ 0.5 วันในช่องลา โดยวันนั้นนับอยู่ในช่องมา หรือช่องลาครึ่งวัน ไม่พบสแกน แล้ว</p>
      <p class="ro-date">ข้อมูล ณ วันที่ ${esc(dateTh(bkk()))}</p>
      <div class="ro-signs">${sign('ผู้รายงาน')}${sign('หัวหน้ากลุ่มบริหารงานบุคคล')}${sign('ผู้อำนวยการ' + SCHOOL)}</div></div>`;
  }
  // print only the sheet (the same way as js/devreport.js): #print-sheet + body.printing-sheet
  function printSheet(html) {
    let box = el('print-sheet');
    if (!box) { box = document.createElement('div'); box.id = 'print-sheet'; document.body.appendChild(box); }
    box.innerHTML = html;
    document.body.classList.add('printing-sheet');
    const done = () => { document.body.classList.remove('printing-sheet'); box.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  function printDialog() {
    const { list, range: R, last } = att;
    if (!list || !R) return;
    const html = printHtml(list, R, last);
    const d = UI.dialog({ title: 'รายงานการมาปฏิบัติราชการ', size: 'lg', body: `<div class="rp-preview">${html}</div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn primary" data-att-print>${icon('printer', 'i16')} พิมพ์ / PDF</button>` });
    d.form.querySelector('[data-att-print]').addEventListener('click', () => printSheet(html));
  }

  /* ---- นำเข้าแบบ pattern (วางข้อความรายวัน): ต่อบรรทัด = วัน+รหัส → สแกน + ใบลา 1 วัน (ถ้ามีประเภทลา) ---- */
  let patReady = null, patPicked = 0;
  function patCheckHtml(parsed, linkedSet, known) {
    const rows = parsed.rows, days = [...new Set(rows.map((r) => r.d))].sort();
    const scans = rows.filter((r) => r.i || r.o).length, lv = rows.filter((r) => r.lk);
    const byKind = new Map();
    lv.forEach((r) => byKind.set(r.lk, (byKind.get(r.lk) || 0) + 1));
    const codes = [...new Set(rows.map((r) => r.c))], un = codes.filter((c) => !linkedSet.has(c)), sk = parsed.skipped;
    const few = known > 0 && codes.length < known * 0.9;
    let out = `<div class="kv-grid hr-kv-dialog">${kv('วัน', `${days.length} วัน (${dateTh(days[0])}${days.length > 1 ? ' – ' + dateTh(days.at(-1)) : ''})`)}
      ${kv('บุคลากร', fmt(codes.length) + ' คน')}${kv('สแกน', fmt(scans) + ' แถว')}${kv('ใบลา', fmt(lv.length) + ' ใบ')}</div>`;
    if (byKind.size) out += table(['ประเภทการลา', 'จำนวน'], [...byKind].sort().map(([k, n]) => [k, fmt(n)]));
    out += un.length ? `<div class="notice warn">${icon('link', 'i16')}<span>ยังไม่จับคู่กับทะเบียน <b>${fmt(un.length)}</b> รหัส (นำเข้าได้ก่อน) · <a href="#/leave?tab=scx-link">ไปหน้าจับคู่รหัส</a></span></div>${table(['รหัสที่ยังไม่จับคู่'], un.map((c) => [c]))}` : '';
    if (sk.length) out += `<h4>แถวที่ข้าม</h4>${table(['แถวที่', 'เหตุผล'], sk.map((s) => [s.row, s.why]))}`;
    if (few) out += `<div class="notice warn">${icon('triangle-alert', 'i16')}<span>วางมา ${fmt(codes.length)} คน แต่ระบบมี ${fmt(known)} รหัส · วางครบทุกคนของวันนั้นหรือยัง (คนที่ไม่อยู่ในรายการจะถือว่าไม่พบการสแกน)</span></div>`;
    if (patReady) patReady.needTyped = few;
    if (few) out += `<div class="field"><label for="scx-pat-typed">ตรวจคำเตือนแล้วยังต้องการนำเข้า ให้พิมพ์ "${WORD}"</label><input class="input" id="scx-pat-typed" autocomplete="off"></div>`;
    return `<div class="card"><div class="card-head"><h3>${icon('list-checks', 'i16')} ตรวจก่อนนำเข้า</h3></div><div class="card-body">${out}
      <p><button type="button" class="btn green" data-action="scx-pat-confirm"${few ? ' disabled' : ''}>${icon('upload', 'i16')} ยืนยันนำเข้า</button></p></div></div>`;
  }
  async function patCheck() {
    const ta = el('scx-pat'), text = ta ? ta.value : '', mine = ++patPicked;
    patReady = null;
    show('scx-pat-result', '');
    if (!text.trim()) { show('scx-pat-check', ''); return; }
    show('scx-pat-check', notice('', 'loader', 'กำลังตรวจ…'));
    try {
      const parsed = SCX.parsePattern(text);
      if (!parsed.rows.length) { show('scx-pat-check', notice('danger', 'circle-alert', `ไม่มีแถวที่อ่านได้${parsed.skipped.length ? table(['แถวที่', 'เหตุผล'], parsed.skipped.map((s) => [s.row, s.why])) : ''}`)); return; }
      const [codes, sum] = await Promise.all([Store.scxCodes(), Store.scxSummary(bkk(), bkk())]);
      if (mine !== patPicked) return;
      patReady = { rows: parsed.rows, needTyped: false };
      show('scx-pat-check', patCheckHtml(parsed, new Set((sum.people || []).filter((p) => p.linked).map((p) => p.code)), (codes || []).length));
    } catch (e) { if (mine === patPicked) show('scx-pat-check', notice('danger', 'circle-alert', esc(errText(e)))); }
  }
  async function patConfirm() {
    const job = patReady;
    if (!job) return;
    const typed = el('scx-pat-typed');
    if (job.needTyped && (!typed || typed.value.trim() !== WORD)) { toast(`ยังไม่ได้พิมพ์คำว่า "${WORD}"`); return; }
    patReady = null;
    show('scx-pat-check', '');
    show('scx-pat-result', notice('', 'loader', 'กำลังบันทึก…'));
    try {
      const out = await Store.scxImportPattern(job.rows);
      show('scx-pat-result', notice('success', 'circle-check', `บันทึกแล้ว · ${fmt(out.days)} วัน · ${fmt(out.scans)} สแกน · ${fmt(out.leaves)} ใบลา · ${fmt(out.people)} คน`));
      toast('นำเข้าแล้ว');
      const ta = el('scx-pat'); if (ta) ta.value = '';
    } catch (e) { show('scx-pat-result', notice('danger', 'circle-alert', esc(errText(e)))); toast('นำเข้าไม่สำเร็จ: ' + errText(e)); }
    try { show('scx-history', historyTable(await Store.scxImports())); } catch (e) { /* the list stays */ }
  }

  /* ---- ปฏิทินการลา (readers): a month grid with the count of people on SCX leave per day; tap a day = the names ---- */
  let lcal = { m: null, leaves: [], nameOf: new Map() };
  function leaveCalHtml(m, byDay, today) {
    const first = new Date(m + '-01T00:00:00Z'), n = Number(monthEnd(m).slice(8)), base = '#/leave?tab=leave-cal&';
    const cells = '<span class="ic-day blank" aria-hidden="true"></span>'.repeat(first.getUTCDay()) + Array.from({ length: n }, (_, i) => {
      const k = m + '-' + String(i + 1).padStart(2, '0'), cnt = (byDay.get(k) || new Set()).size, wd = new Date(k + 'T00:00:00Z').getUTCDay();
      const cls = `ic-day${cnt ? ' has leave' : ''}${k === today ? ' today' : ''}${wd === 0 || wd === 6 ? ' we' : ''}`;
      if (!cnt) return `<span class="${cls}"><b>${i + 1}</b></span>`;
      return `<button type="button" class="${cls}" data-action="leave-cal-day" data-day="${esc(k)}" aria-label="${esc(dateTh(k))} · ลา ${cnt} คน"><b>${i + 1}</b><i class="ic-cdot" aria-hidden="true"></i><small>${cnt} คน</small></button>`;
    }).join('');
    return `<div class="ic-head"><h3>ปฏิทินการลา</h3><div class="ic-nav"><a class="icon-btn" href="${esc(base + 'm=' + shiftM(m, -1))}" aria-label="เดือนก่อน">${icon('chevron-left')}</a>
        <b>${esc(thMonth(m))}</b><a class="icon-btn" href="${esc(base + 'm=' + shiftM(m, 1))}" aria-label="เดือนถัดไป">${icon('chevron-right')}</a></div></div>
      <div class="ic-grid">${WD.map((w, i) => `<span class="ic-wd${i === 0 || i === 6 ? ' we' : ''}">${w}</span>`).join('')}${cells}</div>
      <div class="ic-foot"><span class="muted small">ตัวเลข = จำนวนคนที่มีใบลา (จาก School Connex) ครอบคลุมวันนั้น · กดวันเพื่อดูรายชื่อ</span></div>`;
  }
  async function leaveCalTab(q) {
    const today = bkk(), m = /^\d{4}-\d{2}$/.test(q.m || '') ? q.m : today.slice(0, 7);
    const [codes, leaves] = await Promise.all([Store.scxCodes(), Store.scxLeavesInRange(m + '-01', monthEnd(m))]);
    const byDay = new Map();
    for (const l of leaves) for (let d = l.d1 > m + '-01' ? l.d1 : m + '-01', end = l.d2 < monthEnd(m) ? l.d2 : monthEnd(m); d <= end; d = addDays(d, 1)) {
      if (!byDay.has(d)) byDay.set(d, new Set());
      byDay.get(d).add(l.code);
    }
    lcal = { m, leaves, nameOf: new Map((codes || []).map((x) => [x.code, x.name])) };
    const total = new Set(leaves.filter((l) => l.d1 <= today && l.d2 >= today).map((l) => l.code)).size;
    return { html: `${Store.scxMissing ? notice('warn', 'database', 'ฐานข้อมูลยังไม่ได้ติดตั้งระบบมา-ลา-สาย') : ''}
      <div class="grid g4">${stat('calendar-x', 'ลาวันนี้', total, 'คน', 'amber', dateTh(today))}</div>
      <div class="card ic-cal">${leaveCalHtml(m, byDay, today)}</div>` };
  }
  function leaveCalDay(btn) {
    const day = btn.dataset.day, list = (lcal.leaves || []).filter((l) => l.d1 <= day && l.d2 >= day)
      .sort((a, b) => (lcal.nameOf.get(a.code) || a.code).localeCompare(lcal.nameOf.get(b.code) || b.code, 'th'));
    const body = list.length ? `<ul class="at-lvlist">${list.map((l) => `<li><b>${esc(lcal.nameOf.get(l.code) || l.code)}</b> · ${esc(lvName(l.kind))}${l.form ? ' · ' + esc(l.form) : ''} · <span class="nowrap">${esc(l.d1 === l.d2 ? dateTh(l.d1) : rangeTh(l))}</span></li>`).join('')}</ul>`
      : UI.empty('ไม่มีคนลาในวันนี้', 'calendar-check');
    UI.dialog({ title: 'คนลา · ' + dateTh(day), size: 'sm', cancelLabel: 'ปิด', body: `<p class="muted small">${esc(fmt(new Set(list.map((l) => l.code)).size))} คน</p>${body}` });
  }

  /* ---- สรุปการลา (readers): leave days per kind per person, from the imported SCX leaves (Store.scxSummary) ---- */
  let lsum = { list: [], range: null, kinds: [] };
  const leaveDaysScx = (p) => Object.values(p.leave || {}).reduce((s, v) => s + Number(v || 0), 0);
  const sumHref = (q, over = {}) => {
    const v = { tab: 'leave-sum' };
    for (const k of ['r', 'q', 'dept']) if (q[k]) v[k] = q[k];
    for (const [k, x] of Object.entries(over)) { if (x) v[k] = x; else delete v[k]; }
    return '#/leave?' + new URLSearchParams(v).toString();
  };
  async function leaveSumTab(q) {
    const today = bkk(), R = rangeOf(q, today), sum = await Store.scxSummary(R.d1, R.d2);
    const people = (sum.people || []).filter((p) => leaveDaysScx(p) > 0 || Number(p.leave_hours) > 0);
    const term = findKey(q.q);
    const list = people.filter((p) => (!q.dept || p.dept === q.dept) && (!term || findKey(`${p.name} ${p.code}`).includes(term)));
    const kinds = [...new Set(people.flatMap((p) => Object.keys(p.leave || {})))].sort((a, b) => a.localeCompare(b, 'th'));
    const tot = {}; let totHours = 0, totDays = 0;
    list.forEach((p) => { Object.entries(p.leave || {}).forEach(([k, v]) => { tot[k] = (tot[k] || 0) + Number(v); totDays += Number(v); }); totHours += Number(p.leave_hours || 0); });
    const depts = [...new Set((sum.people || []).map((p) => p.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    lsum = { list, range: R, kinds };
    const chip = (k, label) => `<a class="chip${R.key === k ? ' on' : ''}" href="${esc(sumHref(q, { r: k === 'month' ? '' : k }))}">${esc(label)}</a>`;
    const totCards = `<div class="kv-grid hr-kv-dialog">${kv('ลารวม', num(totDays) + ' วันทำการ')}${Object.entries(tot).sort((a, b) => a[0].localeCompare(b[0], 'th')).map(([k, v]) => kv(lvName(k), num(v) + ' วัน')).join('')}${totHours ? kv('ลาเป็นชั่วโมง', num(totHours) + ' ชม.') : ''}</div>`;
    const rows = list.map((p) => `<tr><td><b>${esc(p.name || '—')}</b><div class="muted small">${esc(p.code)}${p.linked === false ? ' · ยังไม่จับคู่' : ''}</div></td>
      <td><div class="hr-cellw">${esc(p.dept || '—')}</div></td><td class="num">${esc(num(leaveDaysScx(p)))}</td><td class="num">${esc(num(p.leave_hours || 0))}</td>
      <td><div class="hr-cellw">${esc(leaveText(p) || '—')}</div></td></tr>`).join('');
    return { html: `${Store.scxMissing ? notice('warn', 'database', 'ฐานข้อมูลยังไม่ได้ติดตั้งระบบมา-ลา-สาย') : ''}
      <div class="chips no-print">${chip('month', 'เดือนนี้')}${chip('prev', 'เดือนก่อน')}${chip('fy', 'ปีงบประมาณนี้')}</div>
      <p class="muted small">${esc(dateTh(R.d1))} – ${esc(dateTh(R.d2))} · นับเฉพาะวันทำการ · ข้อมูลล่าสุดถึง ${esc(sum.last_day ? dateTh(sum.last_day) : 'ยังไม่มีการนำเข้า')}</p>
      <div class="card"><div class="card-head"><h3>${icon('chart-bar', 'i16')} สรุปการลา (จาก School Connex)</h3></div><div class="card-body">${totCards}</div></div>
      <div class="card"><form class="toolbar no-print" data-filter><input type="hidden" name="tab" value="leave-sum">${q.r ? `<input type="hidden" name="r" value="${esc(q.r)}">` : ''}
          <select class="select" name="dept" aria-label="แผนก"><option value="">ทุกแผนก / กลุ่มสาระ</option>${depts.map((d) => `<option value="${esc(d)}"${d === q.dept ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select>
          <input class="input" name="q" placeholder="ค้นหาชื่อหรือรหัส" value="${esc(q.q || '')}" aria-label="ค้นหา"><span class="muted small">พบ ${esc(fmt(list.length))} คน</span></form>
        <div class="at-bar no-print"><button type="button" class="btn green" data-action="leave-sum-xlsx">${icon('file-down', 'i16')} ส่งออก Excel</button></div>
        ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ-สกุล</th><th>แผนก / กลุ่มสาระ</th><th>ลารวม (วันทำการ)</th><th>ลาเป็นชั่วโมง (ชม.)</th><th>รายละเอียด</th></tr></thead><tbody>${rows}</tbody></table></div>` : UI.empty('ไม่มีการลาในช่วงนี้', 'calendar-check')}</div>`,
      after: () => { if (window.App) App.bindFilter('#/leave'); } };
  }
  async function leaveSumXlsx(btn) {
    const { list, range: R, kinds } = lsum;
    if (!list || !R) return;
    if (btn) btn.disabled = true;
    try {
      const X = await UI.loadXlsx();
      const head = ['รหัส', 'ชื่อ-สกุล', 'แผนก / กลุ่มสาระ', ...kinds.map((k) => lvName(k) + ' (วัน)'), 'ลาเป็นชั่วโมง (ชม.)', 'ลารวม (วันทำการ)'];
      const aoa = [head, ...list.map((p) => [p.code, p.name || '', p.dept || '', ...kinds.map((k) => Number((p.leave || {})[k] || 0)), Number(p.leave_hours || 0), leaveDaysScx(p)])];
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(aoa), 'สรุปการลา');
      X.writeFile(wb, `สรุปการลา ${R.d1} ถึง ${R.d2}.xlsx`);
    } catch (e) { toast('ส่งออกไม่สำเร็จ: ' + errText(e)); }
    if (btn) btn.disabled = false;
  }

  // {html, after} for the tabs att, att-all, leave-cal, leave-sum, scx-import, scx-link (js/leave.js decides who sees which; the database returns only what the person may read)
  async function tab(q) {
    if (q.tab === 'scx-import') return importTab();
    if (q.tab === 'scx-link') return linkTab();
    if (q.tab === 'leave-cal') return Store.leaveReader() ? leaveCalTab(q) : { html: `<div class="card">${notice('warn', 'lock', 'เฉพาะงานการลาและผู้ได้รับสิทธิ์')}</div>` };
    if (q.tab === 'leave-sum') return Store.leaveReader() ? leaveSumTab(q) : { html: `<div class="card">${notice('warn', 'lock', 'เฉพาะงานการลาและผู้ได้รับสิทธิ์')}</div>` };
    if (q.tab === 'att-all') {
      if (!Store.leaveReader()) return { html: `<div class="card">${notice('warn', 'lock', 'ไม่มีสิทธิ์ดูภาพรวมมา-ลา-สาย (เฉพาะงานการลาและผู้ได้รับสิทธิ์)')}</div>` };
      return /^\d{5}$/.test(q.who || '') ? personView(q.who, q, true) : overview(q);
    }
    const code = Store.me && Store.me.scx_code;
    if (!code) return { html: `<div class="card">${notice('warn', 'link-2-off', 'ยังไม่ได้เชื่อมรหัส School Connex — ติดต่องานการลา')}</div>` };
    return personView(code, q, false);
  }

  const ACTIONS = { 'scx-confirm': () => confirmImport(), 'scx-link-confirm': confirmLinks, 'scx-unlink': unlink, 'scx-off-add': offAdd, 'scx-off-del': offDelete,
    'att-day': openDay, 'att-xlsx': exportXlsx, 'att-print': printDialog,
    'scx-pat-check': () => patCheck(), 'scx-pat-confirm': () => patConfirm(), 'leave-cal-day': leaveCalDay, 'leave-sum-xlsx': leaveSumXlsx };

  window.Attend = { tab, ACTIONS, _test: { guard, removals, chunks, validate, checkHtml, send, choose, pairsOf, linkError, dupHtml, linkConfirmHtml, view: () => view,
    STATUS, HEADS, personRow, fyRange, fyOf, rangeOf, dayLabel, cellSub, cellCls, dayHtml, lvAmount, calHtml, totalsHtml, printHtml, dateReady, summaryAoa, dayRow, FILT,
    patCheckHtml, leaveCalHtml, leaveSumTab, leaveDaysScx, patReady: () => patReady } };
})();
