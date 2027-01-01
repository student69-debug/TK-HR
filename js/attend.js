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

  /* ---- จับคู่รหัส: SCX code → registry person, "ไม่ต้องสแกน", off days ---- */
  const KINDS = { break: 'ปิดภาคเรียน', online: 'สอนออนไลน์', event: 'งานอื่น' };
  const HOW = { exact: ['b-success', 'ชื่อตรงกัน'], parts: ['b-warning', 'ใกล้เคียง: ชื่อและสกุลตรง'], first: ['b-warning', 'ใกล้เคียง: ชื่อตรง ตรวจก่อน'],
    last: ['b-warning', 'ใกล้เคียง: สกุลตรง ตรวจก่อน'], dup: ['b-danger', 'ชื่อซ้ำในทะเบียน'], none: ['b-neutral', 'ไม่พบชื่อ'] };
  const RANK = { exact: 0, parts: 1, first: 1, last: 1, dup: 2, none: 3 };
  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const findKey = (v) => String(v || '').toLowerCase().replace(/\s+/g, '');
  const opt = (p, sel) => `<option value="${esc(p.id)}"${sel ? ' selected' : ''}>${esc(pname(p))}${p.position ? ' · ' + esc(p.position) : ''}${p.active === false ? ' (ไม่ได้ปฏิบัติงาน)' : ''}</option>`;
  let view = { free: [], people: [], offs: [] };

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
      <td>${esc(p.scx_code)}</td><td>${esc(pname(p))}</td><td>${esc(names.get(p.scx_code) || '—')}</td>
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
    view = { people, offs, free: people.filter((p) => !p.scx_code).sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '', 'th')) };
    const how = new Map(SCX.suggest(codes.map((x) => ({ c: x.code, n: x.name })), people).map((s) => [s.c, s]));
    const rows = codes.map((x) => ({ x, s: how.get(x.code) })).filter((r) => r.s.how !== 'linked').sort((a, b) => RANK[a.s.how] - RANK[b.s.how]);
    const html = `${missing}<div class="card"><div class="card-head"><h3>${icon('link', 'i16')} ยังไม่จับคู่ ${esc(fmt(rows.length))} รหัส</h3></div>
        <div class="card-body"><p class="muted small">ติ๊กไว้ให้เฉพาะชื่อที่ตรงกัน ตรวจรายการอื่นก่อนติ๊ก</p><div id="scx-unlinked">${unlinkedHtml(rows)}</div></div></div>
      ${dupHtml(rows.filter((r) => r.s.how === 'dup').map((r) => r.s), codes, people)}
      <div class="card"><div class="card-head"><h3>${icon('check-check', 'i16')} จับคู่แล้ว ${esc(fmt(people.filter((p) => p.scx_code).length))} คน</h3></div><div id="scx-linked">${linkedHtml(codes, people)}</div></div>
      ${offHtml(offs)}`;
    return { html, after: bindLink };
  }

  async function confirmLinks(btn) {
    const picks = [...document.querySelectorAll('tr[data-code]')].filter((tr) => tr.querySelector('[data-scx-tick]').checked)
      .map((tr) => ({ code: tr.dataset.code, person: tr.querySelector('[data-scx-person]').value }));
    let pairs;
    try { pairs = pairsOf(picks); } catch (e) { toast(e.message); return; }
    if (!pairs.length) { toast('ยังไม่ได้เลือกรายการ'); return; }
    if (!(await UI.confirm(`จับคู่รหัสกับบุคลากร ${fmt(pairs.length)} คน?`, { title: 'ยืนยันการจับคู่', ok: 'จับคู่' }))) return;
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

  // {html, after} for the tabs att, att-all, scx-import, scx-link (js/leave.js decides who sees which)
  async function tab(q) {
    if (q.tab === 'scx-import') return importTab();
    if (q.tab === 'scx-link') return linkTab();
    return { html: `<div class="card">${UI.empty('กำลังจัดทำ', 'hammer')}</div>` };
  }

  const ACTIONS = { 'scx-confirm': () => confirmImport(), 'scx-link-confirm': confirmLinks, 'scx-unlink': unlink, 'scx-off-add': offAdd, 'scx-off-del': offDelete };

  window.Attend = { tab, ACTIONS, _test: { guard, removals, chunks, validate, checkHtml, send, choose, pairsOf, linkError, dupHtml } };
})();
