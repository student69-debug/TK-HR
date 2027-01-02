/* TK HR — งานการลา. Staff file leaves; the people assigned to งานการลา (or the admin) check; hr_approver / hr_admin approves or rejects.
   Days are computed in the database (Mon–Fri minus hr_holidays); the page only shows an estimate while typing.
   Leave history is sensitive: the owner sees own, TK HR rights holders see all (RLS). Every value goes through esc(). */
(function () {
  const { esc, icon, fmtDate, toast } = UI;
  const KINDS = { sick: 'ลาป่วย', personal: 'ลากิจส่วนตัว', maternity: 'ลาคลอดบุตร', paternity: 'ลาไปช่วยเหลือภริยาที่คลอดบุตร', ordination: 'ลาอุปสมบท / ประกอบพิธีฮัจย์',
    vacation: 'ลาพักผ่อน', study: 'ลาศึกษาต่อ / ฝึกอบรม', other: 'ลาอื่น ๆ' };
  const STATUS = { pending: ['รอตรวจ', 'b-warning'], checked: ['รออนุมัติ', 'b-info'], approved: ['อนุมัติแล้ว', 'b-success'], rejected: ['ไม่อนุมัติ', 'b-danger'], cancelled: ['ยกเลิก', 'b-neutral'] };
  const HALF = { am: 'ครึ่งวันเช้า', pm: 'ครึ่งวันบ่าย' };
  const opts = (list, cur, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const bkk = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d);
  const dateTh = (d) => (d ? fmtDate(d + 'T00:00:00') : '—');
  const fyOf = (iso) => Number(iso.slice(0, 4)) + (Number(iso.slice(5, 7)) >= 10 ? 1 : 0);
  const be = (y) => y + 543;
  const badge = (s) => `<span class="badge ${STATUS[s][1]}">${esc(STATUS[s][0])}</span>`;
  const range = (x) => (x.start_date === x.end_date ? dateTh(x.start_date) + (x.half ? ' (' + HALF[x.half] + ')' : '') : `${dateTh(x.start_date)} – ${dateTh(x.end_date)}`);
  const isApprover = () => Store.has('hr_approver') || Store.has('hr_admin');
  const mine = () => (Store.leaves || []).filter((x) => x.user_id === Store.profile.id);
  const active = (x) => x.status !== 'rejected' && x.status !== 'cancelled';
  // estimate while typing; the database computes the real number
  function workdays(from, to, holidays) {
    if (!from || !to || to < from) return 0;
    const hol = new Set((holidays || []).map((h) => h.day));
    let n = 0;
    for (let d = new Date(from + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= to && n < 800; d.setUTCDate(d.getUTCDate() + 1)) {
      const k = d.toISOString().slice(0, 10), w = d.getUTCDay();
      if (w !== 0 && w !== 6 && !hol.has(k)) n++;
    }
    return n;
  }
  function sumByKind(list, fy) {
    const out = {};
    list.filter((x) => x.fy === fy && x.status === 'approved').forEach((x) => { out[x.kind] = (out[x.kind] || 0) + Number(x.days); });
    return out;
  }
  function stat(ic, label, val, unit, tone, hint, href, on) {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="card stat${href ? ' link' : ''}${on ? ' on' : ''}"${href ? ` href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone || ''}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(val)}<small> ${esc(unit)}</small></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</${tag}>`;
  }
  const fileLink = (x) => (x.file ? `<button class="btn sm ghost" data-action="leave-file" data-path="${esc(x.file)}">${icon('paperclip', 'i16')} ไฟล์แนบ</button>` : '');

  function row(x, who, acts) {
    return `<tr><td class="nowrap">${esc(range(x))}</td>${who ? `<td>${esc(x.by_name || '—')}</td>` : ''}<td>${esc(KINDS[x.kind])}</td><td class="num">${esc(String(Number(x.days)))} วัน</td>
      <td>${badge(x.status)}${x.approve_note || x.check_note ? `<div class="muted small">${esc(x.approve_note || x.check_note)}</div>` : ''}</td>
      <td>${esc(x.reason || '')}</td><td><div class="row-acts">${fileLink(x)}<button class="icon-btn" data-action="leave-view" data-id="${esc(x.id)}" title="รายละเอียด" aria-label="รายละเอียดใบลา">${icon('eye')}</button>${acts || ''}</div></td></tr>`;
  }
  const table = (list, who, actsFn) => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่ลา</th>${who ? '<th>ผู้ลา</th>' : ''}<th>ประเภท</th><th>จำนวน</th><th>สถานะ</th><th>เหตุผล</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>
    ${list.length ? list.map((x) => row(x, who, actsFn ? actsFn(x) : '')).join('') : `<tr><td colspan="${who ? 7 : 6}">${UI.empty('ไม่มีใบลา', 'calendar-x')}</td></tr>`}</tbody></table></div>`;

  async function page(q) {
    const reads = Store.leaveReader(), off = Store.job('leave');
    await Store.loadHolidays();
    const today = bkk(), tab = q.tab || 'att';
    // ยื่นใบลาออนไลน์ (hr_leaves) ถูกซ่อนแล้ว (user 3 ม.ค. 2027): ดูแค่ มา / ลา จาก School Connex. ตารางและ RPC เดิมยังอยู่
    const tabs = `<div class="tabs no-print">${[['att', 'มา-ลา-สาย ของฉัน'],
      ...(reads ? [['att-all', 'มา-ลา-สาย ทั้งหมด'], ['leave-cal', 'ปฏิทินการลา'], ['leave-sum', 'สรุปการลา']] : []),
      ...(off ? [['holidays', 'วันหยุดราชการ'], ['scx-import', 'นำเข้า School Connex'], ['scx-link', 'จับคู่รหัส']] : [])]
      .map(([k, l]) => `<button data-href="#/leave?tab=${k}" class="${k === tab ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;

    if (tab === 'holidays' && off) {
      const hs = (Store.holidays || []).filter((h) => fyOf(h.day) >= fyOf(today) - 1);
      return { title: 'งานการลา', actions: `<button class="btn primary" data-action="holiday-new">${icon('plus', 'i16')} เพิ่มวันหยุด</button>`, html: tabs + `<div class="card">
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>ชื่อวันหยุด</th><th><span class="sr-only">ลบ</span></th></tr></thead><tbody>
        ${hs.length ? hs.map((h) => `<tr><td class="nowrap">${esc(dateTh(h.day))}</td><td>${esc(h.name)}</td><td><button class="icon-btn" data-action="holiday-del" data-day="${esc(h.day)}" title="ลบ" aria-label="ลบวันหยุด">${icon('trash-2')}</button></td></tr>`).join('')
          : `<tr><td colspan="3">${UI.empty('ยังไม่ได้บันทึกวันหยุดราชการ', 'calendar')}</td></tr>`}</tbody></table></div></div>
        <p class="muted small">วันหยุดที่บันทึกไว้จะไม่นับเป็นวันลา (นับเฉพาะวันจันทร์–ศุกร์ที่ไม่ใช่วันหยุด) · ใบลาที่ยื่นไปแล้วไม่คำนวณใหม่</p>` };
    }
    // มา-ลา-สาย ของฉัน / ทั้งหมด · ปฏิทิน / สรุป (SCX) · นำเข้า · จับคู่รหัส — js/attend.js (the database refuses anyway)
    const t = await Attend.tab(q);
    return { title: 'งานการลา', html: tabs + t.html, after: t.after };
  }

  function leaveDialog() {
    const today = bkk();
    const d = UI.dialog({
      title: 'ยื่นใบลา', size: 'lg', submitLabel: 'ยื่นใบลา',
      body: `<div class="form-grid">
        <div class="field full"><label>ประเภทการลา <span class="req">*</span></label><select class="select" name="kind" required>${opts(Object.entries(KINDS), 'sick')}</select></div>
        <div class="field"><label>ตั้งแต่วันที่ <span class="req">*</span></label><input class="input" type="date" name="start_date" required value="${today}"></div>
        <div class="field"><label>ถึงวันที่ <span class="req">*</span></label><input class="input" type="date" name="end_date" required value="${today}"></div>
        <div class="field full" data-half><label>ลาเต็มวัน / ครึ่งวัน</label><div class="chips">
          <label class="check"><input type="radio" name="half" value="" checked> เต็มวัน</label><label class="check"><input type="radio" name="half" value="am"> ครึ่งวันเช้า</label><label class="check"><input type="radio" name="half" value="pm"> ครึ่งวันบ่าย</label></div></div>
        <div class="field full"><div class="notice" data-days>${icon('info', 'i16')}<span></span></div></div>
        <div class="field full"><label>เหตุผล / รายละเอียด</label><textarea class="textarea" name="reason" maxlength="1000" rows="3"></textarea></div>
        <div class="field full"><label>ระหว่างลาติดต่อได้ที่</label><input class="input" name="contact" maxlength="300" placeholder="ที่อยู่ / เบอร์โทร"></div>
        <div class="field full"><label>แนบไฟล์ (ใบรับรองแพทย์ ฯลฯ ไม่บังคับ · JPG / PNG / PDF ไม่เกิน 5 MB)</label><input class="input" type="file" name="file" accept="image/jpeg,image/png,application/pdf"></div>
      </div>`,
      onSubmit: async (v, form) => {
        const f = form.file.files[0];
        if (f && f.size > 5 * 1024 * 1024) throw new Error('ไฟล์ใหญ่เกิน 5 MB');
        const p = { kind: v.kind, start_date: v.start_date, end_date: v.end_date, half: form.start_date.value === form.end_date.value ? v.half : '', reason: v.reason, contact: v.contact };
        await Store.leaveSave(p, f);
        toast('ยื่นใบลาแล้ว · รอเจ้าหน้าที่บุคคลตรวจ');
        App.go('#/leave');
      },
    });
    const f = d.form;
    const upd = () => {
      if (f.end_date.value < f.start_date.value) f.end_date.value = f.start_date.value;
      const one = f.start_date.value === f.end_date.value;
      f.querySelector('[data-half]').hidden = !one;
      let n = workdays(f.start_date.value, f.end_date.value, Store.holidays);
      const half = one && f.querySelector('input[name=half]:checked').value;
      if (half) n *= 0.5;
      f.querySelector('[data-days] span').textContent = n ? `ประมาณ ${n} วันทำการ (ไม่นับเสาร์-อาทิตย์และวันหยุดราชการ)` : 'ช่วงที่เลือกไม่มีวันทำการ';
    };
    f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
  }

  function viewDialog(id) {
    const x = (Store.leaves || []).find((y) => y.id === id);
    if (!x) return;
    const A = { file: 'ยื่นใบลา', check: 'เจ้าหน้าที่บุคคลตรวจแล้ว', approve: 'อนุมัติ', reject: 'ไม่อนุมัติ', cancel: 'ยกเลิก' };
    UI.dialog({
      title: 'ใบลา · ' + KINDS[x.kind], size: 'lg', cancelLabel: 'ปิด',
      body: `<div class="kv-grid hr-kv-dialog">
          <div class="kv"><span class="muted">ผู้ลา</span><b>${esc(x.by_name || '—')}</b></div>
          <div class="kv"><span class="muted">วันที่ลา</span><b>${esc(range(x))}</b></div>
          <div class="kv"><span class="muted">จำนวน</span><b>${esc(String(Number(x.days)))} วันทำการ</b></div>
          <div class="kv"><span class="muted">สถานะ</span><b>${badge(x.status)}</b></div>
          <div class="kv"><span class="muted">เหตุผล</span><b>${esc(x.reason || '—')}</b></div>
          <div class="kv"><span class="muted">ติดต่อระหว่างลา</span><b>${esc(x.contact || '—')}</b></div></div>
        <h4>ขั้นตอน</h4><ol class="hr-log-steps">${(x.log || []).map((l) => `<li><b>${esc(A[l.action] || l.action)}</b> · ${esc(l.by || '')} · <span class="muted">${esc(fmtDate(l.at, true))}</span>${l.note ? `<div>${esc(l.note)}</div>` : ''}</li>`).join('')}</ol>
        ${x.file ? `<button type="button" class="btn sm ghost" data-action="leave-file" data-path="${esc(x.file)}">${icon('paperclip', 'i16')} เปิดไฟล์แนบ</button>` : ''}`,
    });
  }

  function actDialog(id, act) {
    const x = (Store.leaves || []).find((y) => y.id === id);
    if (!x) return;
    const T = { check: ['ตรวจใบลา', 'ตรวจแล้ว ส่งให้ผู้อนุมัติ', 'blue', false], approve: ['อนุมัติใบลา', 'อนุมัติ', 'green', false], reject: ['ไม่อนุมัติใบลา', 'ไม่อนุมัติ', 'accent', true], cancel: ['ยกเลิกใบลา', 'ยกเลิกใบลา', 'accent', x.user_id !== Store.profile.id] }[act];
    UI.dialog({
      title: T[0], size: 'sm', submitLabel: T[1], submitClass: T[2],
      body: `<p><b>${esc(x.by_name || '')}</b><br>${esc(KINDS[x.kind])} · ${esc(range(x))} · ${esc(String(Number(x.days)))} วัน</p>
        <div class="field"><label>${T[3] ? 'เหตุผล <span class="req">*</span>' : 'หมายเหตุ (ไม่บังคับ)'}</label><textarea class="textarea" name="note" maxlength="500" rows="3"${T[3] ? ' required' : ''}></textarea></div>`,
      onSubmit: async (v) => { await Store.leaveAction(id, act, v.note); toast('บันทึกแล้ว'); App.render(); },
    });
  }

  async function exportXlsx(fy) {
    const X = await UI.loadXlsx();
    const rows = (Store.leaves || []).filter((x) => x.fy === fy).map((x) => ({ 'ผู้ลา': x.by_name || '', 'ประเภท': KINDS[x.kind], 'ตั้งแต่': x.start_date, 'ถึง': x.end_date, 'ครึ่งวัน': x.half ? HALF[x.half] : '',
      'จำนวนวัน': Number(x.days), 'สถานะ': STATUS[x.status][0], 'เหตุผล': x.reason || '', 'ผู้ตรวจ': x.check_name || '', 'ผู้อนุมัติ': x.approve_name || '', 'หมายเหตุ': x.approve_note || x.check_note || '' }));
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ 'ผู้ลา': '' }]), 'ใบลา');
    X.writeFile(wb, `การลา-ปีงบประมาณ-${be(fy)}.xlsx`);
  }

  const ACTIONS = {
    'leave-new': () => { if (!Store.holidays) Store.loadHolidays().catch(() => null); leaveDialog(); },
    'leave-view': (b) => viewDialog(b.dataset.id),
    'leave-act': (b) => actDialog(b.dataset.id, b.dataset.act),
    'leave-export': (b) => exportXlsx(Number(b.dataset.fy)),
    'leave-file': async (b) => { const u = (await Store.signedUrls('hr-leave', [b.dataset.path])).get(b.dataset.path); if (u) window.open(u, '_blank', 'noopener'); else toast('เปิดไฟล์ไม่ได้'); },
    'holiday-new': () => UI.dialog({ title: 'เพิ่มวันหยุดราชการ', size: 'sm', body: `<div class="field"><label>วันที่ <span class="req">*</span></label><input class="input" type="date" name="day" required></div>
        <div class="field"><label>ชื่อวันหยุด <span class="req">*</span></label><input class="input" name="name" required maxlength="120" placeholder="เช่น วันพ่อแห่งชาติ"></div>`,
      onSubmit: async (v) => { await Store.holidaySet(v.day, v.name); App.render(); } }),
    'holiday-del': async (b) => { if (await UI.confirm('ลบวันหยุดนี้?', { title: 'ลบวันหยุด', ok: 'ลบ', tone: 'danger' })) { await Store.holidaySet(b.dataset.day, ''); App.render(); } },
  };

  window.Leave = { page, ACTIONS, KINDS, _test: { workdays, sumByKind, fyOf } };
})();
