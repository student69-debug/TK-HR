/* TK HR — ฝึกประสบการณ์วิชาชีพ, work outside teaching (17 Dec 2026; spec docs/specs/2026-12-17-intern-work-reports-design.md):
   helping the school's 5 departments (the teacher signs on screen), duty roster with a picture, department of the week,
   the in-page check-in reminder, "who needs attention", end-of-training feedback (intern job only) and the official summary sheet.
   Shared helpers come from intern.js (Intern.lib, read at call time). Every value goes through esc(); the database checks every right again. */
(function () {
  const { esc, icon, fmtDate, toast } = UI;
  const L = () => window.Intern.lib;
  const bkk = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d);
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const monOf = (iso) => { const w = new Date(iso + 'T00:00:00Z').getUTCDay(); return addDays(iso, -((w + 6) % 7)); };
  const isoOk = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z'));
  const hm5 = (t) => (t ? String(t).slice(0, 5) : '');
  const errText = (e) => (e && e.message) || String(e);
  const me = () => (Store.profile && Store.profile.id) || null;

  /* ---------------------------------------------------------------- departments (user, 17 Dec 2026: "ใช่ 5 กลุ่มนี้") */
  const DEPTS = [['academic', 'กลุ่มบริหารวิชาการ'], ['budget', 'กลุ่มบริหารงบประมาณ'], ['personnel', 'กลุ่มบริหารงานบุคคล'], ['general', 'กลุ่มบริหารทั่วไป'], ['student', 'กลุ่มบริหารกิจการนักเรียน']];
  const deptName = (k) => (DEPTS.find((d) => d[0] === k) || [k, '—'])[1];
  const ASSIST_ST = { pending: ['b-warning', 'รอครูลงนาม'], approved: ['b-success', 'ครูรับรองแล้ว'], rejected: ['b-danger', 'ครูไม่รับรอง'], cancelled: ['b-neutral', 'ยกเลิกแล้ว'] };
  const stB = (s) => { const v = ASSIST_ST[s] || ['b-neutral', s]; return `<span class="badge ${v[0]}">${esc(v[1])}</span>`; };
  const assistsOf = (id) => (Store.internAssists || []).filter((h) => h.intern_id === id).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const dutiesOf = (id) => (Store.internDuties || []).filter((d) => d.intern_id === id).sort((a, b) => (a.day + a.start_time).localeCompare(b.day + b.start_time));
  const deptOfWeek = (id, week) => { const r = (Store.internDeptWeeks || []).find((w) => w.intern_id === id && w.week === week); return r ? r.dept : ''; };
  const mySigns = () => (Store.internAssists || []).filter((h) => h.teacher_id === me());
  const pendingSigns = () => mySigns().filter((h) => h.status === 'pending');
  // a duty is done with a picture taken during the duty itself (user, 22 Dec 2026): the picture can be attached / changed only on the
  // duty day between its start and end time (Bangkok, minute precision, the end minute counts; the database checks the same);
  // after the end without one = missed. `now` (HH:MM) is read only for a duty of today.
  const DUTY_GRACE = 3;   // done duties stay on the card this many days
  const nowOf = (now) => now || L().hmNow();
  const dutyWhen = (d, today = bkk(), now) => {
    if (d.day > today) return 'soon';
    if (d.day < today) return 'past';
    const t = nowOf(now);
    return t < hm5(d.start_time) ? 'soon' : t > hm5(d.end_time) ? 'past' : 'now';
  };
  const dutyOpen = (d, today, now) => dutyWhen(d, today, now) === 'now';
  const dutyState = (d, today = bkk(), now) => { const w = dutyWhen(d, today, now); return d.photo ? 'done' : w === 'soon' ? 'soon' : w === 'now' ? 'open' : 'missed'; };
  const DUTY_ST = { done: ['b-success', 'ยืนเวรแล้ว'], soon: ['b-info', 'ยังไม่ถึงเวลาเวร'], open: ['b-warning', 'ถึงเวลาเวร · แนบรูปได้'], missed: ['b-danger', 'ไม่ได้แนบรูป (ขาดเวร)'] };
  const dutyBadge = (d, today, now) => { const v = DUTY_ST[dutyState(d, today, now)]; return `<span class="badge ${v[0]}">${esc(v[1])}</span>`; };
  const periodsOk = (list) => list.filter((h) => h.status === 'approved').reduce((n, h) => n + (Number(h.periods) || 0), 0);

  /* ---------------------------------------------------------------- 1 the in-page reminder (no push for student teachers) */
  const REMIND = { in: ['07:30', '08:00', 'ลงเวลามา'], out: ['18:30', '19:00', 'ลงเวลากลับ'] };
  const minutes = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const hmOf = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  // the last 30 minutes of the student's own window (23 Dec 2026: hours per student); default = REMIND
  const remindOf = (x, k) => { const w = L().winOf ? L().winOf(x)[k] : (k === 'in' ? ['05:00', '08:00'] : ['15:20', '19:00']);
    return [hmOf(Math.max(minutes(w[0]), minutes(w[1]) - 30)), w[1], REMIND[k][2]]; };
  function workday(x, k = bkk()) {
    const lib = L();
    if (x.active === false || !lib.inPeriod(x, k) || lib.weekend(k) || lib.isHoliday(k)) return false;
    return !lib.leavesOf(x.id).some((l) => l.status === 'approved' && l.start_date <= k && l.end_date >= k);
  }
  // pure: which reminder (if any) to show at hm for today's row td
  function reminderOf(x, td, hm, k = bkk()) {
    if (!workday(x, k)) return null;
    const ri = remindOf(x, 'in'), ro = remindOf(x, 'out');
    if (hm >= ri[0] && hm <= ri[1] && !(td && td.in_at)) return { kind: 'in', left: minutes(ri[1]) - minutes(hm) };
    if (hm >= ro[0] && hm <= ro[1] && td && td.in_at && !td.out_at) return { kind: 'out', left: minutes(ro[1]) - minutes(hm) };
    return null;
  }
  function reminder(x) {
    const k = bkk(), td = L().days(x.id).find((d) => d.day === k), r = reminderOf(x, td, L().hmNow(), k);
    if (!r) return '';
    const w = remindOf(x, r.kind);
    return `<div class="notice danger iw-remind" role="alert">${icon('alarm-clock', 'i16')}<span><b>ยังไม่ได้${esc(w[2])}วันนี้</b> · อีก ${esc(r.left)} นาทีปิดรับ (${esc(w[1])} น.)</span>
      <a class="btn sm accent" href="#/intern?v=checkin">${icon('camera', 'i16')} ${esc(w[2])}</a></div>`;
  }

  /* ---------------------------------------------------------------- 2 who needs attention (readers + mentors). Thresholds = Claude's call, here only */
  const WATCH = { late: 3, absent: 2, unrecorded: 3, score: 60, scoreDays: 10, evals: 2 };
  function watchReasons(x, today = bkk()) {
    if (x.active === false) return [];
    const lib = L(), ds = lib.days(x.id), cnt = (s) => ds.filter((d) => d.status === s).length, out = [];
    if (cnt('late') >= WATCH.late) out.push(`มาสาย ${cnt('late')} วัน`);
    if (cnt('absent') >= WATCH.absent) out.push(`ขาด ${cnt('absent')} วัน`);
    const un = lib.unrecorded(x, today); if (un >= WATCH.unrecorded) out.push(`ไม่ได้ลงเวลา ${un} วันทำการ`);
    const sc = lib.scoreOfId(x.id), att = (sc && sc.att) || {}, counted = ['present', 'late', 'absent', 'leave'].reduce((n, k) => n + (Number(att[k]) || 0), 0);
    if (sc && sc.total != null && Number(sc.total) < WATCH.score && counted >= WATCH.scoreDays) out.push(`คะแนนรวม ${lib.num1(sc.total)}`);
    if (x.start_date && x.end_date) {
      const half = addDays(x.start_date, Math.floor((Date.parse(x.end_date) - Date.parse(x.start_date)) / 864e5 / 2));
      const ev = lib.evalsOf(x.id).filter((e) => !e.cancelled_at).length;
      if (today >= half && ev < WATCH.evals) out.push(`ประเมินแล้ว ${ev} ครั้ง (เกินครึ่งช่วงฝึก)`);
    }
    const miss = dutiesOf(x.id).filter((d) => dutyState(d, today) === 'missed').length; if (miss) out.push(`ขาดเวร ${miss} ครั้ง`);
    return out;
  }
  const watchBadges = (x) => watchReasons(x).map((r) => `<span class="badge b-danger">${esc(r)}</span>`).join(' ');

  /* ---------------------------------------------------------------- 4 department help records (student teacher files, teacher signs) */
  // student teacher: bar item ภาระงานเพิ่มเติม (19 Dec 2026, was on home) = this week's department + the newest help records and the duties
  // that need something; the whole history opens in a window ("ไม่ต้องเรียงประวัติมาขนาดนั้น … ให้กดเข้าไปอีกที")
  const SHOW = 1;   // 19 Dec 2026 (user): only the newest on the card; tap the card = the whole list with a date filter
  const helpRow = (h) => `<div class="list-row iw-row"><div class="grow"><div class="iw-top"><b>${esc(deptName(h.dept))}</b> ${stB(h.status)}</div>
        <div>${esc(h.task)} · <b>${esc(h.periods)}</b> คาบ · ครู${esc(h.teacher_name || '')}</div>
        <div class="muted small">${icon('clock', 'i12')} บันทึกเมื่อ ${esc(fmtDate(h.at, true))}</div>
        ${h.decide_note ? `<div class="muted small">${h.status === 'rejected' ? 'เหตุผล: ' : 'หมายเหตุ: '}${esc(h.decide_note)}</div>` : ''}
        ${h.sign ? `<div class="iw-sign">${UI.picImg('hr-intern', h.sign, 'alt="ลายมือชื่อครูผู้ยืนยัน" loading="lazy"')}</div>` : ''}</div>
        ${h.status === 'pending' ? `<button type="button" class="btn sm ghost" data-action="iw-assist-cancel" data-id="${esc(h.id)}">${icon('undo-2', 'i16')} ยกเลิก</button>` : ''}</div>`;
  const dutyRow = (d, today) => `<div class="list-row iw-row"><div class="grow"><div class="iw-top"><b class="nowrap">${esc(L().dateTh(d.day))}</b> <span class="nowrap">${esc(hm5(d.start_time))}–${esc(hm5(d.end_time))} น.</span> ${dutyBadge(d, today)}</div>
        <div>${icon('map-pin', 'i16')} ${esc(d.place)}</div>${d.photo ? `<div class="iw-pic">${UI.picImg('hr-intern', d.photo, 'alt="รูปยืนเวร" loading="lazy"')}</div>` : ''}</div>
        ${dutyOpen(d, today) ? `<button type="button" class="btn sm ${d.photo ? 'ghost' : 'green'}" data-action="iw-duty-done" data-id="${esc(d.id)}">${icon('camera', 'i16')} ${d.photo ? 'เปลี่ยนรูป' : 'แนบรูปยืนเวร'}</button>` : !d.photo && dutyState(d, today) === 'soon' ? `<span class="muted small iw-when">แนบรูปได้เมื่อถึงเวลาเวร</span>` : ''}</div>`;
  // duties worth showing on the screen: one whose time is now first (picture possible), then coming ones, then recent done ones
  const DUTY_RANK = { now: 0, soon: 1, past: 2 };
  const dutyNow = (list, today) => list.filter((d) => ['open', 'soon'].includes(dutyState(d, today)) || (d.photo && d.day >= addDays(today, -DUTY_GRACE)))
    .sort((p, q) => DUTY_RANK[dutyWhen(p, today)] - DUTY_RANK[dutyWhen(q, today)] || String(p.day).localeCompare(String(q.day)) || String(p.start_time).localeCompare(String(q.start_time)));
  function selfWork(x) {
    const wk = monOf(bkk()), dep = deptOfWeek(x.id, wk), list = assistsOf(x.id), today = bkk();
    const ok = periodsOk(list), can = x.active !== false && L().inPeriod(x);
    const all = dutiesOf(x.id), now = dutyNow(all, today);
    const more = (n, act, label) => n ? `<div class="iw-more"><button type="button" class="btn sm ghost" data-action="${act}">${icon('list-filter', 'i16')} ${label} (${n})</button></div>` : '';
    return `<div class="card iw-tap" id="iw-work" data-action="iw-assist-all" title="แตะเพื่อดูรายการทั้งหมดและกรองวันที่"><div class="card-head"><h3>${icon('briefcase', 'i16')} ช่วยงานฝ่าย</h3>${can ? `<button type="button" class="btn sm primary" data-action="iw-assist-new">${icon('plus', 'i16')} บันทึกการช่วยงาน</button>` : ''}</div>
        <div class="iw-week">${icon('calendar-range', 'i16')}<span>สัปดาห์นี้ไปช่วยงาน <b>${dep ? esc(deptName(dep)) : 'ยังไม่ได้จัดฝ่าย'}</b></span><span class="muted small">รับรองแล้วรวม ${esc(ok)} คาบ · ${esc(list.length)} ครั้ง</span></div>
        ${list.slice(0, SHOW).map(helpRow).join('') || `<p class="muted small iw-pad">ไปช่วยงานฝ่ายแล้วกด "บันทึกการช่วยงาน" กรอกฝ่าย จำนวนคาบ ครูผู้มอบหมาย และงานที่ไปช่วย แล้วให้ครูเซ็นยืนยันในเครื่องได้เลย</p>`}
        ${more(list.length, 'iw-assist-all', 'ดูทั้งหมด · กรองวันที่')}</div>
      <div class="card iw-tap" id="iw-duty" data-action="iw-duty-all" title="แตะเพื่อดูเวรทั้งหมดและกรองวันที่"><div class="card-head"><h3>${icon('shield-check', 'i16')} เวรของฉัน</h3></div>
        ${now.slice(0, SHOW).map((d) => dutyRow(d, today)).join('') || '<p class="muted small iw-pad">ไม่มีเวรที่ต้องทำในช่วงนี้ · งานฝึกประสบการณ์วิชาชีพเป็นผู้จัดเวร</p>'}
        ${more(all.length, 'iw-duty-all', 'ดูเวรทั้งหมด · กรองวันที่')}
        <p class="muted small iw-pad">ยืนเวรแล้วแนบรูป 1 รูป ได้เฉพาะวันและช่วงเวลาเวรที่จัดไว้ · ไม่แนบรูป = ขาดเวร</p></div>`;
  }
  // the whole list in a window (newest first) with a date filter (from / to, quick ranges); the list scrolls inside the window
  const dayOfRow = (kind, r) => (kind === 'duty' ? r.day : bkk(new Date(r.at)));
  const inRange = (k, from, to) => (!from || k >= from) && (!to || k <= to);
  function historyDialog(kind) {
    const x = Store.intern; if (!x) return;
    const today = bkk(), duty = kind === 'duty';
    const rows = duty ? [...dutiesOf(x.id)].sort((p, q) => (q.day + q.start_time).localeCompare(p.day + p.start_time)) : assistsOf(x.id);
    const quick = [['7', '7 วัน', addDays(today, -6), today], ['30', '30 วัน', addDays(today, -29), today], ['m', 'เดือนนี้', today.slice(0, 8) + '01', today], ['all', 'ทั้งหมด', '', '']];
    const d = UI.dialog({ title: duty ? 'เวรของฉันทั้งหมด' : 'การช่วยงานฝ่ายทั้งหมด', cancelLabel: 'ปิด',
      body: `<div class="iw-filt"><div class="iw-dates"><label class="field"><span>ตั้งแต่วันที่</span><input type="date" class="input" name="from"></label>
        <label class="field"><span>ถึงวันที่</span><input type="date" class="input" name="to"></label></div>
        <div class="chips iw-quick">${quick.map((q) => `<button type="button" class="chip" data-q="${q[0]}">${esc(q[1])}</button>`).join('')}</div>
        <p class="muted small" data-count aria-live="polite"></p></div><div class="iw-hist" data-list></div>` });
    const f = d.form, from = f.querySelector('[name=from]'), to = f.querySelector('[name=to]'), list = f.querySelector('[data-list]'), cnt = f.querySelector('[data-count]');
    const draw = () => {
      const a = from.value, b = to.value, lo = a && b && a > b ? b : a, hi = a && b && a > b ? a : b;
      const shown = rows.filter((r) => inRange(dayOfRow(kind, r), lo, hi));
      list.innerHTML = shown.map((r) => (duty ? dutyRow(r, today) : helpRow(r))).join('')
        || UI.empty(rows.length ? 'ไม่มีรายการในช่วงวันที่นี้' : (duty ? 'ยังไม่มีเวร' : 'ยังไม่มีการช่วยงาน'), duty ? 'shield-check' : 'briefcase');
      const p = duty ? '' : ` · รวม ${shown.filter((h) => h.status === 'approved').reduce((n, h) => n + (Number(h.periods) || 0), 0)} คาบ`;
      cnt.textContent = `พบ ${shown.length} จาก ${rows.length} รายการ${p}`;
      f.querySelectorAll('[data-q]').forEach((c) => { const q = quick.find((v) => v[0] === c.dataset.q); c.classList.toggle('on', q[2] === a && q[3] === b); });
      if (window.lucide) lucide.createIcons();
      UI.hydratePhotos(list);
    };
    from.addEventListener('input', draw); to.addEventListener('input', draw);
    f.querySelectorAll('[data-q]').forEach((c) => c.addEventListener('click', () => { const q = quick.find((v) => v[0] === c.dataset.q); from.value = q[2]; to.value = q[3]; draw(); }));
    draw();
  }
  // the help form: department (this week's preset), teacher found by typing, task, periods + the teacher's signature right here;
  // saved = final at once, no notice to the teacher; date / time = the server's at save (19 Dec 2026)
  function assistDialog() {
    const x = Store.intern; if (!x) return;
    const dep = deptOfWeek(x.id, monOf(bkk()));
    let pad;
    const dlg = UI.dialog({
      title: 'บันทึกการช่วยงานฝ่าย', submitLabel: 'บันทึกการช่วยงาน', submitClass: 'green', size: 'lg',
      body: `<div class="notice">${icon('info', 'i16')}<span>กรอกให้ครบ แล้วให้ครูผู้มอบหมายงานเซ็นยืนยันในช่องด้านล่างบนเครื่องนี้ · วันที่และเวลาบันทึกให้อัตโนมัติตามเวลาจริงตอนกดบันทึก</span></div>
        <div class="form-grid">
        <div class="field"><label for="iw-dept">ฝ่าย <span class="req">*</span></label><select class="select" id="iw-dept" name="dept" required><option value="">— เลือกฝ่าย —</option>${DEPTS.map(([k, t]) => `<option value="${k}"${k === dep ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"><label for="iw-per">จำนวนคาบ <span class="req">*</span></label><input class="input" type="number" id="iw-per" name="periods" min="1" max="20" step="1" required inputmode="numeric"></div>
        <div class="field full"><label for="iw-q">ครูผู้มอบหมายงาน (พิมพ์ชื่อเพื่อค้นหา) <span class="req">*</span></label><input class="input" id="iw-q" autocomplete="off" placeholder="เช่น สมชาย" aria-describedby="iw-qs">
          <div id="iw-qs" class="iw-tlist" role="radiogroup" aria-label="ผลการค้นหาครู"><p class="muted small">พิมพ์ชื่ออย่างน้อย 1 ตัวอักษร</p></div></div>
        <div class="field full"><label for="iw-task">งานที่ไปช่วย <span class="req">*</span></label><textarea class="textarea" id="iw-task" name="task" required maxlength="300" rows="3" placeholder="เช่น จัดเตรียมเอกสารประชุมผู้ปกครอง"></textarea></div>
        ${signField('ผู้ยืนยัน (ครูผู้มอบหมายงาน)')}</div>`,
      onSubmit: async (v) => {
        if (!v.teacher_id) throw new Error('เลือกครูผู้มอบหมายงานจากรายชื่อ');
        const per = Number(v.periods);
        if (!Number.isInteger(per) || per < 1 || per > 20) throw new Error('จำนวนคาบ 1–20');
        if (pad.empty()) throw new Error('ให้ครูผู้มอบหมายงานเซ็นยืนยันก่อน');
        await Store.internAssistSave({ dept: v.dept, teacher_id: v.teacher_id, task: String(v.task || '').trim(), periods: per }, await pad.blob());
        toast('บันทึกการช่วยงานแล้ว'); App.render();
      },
    });
    pad = signPad(dlg.form);
    const q = dlg.form.querySelector('#iw-q'), box = dlg.form.querySelector('#iw-qs');
    let timer = null, seq = 0;
    q.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const s = q.value.trim(), my = ++seq;
        if (!s) { box.innerHTML = '<p class="muted small">พิมพ์ชื่ออย่างน้อย 1 ตัวอักษร</p>'; return; }
        box.innerHTML = '<p class="muted small">กำลังค้นหา…</p>';
        let list = [];
        try { list = await Store.internTeachers(s); } catch (e) { if (my === seq) box.innerHTML = `<p class="muted small">ค้นหาไม่สำเร็จ: ${esc(errText(e))}</p>`; return; }
        if (my !== seq) return;  // a newer search is running
        box.innerHTML = list.length ? list.map((t, i) => `<label class="iw-t"><input type="radio" name="teacher_id" value="${esc(t.id)}"${list.length === 1 && !i ? ' checked' : ''}><span>${esc(t.name)}</span></label>`).join('')
          + (list.length >= 20 ? '<p class="muted small">แสดง 20 ชื่อแรก · พิมพ์ชื่อให้ยาวขึ้น</p>' : '') : '<p class="muted small">ไม่พบชื่อนี้</p>';
      }, 300);
    });
  }
  async function assistCancel(id) {
    const ok = await UI.confirm('ยกเลิกรายการช่วยงานนี้? (ครูยังไม่ได้ลงนาม)', { title: 'ยกเลิกรายการ', ok: 'ยกเลิกรายการ', cancel: 'ไม่ยกเลิก', tone: 'warn',
      run: async () => { try { await Store.internAssistAct(id, 'cancel'); } catch (e) { toast('ไม่สำเร็จ: ' + errText(e)); return false; } } });
    if (ok) { toast('ยกเลิกแล้ว'); App.render(); }
  }

  /* the teacher's signature pad (copied from Student Life js/leave.js signPad / signField, 17 Dec 2026): white JPEG */
  function signPad(root) {
    const c = root.querySelector('canvas.sign-pad'), g = c.getContext('2d');
    let drawn = false, last = null;
    const fit = () => { const r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1; c.width = Math.round(r.width * k); c.height = Math.round(r.height * k);
      g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, r.width, r.height); g.lineWidth = 2.4; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#0b1d6b'; drawn = false; };
    const pt = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); if (!drawn) fit(); c.setPointerCapture(e.pointerId); last = pt(e); g.beginPath(); g.arc(last[0], last[1], 1.1, 0, 7); g.fillStyle = '#0b1d6b'; g.fill(); drawn = true; });
    c.addEventListener('pointermove', (e) => { if (!last) return; const p = pt(e); g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); last = p; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => c.addEventListener(t, () => { last = null; }));
    root.querySelector('[data-sign-clear]').addEventListener('click', fit);
    if (window.ResizeObserver) new ResizeObserver(() => { if (!drawn) fit(); }).observe(c);
    return { empty: () => !drawn, blob: () => new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9)) };
  }
  const signField = (who) => `<div class="field full sign-box"><label>ลายมือชื่อ${esc(who)} <span class="req">*</span></label><canvas class="sign-pad" aria-label="ช่องลงลายมือชื่อ"></canvas>
    <div class="actions iw-signbar"><span class="help">เซ็นด้วยนิ้ว ปากกา หรือเมาส์ในกรอบด้านบน</span><button type="button" class="btn ghost sm" data-sign-clear>ล้าง เซ็นใหม่</button></div></div>`;
  const assistSummary = (h) => `<div class="kv-grid"><div class="kv"><span class="muted">นักศึกษา</span><b>${esc(h.intern_name || '')}</b></div>
      <div class="kv"><span class="muted">ฝ่าย</span><b>${esc(deptName(h.dept))}</b></div><div class="kv"><span class="muted">จำนวน</span><b>${esc(h.periods)} คาบ</b></div>
      <div class="kv"><span class="muted">บันทึกเมื่อ</span><b>${esc(fmtDate(h.at, true))}</b></div></div><p class="iw-task">${esc(h.task)}</p>`;
  function signDialog(id) {
    const h = (Store.internAssists || []).find((y) => y.id === id); if (!h) return;
    let pad;
    const dlg = UI.dialog({
      title: 'ลงนามรับรองการช่วยงาน', submitLabel: 'ลงนามรับรอง', submitClass: 'green',
      body: `${assistSummary(h)}<div class="field full"><label for="iw-note">หมายเหตุ (ถ้ามี)</label><input class="input" id="iw-note" name="note" maxlength="300"></div>${signField('ครูผู้มอบหมายงาน')}`,
      onSubmit: async (v) => {
        if (pad.empty()) throw new Error('ลงลายมือชื่อก่อน');
        await Store.internAssistAct(id, 'approve', String(v.note || '').trim(), await pad.blob());
        toast('ลงนามรับรองแล้ว'); App.render();
      },
    });
    pad = signPad(dlg.form);
  }
  function rejectDialog(id) {
    const h = (Store.internAssists || []).find((y) => y.id === id); if (!h) return;
    UI.dialog({
      title: 'ไม่รับรองการช่วยงาน', submitLabel: 'ไม่รับรอง', submitClass: 'accent',
      body: `${assistSummary(h)}<div class="field"><label for="iw-rn">เหตุผลที่ไม่รับรอง <span class="req">*</span></label><textarea class="textarea" id="iw-rn" name="note" required maxlength="300" rows="3"></textarea></div>`,
      onSubmit: async (v) => { await Store.internAssistAct(id, 'reject', String(v.note || '').trim()); App.render(); },
    });
  }
  // tab "ลงนามรับรอง": every help record that names me (any teacher who was picked, mentor or not)
  function signTab() {
    const all = mySigns().sort((a, b) => String(b.at).localeCompare(String(a.at))), wait = all.filter((h) => h.status === 'pending'), done = all.filter((h) => h.status !== 'pending').slice(0, 50);
    const row = (h, act) => `<div class="list-row iw-row"><div class="grow"><div class="iw-top"><b>${esc(h.intern_name || '')}</b> ${stB(h.status)} <span class="muted small nowrap">${esc(fmtDate(h.at, true))}</span></div>
        <div>${esc(deptName(h.dept))} · ${esc(h.task)} · <b>${esc(h.periods)}</b> คาบ</div>${h.decide_note ? `<div class="muted small">${esc(h.decide_note)}</div>` : ''}</div>
        ${act ? `<div class="ic-lact"><button type="button" class="btn sm green" data-action="iw-sign" data-id="${esc(h.id)}">${icon('pen-line', 'i16')} ลงนามรับรอง</button>
          <button type="button" class="btn sm ghost" data-action="iw-sign-reject" data-id="${esc(h.id)}">${icon('x', 'i16')} ไม่รับรอง</button></div>` : ''}</div>`;
    return `<div class="card" id="iw-sign"><div class="card-head"><h3>${icon('pen-line', 'i16')} รอคุณลงนามรับรอง (${wait.length})</h3></div>
        ${wait.map((h) => row(h, true)).join('') || UI.empty('ไม่มีรายการรอลงนาม', 'pen-line')}</div>
      <div class="card"><div class="card-head"><h3>${icon('history', 'i16')} ที่พิจารณาแล้ว</h3></div>${done.map((h) => row(h, false)).join('') || UI.empty('ยังไม่มี', 'history')}</div>`;
  }

  /* ---------------------------------------------------------------- 5 duty: picture by the student teacher */
  function dutyDoneDialog(id) {
    const d = (Store.internDuties || []).find((y) => y.id === id); if (!d) return;
    const late = () => toast(`แนบรูปได้เฉพาะ ${hm5(d.start_time)}–${hm5(d.end_time)} น. ของวันเวร`);
    if (!dutyOpen(d, bkk())) { late(); return; }
    UI.dialog({
      title: 'แนบรูปยืนเวร', submitLabel: 'บันทึก',
      body: `<p><b>${esc(L().dateTh(d.day))}</b> · ${esc(hm5(d.start_time))}–${esc(hm5(d.end_time))} น. · ${esc(d.place)}</p>
        <div class="notice info">${icon('clock', 'i16')}<div>แนบรูปได้ถึง <b>${esc(hm5(d.end_time))} น.</b> วันนี้เท่านั้น</div></div>
        <div class="field full"><label for="iw-dp">รูปขณะยืนเวร 1 รูป <span class="req">*</span></label><input class="input lf-file" type="file" id="iw-dp" name="photo" accept="image/*" required></div>`,
      onSubmit: async (v, form) => {
        const f = (form.querySelector('#iw-dp').files || [])[0];
        if (!f) throw new Error('เลือกรูปก่อน');
        if (!dutyOpen(d, bkk())) throw new Error(`หมดเวลาแนบรูปเวรนี้ · แนบได้เฉพาะ ${hm5(d.start_time)}–${hm5(d.end_time)} น. ของวันเวร`);
        await Store.internDutyDone(id, f); toast('บันทึกการยืนเวรแล้ว'); App.render();
      },
    });
  }

  /* ---------------------------------------------------------------- staff: tab ช่วยงาน / เวร (readers see, the intern job edits) */
  function workTab(all, q) {
    const job = Store.job('intern'), today = bkk(), wk = isoOk(q.wk) ? monOf(q.wk) : monOf(today);
    const live = all.filter((x) => x.active !== false && (!x.end_date || x.end_date >= wk) && (!x.start_date || x.start_date <= addDays(wk, 4)));
    const wkText = `${L().dateTh(wk)} – ${L().dateTh(addDays(wk, 4))}`;
    const deptRows = live.map((x) => `<tr><td class="nowrap"><b>${esc(L().fullName(x))}</b></td><td>${job ? `<select class="select" name="d_${esc(x.id)}" aria-label="ฝ่ายของ ${esc(L().fullName(x))}"><option value="">— ไม่จัด —</option>${DEPTS.map(([k, t]) => `<option value="${k}"${deptOfWeek(x.id, wk) === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>` : esc(deptOfWeek(x.id, wk) ? deptName(deptOfWeek(x.id, wk)) : '—')}</td>
      <td class="num">${esc(periodsOk(assistsOf(x.id).filter((h) => monOf(bkk(new Date(h.at))) === wk)))}</td></tr>`).join('');
    const duties = (Store.internDuties || []).filter((d) => d.day >= addDays(today, -14)).sort((a, b) => (a.day + a.start_time).localeCompare(b.day + b.start_time));
    const name = (id) => { const x = all.find((y) => y.id === id); return x ? L().fullName(x) : ''; };
    const dutyRows = duties.map((d) => `<tr><td class="nowrap">${esc(L().dateTh(d.day))}</td><td class="nowrap">${esc(hm5(d.start_time))}–${esc(hm5(d.end_time))}</td><td>${esc(d.place)}</td><td class="nowrap">${esc(name(d.intern_id))}</td><td>${dutyBadge(d, today)}${d.photo ? ` <button type="button" class="hr-thumb iw-thumb" data-action="iw-duty-pic" data-id="${esc(d.id)}" aria-label="ดูรูปยืนเวร">${UI.picImg('hr-intern', d.photo, 'alt="" loading="lazy"')}</button>` : ''}</td>
      <td>${!job ? '' : !d.photo ? `<button type="button" class="icon-btn" data-action="iw-duty-del" data-id="${esc(d.id)}" title="ลบเวร" aria-label="ลบเวร">${icon('trash-2')}</button>` : `<button type="button" class="icon-btn" data-action="iw-work-del" data-kind="duty" data-id="${esc(d.id)}" title="ลบเวร (ยืนยันด้วยรหัสผ่าน)" aria-label="ลบเวร">${icon('trash-2')}</button>`}</td></tr>`).join('');
    const assists = (Store.internAssists || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 100);
    const aRows = assists.map((h) => `<tr><td class="nowrap">${esc(fmtDate(h.at, true))}</td><td class="nowrap">${esc(h.intern_name || '')}</td><td class="nowrap">${esc(deptName(h.dept))}</td><td class="nowrap">${esc(h.teacher_name || '')}</td><td><div class="hr-cellw">${esc(h.task)}</div></td><td class="num">${esc(h.periods)}</td><td>${stB(h.status)}</td>${job ? `<td><button type="button" class="icon-btn" data-action="iw-work-del" data-kind="help" data-id="${esc(h.id)}" title="ลบบันทึก" aria-label="ลบบันทึกการช่วยงาน">${icon('trash-2')}</button></td>` : ''}</tr>`).join('');
    return `<div class="card" id="iw-weeks"><div class="card-head"><h3>${icon('calendar-range', 'i16')} ฝ่ายที่ไปช่วยงาน</h3></div>
        <form class="toolbar" data-filter><input type="hidden" name="tab" value="work"><label class="ih-f"><span>สัปดาห์ที่มีวัน</span><input class="input" type="date" name="wk" value="${esc(wk)}"></label>
          <span class="muted small">${esc(wkText)}</span></form>
        <form id="iw-wkform"><div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>นักศึกษา</th><th>ฝ่าย</th><th>คาบที่ครูรับรองสัปดาห์นี้</th></tr></thead><tbody>${deptRows || `<tr><td colspan="3">${UI.empty('ไม่มีนักศึกษาที่ฝึกในสัปดาห์นี้', 'users')}</td></tr>`}</tbody></table></div>
        ${job && live.length ? `<div class="iw-pad"><button type="button" class="btn primary" data-action="iw-dept-save" data-week="${esc(wk)}">${icon('save', 'i16')} บันทึกฝ่ายประจำสัปดาห์</button></div>` : ''}</form></div>
      <div class="card" id="iw-duties"><div class="card-head"><h3>${icon('shield-check', 'i16')} ตารางเวร (14 วันที่ผ่านมาเป็นต้นไป)</h3>${job ? `<button type="button" class="btn sm primary" data-action="iw-duty-new">${icon('plus', 'i16')} จัดเวร</button>` : ''}</div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>เวลา</th><th>จุดเวร</th><th>นักศึกษา</th><th>สถานะ</th><th><span class="sr-only">ลบ</span></th></tr></thead><tbody>${dutyRows || `<tr><td colspan="6">${UI.empty('ยังไม่มีเวร', 'shield-check')}</td></tr>`}</tbody></table></div></div>
      <div class="card" id="iw-assists"><div class="card-head"><h3>${icon('briefcase', 'i16')} บันทึกการช่วยงานฝ่าย (ล่าสุด 100 รายการ)</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>บันทึกเมื่อ</th><th>นักศึกษา</th><th>ฝ่าย</th><th>ครูผู้รับรอง</th><th>งาน</th><th>คาบ</th><th>สถานะ</th>${job ? '<th><span class="sr-only">ลบ</span></th>' : ''}</tr></thead><tbody>${aRows || `<tr><td colspan="${job ? 8 : 7}">${UI.empty('ยังไม่มีการบันทึก', 'briefcase')}</td></tr>`}</tbody></table></div></div>`;
  }
  async function deptSave(week) {
    const form = document.getElementById('iw-wkform'); if (!form) return;
    const rows = Array.from(form.querySelectorAll('select[name^="d_"]')).map((s) => ({ i: s.name.slice(2), d: s.value }));
    try { await Store.internDeptSet(week, rows); toast('บันทึกฝ่ายประจำสัปดาห์แล้ว'); App.render(); } catch (e) { toast('บันทึกไม่สำเร็จ: ' + errText(e)); }
  }
  function dutyNewDialog() {
    const today = bkk(), list = (Store.interns || []).filter((x) => x.active !== false && (!x.end_date || x.end_date >= today));
    if (!list.length) { toast('ไม่มีนักศึกษาที่ยังฝึกอยู่'); return; }
    UI.dialog({
      title: 'จัดเวรนักศึกษา', submitLabel: 'จัดเวร', size: 'lg',
      body: `<div class="form-grid">
        <div class="field"><label for="iw-dd">วันที่ <span class="req">*</span></label><input class="input" type="date" id="iw-dd" name="day" required min="${esc(addDays(today, -30))}" max="${esc(addDays(today, 180))}" value="${esc(today)}"></div>
        <div class="field"><label for="iw-dpl">จุดเวร <span class="req">*</span></label><input class="input" id="iw-dpl" name="place" required maxlength="120" placeholder="เช่น ประตูหน้าโรงเรียน"></div>
        <div class="field"><label for="iw-ds">เวลาเริ่ม <span class="req">*</span></label><input class="input" type="time" id="iw-ds" name="start_time" required value="07:00"></div>
        <div class="field"><label for="iw-de">เวลาสิ้นสุด <span class="req">*</span></label><input class="input" type="time" id="iw-de" name="end_time" required value="08:00"></div>
        <div class="field full"><label>นักศึกษา <span class="req">*</span> <button type="button" class="btn ghost sm" data-iw-all>เลือกทั้งหมด</button></label>
          <div class="iw-picks">${list.map((x) => `<label class="iw-t"><input type="checkbox" name="i_${esc(x.id)}"><span>${esc(L().fullName(x))}</span></label>`).join('')}</div></div></div>`,
      onSubmit: async (v, form) => {
        const ids = Array.from(form.querySelectorAll('input[type=checkbox][name^="i_"]:checked')).map((c) => c.name.slice(2));
        if (!ids.length) throw new Error('เลือกนักศึกษาอย่างน้อย 1 คน');
        if (v.end_time <= v.start_time) throw new Error('เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
        const r = await Store.internDutySet({ day: v.day, start_time: v.start_time, end_time: v.end_time, place: String(v.place || '').trim(), interns: ids });
        toast(`จัดเวรแล้ว ${r.added} คน${r.skipped ? ` · ข้าม ${r.skipped} คน (อยู่นอกช่วงฝึก หรือมีเวรเวลานี้แล้ว)` : ''}`); App.render();
      },
    }).form.querySelector('[data-iw-all]').addEventListener('click', (e) => { const f = e.target.closest('form'); f.querySelectorAll('input[type=checkbox][name^="i_"]').forEach((c) => { c.checked = true; }); });
  }
  async function dutyDelete(id) {
    const ok = await UI.confirm('ลบเวรนี้? (นักศึกษายังไม่ได้แนบรูป)', { title: 'ลบเวร', ok: 'ลบเวร', cancel: 'ยกเลิก', tone: 'danger',
      run: async () => { try { await Store.internDutyDelete(id); } catch (e) { toast('ไม่สำเร็จ: ' + errText(e)); return false; } } });
    if (ok) { toast('ลบเวรแล้ว'); App.render(); }
  }
  // a duty with its picture or a help record (21 Dec 2026): own password, to the bin (ทะเบียนบุคลากร → ที่ลบไว้, 30 days)
  function workDelete(kind, id) {
    const duty = kind === 'duty';
    const x = duty ? (Store.internDuties || []).find((y) => y.id === id) : (Store.internAssists || []).find((y) => y.id === id);
    if (!x) return;
    const who = duty ? (() => { const i = (Store.interns || []).find((y) => y.id === x.intern_id); return i ? L().fullName(i) : ''; })() : (x.intern_name || '');
    const what = duty ? `เวร <b>${esc(L().dateTh(x.day))} ${esc(hm5(x.start_time))}–${esc(hm5(x.end_time))} · ${esc(x.place)}</b>${x.photo ? ' (นักศึกษาแนบรูปยืนเวรแล้ว)' : ''}`
      : `บันทึกการช่วยงาน <b>${esc(deptName(x.dept))} · ${esc(x.task)}</b> (${esc(x.periods)} คาบ)`;
    UI.deleteDialog({ title: duty ? 'ลบเวร' : 'ลบบันทึกการช่วยงานฝ่าย', text: `ลบ${what}${who ? ` ของ <b>${esc(who)}</b>` : ''}? · คาบ / เวรนี้จะไม่นับในรายงาน · กู้คืนได้ภายใน 30 วันที่ ทะเบียนบุคลากร → ที่ลบไว้`,
      run: (pw) => Store.internWorkDelete(kind, id, pw),
      onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว · กู้คืนได้ภายใน 30 วัน'); App.render(); } else toast('ลบไม่สำเร็จ: ' + r); } });
  }
  function dutyPic(id) {
    const d = (Store.internDuties || []).find((y) => y.id === id); if (!d || !d.photo) return;
    const dlg = UI.dialog({ title: 'รูปยืนเวร', cancelLabel: 'ปิด', body: `<p>${esc(L().dateTh(d.day))} · ${esc(hm5(d.start_time))}–${esc(hm5(d.end_time))} น. · ${esc(d.place)}</p>
      <div class="iw-big">${UI.picImg('hr-intern', d.photo, 'alt="รูปยืนเวร"')}</div><p class="muted small">แนบเมื่อ ${esc(fmtDate(d.done_at, true))}</p>` });
    UI.hydratePhotos(dlg.form);
  }
  // staff detail page of one student teacher: department weeks + helps + duties
  function staffWork(x) {
    const list = assistsOf(x.id), today = bkk(), ds = dutiesOf(x.id), wks = (Store.internDeptWeeks || []).filter((w) => w.intern_id === x.id).sort((a, b) => b.week.localeCompare(a.week));
    return `<div class="card" id="iw-work"><div class="card-head"><h3>${icon('briefcase', 'i16')} ช่วยงานฝ่าย · ครูรับรองแล้ว ${esc(periodsOk(list))} คาบ</h3></div>
        ${wks.length ? `<div class="iw-wks">${wks.slice(0, 12).map((w) => `<span class="badge b-info">${esc(L().dateTh(w.week))} · ${esc(deptName(w.dept))}</span>`).join(' ')}</div>` : ''}
        ${list.map((h) => `<div class="list-row iw-row"><div class="grow"><div class="iw-top"><b>${esc(deptName(h.dept))}</b> ${stB(h.status)} <span class="muted small nowrap">${esc(fmtDate(h.at, true))}</span></div>
          <div>${esc(h.task)} · <b>${esc(h.periods)}</b> คาบ · ครู${esc(h.teacher_name || '')}</div>${h.decide_note ? `<div class="muted small">${esc(h.decide_note)}</div>` : ''}</div>
          ${h.sign ? `<div class="iw-sign">${UI.picImg('hr-intern', h.sign, 'alt="ลายมือชื่อครูผู้รับรอง" loading="lazy"')}</div>` : ''}</div>`).join('') || UI.empty('ยังไม่มีการช่วยงานฝ่าย', 'briefcase')}</div>
      <div class="card" id="iw-duty"><div class="card-head"><h3>${icon('shield-check', 'i16')} เวร · ยืนแล้ว ${esc(ds.filter((d) => d.photo).length)} / ${esc(ds.length)}</h3></div>
        ${ds.map((d) => `<div class="list-row iw-row"><div class="grow"><div class="iw-top"><b class="nowrap">${esc(L().dateTh(d.day))}</b> <span class="nowrap">${esc(hm5(d.start_time))}–${esc(hm5(d.end_time))} น.</span> ${dutyBadge(d, today)}</div><div>${esc(d.place)}</div></div>
          ${d.photo ? `<button type="button" class="hr-thumb iw-thumb" data-action="iw-duty-pic" data-id="${esc(d.id)}" aria-label="ดูรูปยืนเวร">${UI.picImg('hr-intern', d.photo, 'alt="" loading="lazy"')}</button>` : ''}</div>`).join('') || UI.empty('ยังไม่มีเวร', 'shield-check')}</div>`;
  }

  /* ---------------------------------------------------------------- 6 end-of-training feedback (intern job + the writer read it) */
  const FB_ITEMS = [['k1', 'การดูแลและคำแนะนำของครูพี่เลี้ยง'], ['k2', 'ความชัดเจนของงานที่ได้รับมอบหมาย'], ['k3', 'บรรยากาศและการต้อนรับของโรงเรียน'], ['k4', 'ระบบลงเวลาและเว็บไซต์ TK HR'], ['k5', 'ความพึงพอใจโดยรวม']];
  const FB_OPEN = 14;
  const fbOpen = (x, today = bkk()) => !x.end_date || today >= addDays(x.end_date, -FB_OPEN);
  const fbOf = (id) => (Store.internFeedback || []).find((f) => f.intern_id === id) || null;
  function feedbackCard(x) {
    if (!fbOpen(x)) return '';
    const f = fbOf(x.id);
    return `<div class="card" id="iw-fb"><div class="card-head"><h3>${icon('star', 'i16')} ประเมินการฝึกประสบการณ์</h3></div>
      <p class="muted small iw-pad">ช่วยบอกโรงเรียนว่าการฝึกเป็นอย่างไร 5 ข้อสั้น ๆ · เห็นเฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ (ครูพี่เลี้ยงไม่เห็น)</p>
      <div class="iw-pad">${f ? `<span class="badge b-success">${icon('check', 'i16')} ส่งแล้ว ${esc(fmtDate(f.updated_at || f.at, true))}</span> ` : ''}<button type="button" class="btn ${f ? 'ghost' : 'primary'}" data-action="iw-fb">${icon('star', 'i16')} ${f ? 'แก้คำตอบ' : 'ประเมินการฝึก'}</button></div></div>`;
  }
  function feedbackDialog() {
    const x = Store.intern; if (!x) return;
    const f = fbOf(x.id) || { scores: {} };
    UI.dialog({
      title: 'ประเมินการฝึกประสบการณ์', submitLabel: 'ส่งแบบประเมิน', size: 'lg',
      body: `<p class="muted small">5 = มากที่สุด · 1 = น้อยที่สุด</p>${FB_ITEMS.map(([k, t]) => `<div class="field full"><label>${esc(t)} <span class="req">*</span></label><div class="ic-marks iw-rate" role="radiogroup" aria-label="${esc(t)}">${[5, 4, 3, 2, 1].map((n) => `<label class="ic-mark leave"><input type="radio" name="${k}" value="${n}" required${Number(f.scores && f.scores[k]) === n ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>`).join('')}
        <div class="field full"><label for="iw-fc">ข้อเสนอแนะ (ถ้ามี)</label><textarea class="textarea" id="iw-fc" name="comment" maxlength="1000" rows="3">${esc(f.comment || '')}</textarea></div>`,
      onSubmit: async (v) => {
        const scores = {}; FB_ITEMS.forEach(([k]) => { scores[k] = Number(v[k]); });
        await Store.internFeedbackSave({ scores, comment: String(v.comment || '').trim() });
        toast('ส่งแบบประเมินแล้ว ขอบคุณครับ'); App.render();
      },
    });
  }
  function feedbackTab(all) {
    const rows = (Store.internFeedback || []).map((f) => ({ f, x: all.find((y) => y.id === f.intern_id) })).filter((r) => r.x);
    const avg = (k) => (rows.length ? (rows.reduce((n, r) => n + (Number(r.f.scores && r.f.scores[k]) || 0), 0) / rows.length).toFixed(2) : '—');
    return `<div class="card"><div class="card-head"><h3>${icon('star', 'i16')} ผลประเมินจากนักศึกษา (${rows.length} คน)</h3></div>
      <p class="muted small iw-pad">เห็นเฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ · นักศึกษาประเมินได้ใน ${FB_OPEN} วันสุดท้ายของการฝึก</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>นักศึกษา</th>${FB_ITEMS.map(([, t]) => `<th>${esc(t)}</th>`).join('')}<th>ข้อเสนอแนะ</th></tr></thead><tbody>
      ${rows.map(({ f, x }) => `<tr><td class="nowrap"><b>${esc(L().fullName(x))}</b><div class="muted small">${esc(x.university || '')}</div></td>${FB_ITEMS.map(([k]) => `<td class="num">${esc((f.scores && f.scores[k]) ?? '—')}</td>`).join('')}<td><div class="hr-cellw">${esc(f.comment || '')}</div></td></tr>`).join('')
        || `<tr><td colspan="${FB_ITEMS.length + 2}">${UI.empty('ยังไม่มีนักศึกษาประเมิน', 'star')}</td></tr>`}
      ${rows.length ? `<tr><td><b>เฉลี่ย</b></td>${FB_ITEMS.map(([k]) => `<td class="num"><b>${esc(avg(k))}</b></td>`).join('')}<td></td></tr>` : ''}</tbody></table></div></div>`;
  }

  /* ---------------------------------------------------------------- 7 the official summary ("ปรับเป็นทางการ", TH SarabunPSK when installed, else Sarabun) */
  const gradeWord = (t) => (t == null ? '—' : t >= 80 ? 'ดีมาก' : t >= 70 ? 'ดี' : t >= 60 ? 'พอใช้' : 'ควรปรับปรุง');
  const thaiDate = (iso) => new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso + 'T00:00:00Z'));
  const dots = '................................................';
  function certOne(x, conf = Store.internConf || {}) {
    const lib = L(), sc = lib.scoreOfId(x.id), att = (sc && sc.att) || {}, n = (k) => Number(att[k]) || 0;
    const work = n('present') + n('late') + n('absent') + n('leave');
    const helps = assistsOf(x.id).filter((h) => h.status === 'approved');
    const per = DEPTS.map(([k, t]) => [t, helps.filter((h) => h.dept === k).reduce((s, h) => s + (Number(h.periods) || 0), 0)]);
    const ds = dutiesOf(x.id), today = bkk();
    const evs = lib.evalsOf(x.id).filter((e) => !e.cancelled_at);
    const evAvg = (k) => (evs.length ? (evs.reduce((s, e) => s + (Number(e.scores && e.scores[k]) || 0), 0) / evs.length).toFixed(2) : '—');
    const total = sc && sc.total != null ? Number(sc.total) : null;
    const who = [x.major ? 'สาขาวิชา' + x.major : '', x.university || ''].filter(Boolean).join(' ');
    const sign = (name, pos) => `<div>ลงชื่อ ${dots}<br>(${name ? esc(name) : dots})<br>${esc(pos)}</div>`;
    return `<section class="rp-official">
      <div class="ro-head"><img src="img/school-logo.png" alt="" class="ro-logo"><h1>ใบสรุปผลการฝึกประสบการณ์วิชาชีพครู</h1><div>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม · กลุ่มบริหารงานบุคคล</div></div>
      <p class="ro-p">โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคมขอรับรองว่า <b>${esc(lib.fullName(x))}</b>${who ? ' นักศึกษา' + esc(who) : ''} ได้ฝึกประสบการณ์วิชาชีพครู ณ โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม${lib.termText(x) ? ' ภาคเรียนที่ ' + esc(lib.termText(x)) : ''}
        ${x.start_date && x.end_date ? `ระหว่างวันที่ ${esc(thaiDate(x.start_date))} ถึงวันที่ ${esc(thaiDate(x.end_date))}` : ''} โดยมี ${esc(lib.mentorName(x) || dots)} เป็นครูพี่เลี้ยง ผลการฝึกสรุปได้ดังนี้</p>
      <h3>1. การมาปฏิบัติงาน</h3><table class="ro-tbl"><thead><tr><th>วันที่บันทึกผล</th><th>มา</th><th>มาสาย</th><th>ลา</th><th>ขาด</th></tr></thead><tbody><tr><td>${esc(work)}</td><td>${esc(n('present'))}</td><td>${esc(n('late'))}</td><td>${esc(n('leave'))}</td><td>${esc(n('absent'))}</td></tr></tbody></table>
      <h3>2. การช่วยงานกลุ่มบริหาร (จำนวนคาบที่ครูรับรองแล้ว)</h3><table class="ro-tbl"><thead><tr>${per.map(([t]) => `<th>${esc(t.replace('กลุ่มบริหาร', '').replace('งาน', '') || t)}</th>`).join('')}<th>รวม</th></tr></thead><tbody><tr>${per.map(([, p]) => `<td>${esc(p)}</td>`).join('')}<td><b>${esc(periodsOk(helps))}</b></td></tr></tbody></table>
      <h3>3. การปฏิบัติหน้าที่เวร</h3><table class="ro-tbl"><thead><tr><th>ได้รับมอบหมาย</th><th>ปฏิบัติแล้ว</th><th>ไม่ได้ปฏิบัติ</th></tr></thead><tbody><tr><td>${esc(ds.length)}</td><td>${esc(ds.filter((d) => d.photo).length)}</td><td>${esc(ds.filter((d) => dutyState(d, today) === 'missed').length)}</td></tr></tbody></table>
      <h3>4. การนิเทศ (ค่าเฉลี่ย ${esc(evs.length)} ครั้ง · เต็ม 5)</h3><table class="ro-tbl"><tbody>${lib.EVAL_ITEMS.map(([k, t]) => `<tr><td class="ro-l">${esc(t)}</td><td>${esc(evAvg(k))}</td></tr>`).join('')}</tbody></table>
      <h3>5. คะแนนการฝึก</h3><table class="ro-tbl"><thead><tr><th>การมาปฏิบัติงาน (50)</th><th>พฤติกรรม (20)</th><th>การนิเทศ (30)</th><th>รวม (100)</th><th>ระดับ</th></tr></thead><tbody><tr>
        <td>${esc(sc && sc.att && sc.att.score != null ? lib.num1(sc.att.score) : '—')}</td><td>${esc(sc && sc.ded && sc.ded.score != null ? lib.num1(sc.ded.score) : '—')}</td><td>${esc(sc && sc.ev && sc.ev.score != null ? lib.num1(sc.ev.score) : '—')}</td>
        <td><b>${esc(total != null ? lib.num1(total) : '—')}</b></td><td><b>${esc(gradeWord(total))}</b></td></tr></tbody></table>
      <p class="ro-date">ให้ไว้ ณ วันที่ ${esc(thaiDate(today))}</p>
      <div class="ro-signs">${sign(lib.mentorName(x), 'ครูพี่เลี้ยง')}${sign(conf.head_name, conf.head_position || 'ผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ')}${sign(conf.director_name, conf.director_position || 'ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม')}</div></section>`;
  }
  const certHtml = (list) => `<div class="rp rp-certs">${(list || []).map((x) => certOne(x)).join('') || '<p>ไม่มีนักศึกษาตามที่เลือก</p>'}</div>`;
  function confDialog() {
    const c = Store.internConf || {};
    UI.dialog({
      title: 'ผู้ลงนามในใบสรุปผลการฝึก', submitLabel: 'บันทึก',
      body: `<p class="muted small">ชื่อที่พิมพ์ใต้ช่องลงชื่อ · เว้นว่าง = เส้นจุดให้เขียนเอง</p><div class="form-grid">
        <div class="field"><label for="iw-hn">ชื่อผู้รับผิดชอบงานฝึกประสบการณ์</label><input class="input" id="iw-hn" name="head_name" maxlength="120" value="${esc(c.head_name || '')}"></div>
        <div class="field"><label for="iw-hp">ตำแหน่ง</label><input class="input" id="iw-hp" name="head_position" maxlength="120" value="${esc(c.head_position || '')}" placeholder="ผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ"></div>
        <div class="field"><label for="iw-dn">ชื่อผู้อำนวยการ</label><input class="input" id="iw-dn" name="director_name" maxlength="120" value="${esc(c.director_name || '')}"></div>
        <div class="field"><label for="iw-dpo">ตำแหน่ง</label><input class="input" id="iw-dpo" name="director_position" maxlength="120" value="${esc(c.director_position || '')}" placeholder="ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม"></div></div>`,
      onSubmit: async (v) => { await Store.internConfSet(v); App.render(); },
    });
  }
  // report rows for the day-by-day report and Excel
  const assistRows = (x) => assistsOf(x.id).filter((h) => h.status !== 'cancelled').map((h) => [bkk(new Date(h.at)), deptName(h.dept), h.task, h.periods, h.teacher_name || '', (ASSIST_ST[h.status] || ['', h.status])[1]]);
  const dutyRows = (x) => dutiesOf(x.id).map((d) => [d.day, `${hm5(d.start_time)}–${hm5(d.end_time)}`, d.place, DUTY_ST[dutyState(d)][1]]);
  function reportPart(x) {
    const a = assistRows(x), d = dutyRows(x), t = (head, rows) => `<table class="rp-tbl" data-no-page><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    return `<h3>6. การช่วยงานกลุ่มบริหาร (ครูรับรองแล้ว ${esc(periodsOk(assistsOf(x.id)))} คาบ)</h3>${a.length ? t(['วันที่', 'ฝ่าย', 'งาน', 'คาบ', 'ครูผู้รับรอง', 'สถานะ'], a) : '<p>ยังไม่มีการช่วยงาน</p>'}
      <h3>7. เวร</h3>${d.length ? t(['วันที่', 'เวลา', 'จุดเวร', 'สถานะ'], d) : '<p>ยังไม่มีเวร</p>'}`;
  }
  const reportSheets = (x) => ({ 'ช่วยงานฝ่าย': [['วันที่', 'ฝ่าย', 'งาน', 'คาบ', 'ครูผู้รับรอง', 'สถานะ'], ...assistRows(x)], 'เวร': [['วันที่', 'เวลา', 'จุดเวร', 'สถานะ'], ...dutyRows(x)] });

  const ACTIONS = {
    'iw-assist-new': () => assistDialog(),
    'iw-assist-all': () => historyDialog('help'),
    'iw-duty-all': () => historyDialog('duty'),
    'iw-assist-cancel': (el) => assistCancel(el.dataset.id),
    'iw-sign': (el) => signDialog(el.dataset.id),
    'iw-sign-reject': (el) => rejectDialog(el.dataset.id),
    'iw-duty-done': (el) => dutyDoneDialog(el.dataset.id),
    'iw-duty-new': () => dutyNewDialog(),
    'iw-duty-del': (el) => dutyDelete(el.dataset.id),
    'iw-work-del': (el) => workDelete(el.dataset.kind, el.dataset.id),
    'iw-duty-pic': (el) => dutyPic(el.dataset.id),
    'iw-dept-save': (el) => deptSave(el.dataset.week),
    'iw-fb': () => feedbackDialog(),
    'iw-conf': () => confDialog(),
  };
  if (window.Intern && window.Intern.ACTIONS) Object.assign(window.Intern.ACTIONS, ACTIONS);
  window.InternWork = { reminder, selfWork, staffWork, workTab, signTab, feedbackCard, feedbackTab, watchReasons, watchBadges, certHtml, reportPart, reportSheets, pendingSigns, mySigns, ACTIONS,
    _test: { remindOf, dutyWhen, dutyOpen, dutyRow, dutyNow, historyDialog, dayOfRow, inRange, DEPTS, deptName, monOf, reminderOf, workday, REMIND, WATCH, dutyState, periodsOk, fbOpen, FB_ITEMS, gradeWord, thaiDate, certOne, assistRows, dutyRows } };
})();
