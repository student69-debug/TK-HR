/* TK HR — งานส่งเสริมข้อตกลงในการพัฒนางาน (PA) (1 Jan 2027; design docs/specs/2027-01-01-pa-design.md).
   ข้อมูลของฉัน: a teacher from คศ.1 up (teacher_gov, not ครูผู้ช่วย) fills the date of the current rank, the plan tick, the status while applying,
   the time condition and the topic; name / rank / learning area come from the registry. Tenure and the due date (rank date + 4 years,
   the PA job may set another) are computed here. The PA job: ทะเบียนตามกลุ่มสาระ (filters, Excel) and จัดนำเสนอ (rounds with an order).
   The database decides (hr_pa RLS: own row or the PA job; hr_pa_save / hr_pa_round_save / hr_pa_round_delete). Every value goes through esc(). Route #/pa. */
(function () {
  const { esc, icon, toast } = UI;
  const WAITING = { '': 'ไม่อยู่ระหว่างยื่น', announce: 'รอประกาศผล', order: 'รอคำสั่งแต่งตั้ง' };
  const COND = { '': 'ไม่มี', english: 'ภาษาอังกฤษ', degree: 'วุฒิการศึกษาสูงขึ้น' };
  const YEARS = 4;
  const BKK = { timeZone: 'Asia/Bangkok' };
  const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', BKK).format(now);
  const thDate = (d) => (d ? new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')) : '—');
  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const rankOf = (p) => (p && (p.academic_rank || p.position)) || '';

  // who fills: ข้าราชการครู from คศ.1 up (ครูผู้ช่วย not yet) — same rule as private.hr_pa_eligible
  const eligible = (p) => !!p && p.staff_type === 'teacher_gov' && p.active !== false && !/ครูผู้ช่วย/.test(`${p.academic_rank || ''} ${p.position || ''}`);
  function addYears(d, n) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return '';
    const [y, m, day] = d.split('-').map(Number);
    const t = new Date(Date.UTC(y + n, m - 1, day));
    if (t.getUTCMonth() !== m - 1) t.setUTCDate(0);   // 29 Feb → 28 Feb
    return t.toISOString().slice(0, 10);
  }
  const dueOf = (r) => (r && (r.due_override || addYears(r.rank_date, YEARS))) || '';
  // "1 ปี 4 เดือน" in the current rank
  function tenure(rank, now = today()) {
    if (!rank || rank > now) return '';
    const [y1, m1, d1] = rank.split('-').map(Number), [y2, m2, d2] = now.split('-').map(Number);
    let months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
    if (months < 0) months = 0;
    const y = Math.floor(months / 12), m = months % 12;
    return y || m ? [y ? `${y} ปี` : '', m ? `${m} เดือน` : ''].filter(Boolean).join(' ') : 'ไม่ถึง 1 เดือน';
  }
  // fiscal year (ค.ศ.) of an ISO date: 1 October starts the next year
  const fyOfIso = (d) => { const [y, m] = d.split('-').map(Number); return m >= 10 ? y + 1 : y; };
  // each round the person is in, with their place in the order
  const slotsOf = (rounds, pid) => (rounds || []).map((r) => ({ r, n: (r.people || []).indexOf(pid) + 1 })).filter((x) => x.n > 0)
    .sort((a, b) => String(a.r.day).localeCompare(String(b.r.day)));
  const roundWhen = (r) => `${thDate(r.day)}${r.at_time ? ' เวลา ' + r.at_time + ' น.' : ''}`;

  const job = () => Store.job('pa');
  const rowOf = (pid) => (Store.pa || []).find((r) => r.person_id === pid) || null;

  function tabsHtml(cur) {
    const t = [['me', 'ข้อมูลของฉัน']];
    if (job()) t.push(['list', 'ทะเบียนตามกลุ่มสาระ'], ['rounds', 'จัดนำเสนอ']);
    return t.length > 1 ? `<div class="tabs no-print">${t.map(([k, l]) => `<button type="button" data-href="#/pa?tab=${k}" class="${k === cur ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>` : '';
  }

  async function page(q) {
    const [me, dir] = await Promise.all([Store.me || Store.loadMe().catch(() => null), job() ? Store.loadDirectory() : null, Store.loadPa()]);
    const tab = job() && ['list', 'rounds'].includes(q.tab) ? q.tab : 'me';
    const body = tab === 'list' ? listTab(q, dir || []) : tab === 'rounds' ? roundsTab(dir || []) : meTab(me);
    return {
      title: 'งานส่งเสริมข้อตกลงในการพัฒนางาน (PA)',
      actions: tab === 'list' ? `<button type="button" class="btn green" data-action="pa-xlsx">${icon('file-spreadsheet', 'i16')} ส่งออก Excel</button>`
        : tab === 'rounds' ? `<button type="button" class="btn primary" data-action="pa-round-new">${icon('plus', 'i16')} เพิ่มรอบนำเสนอ</button>` : '',
      html: tabsHtml(tab) + body,
      after: () => {
        if (tab === 'list') App.bindFilter('#/pa');
        const f = document.getElementById('pa-me');
        if (f) bindMe(f, me);
      },
    };
  }

  /* ---------------------------------------------------------------- ข้อมูลของฉัน */
  function computed(r, now) {
    const due = dueOf(r);
    return `<div class="pa-calc"><div><span class="muted small">อยู่ในวิทยฐานะปัจจุบัน</span><b>${esc(tenure(r && r.rank_date, now) || '—')}</b></div>
      <div><span class="muted small">ครบกำหนดยื่นผลงาน${r && r.due_override ? ' (กำหนดโดยเจ้าหน้าที่)' : ''}</span><b>${esc(due ? thDate(due) : '—')}</b></div></div>`;
  }
  function slotNotice(pid) {
    const s = slotsOf(Store.paRounds, pid).filter((x) => x.r.day >= today());
    return s.map(({ r, n }) => `<div class="notice success">${icon('presentation', 'i16')}<span>กำหนดนำเสนอผลงาน <b>${esc(roundWhen(r))}</b> ลำดับที่ <b>${n}</b>
      ${r.title ? ' · ' + esc(r.title) : ''}${r.place ? ' · ' + esc(r.place) : ''}</span></div>`).join('');
  }
  function meTab(me) {
    if (!me) return UI.empty('ยังไม่มีข้อมูลของคุณในทะเบียนบุคลากร', 'user-x');
    if (!eligible(me)) return `<div class="notice">${icon('info', 'i16')}<span>ข้อมูล PA กรอกได้เฉพาะข้าราชการครูตั้งแต่ คศ.1 ขึ้นไป${job() ? ' · ดูข้อมูลของครูได้ที่แท็บ ทะเบียนตามกลุ่มสาระ' : ''}</span></div>`;
    const r = rowOf(me.id) || {};
    const radios = (name, map, v) => `<div class="chips">${Object.entries(map).map(([k, l]) => `<label class="chip-radio"><input type="radio" name="${name}" value="${esc(k)}"${(v || '') === k ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>`;
    return `${slotNotice(me.id)}
      <form class="card" id="pa-me" novalidate><div class="card-head"><h3>${icon('file-badge', 'i16')} ข้อมูลข้อตกลงในการพัฒนางาน (PA) ของฉัน</h3></div>
        <div class="pa-who"><b>${esc(pname(me))}</b><span class="muted small">${esc([rankOf(me), me.dept].filter(Boolean).join(' · '))}</span>
          <span class="muted small">ชื่อ วิทยฐานะ และกลุ่มสาระมาจากทะเบียนประวัติ · แก้ที่เมนู ข้อมูลของฉัน</span></div>
        <div class="form-grid">
          <div class="field"><label for="pa-rank">วันที่ได้รับวิทยฐานะปัจจุบัน</label><input class="input" type="date" id="pa-rank" name="rank_date" max="${esc(today())}" value="${esc(r.rank_date || '')}"></div>
          <div class="field" id="pa-calc">${computed(r)}</div>
          <label class="check full"><input type="checkbox" name="plan"${r.plan ? ' checked' : ''}> คาดการณ์ยื่นผลงานตามรอบครบกำหนด</label>
          <div class="field full"><label>สถานะระหว่างยื่นขอ</label>${radios('waiting', WAITING, r.waiting)}</div>
          <div class="field full"><label>เงื่อนไขระยะเวลา</label>${radios('cond', COND, r.cond)}</div>
          <div class="field full"><label for="pa-topic">หัวข้อที่จะนำเสนอ</label><textarea class="textarea" id="pa-topic" name="topic" rows="3" maxlength="500">${esc(r.topic || '')}</textarea></div>
        </div>
        ${r.note ? `<p class="muted small">หมายเหตุจากเจ้าหน้าที่: ${esc(r.note)}</p>` : ''}
        <div class="row-acts"><button type="submit" class="btn primary">${icon('save', 'i16')} บันทึก</button>
          ${r.updated_at ? `<span class="muted small">บันทึกล่าสุด ${esc(new Intl.DateTimeFormat('th-TH', { ...BKK, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(r.updated_at)))}</span>` : ''}</div>
      </form>`;
  }
  function bindMe(form, me) {
    const r = rowOf(me.id) || {};
    const rank = form.querySelector('#pa-rank'), calc = form.querySelector('#pa-calc');
    rank.addEventListener('input', () => { calc.innerHTML = computed({ ...r, rank_date: rank.value }); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(form).entries());
      if (v.rank_date && v.rank_date > today()) { toast('วันที่ได้รับวิทยฐานะเป็นวันในอนาคตไม่ได้'); return; }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await Store.paSave({ rank_date: v.rank_date || null, plan: !!v.plan, waiting: v.waiting || '', cond: v.cond || '', topic: (v.topic || '').trim(), seen: r.updated_at || null });
        toast('บันทึกข้อมูล PA แล้ว');
        App.render();
      } catch (err) { toast(err.message || 'บันทึกไม่สำเร็จ'); btn.disabled = false; }
    });
  }

  /* ---------------------------------------------------------------- ทะเบียนตามกลุ่มสาระ (PA job) */
  function rowsFor(dir) {
    return dir.filter(eligible).map((p) => ({ p, r: rowOf(p.id) }));
  }
  const FILTERS = { due: 'ครบกำหนดปีงบประมาณนี้', wait: 'อยู่ระหว่างยื่นขอ', plan: 'คาดการณ์ยื่นตามรอบ', none: 'ยังไม่กรอก' };
  function match(x, f, fy) {
    if (f === 'due') return !!(x.r && dueOf(x.r) && fyOfIso(dueOf(x.r)) === fy);
    if (f === 'wait') return !!(x.r && x.r.waiting);
    if (f === 'plan') return !!(x.r && x.r.plan);
    if (f === 'none') return !x.r || !x.r.rank_date;
    return true;
  }
  function listTab(q, dir) {
    const all = rowsFor(dir), fy = fyOfIso(today());
    const term = String(q.q || '').toLowerCase().replace(/\s+/g, '');
    const shown = all.filter((x) => match(x, q.f, fy) && (!q.dept || (x.p.dept || 'ไม่ระบุกลุ่มสาระ') === q.dept)
      && (!term || `${pname(x.p)}${x.p.nick || ''}${(x.r && x.r.topic) || ''}`.toLowerCase().replace(/\s+/g, '').includes(term)));
    const depts = [...new Set(all.map((x) => x.p.dept || 'ไม่ระบุกลุ่มสาระ'))].sort((a, b) => a.localeCompare(b, 'th'));
    const count = (f) => all.filter((x) => match(x, f, fy)).length;
    const card = (f, ic, label, n, tone, hint) => { const h = `#/pa?tab=list${f ? '&f=' + f : ''}`;
      return `<a class="card stat link${(q.f || '') === f ? ' on' : ''}" href="${esc(h)}"><div class="lbl"><span class="ic ${tone}">${icon(ic)}</span>${esc(label)}</div><div class="val">${n}<small> คน</small></div><div class="hint">${esc(hint)}</div></a>`; };
    const groups = new Map();
    shown.forEach((x) => { const d = x.p.dept || 'ไม่ระบุกลุ่มสาระ'; if (!groups.has(d)) groups.set(d, []); groups.get(d).push(x); });
    const sorted = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'th'));
    const row = ({ p, r }) => {
      const due = dueOf(r);
      const late = due && due <= today();
      return `<tr><td class="nowrap">${esc(pname(p))}</td><td class="nowrap">${esc(rankOf(p))}</td><td class="nowrap">${esc(r && r.rank_date ? thDate(r.rank_date) : '—')}</td>
        <td class="nowrap">${esc(tenure(r && r.rank_date) || '—')}</td>
        <td class="nowrap">${due ? `${esc(thDate(due))}${late ? ' <span class="badge b-danger">ครบแล้ว</span>' : ''}${r.due_override ? ' <span class="badge b-info">กำหนดเอง</span>' : ''}` : '—'}</td>
        <td>${r ? [r.plan ? '<span class="badge b-success">ยื่นตามรอบ</span>' : '', r.waiting ? `<span class="badge b-warning">${esc(WAITING[r.waiting])}</span>` : '',
          r.cond ? `<span class="badge">${esc(COND[r.cond])}</span>` : ''].join(' ') || '<span class="muted">—</span>' : '<span class="badge">ยังไม่กรอก</span>'}</td>
        <td><span class="hr-cellw">${esc((r && r.topic) || '—')}</span></td>
        <td><button type="button" class="icon-btn" data-action="pa-edit" data-id="${esc(p.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(pname(p))}">${icon('pencil')}</button></td></tr>`;
    };
    return `<div class="grid g4 pa-cards">
        ${card('', 'users', 'ข้าราชการครู คศ.1 ขึ้นไป', all.length, 'red', 'จากทะเบียนประวัติ')}${card('due', 'alarm-clock', FILTERS.due, count('due'), 'red', 'ปีงบประมาณ ' + (fy + 543))}
        ${card('wait', 'hourglass', FILTERS.wait, count('wait'), 'amber', 'รอประกาศผล / รอคำสั่งแต่งตั้ง')}${card('none', 'circle-dashed', FILTERS.none, count('none'), 'blue', 'ยังไม่ได้ใส่วันที่ได้รับวิทยฐานะ')}</div>
      <div class="card"><form class="toolbar" data-filter>
        <input class="input" type="search" name="q" value="${esc(q.q || '')}" placeholder="ค้นหาชื่อ หรือหัวข้อ" aria-label="ค้นหา">
        <select class="select" name="f" aria-label="สถานะ"><option value="">ทุกสถานะ</option>${Object.entries(FILTERS).map(([k, l]) => `<option value="${k}"${q.f === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <select class="select" name="dept" aria-label="กลุ่มสาระ"><option value="">ทุกกลุ่มสาระ</option>${depts.map((d) => `<option${q.dept === d ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select>
        <input type="hidden" name="tab" value="list"></form>
        <p class="muted small">พบ ${shown.length} คน · ครบกำหนด = วันที่ได้รับวิทยฐานะ + ${YEARS} ปี (เจ้าหน้าที่กำหนดเองรายคนได้)</p></div>
      ${sorted.length ? sorted.map(([d, list]) => `<div class="card"><div class="card-head"><h3>${icon('users', 'i16')} ${esc(d)} <span class="muted small">(${list.length} คน)</span></h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>วิทยฐานะ</th><th>วันที่ได้รับ</th><th>อยู่ในวิทยฐานะ</th><th>ครบกำหนด</th><th>สถานะ</th><th>หัวข้อ</th><th><span class="sr-only">จัดการ</span></th></tr></thead>
        <tbody>${list.sort((a, b) => pname(a.p).localeCompare(pname(b.p), 'th')).map(row).join('')}</tbody></table></div></div>`).join('')
        : `<div class="card">${UI.empty('ไม่พบรายชื่อ', 'search-x')}</div>`}`;
  }
  function editDialog(pid) {
    const p = (Store.directory || []).find((x) => x.id === pid);
    if (!p) return;
    const r = rowOf(pid) || {};
    UI.dialog({
      title: `ข้อมูล PA · ${pname(p)}`,
      body: `<div class="form-grid">
        <div class="field"><label>วันที่ได้รับวิทยฐานะปัจจุบัน</label><input class="input" type="date" name="rank_date" max="${esc(today())}" value="${esc(r.rank_date || '')}"></div>
        <div class="field"><label>กำหนดวันครบกำหนดเอง (ถ้าต่างจาก + ${YEARS} ปี)</label><input class="input" type="date" name="due_override" value="${esc(r.due_override || '')}"></div>
        <label class="check full"><input type="checkbox" name="plan"${r.plan ? ' checked' : ''}> คาดการณ์ยื่นผลงานตามรอบครบกำหนด</label>
        <div class="field"><label>สถานะระหว่างยื่นขอ</label><select class="select" name="waiting">${Object.entries(WAITING).map(([k, l]) => `<option value="${k}"${(r.waiting || '') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="field"><label>เงื่อนไขระยะเวลา</label><select class="select" name="cond">${Object.entries(COND).map(([k, l]) => `<option value="${k}"${(r.cond || '') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="field full"><label>หัวข้อที่จะนำเสนอ</label><textarea class="textarea" name="topic" rows="3" maxlength="500">${esc(r.topic || '')}</textarea></div>
        <div class="field full"><label>หมายเหตุ (ครูเห็น)</label><textarea class="textarea" name="note" rows="2" maxlength="500">${esc(r.note || '')}</textarea></div></div>`,
      onSubmit: async (v) => {
        if (v.rank_date && v.rank_date > today()) throw new Error('วันที่ได้รับวิทยฐานะเป็นวันในอนาคตไม่ได้');
        await Store.paSave({ person_id: pid, rank_date: v.rank_date || null, due_override: v.due_override || null, plan: !!v.plan, waiting: v.waiting, cond: v.cond,
          topic: (v.topic || '').trim(), note: (v.note || '').trim(), seen: r.updated_at || null });
        toast('บันทึกแล้ว'); App.render();
      },
    });
  }
  async function exportXlsx() {
    const X = await UI.loadXlsx();
    const dir = await Store.loadDirectory();
    const rows = rowsFor(dir).sort((a, b) => String(a.p.dept || '').localeCompare(String(b.p.dept || ''), 'th') || pname(a.p).localeCompare(pname(b.p), 'th')).map(({ p, r }) => ({
      'กลุ่มสาระ': p.dept || '', 'ชื่อ - นามสกุล': pname(p), 'วิทยฐานะ': rankOf(p), 'วันที่ได้รับวิทยฐานะ': (r && r.rank_date) || '',
      'อยู่ในวิทยฐานะ': tenure(r && r.rank_date), 'ครบกำหนดยื่น': dueOf(r), 'คาดการณ์ยื่นตามรอบ': r && r.plan ? 'ใช่' : '',
      'สถานะระหว่างยื่นขอ': r && r.waiting ? WAITING[r.waiting] : '', 'เงื่อนไขระยะเวลา': r && r.cond ? COND[r.cond] : '', 'หัวข้อ': (r && r.topic) || '',
      'นำเสนอ': slotsOf(Store.paRounds, p.id).map(({ r: x, n }) => `${x.day} ลำดับ ${n}`).join(', '), 'หมายเหตุ': (r && r.note) || '' }));
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ 'กลุ่มสาระ': '' }]), 'PA');
    X.writeFile(wb, `PA-${today()}.xlsx`);
  }

  /* ---------------------------------------------------------------- จัดนำเสนอ (PA job) */
  function roundsTab(dir) {
    const byId = new Map(dir.map((p) => [p.id, p]));
    const rounds = Store.paRounds || [];
    const now = today();
    const card = (r) => `<div class="card pa-round${r.day < now ? ' past' : ''}"><div class="card-head"><h3>${icon('presentation', 'i16')} ${esc(r.title)}</h3>
        <div class="row-acts"><button type="button" class="icon-btn" data-action="pa-round-edit" data-id="${esc(r.id)}" title="แก้ไข" aria-label="แก้ไขรอบ ${esc(r.title)}">${icon('pencil')}</button>
        <button type="button" class="icon-btn" data-action="pa-round-del" data-id="${esc(r.id)}" title="ลบ" aria-label="ลบรอบ ${esc(r.title)}">${icon('trash-2')}</button></div></div>
      <p class="muted small">${icon('calendar', 'i12')} ${esc(roundWhen(r))}${r.place ? ' · ' + esc(r.place) : ''} · ${(r.people || []).length} คน</p>
      ${(r.people || []).length ? `<ol class="pa-order">${r.people.map((id) => { const p = byId.get(id); const x = rowOf(id);
        return `<li><b>${esc(p ? pname(p) : 'ไม่พบในทะเบียน')}</b><span class="muted small">${esc([p && rankOf(p), p && p.dept].filter(Boolean).join(' · '))}${x && x.topic ? ' · หัวข้อ: ' + esc(x.topic) : ''}</span></li>`; }).join('')}</ol>`
        : UI.empty('ยังไม่มีรายชื่อในรอบนี้', 'users')}</div>`;
    return rounds.length ? rounds.map(card).join('') : `<div class="card">${UI.empty('ยังไม่มีรอบนำเสนอ · กด "เพิ่มรอบนำเสนอ"', 'presentation')}</div>`;
  }
  async function roundDialog(id) {
    const dir = await Store.loadDirectory();
    const r = id ? (Store.paRounds || []).find((x) => x.id === id) : null;
    if (id && !r) return;
    const people = dir.filter(eligible).sort((a, b) => pname(a).localeCompare(pname(b), 'th'));
    const byId = new Map(people.map((p) => [p.id, p]));
    let order = r ? [...(r.people || [])] : [];
    const d = UI.dialog({
      title: r ? 'แก้ไขรอบนำเสนอ' : 'เพิ่มรอบนำเสนอ', size: 'lg',
      body: `<div class="form-grid">
        <div class="field full"><label>ชื่อรอบ <span class="req">*</span></label><input class="input" name="title" maxlength="120" required value="${esc((r && r.title) || '')}" placeholder="เช่น นำเสนอผลงาน PA กลุ่มสาระคณิตศาสตร์"></div>
        <div class="field"><label>วันที่นำเสนอ <span class="req">*</span></label><input class="input" type="date" name="day" required value="${esc((r && r.day) || '')}"></div>
        <div class="field"><label>เวลาเริ่ม</label><input class="input" type="time" name="at_time" value="${esc((r && r.at_time) || '')}"></div>
        <div class="field full"><label>สถานที่</label><input class="input" name="place" maxlength="120" value="${esc((r && r.place) || '')}"></div>
        <div class="field full"><label for="pa-add">เพิ่มผู้นำเสนอ (พิมพ์เพื่อค้นหา)</label><div class="pa-add"><input class="input" type="search" id="pa-find" placeholder="ชื่อ หรือกลุ่มสาระ" aria-label="ค้นหาชื่อ">
          <select class="select" id="pa-add"></select><button type="button" class="btn sm blue" id="pa-add-btn">${icon('plus', 'i16')} เพิ่ม</button></div></div>
        <div class="field full"><label>ลำดับการนำเสนอ</label><ol class="pa-order edit" id="pa-order"></ol></div></div>`,
      onSubmit: async (v) => {
        await Store.paRoundSave({ id: r ? r.id : null, title: v.title.trim(), day: v.day, at_time: v.at_time || '', place: (v.place || '').trim(), people: order });
        toast('บันทึกรอบนำเสนอแล้ว · ผู้ที่ถูกเพิ่มได้รับแจ้งเตือน'); App.render();
      },
    });
    const f = d.form, find = f.querySelector('#pa-find'), sel = f.querySelector('#pa-add'), list = f.querySelector('#pa-order');
    const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
    const fill = () => {
      const t = norm(find.value);
      const opts = people.filter((p) => !order.includes(p.id) && (!t || norm(`${pname(p)}${p.nick || ''}${p.dept || ''}`).includes(t)));
      sel.innerHTML = opts.length ? opts.map((p) => { const x = rowOf(p.id); return `<option value="${esc(p.id)}">${esc(pname(p))}${p.dept ? ' · ' + esc(p.dept) : ''}${x && x.plan ? ' · ยื่นตามรอบ' : ''}</option>`; }).join('') : '<option value="">ไม่พบชื่อ</option>';
    };
    const draw = () => {
      list.innerHTML = order.length ? order.map((id, i) => { const p = byId.get(id);
        return `<li><span class="grow">${esc(p ? pname(p) : 'ไม่พบในทะเบียน')}</span>
          <button type="button" class="icon-btn" data-mv="-1" data-i="${i}" aria-label="เลื่อนขึ้น"${i ? '' : ' disabled'}>${icon('chevron-up')}</button>
          <button type="button" class="icon-btn" data-mv="1" data-i="${i}" aria-label="เลื่อนลง"${i < order.length - 1 ? '' : ' disabled'}>${icon('chevron-down')}</button>
          <button type="button" class="icon-btn" data-rm="${i}" aria-label="เอาออก">${icon('x')}</button></li>`; }).join('') : '<li class="muted small">ยังไม่มีผู้นำเสนอ</li>';
      if (window.lucide) lucide.createIcons();
      fill();
    };
    find.addEventListener('input', fill);
    f.querySelector('#pa-add-btn').addEventListener('click', () => { if (sel.value && !order.includes(sel.value) && order.length < 60) { order.push(sel.value); find.value = ''; draw(); } });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const i = Number(b.dataset.i ?? b.dataset.rm);
      if (b.dataset.rm != null) order.splice(i, 1);
      else { const j = i + Number(b.dataset.mv); if (j >= 0 && j < order.length) [order[i], order[j]] = [order[j], order[i]]; }
      draw();
    });
    draw();
  }

  const ACTIONS = {
    'pa-edit': (b) => editDialog(b.dataset.id),
    'pa-xlsx': () => exportXlsx(),
    'pa-round-new': () => roundDialog(null),
    'pa-round-edit': (b) => roundDialog(b.dataset.id),
    'pa-round-del': async (b) => {
      const r = (Store.paRounds || []).find((x) => x.id === b.dataset.id);
      if (!r || !(await UI.confirm(`ลบรอบ "${r.title}"? (ลบแล้วไม่มีถังขยะ รายชื่อในรอบจะหายไป)`, { tone: 'danger', ok: 'ลบรอบ' }))) return;
      await Store.paRoundDelete(r.id); toast('ลบรอบแล้ว'); App.render();
    },
  };

  window.PA = { page, ACTIONS, _test: { eligible, addYears, dueOf, tenure, fyOfIso, slotsOf, match, meTab, listTab, roundsTab, WAITING, COND } };
})();
