/* TK HR round 5 — ฝึกประสบการณ์วิชาชีพ (student teachers).
   Officers: register, edit, delete (bin), export. Mentors: their own student teachers, review weekly logs, confirm days.
   Student teachers (accounts that are not staff, linked by e-mail): own page only — check in / out, weekly log.
   Every value goes through esc(); the database functions check every right again. */
(function () {
  const { esc, icon, fmtDate, toast } = UI;
  const fullName = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const opts = (list, cur, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const errText = (e) => (e && e.message) || String(e);
  const bkk = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d); // yyyy-mm-dd
  const dateTh = (d) => (d ? fmtDate(d + 'T00:00:00') : '—');
  const timeTh = (t) => (t ? new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) + ' น.' : '—');
  const phoneFmt = (p) => (p && /^0\d{9}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}` : p || '');
  // Monday of the week of an ISO date
  const monday = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const weekLabel = (w) => `${dateTh(w)} – ${dateTh(addDays(w, 4))}`;
  // weeks from the start of the internship (or 8 weeks back) up to this week, newest first
  function weeks(x, today = bkk()) {
    const end = monday(x.end_date && x.end_date < today ? x.end_date : today);
    let w = monday(x.start_date || addDays(today, -49));
    const out = [];
    for (let i = 0; w <= end && i < 60; i++, w = addDays(w, 7)) out.push(w);
    return out.reverse();
  }
  const termText = (x) => (x.year ? `${x.term ? x.term + '/' : ''}${x.year}` : '');
  const inPeriod = (x, d = bkk()) => (!x.start_date || d >= x.start_date) && (!x.end_date || d <= x.end_date);
  function stat(ic, label, val, unit, tone, hint, href, on) {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="card stat${href ? ' link' : ''}${on ? ' on' : ''}"${href ? ` href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone || ''}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(val)}<small> ${esc(unit)}</small></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</${tag}>`;
  }

  const days = (id) => (Store.internDays || []).filter((d) => d.intern_id === id);
  const logs = (id) => (Store.internLogs || []).filter((l) => l.intern_id === id);
  const waiting = (id) => logs(id).filter((l) => !l.review_at).length;
  const mentorName = (x) => { const m = (Store.people || []).find((p) => p.id === x.mentor_id) || (Store.me && Store.me.id === x.mentor_id ? Store.me : null); return m ? fullName(m) : x.mentor_name || ''; };

  /* ---------------------------------------------------------------- one student teacher (shared by self / mentor / officer) */
  function detailHtml(x, mode) {
    const self = mode === 'self';
    const today = bkk();
    const ds = days(x.id), ls = logs(x.id);
    const td = ds.find((d) => d.day === today);
    const head = `<div class="card"><div class="list-row hr-intern-head">${UI.staffAvatar(x.user_id, fullName(x), 'lg')}<div class="grow">
        <b class="hr-name">${esc(fullName(x))}${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''}</b>
        <div class="muted small">${esc([x.university, x.major].filter(Boolean).join(' · ') || 'ยังไม่ระบุมหาวิทยาลัย / สาขา')}</div></div>
        ${!x.active ? '<span class="badge b-neutral">สิ้นสุดการฝึกแล้ว</span>' : ''}</div>
      <div class="kv-grid">
        <div class="kv"><span class="muted">ภาคเรียน</span><b>${esc(termText(x) || '—')}</b></div>
        <div class="kv"><span class="muted">ช่วงฝึก</span><b>${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))}</b></div>
        <div class="kv"><span class="muted">ครูพี่เลี้ยง</span><b>${esc(mentorName(x) || '—')}</b></div>
        <div class="kv"><span class="muted">อาจารย์นิเทศ</span><b>${esc(x.supervisor || '—')}</b></div>
        <div class="kv"><span class="muted">วิชา / ห้องที่สอน</span><b>${esc(x.subjects || '—')}</b></div>
        <div class="kv"><span class="muted">ติดต่อ</span><b>${esc([phoneFmt(x.phone), x.email].filter(Boolean).join(' · ') || '—')}</b></div>
      </div></div>`;
    const check = self ? `<div class="card hr-check"><div class="card-head"><h3>${icon('clock', 'i16')} ลงเวลาวันนี้ · ${esc(dateTh(today))}</h3></div>
        ${inPeriod(x, today) ? `<div class="hr-check-row">
          <button class="btn primary hr-big" data-action="intern-in"${td ? ' disabled' : ''}>${icon('log-in', 'i20')}<span>ลงเวลามา<small>${td ? esc(timeTh(td.in_at)) : 'ยังไม่ลงเวลา'}</small></span></button>
          <button class="btn accent hr-big" data-action="intern-out"${!td || td.out_at ? ' disabled' : ''}>${icon('log-out', 'i20')}<span>ลงเวลากลับ<small>${td && td.out_at ? esc(timeTh(td.out_at)) : 'ยังไม่ลงเวลา'}</small></span></button></div>
          <p class="muted small hr-pad">เวลาที่บันทึกเป็นเวลาของเซิร์ฟเวอร์ ลงได้วันละครั้ง · ลืมลงเวลาให้แจ้งครูพี่เลี้ยง</p>`
        : `<div class="notice">${icon('info', 'i16')}<span>วันนี้อยู่นอกช่วงฝึกประสบการณ์ (${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))})</span></div>`}</div>` : '';
    const ok = ds.filter((d) => d.ok_at).length;
    const base = self ? '#/intern?' : '#/intern?id=' + x.id + '&';
    const cards = `<div class="grid g4">
      ${stat('calendar-check', 'วันที่มาฝึก', ds.length, 'วัน', 'green', ok ? `ครูพี่เลี้ยงยืนยัน ${ok} วัน` : 'รอครูพี่เลี้ยงยืนยัน', base + 'go=in-days')}
      ${stat('notebook-pen', 'บันทึกที่ส่ง', ls.length, 'สัปดาห์', '', `จาก ${weeks(x).length} สัปดาห์`, base + 'go=in-logs')}
      ${stat('message-square-warning', 'รอครูพี่เลี้ยงตรวจ', waiting(x.id), 'บันทึก', 'amber', '', base + 'go=in-logs')}
      ${stat('circle-check', 'ตรวจแล้ว', ls.filter((l) => l.review_at).length, 'บันทึก', 'blue', '', base + 'go=in-logs')}</div>`;
    const canReview = !self && (Store.job('intern') || x.mentor_id === (Store.me && Store.me.id));
    const logRows = weeks(x).map((w) => {
      const l = ls.find((y) => y.week_start === w);
      const state = !l ? '<span class="badge b-neutral">ยังไม่ส่ง</span>' : l.review_at ? '<span class="badge b-success">ตรวจแล้ว</span>' : '<span class="badge b-warning">รอตรวจ</span>';
      const body = l ? `<div class="hr-log"><div><b>สิ่งที่สอน / ทำ</b><p>${esc(l.taught || '')}</p></div>
          ${l.problems ? `<div><b>ปัญหาที่พบ</b><p>${esc(l.problems)}</p></div>` : ''}${l.learned ? `<div><b>สิ่งที่ได้เรียนรู้</b><p>${esc(l.learned)}</p></div>` : ''}
          ${l.review_at ? `<div class="hr-review"><b>${icon('message-circle', 'i16')} ความเห็นครูพี่เลี้ยง</b><p>${esc(l.review_note || 'ตรวจแล้ว (ไม่มีความเห็นเพิ่ม)')}</p>
            <span class="muted small">${esc(l.review_name || '')} · ${esc(fmtDate(l.review_at, true))}</span></div>` : ''}
          <span class="muted small">ส่งเมื่อ ${esc(fmtDate(l.submitted_at, true))}</span></div>` : '';
      const act = self && x.active && (!l || !l.review_at) ? `<button class="btn sm ${l ? 'blue' : 'primary'}" data-action="intern-log" data-week="${esc(w)}">${icon(l ? 'pencil' : 'send', 'i16')} ${l ? 'แก้บันทึก' : 'ส่งบันทึก'}</button>`
        : canReview && l && !l.review_at ? `<button class="btn sm green" data-action="intern-review" data-id="${esc(l.id)}">${icon('check', 'i16')} ตรวจ / ให้ความเห็น</button>` : '';
      return `<details class="hr-week"${l && !l.review_at ? ' open' : ''}><summary><span class="grow"><b>สัปดาห์ ${esc(weekLabel(w))}</b></span>${state}</summary>
        ${body || '<p class="muted small hr-pad">ยังไม่มีบันทึกสัปดาห์นี้</p>'}${act ? `<div class="hr-week-act">${act}</div>` : ''}</details>`;
    }).join('');
    const dayRows = ds.length ? ds.map((d) => `<tr><td class="nowrap">${esc(dateTh(d.day))}</td><td>${esc(timeTh(d.in_at))}</td><td>${esc(timeTh(d.out_at))}</td>
        <td>${d.ok_at ? `<span class="badge b-success">${icon('check', 'i16')} ${esc(d.ok_name || '')}</span>` : '<span class="badge b-neutral">รอยืนยัน</span>'}</td>
        ${canReview ? `<td><button class="btn sm ${d.ok_at ? 'ghost' : 'green'}" data-action="intern-day" data-id="${esc(d.id)}" data-ok="${d.ok_at ? '0' : '1'}">${d.ok_at ? 'ยกเลิกยืนยัน' : 'ยืนยัน'}</button></td>` : ''}</tr>`).join('')
      : `<tr><td colspan="${canReview ? 5 : 4}">${UI.empty('ยังไม่มีการลงเวลา', 'clock')}</td></tr>`;
    return `${head}${check}${cards}
      <div class="card" id="in-logs"><div class="card-head"><h3>${icon('notebook-pen', 'i16')} บันทึกรายสัปดาห์</h3></div>${logRows || UI.empty('ยังไม่ถึงช่วงฝึก', 'notebook-pen')}</div>
      <div class="card" id="in-days"><div class="card-head"><h3>${icon('calendar-check', 'i16')} การลงเวลา</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>มา</th><th>กลับ</th><th>ครูพี่เลี้ยง</th>${canReview ? '<th><span class="sr-only">ยืนยัน</span></th>' : ''}</tr></thead><tbody>${dayRows}</tbody></table></div></div>`;
  }

  /* ---------------------------------------------------------------- pages */
  async function page(q) {
    if (Store.isIntern()) {
      await Store.loadInterns(true);
      const x = (Store.interns || []).find((y) => y.id === Store.intern.id) || Store.intern;
      x.mentor_name = Store.intern.mentor_name;
      return { title: 'ฝึกประสบการณ์ของฉัน', html: detailHtml(x, 'self') };
    }
    const reads = Store.internReader(), off = Store.job('intern');
    await Promise.all([Store.loadInterns(), reads ? Store.loadPeople() : null]);
    const all = Store.interns || [];
    if (q.id) {
      const x = all.find((y) => y.id === q.id);
      if (!x) return { title: 'ฝึกประสบการณ์วิชาชีพ', html: `<div class="notice danger">${icon('circle-alert', 'i16')}<span>ไม่พบนักศึกษาคนนี้ หรือคุณไม่ได้เป็นครูพี่เลี้ยง</span></div>` };
      return { title: 'ฝึกประสบการณ์วิชาชีพ', actions: `<a class="btn blue" href="#/intern">${icon('arrow-left', 'i16')} กลับรายชื่อ</a>${off ? `<button class="btn primary" data-action="intern-edit" data-id="${esc(x.id)}">${icon('pencil', 'i16')} แก้ไขข้อมูล</button>` : ''}`, html: detailHtml(x, 'staff') };
    }
    const today = bkk();
    const term = (q.q || '').trim();
    const terms = [...new Set(all.map(termText).filter(Boolean))].sort().reverse();
    const shown = all.filter((x) => (q.active === 'no' ? !x.active : x.active) && (!term || fullName(x).includes(term) || (x.university || '').includes(term) || (x.major || '').includes(term))
      && (!q.term || termText(x) === q.term) && (q.acc !== 'none' || !x.user_id) && (q.wait !== '1' || waiting(x.id)) && (q.today !== '1' || days(x.id).some((d) => d.day === today)));
    const active = all.filter((x) => x.active);
    const href = (extra) => '#/intern?' + new URLSearchParams(extra).toString();
    const cards = `<div class="grid g4">
      ${stat('users', reads ? 'นักศึกษาฝึกประสบการณ์' : 'นักศึกษาในความดูแล', active.length, 'คน', '', 'ที่ยังฝึกอยู่', '#/intern', !q.acc && !q.wait && !q.today && q.active !== 'no')}
      ${stat('calendar-check', 'มาฝึกวันนี้', active.filter((x) => days(x.id).some((d) => d.day === today)).length, 'คน', 'green', dateTh(today), href({ today: 1 }), q.today === '1')}
      ${stat('message-square-warning', 'บันทึกรอตรวจ', active.reduce((n, x) => n + waiting(x.id), 0), 'บันทึก', 'amber', 'ครูพี่เลี้ยงยังไม่ตรวจ', href({ wait: 1 }), q.wait === '1')}
      ${stat('user-x', 'ยังไม่ผูกบัญชี', active.filter((x) => !x.user_id).length, 'คน', 'red', 'นักศึกษายังไม่ได้เข้าระบบ', href({ acc: 'none' }), q.acc === 'none')}</div>`;
    const actions = off ? `<button class="btn primary" data-action="intern-new">${icon('user-plus', 'i16')} เพิ่มนักศึกษา</button>
      <button class="btn blue" data-action="intern-export">${icon('file-down', 'i16')} ส่งออก Excel</button>` : '';
    const help = off ? `<div class="notice">${icon('info', 'i16')}<span>ใส่ <b>อีเมลของนักศึกษา</b> ตอนเพิ่มรายชื่อ แล้วให้นักศึกษาสมัครบัญชีด้วยอีเมลนั้น (หรือเข้าด้วย Google) ระบบผูกบัญชีให้เองเมื่อนักศึกษาเข้า TK HR ครั้งแรก · บัญชีนักศึกษาเห็นเฉพาะหน้าฝึกประสบการณ์ของตัวเอง ไม่เห็นข้อมูลนักเรียนหรือข้อมูลครู<br>
      ใน Student Life บัญชีนี้จะอยู่ในรายการ <b>รออนุมัติ</b> · <b>อย่ากดอนุมัติเป็นครู</b></span></div>` : '';
    return {
      title: reads ? 'ฝึกประสบการณ์วิชาชีพ' : 'นักศึกษาในความดูแล',
      actions,
      html: cards + help + `<div class="card"><form class="toolbar" data-filter>
          <input class="input" name="q" placeholder="ค้นหาชื่อ / มหาวิทยาลัย / สาขา" value="${esc(term)}" aria-label="ค้นหา">
          <select class="select" name="term" aria-label="ภาคเรียน">${opts(terms.map((t) => [t, 'ภาคเรียน ' + t]), q.term, 'ทุกภาคเรียน')}</select>
          <select class="select" name="active" aria-label="สถานะ">${opts([['', 'กำลังฝึก'], ['no', 'สิ้นสุดการฝึกแล้ว']], q.active || '')}</select>
          ${['acc', 'wait', 'today'].filter((k) => q[k]).map((k) => `<input type="hidden" name="${k}" value="${esc(q[k])}">`).join('')}
          <span class="muted small">พบ ${shown.length} คน</span></form>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ - สกุล</th><th>มหาวิทยาลัย / สาขา</th><th>ภาคเรียน / ช่วงฝึก</th><th>ครูพี่เลี้ยง</th><th>มาฝึก</th><th>บันทึก</th><th>บัญชี</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>
        ${shown.length ? shown.map((x) => `<tr><td><a href="#/intern?id=${esc(x.id)}"><b>${esc(fullName(x))}</b></a>${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''}</td>
          <td>${esc([x.university, x.major].filter(Boolean).join(' · ') || '—')}</td>
          <td class="nowrap">${esc(termText(x) || '—')}<div class="muted small">${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))}</div></td>
          <td>${esc(mentorName(x) || '—')}</td><td class="num">${days(x.id).length} วัน</td>
          <td>${logs(x.id).length} ส่ง${waiting(x.id) ? ` <span class="badge b-warning">รอตรวจ ${waiting(x.id)}</span>` : ''}</td>
          <td>${x.user_id ? `<span class="badge b-success">${icon('link', 'i16')} ผูกแล้ว</span>` : '<span class="badge b-neutral">ยังไม่ผูก</span>'}</td>
          <td><div class="row-acts"><a class="icon-btn" href="#/intern?id=${esc(x.id)}" title="ดู" aria-label="ดู ${esc(fullName(x))}">${icon('eye')}</a>
            ${off ? `<button class="icon-btn" data-action="intern-edit" data-id="${esc(x.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(fullName(x))}">${icon('pencil')}</button>
            <button class="icon-btn" data-action="intern-delete" data-id="${esc(x.id)}" title="ลบ" aria-label="ลบ ${esc(fullName(x))}">${icon('trash-2')}</button>` : ''}</div></td></tr>`).join('')
          : `<tr><td colspan="8">${UI.empty(all.length ? 'ไม่พบตามเงื่อนไข' : off ? 'ยังไม่มีนักศึกษา · กด "เพิ่มนักศึกษา"' : 'ยังไม่มีนักศึกษาในความดูแลของคุณ', 'school')}</td></tr>`}
        </tbody></table></div></div>
        ${off ? '<p class="muted small">นักศึกษาที่ลบแล้วอยู่ในแท็บ "ที่ลบไว้ (30 วัน)" ของทะเบียนบุคลากร · ประวัติการแก้ไขอยู่ในแท็บ "ประวัติการเปลี่ยนแปลง"</p>' : ''}`,
      after: () => App.bindFilter('#/intern'),
    };
  }

  /* ---------------------------------------------------------------- dialogs */
  function internDialog(x) {
    const creating = !x;
    x = x || { year: new Date().getFullYear() + 543 };
    const ph = UI.numAttrs ? UI.numAttrs('phone') : '';
    const mentors = (Store.people || []).filter((p) => p.active).map((p) => [p.id, fullName(p) + (p.dept ? ' · ' + p.dept : '')]);
    UI.dialog({
      title: creating ? 'เพิ่มนักศึกษาฝึกประสบการณ์' : 'แก้ไขข้อมูลนักศึกษา',
      size: 'lg',
      body: `<div class="form-grid">
        <div class="field"><label>คำนำหน้า</label><input class="input" name="prefix" list="dl-in-prefix" maxlength="40" value="${esc(x.prefix || '')}"><datalist id="dl-in-prefix"><option value="นาย"><option value="นางสาว"><option value="นาง"></datalist></div>
        <div class="field"><label>ชื่อ <span class="req">*</span></label><input class="input" name="first_name" required maxlength="80" value="${esc(x.first_name || '')}"></div>
        <div class="field"><label>นามสกุล</label><input class="input" name="last_name" maxlength="80" value="${esc(x.last_name || '')}"></div>
        <div class="field"><label>ชื่อเล่น</label><input class="input" name="nick" maxlength="40" value="${esc(x.nick || '')}"></div>
        <div class="field"><label>อีเมลของนักศึกษา (ใช้ผูกบัญชี)</label><input class="input" type="email" name="email" maxlength="200" value="${esc(x.email || '')}"></div>
        <div class="field"><label>เบอร์โทร</label><input class="input" name="phone" ${ph} value="${esc(x.phone || '')}"></div>
        <div class="field"><label>มหาวิทยาลัย</label><input class="input" name="university" maxlength="160" value="${esc(x.university || '')}"></div>
        <div class="field"><label>สาขาวิชา</label><input class="input" name="major" maxlength="160" value="${esc(x.major || '')}"></div>
        <div class="field"><label>ปีการศึกษา (พ.ศ.)</label><input class="input" type="number" name="year" min="2560" max="2700" value="${esc(x.year || '')}"></div>
        <div class="field"><label>ภาคเรียน</label><select class="select" name="term">${opts([['1', 'ภาคเรียนที่ 1'], ['2', 'ภาคเรียนที่ 2']], x.term, 'ทั้งปีการศึกษา')}</select></div>
        <div class="field"><label>วันเริ่มฝึก</label><input class="input" type="date" name="start_date" value="${esc(x.start_date || '')}"></div>
        <div class="field"><label>วันสิ้นสุด</label><input class="input" type="date" name="end_date" value="${esc(x.end_date || '')}"></div>
        <div class="field full"><label>ครูพี่เลี้ยง (จากทะเบียนบุคลากร)</label><select class="select" name="mentor_id">${opts(mentors, x.mentor_id, '— ยังไม่กำหนด —')}</select></div>
        <div class="field"><label>อาจารย์นิเทศ</label><input class="input" name="supervisor" maxlength="160" value="${esc(x.supervisor || '')}"></div>
        <div class="field"><label>วิชา / ห้องที่สอน</label><input class="input" name="subjects" maxlength="300" value="${esc(x.subjects || '')}" placeholder="เช่น ภาษาไทย ม.1/1–1/3"></div>
        <div class="field full"><label>หมายเหตุ (เห็นเฉพาะเจ้าหน้าที่ / ครูพี่เลี้ยง)</label><textarea class="textarea" name="note" maxlength="1000" rows="2">${esc(x.note || '')}</textarea></div>
        ${creating ? '' : `<label class="check full"><input type="checkbox" name="inactive"${x.active === false ? ' checked' : ''}> สิ้นสุดการฝึกแล้ว (นักศึกษาลงเวลา / ส่งบันทึกไม่ได้อีก)</label>`}
      </div>`,
      onSubmit: async (v, form) => {
        const p = { ...v };
        delete p.inactive;
        if (x.id) { p.id = x.id; p.seen = x.updated_at; p.active = !form.inactive.checked; }
        if (p.phone && !/^0\d{9}$/.test(p.phone.replace(/\D/g, ''))) throw new Error('เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0');
        if (p.start_date && p.end_date && p.end_date < p.start_date) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่มฝึก');
        await Store.saveIntern(p);
        App.render();
      },
    });
  }

  function logDialog(week) {
    const x = Store.intern;
    const l = logs(x.id).find((y) => y.week_start === week) || {};
    UI.dialog({
      title: 'บันทึกรายสัปดาห์ · ' + weekLabel(week),
      size: 'lg',
      submitLabel: l.id ? 'บันทึกการแก้ไข' : 'ส่งบันทึก',
      body: `<div class="notice">${icon('info', 'i16')}<span>แก้ได้จนกว่าครูพี่เลี้ยงจะตรวจ · ส่งแล้วครูพี่เลี้ยงได้รับแจ้งเตือน</span></div>
        <div class="form-grid">
        <div class="field full"><label>สิ่งที่สอน / ทำในสัปดาห์นี้ <span class="req">*</span></label><textarea class="textarea" name="taught" required maxlength="3000" rows="5">${esc(l.taught || '')}</textarea></div>
        <div class="field full"><label>ปัญหาที่พบ และวิธีแก้</label><textarea class="textarea" name="problems" maxlength="3000" rows="3">${esc(l.problems || '')}</textarea></div>
        <div class="field full"><label>สิ่งที่ได้เรียนรู้</label><textarea class="textarea" name="learned" maxlength="3000" rows="3">${esc(l.learned || '')}</textarea></div></div>`,
      onSubmit: async (v) => { await Store.internLogSave({ week_start: week, ...v }); toast('ส่งบันทึกแล้ว'); App.render(); },
    });
  }

  function reviewDialog(id) {
    const l = (Store.internLogs || []).find((y) => y.id === id);
    if (!l) return;
    UI.dialog({
      title: 'ตรวจบันทึก · ' + weekLabel(l.week_start),
      size: 'lg', submitLabel: 'ยืนยันตรวจแล้ว', submitClass: 'green',
      body: `<div class="hr-log"><div><b>สิ่งที่สอน / ทำ</b><p>${esc(l.taught || '')}</p></div>
          ${l.problems ? `<div><b>ปัญหาที่พบ</b><p>${esc(l.problems)}</p></div>` : ''}${l.learned ? `<div><b>สิ่งที่ได้เรียนรู้</b><p>${esc(l.learned)}</p></div>` : ''}</div>
        <div class="field"><label>ความเห็นครูพี่เลี้ยง</label><textarea class="textarea" name="note" maxlength="2000" rows="4" placeholder="ข้อเสนอแนะถึงนักศึกษา (ไม่บังคับ)"></textarea></div>
        <p class="muted small">ตรวจแล้วนักศึกษาแก้บันทึกสัปดาห์นี้ไม่ได้อีก</p>`,
      onSubmit: async (v) => { await Store.internReview(id, v.note); toast('ตรวจแล้ว'); App.render(); },
    });
  }

  async function exportXlsx() {
    const X = await UI.loadXlsx();
    await Promise.all([Store.loadInterns(true), Store.loadPeople()]);
    const rows = Store.interns.map((x) => ({
      'คำนำหน้า': x.prefix || '', 'ชื่อ': x.first_name, 'นามสกุล': x.last_name || '', 'ชื่อเล่น': x.nick || '', 'มหาวิทยาลัย': x.university || '', 'สาขาวิชา': x.major || '',
      'ปีการศึกษา': x.year || '', 'ภาคเรียน': x.term || '', 'วันเริ่มฝึก': x.start_date || '', 'วันสิ้นสุด': x.end_date || '', 'ครูพี่เลี้ยง': mentorName(x), 'อาจารย์นิเทศ': x.supervisor || '',
      'วิชา / ห้องที่สอน': x.subjects || '', 'เบอร์โทร': phoneFmt(x.phone), 'อีเมล': x.email || '', 'วันที่มาฝึก': days(x.id).length, 'ครูพี่เลี้ยงยืนยัน (วัน)': days(x.id).filter((d) => d.ok_at).length,
      'บันทึกที่ส่ง': logs(x.id).length, 'บันทึกรอตรวจ': waiting(x.id), 'สถานะ': x.active ? 'กำลังฝึก' : 'สิ้นสุดการฝึกแล้ว',
    }));
    const dayRows = Store.internDays.map((d) => { const x = Store.interns.find((y) => y.id === d.intern_id); return { 'นักศึกษา': fullName(x), 'วันที่': d.day, 'มา': timeTh(d.in_at), 'กลับ': timeTh(d.out_at), 'ครูพี่เลี้ยงยืนยัน': d.ok_name || '' }; });
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ 'ชื่อ': '' }]), 'นักศึกษาฝึกประสบการณ์');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(dayRows.length ? dayRows : [{ 'นักศึกษา': '' }]), 'การลงเวลา');
    X.writeFile(wb, `ฝึกประสบการณ์วิชาชีพ-${bkk()}.xlsx`);
  }

  const ACTIONS = {
    'intern-new': () => internDialog(null),
    'intern-edit': (b) => internDialog((Store.interns || []).find((x) => x.id === b.dataset.id)),
    'intern-delete': (b) => {
      const x = (Store.interns || []).find((y) => y.id === b.dataset.id);
      if (!x) return;
      UI.deleteDialog({ title: 'ลบนักศึกษาฝึกประสบการณ์', text: `ลบ <b>${esc(fullName(x))}</b> พร้อมการลงเวลาและบันทึกทั้งหมด? · กู้คืนได้ภายใน 30 วันที่ ทะเบียนบุคลากร → ที่ลบไว้`,
        run: (pw) => Store.deleteIntern(x.id, pw), onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว · กู้คืนได้ภายใน 30 วัน'); App.go('#/intern'); } else toast('ลบไม่สำเร็จ: ' + r); } });
    },
    'intern-export': () => exportXlsx(),
    'intern-in': async () => { await Store.internCheck('in'); toast('ลงเวลามาแล้ว'); App.render(); },
    'intern-out': async () => { if (await UI.confirm('ลงเวลากลับตอนนี้? (ลงได้ครั้งเดียวต่อวัน)', { title: 'ลงเวลากลับ', ok: 'ลงเวลากลับ' })) { await Store.internCheck('out'); toast('ลงเวลากลับแล้ว'); App.render(); } },
    'intern-log': (b) => logDialog(b.dataset.week),
    'intern-review': (b) => reviewDialog(b.dataset.id),
    'intern-day': async (b) => { await Store.internDayOk(b.dataset.id, b.dataset.ok === '1'); App.render(); },
  };

  window.Intern = { page, ACTIONS, _test: { monday, weeks, addDays, inPeriod, termText } };
})();
