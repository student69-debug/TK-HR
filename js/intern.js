/* TK HR round 5 — ฝึกประสบการณ์วิชาชีพ (student teachers).
   Officers: register, edit, delete (bin), export. Mentors: their own student teachers, check days.
   Student teachers (accounts that are not staff, linked by e-mail): own app only — one screen per bottom-bar view (home, ลงเวลา, ปฏิทิน, นิเทศ).
   No weekly logs (16 Dec 2026: the school has none; the database table stays, the page no longer reads it). 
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
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const termText = (x) => (x.year ? `${x.term ? x.term + '/' : ''}${x.year}` : '');
  const inPeriod = (x, d = bkk()) => (!x.start_date || d >= x.start_date) && (!x.end_date || d <= x.end_date);
  function stat(ic, label, val, unit, tone, hint, href, on) {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="card stat${href ? ' link' : ''}${on ? ' on' : ''}"${href ? ` href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone || ''}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(val)}<small> ${esc(unit)}</small></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</${tag}>`;
  }

  // a day row counts when it has a check-in / out or a decision (a row whose check-ins were all cancelled stays for the record only)
  const isLive = (d) => !!(d.in_at || d.out_at || d.status);
  // work outside teaching lives in js/internwork.js (17 Dec 2026); read at call time, a stub when it is not loaded
  const IW_STUB = { reminder: () => '', selfWork: () => '', staffWork: () => '', workTab: () => '', signTab: () => '', feedbackCard: () => '', feedbackTab: () => '',
    watchReasons: () => [], watchBadges: () => '', certHtml: () => '', reportPart: () => '', reportSheets: () => ({}), pendingSigns: () => [], mySigns: () => [] };
  const IW = () => window.InternWork || IW_STUB;
  const days = (id) => (Store.internDays || []).filter((d) => d.intern_id === id && isLive(d));
  /* the mentor / intern job's decision for a day (user, 16 Dec 2026: "เพิ่มสถานะ มาสาย ขาด ลา"); no decision = รอเช็ค */
  const STATUS = { present: ['b-success', 'มา', 'ok'], late: ['b-orange', 'มาสาย', 'late'], absent: ['b-danger', 'ขาด', 'absent'], leave: ['b-info', 'ลา', 'leave'] };
  const stBadge = (d) => (!d || !isLive(d) ? '<span class="badge b-neutral">ยังไม่ลงเวลา</span>'
    : d.status && STATUS[d.status] ? `<span class="badge ${STATUS[d.status][0]}">${esc(STATUS[d.status][1])}</span>` : '<span class="badge b-warning">รอเช็ค</span>');
  // radio chips มา / มาสาย / ขาด / ลา + note; มา / มาสาย need a check-in, ขาด needs none (the database checks the same)
  function markField(d) {
    const came = !!(d && d.in_at), any = !!(d && (d.in_at || d.out_at)), cur = (d && d.status) || (came ? 'present' : '');
    return `<div class="field full"><label>ผลการเช็ค</label><div class="ic-marks" role="radiogroup" aria-label="ผลการเช็ค">${Object.entries(STATUS).map(([k, v]) => {
      const off = k === 'present' || k === 'late' ? !came : k === 'absent' ? any : false;
      return `<label class="ic-mark ${v[2]}${off ? ' off' : ''}"><input type="radio" name="status" value="${k}"${cur === k ? ' checked' : ''}${off ? ' disabled' : ''} required><span>${esc(v[1])}</span></label>`;
    }).join('')}</div>${!came ? '<p class="muted small">ยังไม่ได้ลงเวลามา · เลือกได้เฉพาะ ขาด หรือ ลา</p>' : ''}</div>
      <div class="field full"><label for="ic-note">หมายเหตุ</label><input class="input" id="ic-note" name="note" maxlength="300" value="${esc((d && d.note) || '')}" placeholder="เช่น ลาป่วย · มาสาย 20 นาที"></div>`;
  }
  /* check-in with a live selfie + GPS (user, 15 Dec 2026, chose ก: live camera, no gallery, date / time on the picture;
     the mentor or the intern job sees the picture with the place and confirms). The database checks the picture and computes the distance. */
  const FLAG = { ok: ['b-success', 'ในพื้นที่'], check: ['b-warning', 'ตรวจสอบพิกัด'], nogeo: ['b-neutral', 'ไม่ได้ตั้งพื้นที่'], fix: ['b-info', 'ขอย้อนหลัง'], online: ['b-info', 'ออนไลน์'] };
  const flagBadge = (f, dist) => (f ? `<span class="badge ${(FLAG[f] || FLAG.nogeo)[0]}">${esc((FLAG[f] || FLAG.nogeo)[1])}${dist != null && f !== 'nogeo' && f !== 'online' ? ' · ' + esc(Number(dist).toLocaleString('th-TH')) + ' ม.' : ''}</span>` : '');
  const mapUrl = (lat, lng) => (lat != null && lng != null && isFinite(lat) && isFinite(lng) ? `https://www.google.com/maps?q=${Number(lat)},${Number(lng)}` : '');
  const canReview = (x) => !Store.isIntern() && (Store.job('intern') || x.mentor_id === (Store.me && Store.me.id));
  // who may decide (mark / unmark / void) a given day: nobody on a future day; the intern job any day up to today; a mentor only today (the database refuses the rest)
  const NOTE_TODAY = 'ครูพี่เลี้ยงเช็คได้เฉพาะวันนี้';
  const canDecide = (x, day) => !Store.isIntern() && day <= bkk() && (Store.job('intern') ? true : !!(Store.me && x.mentor_id === Store.me.id) && day === bkk());
  const isHoliday = (k) => { const h = (Store.internHolidays || []).find((y) => y.day === k); return h ? (h.name || 'วันหยุด') : null; };
  const num1 = (v) => String(Math.round(Number(v) * 10) / 10);
  // score ring (Student Life's .pv-ring) with the total out of 100 and the three parts; a part with nothing yet shows ยังไม่มี
  function scoreRing(s) {
    const r = 52, c = 2 * Math.PI * r, has = s && s.total != null;
    const t = has ? Number(s.total) : 0, frac = Math.max(0, Math.min(1, t / 100));
    // colour from the parts that exist: the deduction part always counts 20, so a new student teacher is not alarmed before anything is decided / evaluated
    const full = has && s.att && s.att.score != null && s.ev && s.ev.score != null;
    const max = 20 + (s && s.att && s.att.score != null ? 50 : 0) + (s && s.ev && s.ev.score != null ? 30 : 0), pct = has ? t / max : 0;
    const lv = !has ? 'watch' : pct >= 0.8 ? 'good' : pct >= 0.6 ? 'watch' : 'risk';
    const part = (label, p, max) => `<div class="ic-part"><span>${esc(label)}</span><b>${p && p.score != null ? esc(num1(p.score)) + ' / ' + max : 'ยังไม่มี'}</b></div>`;
    return `<div class="card ic-score" id="in-score"><div class="ic-score-top"><div class="ic-ring"><svg class="pv-ring lv-${lv}" viewBox="0 0 128 128" role="img" aria-label="คะแนนฝึกประสบการณ์ ${has ? esc(num1(t)) : 'ยังไม่มี'} จาก 100">
        <circle cx="64" cy="64" r="${r}" class="track"/><circle cx="64" cy="64" r="${r}" class="fill" stroke-dasharray="${(c * frac).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 64 64)"/>
        <text x="64" y="66" class="num">${has ? esc(num1(t)) : '—'}</text><text x="64" y="88" class="of">จาก 100</text></svg>${has && !full ? '<p class="muted small ic-score-note">คะแนนยังไม่ครบทุกส่วน</p>' : ''}</div>
      <div class="ic-parts"><h3>คะแนนการฝึกประสบการณ์</h3>${part('การมาปฏิบัติงาน', s && s.att, 50)}${part('คะแนนพฤติกรรม', s && s.ded, 20)}${part('การประเมิน / นิเทศ', s && s.ev, 30)}</div></div></div>`;
  }
  const scoreOf = (x) => scoreRing((Store.internScores && Store.internScores.get(x.id)) || null);
  // one cell of the day table: time + picture + place
  const dayCell = (d, k) => (!d[k + '_at'] ? '—' : `<div class="ic-cell"><span class="nowrap">${esc(timeTh(d[k + '_at']))}</span>
      ${d[k + '_photo'] ? `<button type="button" class="hr-thumb" data-action="intern-day-view" data-id="${esc(d.id)}" aria-label="ดูรูปและตำแหน่ง">${UI.picImg('hr-intern', d[k + '_photo'], 'alt="" loading="lazy"')}</button>` : ''}
      ${flagBadge(d[k + '_flag'], d[k + '_dist'])}</div>`);
  // GPS of this device, high accuracy, no cached position
  const gps = () => new Promise((res, rej) => {
    if (!navigator.geolocation) { rej(new Error('เครื่องนี้หาตำแหน่งไม่ได้')); return; }
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      (e) => rej(new Error(e.code === 1 ? 'ยังไม่อนุญาตให้ใช้ตำแหน่ง: อนุญาต "ตำแหน่ง" ให้เว็บนี้ในการตั้งค่าเบราว์เซอร์ แล้วกด "หาตำแหน่งใหม่"'
        : e.code === 3 ? 'หาตำแหน่งไม่ทันเวลา ออกไปที่โล่งแล้วกด "หาตำแหน่งใหม่"' : 'หาตำแหน่งไม่ได้ เปิด GPS / ตำแหน่งของเครื่อง แล้วกด "หาตำแหน่งใหม่"')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
  /* live camera only (same rule as Student Life's leave pickup photo): getUserMedia inside the page, snapshot → JPEG ≤ 1024 px with the date / time drawn on it.
     A file input would offer the gallery on some phones, so none is used. The database cannot tell a live shot from an uploaded file: page-only rule. */
  const camField = (label) => `<div class="field full live-cam"><label>${esc(label)} <span class="req">*</span></label>
    <div class="lc-box"><video playsinline muted hidden></video><img alt="รูปที่ถ่าย" hidden><div class="lc-msg muted small">กำลังเปิดกล้อง… (ถ่ายจากกล้องสดเท่านั้น เลือกรูปจากคลังภาพไม่ได้)</div></div>
    <div class="lc-btns"><button type="button" class="btn secondary sm" data-lc="open" hidden>${icon('camera', 'i16')}เปิดกล้อง</button>
      <button type="button" class="btn primary sm" data-lc="shot" hidden>${icon('aperture', 'i16')}ถ่ายรูป</button>
      <button type="button" class="btn ghost sm" data-lc="flip" hidden>${icon('switch-camera', 'i16')}สลับกล้อง</button>
      <button type="button" class="btn ghost sm" data-lc="again" hidden>${icon('rotate-ccw', 'i16')}ถ่ายใหม่</button></div></div>`;
  function liveCam(root, stampText) {
    const box = root.querySelector('.live-cam'), v = box.querySelector('video'), img = box.querySelector('img'), msg = box.querySelector('.lc-msg');
    const btn = (k) => box.querySelector(`[data-lc="${k}"]`), show = (...ks) => ['open', 'shot', 'flip', 'again'].forEach((k) => { btn(k).hidden = !ks.includes(k); });
    let stream = null, facing = 'user', blob = null;
    const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; v.hidden = true; };
    async function open() {
      stop();
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { msg.textContent = 'เบราว์เซอร์นี้เปิดกล้องไม่ได้ ใช้ Chrome หรือ Safari บนมือถือ'; show('open'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 } }, audio: false });
        if (!box.isConnected) { stop(); return; }
        v.srcObject = stream; v.hidden = false; img.hidden = true; blob = null; msg.textContent = '';
        await v.play().catch(() => {});
        show('shot', 'flip');
      } catch (e) {
        msg.textContent = e.name === 'NotAllowedError' ? 'ยังไม่อนุญาตให้ใช้กล้อง: อนุญาตกล้องในการตั้งค่าเบราว์เซอร์ แล้วกด "เปิดกล้อง" อีกครั้ง'
          : e.name === 'NotFoundError' ? 'ไม่พบกล้องในเครื่องนี้ ใช้มือถือลงเวลา' : 'เปิดกล้องไม่สำเร็จ: ' + e.message;
        show('open');
      }
    }
    function shot() {
      const w = v.videoWidth, h = v.videoHeight;
      if (!w) return;
      const k = Math.min(1, 1024 / Math.max(w, h)), c = document.createElement('canvas');
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      const g = c.getContext('2d'), fs = Math.max(14, Math.round(c.width / 30));
      const when = stampText + ' · ' + new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
      g.drawImage(v, 0, 0, c.width, c.height);
      g.font = `${fs}px sans-serif`; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, c.height - fs * 1.8, g.measureText(when).width + fs, fs * 1.8);
      g.fillStyle = '#fff'; g.fillText(when, fs / 2, c.height - fs * 0.55);
      c.toBlob((b) => { blob = b; img.src = URL.createObjectURL(b); img.hidden = false; stop(); show('again'); }, 'image/jpeg', 0.8);
    }
    btn('open').addEventListener('click', open); btn('again').addEventListener('click', open); btn('shot').addEventListener('click', shot);
    btn('flip').addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; open(); });
    // the camera light goes off when the dialog closes
    const mo = new MutationObserver(() => { if (!box.isConnected) { stop(); mo.disconnect(); } });
    mo.observe(document.body, { childList: true, subtree: true });
    open();
    return { empty: () => !blob, blob: () => blob, stop };
  }

  /* ---------------------------------------------------------------- import many (Excel or pasted lines; user, 16 Dec 2026)
     Pasted line = fields in IMPORT order, separated by a tab (copied from Excel), | or - (first one found in that order).
     With "-" a date must be written 15/1/2569 and a phone as digits only (2026-01-15 / 081-234-5678 would split). */
  const IMPORT = [['prefix', 'คำนำหน้า'], ['first_name', 'ชื่อ'], ['last_name', 'นามสกุล'], ['nick', 'ชื่อเล่น'], ['email', 'อีเมล'], ['phone', 'เบอร์โทร'],
    ['university', 'มหาวิทยาลัย'], ['major', 'สาขาวิชา'], ['year', 'ปีการศึกษา'], ['term', 'ภาคเรียน'], ['start_date', 'วันเริ่มฝึก'], ['end_date', 'วันสิ้นสุด'],
    ['mentor', 'ครูพี่เลี้ยง'], ['supervisor', 'อาจารย์นิเทศ'], ['subjects', 'วิชา / ห้องที่สอน']];
  // Excel headers that mean each field (compared without spaces, dots, slashes or dashes)
  const ALIAS = { prefix: ['คำนำหน้า', 'คำนำหน้าชื่อ', 'prefix', 'title'], first_name: ['ชื่อ', 'firstname', 'name'], last_name: ['นามสกุล', 'สกุล', 'lastname', 'surname'],
    nick: ['ชื่อเล่น', 'nickname'], email: ['อีเมล', 'อีเมล์', 'email'], phone: ['เบอร์โทร', 'เบอร์โทรศัพท์', 'โทรศัพท์', 'เบอร์', 'phone', 'tel'],
    university: ['มหาวิทยาลัย', 'สถาบัน', 'สถานศึกษา', 'university'], major: ['สาขา', 'สาขาวิชา', 'major'], year: ['ปีการศึกษา', 'ปีการศึกษาพศ', 'year'],
    term: ['ภาคเรียน', 'ภาคเรียนที่', 'term'], start_date: ['วันเริ่มฝึก', 'วันเริ่ม', 'วันเริ่มต้น', 'start'], end_date: ['วันสิ้นสุด', 'วันสิ้นสุดการฝึก', 'วันจบ', 'end'],
    mentor: ['ครูพี่เลี้ยง', 'mentor'], supervisor: ['อาจารย์นิเทศ', 'supervisor'], subjects: ['วิชาห้องที่สอน', 'วิชา', 'ห้องที่สอน', 'subjects'], full: ['ชื่อสกุล', 'ชื่อนามสกุล', 'ชื่อและนามสกุล', 'fullname'] };
  const hkey = (h) => String(h || '').toLowerCase().replace(/[\s.\/\-_()*]/g, '');
  const PREFIXES = ['นางสาว', 'น.ส.', 'นาย', 'นาง'];
  // "นางสาวสมหญิง รักเรียน" → prefix, first, last
  function splitName(v) {
    let s = String(v || '').trim().replace(/\s+/g, ' '), prefix = '';
    const p = PREFIXES.find((x) => s.startsWith(x));
    if (p) { prefix = p === 'น.ส.' ? 'นางสาว' : p; s = s.slice(p.length).trim(); }
    const i = s.indexOf(' ');
    return { prefix, first_name: i < 0 ? s : s.slice(0, i), last_name: i < 0 ? '' : s.slice(i + 1) };
  }
  const sepOf = (line) => (line.includes('\t') ? '\t' : line.includes('|') ? '|' : '-');
  // pasted text → rows (row = line number); a first line that is the header is skipped
  function parseText(text) {
    const lines = String(text || '').split(/\r?\n/).map((l, i) => [l, i + 1]).filter(([l]) => l.trim());
    const out = [];
    for (const [l, n] of lines) {
      const cells = l.split(sepOf(l)).map((c) => c.trim());
      if (out.length === 0 && n === lines[0][1] && ['คำนำหน้า', 'ชื่อ'].includes(cells[0])) continue;
      const o = { row: n };
      IMPORT.forEach(([k], i) => { o[k] = cells[i] || ''; });
      out.push(o);
    }
    return out;
  }
  // sheet (array of arrays, raw values) → rows (row = sheet row number); header found in the first 10 rows
  function parseSheet(sheet) {
    const hi = sheet.slice(0, 10).findIndex((r) => r.some((c) => ALIAS.first_name.includes(hkey(c)) || ALIAS.full.includes(hkey(c))));
    if (hi < 0) throw new Error('ไม่พบหัวตาราง "ชื่อ" หรือ "ชื่อ-สกุล" ใน 10 แถวแรก');
    const head = sheet[hi].map(hkey);
    const col = {};
    Object.entries(ALIAS).forEach(([k, names]) => { const i = head.findIndex((h) => names.includes(h)); if (i >= 0) col[k] = i; });
    return sheet.slice(hi + 1).map((r, j) => {
      if (!r.some((c) => String(c).trim())) return null;
      const o = { row: hi + j + 2 };
      IMPORT.forEach(([k]) => { o[k] = col[k] != null ? String(r[col[k]] ?? '').trim() : ''; });
      if (!o.first_name && col.full != null) Object.assign(o, splitName(r[col.full]), o.prefix ? { prefix: o.prefix } : {});
      return o;
    }).filter(Boolean);
  }
  /* tidy + check every row like the database will (it checks again): returns { rows to send, problems [{row, name, reason}] } */
  function checkImport(list, existing = [], people = []) {
    const H = window.HR || {}, seen = new Set(), have = new Set();
    existing.forEach((x) => { if (x.email) have.add(String(x.email).toLowerCase()); have.add((x.first_name + ' ' + (x.last_name || '')).toLowerCase()); });
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const staffNames = new Map();
    people.filter((p) => p.active !== false).forEach((p) => [norm(p.prefix + p.first_name + ' ' + p.last_name), norm(p.first_name + ' ' + p.last_name)]
      .forEach((k) => staffNames.set(k, (staffNames.get(k) || 0) + 1)));
    const rows = [], problems = [];
    for (const r of list) {
      const o = { ...r };
      if (!o.prefix && o.first_name) { const s = splitName(o.first_name); if (s.prefix) { o.prefix = s.prefix; o.first_name = s.first_name; } }
      if (o.prefix === 'น.ส.') o.prefix = 'นางสาว';
      o.email = String(o.email || '').trim().toLowerCase();
      o.phone = o.phone ? (H.phoneDigits ? H.phoneDigits(o.phone) : String(o.phone).replace(/\D/g, '')) : '';
      let y = String(o.year || '').trim(); if (/^\d{4}$/.test(y) && +y < 2400) y = String(+y + 543); o.year = y;
      o.term = String(o.term || '').trim().replace(/^ภาคเรียนที่\s*/, '');
      const sd = o.start_date ? (H.isoDate ? H.isoDate(o.start_date) : '') : '', ed = o.end_date ? (H.isoDate ? H.isoDate(o.end_date) : '') : '';
      const name = norm((o.prefix || '') + (o.first_name || '') + ' ' + (o.last_name || '')), key = o.email || ((o.first_name || '') + ' ' + (o.last_name || '')).toLowerCase();
      let why = '';
      if (!o.first_name) why = 'ไม่มีชื่อ';
      else if (o.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email)) why = 'อีเมลไม่ถูกต้อง';
      else if (o.phone && !/^0\d{9}$/.test(o.phone)) why = 'เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0';
      else if (o.year && !(/^\d{4}$/.test(o.year) && +o.year >= 2560 && +o.year <= 2700)) why = 'ปีการศึกษาต้องเป็น พ.ศ. เช่น 2569';
      else if (o.term && !['1', '2'].includes(o.term)) why = 'ภาคเรียนต้องเป็น 1 หรือ 2';
      else if ((o.start_date && !sd) || (o.end_date && !ed)) why = 'วันที่อ่านไม่ได้ (ใช้ 15/1/2569 หรือ 2027-01-15)';
      else if (sd && ed && ed < sd) why = 'วันสิ้นสุดอยู่ก่อนวันเริ่มฝึก';
      else if (seen.has(key)) why = 'ซ้ำกับแถวก่อนหน้าในชุดนี้';
      else if ((o.email && have.has(o.email)) || have.has(((o.first_name || '') + ' ' + (o.last_name || '')).toLowerCase())) why = 'มีนักศึกษาคนนี้ในระบบแล้ว';
      if (why) { problems.push({ row: o.row, name, reason: why }); continue; }
      seen.add(key);
      o.start_date = sd; o.end_date = ed;
      o.mentor = norm(o.mentor);
      o.mentorOk = !o.mentor || staffNames.get(o.mentor) === 1;
      rows.push(o);
    }
    return { rows, problems };
  }

  // a student teacher's picture (hr_interns.photo in bucket hr-intern; 16 Dec 2026) over the initial; no photo = the initial
  const avatar = (x, cls = '') => `<span class="avatar staff-av ${cls}">${esc(UI.staffInitial(fullName(x)))}${x && x.photo ? `<img class="staff-pic" data-pic="${esc('hr-intern:' + x.photo)}" alt="">` : ''}</span>`;

  /* ---------------------------------------------------------------- month calendar (user, 16 Dec 2026: the internship home = a calendar;
     staff tap a day = who came · a student teacher sees only their own days: green = the mentor checked, yellow = waiting, blank = not checked in) */
  const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const monthOf = (q) => (/^\d{4}-(0[1-9]|1[0-2])$/.test((q && q.m) || '') ? q.m : bkk().slice(0, 7));
  const shiftM = (m, n) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  const thMonth = (m) => new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'));
  const weekend = (k) => [0, 6].includes(new Date(k + 'T00:00:00Z').getUTCDay());
  // calendar in the style the user sent (16 Dec 2026): title left, month + arrows right, weekend names red,
  // a day with something to show = a coloured box with the number and "n คน"; other days = the plain number
  // cell(k) → { cls: 'ok'|'wait'|'none', sub, sub2, label, attrs } · attrs set = the day is a button
  function calHtml(m, base, cell, legend, title) {
    const today = bkk();
    const first = new Date(m + '-01T00:00:00Z');
    const n = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const cells = '<span class="ic-day blank" aria-hidden="true"></span>'.repeat(first.getUTCDay()) + Array.from({ length: n }, (_, i) => {
      const k = m + '-' + String(i + 1).padStart(2, '0'), ev = evDay(k).filter((e) => e.kind !== 'holiday');
      let c = cell(k) || {};
      if (ev.length) c = c.cls ? { ...c, label: (c.label ? c.label + ' · ' : '') + ev.map((e) => e.title).join(' · ') }
        : { cls: 'evt', sub: ev[0].title, label: ev.map((e) => e.title).join(' · '), attrs: `data-action="intern-ev-day" data-day="${esc(k)}"` };
      const cls = `ic-day${c.cls ? ' has ' + c.cls : ''}${k === today ? ' today' : ''}${weekend(k) ? ' we' : ''}`;
      const inner = `<b>${i + 1}</b>${ev.length ? '<i class="ic-evmark" aria-hidden="true"></i>' : ''}${c.cls ? '<i class="ic-cdot" aria-hidden="true"></i>' : ''}${c.sub ? `<small>${esc(c.sub)}</small>` : ''}${c.sub2 ? `<small class="ic-sub2">${esc(c.sub2)}</small>` : ''}`;
      return c.attrs ? `<button type="button" class="${cls}" ${c.attrs} aria-label="${esc(dateTh(k) + (c.label ? ' · ' + c.label : ''))}">${inner}</button>`
        : `<span class="${cls}"${c.label ? ` title="${esc(c.label)}"` : ''}>${inner}</span>`;
    }).join('');
    return `<div class="ic-head"><h3>${esc(title || '')}</h3><div class="ic-nav"><a class="icon-btn" href="${esc(base + 'm=' + shiftM(m, -1))}" aria-label="เดือนก่อน">${icon('chevron-left')}</a>
        <b>${esc(thMonth(m))}</b><a class="icon-btn" href="${esc(base + 'm=' + shiftM(m, 1))}" aria-label="เดือนถัดไป">${icon('chevron-right')}</a></div></div>
      <div class="ic-grid">${WD.map((w, i) => `<span class="ic-wd${i === 0 || i === 6 ? ' we' : ''}">${w}</span>`).join('')}${cells}</div>
      <div class="ic-foot">${legend ? `<div class="ic-legend">${legend}</div>` : ''}
      ${m !== today.slice(0, 7) ? `<a class="btn sm ghost" href="${esc(base + 'm=' + today.slice(0, 7))}">${icon('calendar-check', 'i16')} เดือนปัจจุบัน</a>` : ''}</div>`;
  }
  /* ---------------------------------------------------------------- holidays / special days of the student teachers (19 Dec 2026)
     Store.internEvents = THK-Academic's events (origin acad) + the intern job's layer (edit = an academic event changed for the students only,
     hr = own entry, hidden = an academic event hidden from the students; hidden rows reach only the intern job). The academic rows are never changed. */
  const EV_KIND = { holiday: ['วันหยุด', 'b-danger'], online: ['สอนออนไลน์', 'b-info'], onsite: ['สอนออนไซต์', 'b-success'], activity: ['กิจกรรม', 'b-orange'],
    exam: ['สอบ', 'b-warning'], meeting: ['ประชุม', 'b-neutral'], other: ['อื่น ๆ', 'b-neutral'] };
  const evKind = (k) => EV_KIND[k] || EV_KIND.other;
  const evRange = (e) => (e.start_date === e.end_date ? dateTh(e.start_date) : `${dateTh(e.start_date)} – ${dateTh(e.end_date)}`);
  const evShown = () => (Store.internEvents || []).filter((e) => !e.hidden);
  const evDay = (k) => evShown().filter((e) => e.start_date <= k && e.end_date >= k);
  // online teaching day (19 Dec 2026) = an online event and no onsite one that day; the database decides the same (private.hr_intern_online)
  const onlineDay = (k) => { const l = evDay(k); return l.some((e) => e.kind === 'online') && !l.some((e) => e.kind === 'onsite'); };
  const evMonth = (m, all) => (Store.internEvents || []).filter((e) => (all || !e.hidden) && e.start_date.slice(0, 7) <= m && e.end_date.slice(0, 7) >= m);
  const evEdit = () => !Store.isIntern() && Store.job('intern');
  const EV_ORIGIN = { acad: ['จากวิชาการ', 'b-info'], edit: ['งานฝึกฯ แก้จากวิชาการ', 'b-warning'], hr: ['งานฝึกฯ เพิ่ม', 'b-success'] };
  function evRow(e, edit) {
    const k = evKind(e.kind), o = EV_ORIGIN[e.origin] || EV_ORIGIN.hr;
    const acts = !edit ? '' : e.hidden
      ? `<button type="button" class="btn sm blue" data-action="intern-ev-del" data-id="${esc(e.id)}">${icon('eye', 'i16')} แสดงให้นักศึกษาเห็น</button>`
      : e.origin === 'acad' ? `<button type="button" class="btn sm blue" data-action="intern-ev-edit" data-src="${esc(e.id)}">${icon('pencil', 'i16')} แก้ (เฉพาะนักศึกษา)</button>
          <button type="button" class="btn sm ghost" data-action="intern-ev-hide" data-src="${esc(e.id)}">${icon('eye-off', 'i16')} ซ่อนจากนักศึกษา</button>`
      : `<button type="button" class="btn sm blue" data-action="intern-ev-edit" data-id="${esc(e.id)}">${icon('pencil', 'i16')} แก้ไข</button>
          <button type="button" class="btn sm ghost" data-action="intern-ev-del" data-id="${esc(e.id)}">${icon(e.origin === 'edit' ? 'undo-2' : 'trash-2', 'i16')} ${e.origin === 'edit' ? 'คืนตามวิชาการ' : 'ลบ'}</button>`;
    return `<div class="list-row ic-ev${e.hidden ? ' off' : ''}"><div class="grow"><div class="ic-lhead"><b class="nowrap">${esc(evRange(e))}</b> <span class="badge ${k[1]}">${esc(k[0])}</span>
        ${edit ? ` <span class="badge ${o[1]}">${esc(o[0])}</span>${e.hidden ? ' <span class="badge b-neutral">ซ่อนจากนักศึกษา</span>' : ''}` : ''}</div>
      <p class="ic-evt">${esc(e.title)}${e.place ? ` <span class="muted small">· ${esc(e.place)}</span>` : ''}</p>${e.detail ? `<p class="muted small ic-lreason">${esc(e.detail)}</p>` : ''}
      ${edit && e.origin === 'edit' && e.acad_title ? `<div class="muted small">วิชาการเดิม: ${esc(e.acad_title)} (ฝั่งวิชาการไม่เปลี่ยน)</div>` : ''}</div>
      ${acts ? `<div class="ic-lact">${acts}</div>` : ''}</div>`;
  }
  // the card under the calendars: every holiday / special day of the month; the intern job manages them here
  function eventsCard(m) {
    const edit = evEdit(), list = evMonth(m, edit);
    return `<div class="card" id="in-events"><div class="card-head"><h3>${icon('calendar-heart', 'i16')} วันหยุด / กิจกรรมพิเศษ · ${esc(thMonth(m))}</h3>
        ${edit ? `<button type="button" class="btn sm primary" data-action="intern-ev-new">${icon('plus', 'i16')} เพิ่มวันหยุด / กิจกรรม</button>` : ''}</div>
      ${edit ? `<p class="muted small hr-pad">ดึงจากปฏิทินวิชาการให้อัตโนมัติ · แก้ / ซ่อน / เพิ่มที่นี่ มีผลเฉพาะที่นักศึกษาเห็น ข้อมูลฝั่งวิชาการไม่เปลี่ยน · "วันหยุด" ไม่นับเป็นวันฝึกในคะแนน</p>` : ''}
      ${list.length ? list.map((e) => evRow(e, edit)).join('') : UI.empty('เดือนนี้ไม่มีวันหยุดหรือกิจกรรมพิเศษ', 'calendar-heart')}</div>`;
  }
  function evDialog(e, src) {
    const a = src ? (Store.internEvents || []).find((y) => y.id === src) : null;   // an academic event: prefilled, saved as the students' version
    const x = e || a || {};
    const kinds = Object.entries(EV_KIND).map(([k, v]) => [k, v[0]]);
    UI.dialog({
      title: e ? 'แก้ไขวันหยุด / กิจกรรม' : a ? 'แก้กิจกรรมวิชาการ (เฉพาะที่นักศึกษาเห็น)' : 'เพิ่มวันหยุด / กิจกรรมพิเศษ',
      body: `${a || (e && e.origin === 'edit') ? `<div class="notice">${icon('info', 'i16')}<span>นักศึกษาจะเห็นตามที่แก้ · ปฏิทินวิชาการยังเหมือนเดิม${(e && e.acad_title) || a ? ` (วิชาการ: ${esc((e && e.acad_title) || a.title)})` : ''}</span></div>` : ''}
        <div class="form-grid">
        <div class="field"><label for="ev-s">วันที่ <span class="req">*</span></label><input class="input" type="date" id="ev-s" name="start_date" required value="${esc(x.start_date || bkk())}"></div>
        <div class="field"><label for="ev-e">ถึงวันที่ (ถ้าหลายวัน)</label><input class="input" type="date" id="ev-e" name="end_date" value="${esc(x.end_date && x.end_date !== x.start_date ? x.end_date : '')}"></div>
        <div class="field"><label for="ev-k">ประเภท <span class="req">*</span></label><select class="select" id="ev-k" name="kind" required>${opts(kinds, x.kind || 'holiday')}</select></div>
        <div class="field"><label for="ev-t">ชื่อ / สิ่งที่นักศึกษาต้องรู้ <span class="req">*</span></label><input class="input" id="ev-t" name="title" required maxlength="150" value="${esc(x.title || '')}" placeholder="เช่น สอนออนไซต์ · หยุดวันเด็ก"></div>
        <div class="field"><label for="ev-p">สถานที่</label><input class="input" id="ev-p" name="place" maxlength="150" value="${esc(x.place || '')}"></div>
        <div class="field full"><label for="ev-d">รายละเอียด</label><textarea class="textarea" id="ev-d" name="detail" maxlength="1000" rows="3">${esc(x.detail || '')}</textarea></div></div>`,
      onSubmit: async (v) => {
        if (v.end_date && v.end_date < v.start_date) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
        const p = { ...v, end_date: v.end_date || v.start_date };
        if (e) p.id = e.id; else if (a) p.src = a.id;
        await Store.internEventSave(p); await Store.loadInterns(true); App.render();
      },
    });
  }
  async function evDel(id) {
    const e = (Store.internEvents || []).find((y) => y.id === id); if (!e) return;
    const back = e.origin === 'edit';
    const ok = await UI.confirm(e.hidden ? `แสดง "${e.title}" ให้นักศึกษาเห็นอีกครั้ง?` : back ? `คืน "${e.title}" ให้นักศึกษาเห็นตามปฏิทินวิชาการ?` : `ลบ "${e.title}"?`,
      { title: e.hidden ? 'แสดงให้นักศึกษาเห็น' : back ? 'คืนตามวิชาการ' : 'ลบวันหยุด / กิจกรรม', ok: e.hidden ? 'แสดง' : back ? 'คืนตามวิชาการ' : 'ลบ', tone: e.hidden ? 'info' : 'warn' });
    if (!ok) return;
    await Store.internEventDelete(id); await Store.loadInterns(true); App.render(); toast('บันทึกแล้ว');
  }
  async function evHide(src) {
    const a = (Store.internEvents || []).find((y) => y.id === src); if (!a) return;
    if (!(await UI.confirm(`ซ่อน "${a.title}" จากปฏิทินของนักศึกษา? (ฝั่งวิชาการไม่เปลี่ยน แสดงกลับได้)`, { title: 'ซ่อนจากนักศึกษา', ok: 'ซ่อน', tone: 'warn' }))) return;
    await Store.internEventSave({ src, hidden: true }); await Store.loadInterns(true); App.render(); toast('ซ่อนจากนักศึกษาแล้ว');
  }
  function evDayDialog(k) {
    const list = evDay(k);
    UI.dialog({ title: 'วันหยุด / กิจกรรม · ' + dateTh(k), cancelLabel: 'ปิด', body: list.length ? list.map((e) => evRow(e, false)).join('') : UI.empty('ไม่มีกิจกรรมวันนี้', 'calendar') });
  }

  const dot = (k) => `<i class="ic-dot ${k}"></i>`;
  // one student teacher's own days (self page and the staff detail page)
  function ownCal(x, m, base, rev) {
    const byDay = new Map(days(x.id).map((d) => [d.day, d]));
    return `<div class="card ic-cal" id="in-cal">
      ${calHtml(m, base + 'go=in-cal&', (k) => {
        const d = byDay.get(k);
        if (!d && isHoliday(k)) return holCell(k);
        if (!d) return rev && canDecide(x, k) && expected(x, k) ? { cls: 'wait', sub: 'ไม่ลงเวลา', label: 'ยังไม่ลงเวลา · กดเพื่อบันทึก ขาด / ลา', attrs: `data-action="intern-mark" data-intern="${esc(x.id)}" data-day="${esc(k)}"` } : {};
        const st = STATUS[d.status];
        return { cls: st ? st[2] : 'wait', sub: st ? st[1] : 'รอเช็ค', label: st ? 'ครูพี่เลี้ยงเช็คแล้ว · ' + st[1] : 'รอครูพี่เลี้ยงเช็ค',
          attrs: d.in_at || d.out_at ? `data-action="intern-day-view" data-id="${esc(d.id)}"` : !canDecide(x, k) ? undefined : `data-action="intern-mark" data-intern="${esc(x.id)}" data-day="${esc(k)}"` };
      }, `<span>${dot('ok')}มา</span><span>${dot('late')}มาสาย</span><span>${dot('absent')}ขาด</span><span>${dot('leave')}ลา</span><span>${dot('wait')}รอครูพี่เลี้ยงเช็ค</span><span><i class="ic-evmark lg"></i>กิจกรรมพิเศษ</span>`, 'ปฏิทินการลงเวลา')}</div>`;
  }
  // who is expected on a day: active, inside their training period, a weekday up to today
  const expected = (x, k) => x.active && inPeriod(x, k) && !weekend(k) && k <= bkk() && !isHoliday(k);
  const holCell = (k) => ({ cls: 'hol', sub: isHoliday(k), label: 'วันหยุด · ' + isHoliday(k) });
  // staff view: green = everyone who came that day is checked by the mentor / admin · yellow = someone still waiting
  // · grey = students were due but nobody checked in
  function staffCal(list, m) {
    const ids = new Set(list.map((x) => x.id)), byDay = new Map();
    (Store.internDays || []).forEach((d) => { if (!ids.has(d.intern_id) || d.day.slice(0, 7) !== m || !isLive(d)) return; const a = byDay.get(d.day) || { came: 0, und: 0, ids: new Set() }; if (d.in_at) a.came++; if (!d.status) a.und++; a.ids.add(d.intern_id); byDay.set(d.day, a); });
    return `<div class="card ic-cal" id="in-cal">
      ${calHtml(m, '#/intern?', (k) => {
        const a = byDay.get(k) || { came: 0, und: 0, ids: new Set() };
        const none = list.filter((x) => expected(x, k) && !a.ids.has(x.id)).length, und = a.und + none;
        if (!a.ids.size && isHoliday(k)) return holCell(k);
        if (!a.ids.size && !none) return {};
        return { cls: und ? 'wait' : 'ok', sub: a.came + ' คน', sub2: und ? 'รอเช็ค ' + und : '',
          label: `มา ${a.came} คน · ${und ? 'ยังเช็คไม่ครบ ' + und + ' คน' : 'เช็คครบทุกคนแล้ว'}`, attrs: `data-action="intern-cal-day" data-day="${esc(k)}"` };
      }, `<span>${dot('ok')}เช็คครบทุกคนแล้ว (รวมมาสาย / ขาด / ลา)</span><span>${dot('wait')}ครูพี่เลี้ยง / แอดมินยังเช็คไม่ครบ</span><span><i class="ic-evmark lg"></i>กิจกรรมพิเศษ</span>`, 'ปฏิทินการฝึกประสบการณ์')}</div>`;
  }
  // one day, every student teacher the reader may see
  function calDayDialog(k) {
    const recs = new Map((Store.internDays || []).filter((d) => d.day === k && isLive(d)).map((d) => [d.intern_id, d]));
    const rank = (d) => (!d ? 1 : d.status ? 2 : 0); // waiting first, then not checked in, then decided
    const rows = (Store.interns || []).filter((x) => recs.has(x.id) || expected(x, k)).map((x) => ({ x, d: recs.get(x.id) }))
      .sort((a, b) => rank(a.d) - rank(b.d) || fullName(a.x).localeCompare(fullName(b.x), 'th'));
    const n = (f) => rows.filter(f).length;
    const act = (x, d) => {
      const can = canReview(x) && canDecide(x, k);
      if (d && (d.in_at || d.out_at)) return `<button type="button" class="btn sm ${!d.status && can ? 'green' : 'ghost'}" data-action="intern-day-view" data-id="${esc(d.id)}">${!d.status && can ? 'ตรวจ / เช็ค' : 'ดูรูป / ตำแหน่ง'}</button>`;
      return can ? `<button type="button" class="btn sm ${d ? 'ghost' : 'amber'}" data-action="intern-mark" data-intern="${esc(x.id)}" data-day="${esc(k)}">${d ? 'แก้ผลการเช็ค' : 'บันทึก ขาด / ลา'}</button>` : '';
    };
    const dlg = UI.dialog({
      title: 'การมาฝึก · ' + dateTh(k), size: 'lg', cancelLabel: 'ปิด',
      body: `${evDay(k).length ? `<div class="ic-evday">${evDay(k).map((e) => evRow(e, false)).join('')}</div>` : ''}<div class="ic-legend">${Object.entries(STATUS).map(([s1, v]) => `<span>${dot(v[2])}${esc(v[1])} ${n((r) => r.d && r.d.status === s1)} คน</span>`).join('')}
          <span>${dot('wait')}รอเช็ค ${n((r) => r.d && !r.d.status)} คน</span><span>${dot('blank')}ยังไม่ลงเวลา ${n((r) => !r.d)} คน</span></div>
        ${rows.length ? `<div class="ic-daylist">${rows.map(({ x, d }) => `<div class="list-row ic-dayrow">${avatar(x, 'sm')}<div class="grow"><b>${esc(fullName(x))}</b>${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''}
            <div class="muted small">${d && (d.in_at || d.out_at) ? `มา ${esc(timeTh(d.in_at))} · กลับ ${esc(timeTh(d.out_at))}` : esc(mentorName(x) ? 'ครูพี่เลี้ยง ' + mentorName(x) : '')}${d && d.note ? ' · ' + esc(d.note) : ''}</div></div>
            <div class="ic-dayact">${stBadge(d)}${act(x, d)}</div></div>`).join('')}</div>`
          : UI.empty(weekend(k) ? 'วันหยุด · ไม่มีใครลงเวลา' : k > bkk() ? 'ยังไม่ถึงวันนี้' : 'ไม่มีนักศึกษาในช่วงฝึกวันนี้', 'calendar-x')}`,
    });
    UI.hydratePhotos(dlg.form);
  }
  // the decision for a day without a check-in (ขาด / ลา), or the edit of one; a day with check-ins opens the full day view
  function markDialog(internId, k) {
    const x = (Store.interns || []).find((y) => y.id === internId);
    if (!x || !canReview(x)) return;
    if (!canDecide(x, k)) { toast(NOTE_TODAY); return; }
    const d = (Store.internDays || []).find((y) => y.intern_id === internId && y.day === k);
    if (d && (d.in_at || d.out_at)) { dayDialog(d.id); return; }
    const dlg = UI.dialog({
      title: 'ผลการเช็ค · ' + fullName(x) + ' · ' + dateTh(k), submitLabel: 'บันทึกผลการเช็ค', submitClass: 'green',
      body: `${markField(d)}${d && d.status ? `<div class="ic-markfoot"><span class="muted small">เช็คโดย ${esc(d.ok_name || '')} · ${esc(fmtDate(d.ok_at, true))}</span><button type="button" class="btn sm ghost" data-unmark>${icon('undo-2', 'i16')} ยกเลิกผลการเช็ค</button></div>` : ''}`,
      onSubmit: async (v) => { await Store.internMark(internId, k, v.status, v.note); App.render(); },
    });
    bindUnmark(dlg, internId, k);
  }
  const bindUnmark = (dlg, internId, k) => {
    const b = dlg.form.querySelector('[data-unmark]');
    if (b) b.addEventListener('click', async () => {
      if (!(await UI.confirm('ยกเลิกผลการเช็คของวันนี้? วันนี้จะกลับเป็น "รอเช็ค"', { title: 'ยกเลิกผลการเช็ค', ok: 'ยกเลิกผลการเช็ค', tone: 'warn' }))) return;
      try { await Store.internMark(internId, k, '', ''); dlg.close(); toast('ยกเลิกผลการเช็คแล้ว'); App.render(); } catch (e) { toast('ไม่สำเร็จ: ' + e.message); }
    });
  };
  // cancel only the arrival or only the departure (mentor / intern job); the database keeps it in the day's record
  function voidDialog(id, kind) {
    const d = (Store.internDays || []).find((y) => y.id === id);
    if (!d) return;
    const x = (Store.interns || []).find((y) => y.id === d.intern_id) || {};
    if (!canReview(x)) return;
    if (!canDecide(x, d.day)) { toast(NOTE_TODAY); return; }
    const label = kind === 'in' ? 'มา' : 'กลับ';
    UI.dialog({
      title: 'ยกเลิกการลงเวลา' + label + ' · ' + dateTh(d.day), submitLabel: 'ยกเลิกการลงเวลา' + label, submitClass: 'accent',
      body: `<div class="notice warn">${icon('circle-alert', 'i16')}<span>ยกเลิกเฉพาะการลงเวลา<b>${esc(label)}</b> ${esc(timeTh(d[kind + '_at']))} ของ <b>${esc(fullName(x))}</b> · รูป เวลา และตำแหน่งเก็บไว้ในประวัติ · ผลการเช็คของวันนี้จะถูกล้าง
          · ${d.day === bkk() ? `นักศึกษาลงเวลา${esc(label)}ใหม่ได้วันนี้` : 'วันที่ผ่านมาแล้ว นักศึกษาลงเวลาใหม่ไม่ได้ (บันทึก ขาด / ลา แทนได้)'}</span></div>
        <div class="field full"><label for="ic-void-note">เหตุผล</label><input class="input" id="ic-void-note" name="note" maxlength="300" placeholder="เช่น กดลงเวลากลับผิด"></div>`,
      onSubmit: async (v) => { await Store.internVoid(id, kind, v.note); App.render(); },
    });
  }

  // own profile picture (student teacher only; the database checks it): choose → square 400 px → save; old file removed
  function photoDialog() {
    const x = Store.intern;
    if (!x) return;
    let blob = null;
    const d = UI.dialog({
      title: x.photo ? 'แก้ไขรูปโปรไฟล์' : 'เพิ่มรูปโปรไฟล์', submitLabel: 'บันทึกรูป', cancelLabel: 'ยกเลิก',
      body: `<div class="ic-prof"><span class="avatar staff-av xl" id="ic-prof-av">${esc(UI.staffInitial(fullName(x)))}${x.photo ? `<img class="staff-pic" data-pic="${esc('hr-intern:' + x.photo)}" alt="">` : ''}</span>
          <div class="grow"><div class="field"><label for="ic-prof-file">${x.photo ? 'เลือกรูปใหม่' : 'เลือกรูป'}</label><input class="input" type="file" id="ic-prof-file" accept="image/*"></div>
          </div></div>
        <p class="muted small">ใช้รูปหน้าตรงที่เห็นชัด · ระบบตัดเป็นรูปสี่เหลี่ยมจัตุรัส · ครูพี่เลี้ยงและผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพเห็นรูปนี้</p>`,
      onSubmit: async () => { if (!blob) throw new Error('เลือกรูปก่อน'); await Store.internPhoto(blob); App.render(); },
    });
    UI.hydratePhotos(d.form);
    d.form.querySelector('#ic-prof-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        blob = await UI.squareImage(file, 400);
        const av = d.form.querySelector('#ic-prof-av'), old = av.querySelector('img');
        if (old) old.remove();
        const img = document.createElement('img'); img.className = 'staff-pic'; img.alt = ''; img.src = URL.createObjectURL(blob); av.appendChild(img);
      } catch (err) { blob = null; toast(errText(err)); }
    });
  }
  // tap the picture on home (19 Dec 2026): the whole picture + แก้ไขรูป / ลบรูป; no picture yet = only เพิ่มรูป
  function photoView() {
    const x = Store.intern;
    if (!x) return;
    if (!x.photo) { photoDialog(); return; }
    const d = UI.dialog({
      title: 'รูปโปรไฟล์ของฉัน', cancelLabel: 'ปิด',
      body: `<div class="ih-photo-full"><img class="staff-pic" data-pic="${esc('hr-intern:' + x.photo)}" alt="รูปโปรไฟล์ของฉัน"></div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn accent" data-prof-del>${icon('trash-2', 'i16')} ลบรูป</button><button type="button" class="btn primary" data-prof-edit>${icon('pencil', 'i16')} แก้ไขรูป</button>`,
    });
    UI.hydratePhotos(d.form);
    d.form.querySelector('[data-prof-edit]').addEventListener('click', () => { d.close(); photoDialog(); });
    d.form.querySelector('[data-prof-del]').addEventListener('click', async () => {
      if (!(await UI.confirm('ลบรูปโปรไฟล์ของคุณ?', { title: 'ลบรูปโปรไฟล์', ok: 'ลบรูป', tone: 'danger' }))) return;
      try { await Store.internPhoto(null); d.close(); toast('ลบรูปโปรไฟล์แล้ว'); App.render(); } catch (err) { toast('ลบไม่สำเร็จ: ' + errText(err)); }
    });
  }

  const mentorName = (x) => { const m = (Store.people || []).find((p) => p.id === x.mentor_id) || (Store.me && Store.me.id === x.mentor_id ? Store.me : null); return m ? fullName(m) : x.mentor_name || ''; };

  /* ---------------------------------------------------------------- leave requests (16 Dec 2026): the student teacher files, the mentor / intern job decides */
  const LEAVE_KIND = { sick: 'ลาป่วย', personal: 'ลากิจ' };
  const LEAVE_ST = { pending: ['b-warning', 'รออนุมัติ'], approved: ['b-success', 'อนุมัติแล้ว'], rejected: ['b-danger', 'ไม่อนุมัติ'], cancelled: ['b-neutral', 'ยกเลิกแล้ว'] };
  const leavesOf = (id) => (Store.internLeaves || []).filter((l) => l.intern_id === id);
  const canDecideLeave = (x) => !Store.isIntern() && !!(Store.job('intern') || (Store.me && x.mentor_id === Store.me.id)); // any day (the today-only rule is for check-ins)
  const leaveRange = (l) => (l.start_date === l.end_date ? dateTh(l.start_date) : `${dateTh(l.start_date)} – ${dateTh(l.end_date)}`);
  // the dates a new request may use: today−7 … today+30, clipped to the training period (the database checks the same)
  const leaveBounds = (x, today = bkk()) => {
    const lo = addDays(today, -7), hi = addDays(today, 30);
    return { min: x.start_date && x.start_date > lo ? x.start_date : lo, max: x.end_date && x.end_date < hi ? x.end_date : hi };
  };
  const isPdf = (path) => /\.pdf$/i.test(path || '');
  const leaveFilesHtml = (l) => ((l.files || []).length ? `<div class="ic-lfiles">${l.files.map((f, i) => (isPdf(f)
    ? `<button type="button" class="btn sm ghost" data-action="intern-leave-file" data-path="${esc(f)}">${icon('file-text', 'i16')} PDF ${i + 1}</button>`
    : `<button type="button" class="hr-thumb" data-action="intern-leave-file" data-path="${esc(f)}" aria-label="เปิดไฟล์แนบ ${i + 1}">${UI.picImg('hr-intern', f, 'alt="" loading="lazy"')}</button>`)).join('')}</div>` : '');
  function leaveRow(l, can, self, who = '') {
      const st = LEAVE_ST[l.status] || ['b-neutral', l.status];
      const act = l.status === 'pending' ? (can ? `<button type="button" class="btn sm green" data-action="intern-leave-approve" data-id="${esc(l.id)}">${icon('check', 'i16')} อนุมัติ</button>
          <button type="button" class="btn sm amber" data-action="intern-leave-reject" data-id="${esc(l.id)}">${icon('x', 'i16')} ไม่อนุมัติ</button>`
        : self ? `<button type="button" class="btn sm blue" data-action="intern-leave-edit" data-id="${esc(l.id)}">${icon('pencil', 'i16')} แก้ไข</button>
          <button type="button" class="btn sm ghost" data-action="intern-leave-cancel" data-id="${esc(l.id)}">${icon('undo-2', 'i16')} ยกเลิกคำขอ</button>` : '') : '';
      return `<div class="list-row ic-leave"><div class="grow">${who}<div class="ic-lhead"><b>${esc(LEAVE_KIND[l.kind] || l.kind)}</b> <span class="nowrap">${esc(leaveRange(l))}</span> <span class="badge ${st[0]}">${esc(st[1])}</span></div>
          <p class="ic-lreason">${esc(l.reason || '')}</p>${leaveFilesHtml(l)}
          ${l.decide_name ? `<div class="muted small">${esc(l.decide_name)}${l.decide_at ? ' · ' + esc(fmtDate(l.decide_at, true)) : ''}${l.decide_note ? ' · ' + esc(l.decide_note) : ''}</div>` : ''}</div>
        ${act ? `<div class="ic-lact">${act}</div>` : ''}</div>`;
  }
  function leaveSection(x, self) {
    const can = canDecideLeave(x);
    const rows = leavesOf(x.id).map((l) => leaveRow(l, can, self)).join('');
    return `<div class="card" id="in-leave"><div class="card-head"><h3>${icon('calendar-x', 'i16')} การลา</h3>${self && x.active ? `<button type="button" class="btn sm blue" data-action="intern-leave-new">${icon('plus', 'i16')} ขอลา</button>` : ''}</div>
      ${rows || UI.empty('ยังไม่มีคำขอลา', 'calendar-x')}</div>`;
  }
  // editId = an own pending request (the database refuses any other): same form, prefilled; kept files can be removed (the FULL list is sent)
  function leaveDialog(editId) {
    const x = Store.intern; if (!x) return;
    const l = editId ? (Store.internLeaves || []).find((y) => y.id === editId && y.status === 'pending') : null;
    if (editId && !l) { toast('แก้ไขได้เฉพาะคำขอที่ยังรออนุมัติ'); return; }
    const kept = l ? (l.files || []).slice() : [];
    const b = leaveBounds(x);
    const dlg = UI.dialog({
      title: l ? 'แก้ไขคำขอลา' : 'ขอลา', submitLabel: l ? 'บันทึกการแก้ไข' : 'ส่งคำขอลา', size: 'lg',
      body: `<div class="notice">${icon('info', 'i16')}<span>ขอย้อนหลังได้ไม่เกิน 7 วัน ล่วงหน้าไม่เกิน 30 วัน (ในช่วงฝึก ${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))}) · ครูพี่เลี้ยงอนุมัติแล้ววันลาจะถูกบันทึกเป็น "ลา"</span></div>
        <div class="form-grid">
        <div class="field full"><label>ประเภทการลา <span class="req">*</span></label><div class="ic-marks" role="radiogroup" aria-label="ประเภทการลา">${Object.entries(LEAVE_KIND).map(([k, t], i) => `<label class="ic-mark leave"><input type="radio" name="kind" value="${k}"${(l ? l.kind === k : !i) ? ' checked' : ''} required><span>${esc(t)}</span></label>`).join('')}</div></div>
        <div class="field"><label for="lv-from">ตั้งแต่วันที่ <span class="req">*</span></label><input class="input" type="date" id="lv-from" name="start_date" required min="${esc(b.min)}" max="${esc(b.max)}"${l ? ` value="${esc(l.start_date)}"` : ''}></div>
        <div class="field"><label for="lv-to">ถึงวันที่ <span class="req">*</span></label><input class="input" type="date" id="lv-to" name="end_date" required min="${esc(b.min)}" max="${esc(b.max)}"${l ? ` value="${esc(l.end_date)}"` : ''}></div>
        <div class="field full"><label for="lv-reason">เหตุผล <span class="req">*</span></label><textarea class="textarea" id="lv-reason" name="reason" required maxlength="500" rows="3">${l ? esc(l.reason || '') : ''}</textarea></div>
        <div class="field full"><label for="lv-files">แนบไฟล์ (รูปหรือ PDF ไม่เกิน 3 ไฟล์ เช่น ใบรับรองแพทย์)</label><div id="lv-kept" class="ic-lfiles"></div><input class="input lf-file" type="file" id="lv-files" name="files" accept="image/*,application/pdf" multiple></div></div>`,
      onSubmit: async (v, form) => {
        const files = Array.from(form.querySelector('#lv-files').files || []);
        if (kept.length + files.length > 3) throw new Error('แนบไฟล์ได้ไม่เกิน 3 ไฟล์');
        if (files.some((f) => f.type !== 'application/pdf' && !/^image\//.test(f.type || ''))) throw new Error('แนบได้เฉพาะรูปภาพหรือ PDF');
        if (files.some((f) => f.type === 'application/pdf' && f.size > 5 * 1024 * 1024)) throw new Error('ไฟล์ PDF ต้องไม่เกิน 5 MB');
        if (!v.start_date || !v.end_date || v.end_date < v.start_date) throw new Error('ช่วงวันที่ลาไม่ถูกต้อง');
        const p = { kind: v.kind, start_date: v.start_date, end_date: v.end_date, reason: String(v.reason || '').trim() };
        if (l) { p.id = l.id; p.files = kept.slice(); }
        await Store.internLeaveSave(p, files);
        App.render();
      },
    });
    const box = dlg.form.querySelector('#lv-kept');
    const draw = () => {
      box.innerHTML = kept.map((f, i) => `<span class="ic-kept">${isPdf(f) ? `<span class="btn sm ghost">${icon('file-text', 'i16')} PDF ${i + 1}</span>` : `<span class="hr-thumb" role="img" aria-label="ไฟล์แนบ ${i + 1}">${UI.picImg('hr-intern', f, 'alt="" loading="lazy"')}</span>`}<button type="button" class="ic-rm" data-rm="${i}" aria-label="เอาไฟล์ที่ ${i + 1} ออก">✕</button></span>`).join('');
      UI.refreshIcons(); UI.hydratePhotos(box);
    };
    box.addEventListener('click', (ev) => { const r = ev.target.closest && ev.target.closest('[data-rm]'); if (r) { kept.splice(Number(r.dataset.rm), 1); draw(); } });
    draw();
    const from = dlg.form.querySelector('#lv-from'), to = dlg.form.querySelector('#lv-to');
    from.addEventListener('change', () => { if (from.value) { to.min = from.value > b.min ? from.value : b.min; if (to.value && to.value < from.value) to.value = from.value; } });
  }
  // a pdf / full picture of an attachment: a fresh signed link in a new tab (the tab opens first so a pop-up blocker lets it through)
  async function leaveFile(path) {
    const w = window.open('', '_blank');
    try {
      const m = await Store.signedUrls('hr-intern', [path]), u = m.get(path);
      if (!u) throw new Error('เปิดไฟล์ไม่ได้');
      if (w) { w.opener = null; w.location.href = u; } else window.location.href = u;
    } catch (e) { if (w) w.close(); toast('เปิดไฟล์ไม่สำเร็จ: ' + errText(e)); }
  }
  async function leaveAct(id, action) {
    const l = (Store.internLeaves || []).find((y) => y.id === id); if (!l) return;
    const x = (Store.interns || []).find((y) => y.id === l.intern_id);
    if (action === 'reject') {
      UI.dialog({
        title: 'ไม่อนุมัติการลา', submitLabel: 'ไม่อนุมัติ', submitClass: 'accent',
        body: `<p class="muted small">${esc(x ? fullName(x) : '')} · ${esc(LEAVE_KIND[l.kind] || '')} ${esc(leaveRange(l))}</p>
          <div class="field"><label for="lv-note">เหตุผลที่ไม่อนุมัติ <span class="req">*</span></label><textarea class="textarea" id="lv-note" name="note" required maxlength="300" rows="3"></textarea></div>`,
        onSubmit: async (v) => { await Store.internLeaveAct(id, 'reject', String(v.note || '').trim()); App.render(); },
      });
      return;
    }
    const approve = action === 'approve';
    const ok = await UI.confirm(approve ? `อนุมัติการลา ${LEAVE_KIND[l.kind] || ''} ${leaveRange(l)}? วันทำการในช่วงนี้จะถูกบันทึกเป็น "ลา" (วันที่บันทึกขาด หรือยังไม่ได้เช็คแต่มีการลงเวลา จะเปลี่ยนเป็นลา · วันที่บันทึกมา / มาสายแล้วคงเดิม)` : 'ยกเลิกคำขอลานี้?',
      { title: approve ? 'อนุมัติการลา' : 'ยกเลิกคำขอลา', ok: approve ? 'อนุมัติ' : 'ยกเลิกคำขอ', cancel: approve ? 'ยกเลิก' : 'ไม่ยกเลิก', tone: approve ? 'info' : 'warn',
        run: async () => { try { await Store.internLeaveAct(id, action, ''); } catch (e) { toast('ไม่สำเร็จ: ' + errText(e)); return false; } } });
    if (ok) { toast(approve ? 'อนุมัติการลาแล้ว' : 'ยกเลิกคำขอลาแล้ว'); App.render(); }
  }

  /* ---------------------------------------------------------------- check-in hours + back-dated requests (17 Dec 2026, user: arrival 05:00–08:00,
     departure 15:20–19:00; forgot to scan or came late = "ขอลงเวลาย้อนหลัง" with own picture evidence, the mentor decides มา / สาย).
     The database checks the same hours (hr_intern_check) and every rule of a request (hr_intern_fix_save / hr_intern_fix_act). */
  const WIN = { in: ['05:00', '08:00'], out: ['15:20', '19:00'] };   // school default
  // the student's own hours (23 Dec 2026: hr_interns.win set per student by the intern job; a missing key = the default) — same rule as hr_intern_check
  const winOf = (x) => { const w = (x && x.win) || {}; return { in: [w.in_from || WIN.in[0], w.in_to || WIN.in[1]], out: [w.out_from || WIN.out[0], w.out_to || WIN.out[1]] }; };
  const ownWin = (x) => !!(x && x.win && Object.keys(x.win).length);
  const hmNow = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const inWin = (k, hm = hmNow(), x) => { const w = winOf(x)[k]; return hm >= w[0] && hm <= w[1]; };   // minute precision, like the database (08:00 still counts)
  const winText = (k, x) => { const w = winOf(x)[k]; return `${w[0]}–${w[1]} น.`; };
  // staff detail page: the student's hours + "กำหนดเวลา" for the intern job
  const winCard = (x) => `<div class="card" id="in-win"><div class="card-head"><h3>${icon('alarm-clock', 'i16')} เวลาลงเวลา</h3>
      ${Store.job('intern') && !Store.isIntern() ? `<button class="btn blue sm" data-action="intern-win" data-id="${esc(x.id)}">${icon('clock-4', 'i16')}กำหนดเวลา</button>` : ''}</div>
      <div class="card-body"><div class="kv-grid"><div class="kv"><span class="muted">ลงเวลามา</span><b>${esc(winText('in', x))}</b></div>
        <div class="kv"><span class="muted">ลงเวลากลับ</span><b>${esc(winText('out', x))}</b></div>
        <div class="kv"><span class="muted">ที่มา</span><b>${ownWin(x) ? 'กำหนดเฉพาะคนนี้' : 'ค่าเริ่มต้นของโรงเรียน'}</b></div></div></div></div>`;
  function winDialog(id) {
    const x = (Store.interns || []).find((y) => y.id === id); if (!x) return;
    const w = winOf(x), others = (Store.interns || []).filter((y) => y.id !== id && y.active !== false).sort((a, b) => fullName(a).localeCompare(fullName(b), 'th'));
    const t = (n, l, v) => `<div class="field"><label for="iw-${n}">${l}</label><input class="input" type="time" id="iw-${n}" name="${n}" min="05:00" max="21:00" value="${esc(v)}" required></div>`;
    const f = UI.dialog({ title: 'กำหนดเวลาลงเวลา · ' + fullName(x), submitLabel: 'บันทึกเวลา',
      body: `<p class="muted small">นักศึกษาลงเวลามา / กลับได้เฉพาะช่วงนี้ (05:00–21:00 น.) · นอกช่วงต้องกด "ขอลงเวลาย้อนหลัง" · ค่าเริ่มต้นของโรงเรียน มา ${WIN.in[0]}–${WIN.in[1]} · กลับ ${WIN.out[0]}–${WIN.out[1]} น.</p>
        <div class="form-grid">${t('in_from', 'ลงเวลามาได้ตั้งแต่', w.in[0])}${t('in_to', 'ถึง', w.in[1])}${t('out_from', 'ลงเวลากลับได้ตั้งแต่', w.out[0])}${t('out_to', 'ถึง', w.out[1])}</div>
        <button type="button" class="btn ghost sm" id="iw-def">${icon('rotate-ccw', 'i16')}ใช้ค่าเริ่มต้นของโรงเรียน</button>
        ${others.length ? `<details class="iw-more"><summary>ใช้เวลานี้กับนักศึกษาคนอื่นด้วย (<span id="iw-n">0</span> คน)</summary>
          <input class="input" id="iw-q" placeholder="ค้นชื่อ / มหาวิทยาลัย" aria-label="ค้นชื่อนักศึกษา">
          <label class="check"><input type="checkbox" id="iw-all"> เลือกทั้งหมดที่แสดง</label>
          <div class="iw-list">${others.map((y) => `<label class="check" data-s="${esc((fullName(y) + ' ' + (y.nick || '') + ' ' + (y.university || '')).replace(/\s+/g, ''))}"><input type="checkbox" name="also" value="${esc(y.id)}"> ${esc(fullName(y))}<span class="muted small"> · ${esc(winText('in', y))} / ${esc(winText('out', y))}</span></label>`).join('')}</div></details>` : ''}`,
      onSubmit: async (v, f) => {
        const win = { in_from: v.in_from, in_to: v.in_to, out_from: v.out_from, out_to: v.out_to };
        // same as the default = no own hours (the default can change later)
        Object.keys(win).forEach((k) => { const [s, e] = k.split('_'); if (win[k] === WIN[s][e === 'from' ? 0 : 1]) delete win[k]; });
        const ids = [id, ...[...f.querySelectorAll('input[name=also]:checked')].map((c) => c.value)];
        const n = await Store.internWinSet(ids, win);
        UI.toast(`บันทึกเวลาแล้ว ${n} คน`, 'success'); App.render();
      } }).form;
    f.querySelector('#iw-def').addEventListener('click', () => { [['in_from', WIN.in[0]], ['in_to', WIN.in[1]], ['out_from', WIN.out[0]], ['out_to', WIN.out[1]]].forEach(([n, v]) => { f.querySelector('#iw-' + n).value = v; }); });
    const q = f.querySelector('#iw-q'); if (!q) return;
    const cnt = () => { f.querySelector('#iw-n').textContent = f.querySelectorAll('input[name=also]:checked').length; };
    const shown = () => [...f.querySelectorAll('.iw-list label')].filter((l) => !l.hidden);
    q.addEventListener('input', () => { const s = q.value.replace(/\s+/g, ''); f.querySelectorAll('.iw-list label').forEach((l) => { l.hidden = !!s && !l.dataset.s.includes(s); }); });
    f.querySelector('#iw-all').addEventListener('change', (e) => { shown().forEach((l) => { l.querySelector('input').checked = e.target.checked; }); cnt(); });
    f.querySelector('.iw-list').addEventListener('change', cnt);
  }
  const FIX_KIND = { in: 'ลงเวลามา', out: 'ลงเวลากลับ', both: 'ทั้งมาและกลับ' };   // the form offers in / out only (19 Dec 2026: forgot both = 2 requests); 'both' = old rows
  const FIX_NEW = ['in', 'out'];
  const FIX_ST = { pending: ['b-warning', 'รออนุมัติ'], approved: ['b-success', 'อนุมัติแล้ว'], rejected: ['b-danger', 'ไม่อนุมัติ'], cancelled: ['b-neutral', 'ยกเลิกแล้ว'] };
  const fixesOf = (id) => (Store.internFixes || []).filter((f) => f.intern_id === id);
  const hm5 = (t) => (t ? String(t).slice(0, 5) + ' น.' : '');
  const fixTimes = (f) => [f.in_time ? 'มา ' + hm5(f.in_time) : '', f.out_time ? 'กลับ ' + hm5(f.out_time) : ''].filter(Boolean).join(' · ');
  // the days a request may name: today−7 … today, clipped to the training period (the database checks the same)
  const fixBounds = (x, today = bkk()) => { const lo = addDays(today, -7); return { min: x.start_date && x.start_date > lo ? x.start_date : lo, max: x.end_date && x.end_date < today ? x.end_date : today }; };
  // a departure request has no มา / สาย: one อนุมัติ (the day's decision goes with the arrival)
  function fixRow(f, can, self, who = '') {
      const st = FIX_ST[f.status] || ['b-neutral', f.status];
      const dec = f.status === 'approved' && f.kind !== 'out' ? (f.decision === 'late' ? ' · สาย' : ' · มา') : '';
      const act = f.status === 'pending' ? (can ? (f.kind === 'out' ? `<button type="button" class="btn sm green" data-action="intern-fix-present" data-id="${esc(f.id)}">${icon('check', 'i16')} อนุมัติ</button>`
          : `<button type="button" class="btn sm green" data-action="intern-fix-present" data-id="${esc(f.id)}">${icon('check', 'i16')} อนุมัติ · มา</button>
          <button type="button" class="btn sm amber" data-action="intern-fix-late" data-id="${esc(f.id)}">${icon('clock', 'i16')} อนุมัติ · สาย</button>`)
          + `
          <button type="button" class="btn sm ghost" data-action="intern-fix-reject" data-id="${esc(f.id)}">${icon('x', 'i16')} ไม่อนุมัติ</button>`
        : self ? `<button type="button" class="btn sm ghost" data-action="intern-fix-cancel" data-id="${esc(f.id)}">${icon('undo-2', 'i16')} ยกเลิกคำขอ</button>` : '')
      // a cancelled request can be deleted with the password (user, 20 Dec 2026); the database checks who (student teacher, mentor, intern job); executives cannot write
      : f.status === 'cancelled' && !(Store.profile && Store.profile.role === 'executive') ? `<button type="button" class="btn sm ghost" data-action="intern-fix-delete" data-id="${esc(f.id)}">${icon('trash-2', 'i16')} ลบ</button>` : '';
      return `<div class="list-row ic-leave"><div class="grow">${who}<div class="ic-lhead"><b class="nowrap">${esc(dateTh(f.day))}</b> <span>${esc(FIX_KIND[f.kind] || f.kind)}</span> <span class="nowrap">${esc(fixTimes(f))}</span> <span class="badge ${st[0]}">${esc(st[1] + dec)}</span></div>
          <p class="ic-lreason">${esc(f.reason || '')}</p>${leaveFilesHtml(f)}
          ${f.decide_name ? `<div class="muted small">${esc(f.decide_name)}${f.decide_at ? ' · ' + esc(fmtDate(f.decide_at, true)) : ''}${f.decide_note ? ' · ' + esc(f.decide_note) : ''}</div>` : ''}</div>
        ${act ? `<div class="ic-lact">${act}</div>` : ''}</div>`;
  }
  function fixSection(x, self) {
    const can = canDecideLeave(x);  // the same people decide leaves and back-dated check-ins (mentor, intern job)
    const rows = fixesOf(x.id).map((f) => fixRow(f, can, self)).join('');
    return `<div class="card" id="in-fix"><div class="card-head"><h3>${icon('history', 'i16')} ขอลงเวลาย้อนหลัง</h3></div>
      ${rows || UI.empty(self ? 'ลืมสแกนหรือมาสาย กดปุ่ม "ลืมสแกน / มาสาย · ขอลงเวลาย้อนหลัง" ด้านบน แล้วแนบรูปหลักฐาน' : 'ยังไม่มีคำขอลงเวลาย้อนหลัง', 'history')}</div>`;
  }
  function pendingReqs(all) {
    const out = [];
    for (const x of all) {
      if (!canDecideLeave(x)) continue;
      leavesOf(x.id).filter((l) => l.status === 'pending').forEach((l) => out.push({ x, k: 'leave', r: l, at: l.start_date || '' }));
      fixesOf(x.id).filter((f) => f.status === 'pending').forEach((f) => out.push({ x, k: 'fix', r: f, at: f.day || '' }));
    }
    return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }
  function reqTab(all) {
    const list = pendingReqs(all);
    const who = (x, k) => `<div class="ic-reqwho">${avatar(x, 'sm')}<a href="#/intern?id=${esc(x.id)}&go=${k === 'leave' ? 'in-leave' : 'in-fix'}"><b>${esc(fullName(x))}</b></a><span class="badge ${k === 'leave' ? 'b-info' : 'b-warning'}">${k === 'leave' ? 'ขอลา' : 'ขอลงเวลาย้อนหลัง'}</span></div>`;
    return `<div class="card" id="in-req"><div class="card-head"><h3>${icon('calendar-x', 'i16')} คำขอรออนุมัติ (${list.length})</h3></div>
      <p class="muted small hr-pad">ขอลา และขอลงเวลาย้อนหลัง (มา / กลับ แยกคำขอ) ของนักศึกษาที่คุณดูแล · กดอนุมัติ หรือไม่อนุมัติ (ใส่เหตุผล) ได้ที่นี่</p>
      ${list.length ? list.map((q) => (q.k === 'leave' ? leaveRow(q.r, true, false, who(q.x, 'leave')) : fixRow(q.r, true, false, who(q.x, 'fix')))).join('') : UI.empty('ไม่มีคำขอที่รออนุมัติ', 'circle-check')}</div>`;
  }
  // the form: day, what (arrival / departure / both), the real time(s), reason, 1–3 pictures from the camera or the gallery
  function fixDialog() {
    const x = Store.intern; if (!x) return;
    const b = fixBounds(x);
    if (b.min > b.max) { toast('ไม่มีวันที่ขอย้อนหลังได้ (อยู่นอกช่วงฝึก)'); return; }
    const dayOf = (k) => days(x.id).find((d) => d.day === k) || null;
    const hmOf = (t) => (t ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)) : '');
    const pendOf = (k, kind) => fixesOf(x.id).find((f) => f.day === k && f.status === 'pending' && (f.kind === kind || f.kind === 'both')) || null;
    // the arrival / departure time a new request must fit: scanned or approved time, else a waiting request of that day
    const fixRef = (k) => { const d = dayOf(k), pi = pendOf(k, 'in'), po = pendOf(k, 'out');
      return { in: (d && d.in_at ? hmOf(d.in_at) : '') || (pi && pi.in_time ? String(pi.in_time).slice(0, 5) : ''), out: (d && d.out_at ? hmOf(d.out_at) : '') || (po && po.out_time ? String(po.out_time).slice(0, 5) : '') }; };
    const dlg = UI.dialog({
      title: 'ขอลงเวลาย้อนหลัง', submitLabel: 'ส่งคำขอ', size: 'lg',
      body: `<div class="notice">${icon('info', 'i16')}<span>ลืมสแกนหรือมาสาย ขอได้ย้อนหลังไม่เกิน 7 วัน · เลือกขอ <b>ลงเวลามา</b> หรือ <b>ลงเวลากลับ</b> ครั้งละอย่าง (ลืมทั้งสองอย่าง ส่งคำขอ 2 ครั้ง: มาก่อน แล้วกลับ) · แนบรูปหลักฐาน 1–3 รูป · ครูพี่เลี้ยงตัดสินว่า "มา" หรือ "สาย" แล้วระบบบันทึกเวลาให้</span></div>
        <div class="form-grid">
        <div class="field"><label for="fx-day">วันที่ <span class="req">*</span></label><input class="input" type="date" id="fx-day" name="day" required min="${esc(b.min)}" max="${esc(b.max)}" value="${esc(b.max)}"></div>
        <div class="field full"><label>ขอลงเวลา <span class="req">*</span></label><div class="ic-marks" role="radiogroup" aria-label="ขอลงเวลา">${FIX_NEW.map((k, i) => `<label class="ic-mark leave"><input type="radio" name="kind" value="${k}"${!i ? ' checked' : ''} required><span>${esc(FIX_KIND[k])}</span></label>`).join('')}</div>
          <p class="muted small" id="fx-hint" hidden></p></div>
        <div class="field" id="fx-inf"><label for="fx-in">เวลามาจริง <span class="req">*</span></label><input class="input" type="time" id="fx-in" name="in_time" min="05:00" max="21:00"></div>
        <div class="field" id="fx-outf"><label for="fx-out">เวลากลับจริง <span class="req">*</span></label><input class="input" type="time" id="fx-out" name="out_time" min="05:00" max="21:00"></div>
        <div class="field full"><label for="fx-reason">เหตุผล <span class="req">*</span></label><textarea class="textarea" id="fx-reason" name="reason" required maxlength="500" rows="3" placeholder="เช่น ลืมสแกนหน้า · มาสายเพราะรถติด"></textarea></div>
        <div class="field full"><label for="fx-files">รูปหลักฐาน 1–3 รูป <span class="req">*</span></label><input class="input lf-file" type="file" id="fx-files" name="files" accept="image/*" multiple required></div></div>`,
      onSubmit: async (v, form) => {
        const files = Array.from(form.querySelector('#fx-files').files || []);
        if (!files.length) throw new Error('แนบรูปหลักฐานอย่างน้อย 1 รูป');
        if (files.length > 3) throw new Error('แนบรูปได้ไม่เกิน 3 รูป');
        const kind = v.kind, p = { day: v.day, kind, reason: String(v.reason || '').trim() };
        if (!FIX_NEW.includes(kind)) throw new Error('เลือกว่าขอลงเวลามา หรือลงเวลากลับ');
        if (kind === 'in') { if (!v.in_time) throw new Error('ระบุเวลามา'); p.in_time = v.in_time; }
        if (kind === 'out') { if (!v.out_time) throw new Error('ระบุเวลากลับ'); p.out_time = v.out_time; }
        const ref = fixRef(v.day);
        if (kind === 'out' && ref.in && p.out_time <= ref.in) throw new Error('เวลากลับต้องหลังเวลามา (' + ref.in + ' น.)');
        if (kind === 'in' && ref.out && p.in_time >= ref.out) throw new Error('เวลามาต้องก่อนเวลากลับ (' + ref.out + ' น.)');
        await Store.internFixSave(p, files);
        toast('ส่งคำขอลงเวลาย้อนหลังแล้ว รอครูพี่เลี้ยงพิจารณา');
        App.render();
      },
    });
    const f = dlg.form, day = f.querySelector('#fx-day'), hint = f.querySelector('#fx-hint');
    const radios = Array.from(f.querySelectorAll('input[name="kind"]'));
    const sync = () => {
      const d = dayOf(day.value), hasIn = !!(d && d.in_at), hasOut = !!(d && d.out_at), pIn = pendOf(day.value, 'in'), pOut = pendOf(day.value, 'out');
      // what is scanned or already waiting cannot be asked again; a departure needs an arrival (scanned or a waiting request)
      radios.forEach((r) => { r.disabled = r.value === 'out' ? (hasOut || !!pOut || !(hasIn || pIn)) : (hasIn || !!pIn); });
      if (radios.find((r) => r.checked && r.disabled)) { const ok = radios.find((r) => !r.disabled); if (ok) ok.checked = true; }
      const all = radios.every((r) => r.disabled);
      const msg = all ? (hasIn && hasOut ? 'วันนี้ลงเวลามาและกลับครบแล้ว ไม่ต้องขอ' : 'วันนี้มีคำขอที่รออนุมัติครบแล้ว')
        : hasIn ? `วันนี้ลงเวลามาแล้ว (${timeTh(d.in_at)}) · ขอได้เฉพาะเวลากลับ`
        : pIn ? 'มีคำขอลงเวลามาของวันนี้รออนุมัติอยู่ · ส่งคำขอลงเวลากลับได้'
        : 'ลืมทั้งมาและกลับ: ส่งคำขอ "ลงเวลามา" ก่อน แล้วกดขออีกครั้งเพื่อส่ง "ลงเวลากลับ"';
      hint.hidden = false; hint.textContent = msg;
      const k = (radios.find((r) => r.checked) || {}).value;
      f.querySelector('#fx-inf').hidden = k !== 'in'; f.querySelector('#fx-in').required = k === 'in';
      f.querySelector('#fx-outf').hidden = k !== 'out'; f.querySelector('#fx-out').required = k === 'out';
    };
    day.addEventListener('change', sync); radios.forEach((r) => r.addEventListener('change', sync));
    sync();
  }
  async function fixAct(id, action) {
    const f = (Store.internFixes || []).find((y) => y.id === id); if (!f) return;
    const x = (Store.interns || []).find((y) => y.id === f.intern_id);
    const what = `${dateTh(f.day)} · ${FIX_KIND[f.kind] || ''} ${fixTimes(f)}`;
    if (action === 'reject') {
      UI.dialog({
        title: 'ไม่อนุมัติคำขอลงเวลาย้อนหลัง', submitLabel: 'ไม่อนุมัติ', submitClass: 'accent',
        body: `<p class="muted small">${esc(x ? fullName(x) : '')} · ${esc(what)}</p>
          <div class="field"><label for="fx-note">เหตุผลที่ไม่อนุมัติ <span class="req">*</span></label><textarea class="textarea" id="fx-note" name="note" required maxlength="300" rows="3"></textarea></div>`,
        onSubmit: async (v) => { await Store.internFixAct(id, 'reject', String(v.note || '').trim()); App.render(); },
      });
      return;
    }
    const cancel = action === 'cancel', late = action === 'late';
    const outOnly = f.kind === 'out';
    const ok = await UI.confirm(cancel ? 'ยกเลิกคำขอลงเวลาย้อนหลังนี้?' : outOnly ? `อนุมัติ ${what}? ระบบจะบันทึกเวลากลับลงในวันนั้น` : `อนุมัติ ${what} เป็น "${late ? 'สาย' : 'มา'}"? ระบบจะบันทึกเวลาลงในวันนั้น`,
      { title: cancel ? 'ยกเลิกคำขอ' : 'อนุมัติลงเวลาย้อนหลัง', ok: cancel ? 'ยกเลิกคำขอ' : outOnly ? 'อนุมัติ' : (late ? 'อนุมัติ · สาย' : 'อนุมัติ · มา'), cancel: cancel ? 'ไม่ยกเลิก' : 'ยกเลิก', tone: cancel ? 'warn' : 'info',
        run: async () => { try { await Store.internFixAct(id, action, ''); } catch (e) { toast('ไม่สำเร็จ: ' + errText(e)); return false; } } });
    if (ok) { toast(cancel ? 'ยกเลิกคำขอแล้ว' : 'อนุมัติแล้ว · บันทึกเวลาให้แล้ว'); App.render(); }
  }

  /* ---------------------------------------------------------------- deductions and evaluations (16 Dec 2026): the mentor / intern job records, the intern job cancels a deduction */
  const EVAL_ITEMS = [['trait', 'ด้านคุณลักษณะความเป็นครู'], ['know', 'ด้านความรู้และวิชาการ'], ['teach', 'ด้านการจัดการเรียนรู้'], ['assess', 'ด้านการวัดและประเมินผล'], ['manage', 'ด้านการบริหารจัดการชั้นเรียน']];
  const uid = () => (Store.profile && Store.profile.id) || null;
  const isMentor = (x) => !!(Store.me && x && x.mentor_id === Store.me.id);
  const canDeduct = (x) => !Store.isIntern() && !!(Store.job('intern') || isMentor(x)); // mentor of that intern or the intern job, any day
  const canCancelDed = () => !Store.isIntern() && !!Store.job('intern');                 // the database: the intern job only
  const canEditEval = (x, e) => !Store.isIntern() && !e.cancelled_at && !!(Store.job('intern') || (e.by_user && e.by_user === uid() && isMentor(x)));
  const canCancelEval = (e) => !Store.isIntern() && !e.cancelled_at && !!(Store.job('intern') || (e.by_user && e.by_user === uid()));
  const dedsOf = (id) => (Store.internDeds || []).filter((d) => d.intern_id === id);
  const evalsOf = (id) => (Store.internEvals || []).filter((e) => e.intern_id === id);
  const evalSum = (e) => EVAL_ITEMS.reduce((n, [k]) => n + (Number(e.scores && e.scores[k]) || 0), 0);
  const cancelNote = (r) => `<div class="muted small">ยกเลิกโดย ${esc(r.cancelled_name || '')}${r.cancelled_at ? ' · ' + esc(fmtDate(r.cancelled_at, true)) : ''}</div>`;
  function dedSection(x) {
    const list = dedsOf(x.id), can = canDeduct(x), cancel = canCancelDed();
    const total = list.filter((d) => !d.cancelled_at).reduce((n, d) => n + (Number(d.points) || 0), 0);
    const rows = list.map((d) => `<div class="list-row ic-ded${d.cancelled_at ? ' is-cancelled' : ''}"><div class="grow"><div class="ic-lhead"><b class="ic-minus">−${esc(d.points)}</b> <span class="nowrap">${esc(fmtDate(d.at, true))}</span></div>
        <p class="ic-lreason">${esc(d.reason || '')}</p><div class="muted small">โดย ${esc(d.by_name || '')}</div>${d.cancelled_at ? cancelNote(d) : ''}</div>
        ${cancel && !d.cancelled_at ? `<div class="ic-lact"><button type="button" class="btn sm ghost" data-action="intern-ded-cancel" data-id="${esc(d.id)}">${icon('undo-2', 'i16')} ยกเลิก</button></div>` : ''}</div>`).join('');
    return `<div class="card" id="in-ded"><div class="card-head"><h3>${icon('circle-minus', 'i16')} การหักคะแนน${total ? ` <span class="badge b-danger">−${esc(total)} / 20</span>` : ''}</h3>${can ? `<button type="button" class="btn sm accent" data-action="intern-ded-new" data-intern="${esc(x.id)}">${icon('plus', 'i16')} หักคะแนน</button>` : ''}</div>
      ${rows || UI.empty('ยังไม่มีการหักคะแนน', 'circle-check')}</div>`;
  }
  /* ---------------------------------------------------------------- เอกสารที่เกี่ยวข้อง (19 Dec 2026): เอกสารส่งตัว, แผน / ปฏิทินการฝึก …
     added by the intern job (also from the add / edit form), read by the student teacher (menu นิเทศ), the mentor and readers; files open by signed link */
  const DOC_KIND = { refer: 'เอกสารส่งตัว', plan: 'แผน / ปฏิทินการฝึก', eval: 'แบบประเมินของมหาวิทยาลัย', order: 'หนังสือ / คำสั่ง', other: 'อื่น ๆ' };
  const docsOf = (id) => (Store.internDocs || []).filter((d) => d.intern_id === id)
    .concat(sharedFor((Store.interns || []).find((x) => x.id === id) || (Store.intern && Store.intern.id === id ? Store.intern : null)))
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const canDocs = () => !Store.isIntern() && Store.job('intern');
  const docTitle = (f, kind) => (String((f && f.name) || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 120) || DOC_KIND[kind] || 'เอกสาร');
  const docRow = (d, edit) => `<div class="list-row in-doc"><span class="in-docic">${isPdf(d.file) ? icon('file-text', 'i20')
      : `<button type="button" class="hr-thumb" data-action="intern-leave-file" data-path="${esc(d.file)}" aria-label="เปิดรูป ${esc(d.title)}">${UI.picImg('hr-intern', d.file, 'alt="" loading="lazy"')}</button>`}</span>
      <div class="grow"><b>${esc(d.title)}</b> <span class="badge b-info">${esc(DOC_KIND[d.kind] || d.kind)}</span>${d.shared ? ' <span class="badge b-neutral">เอกสารรวม</span>' : ''}
        <div class="muted small">${esc(fmtDate(d.at, true))}${d.by_name ? ' · ' + esc(d.by_name) : ''}</div></div>
      <div class="in-docact"><button type="button" class="btn sm ghost" data-action="intern-leave-file" data-path="${esc(d.file)}">${icon('external-link', 'i16')} เปิด</button>
      ${edit && !d.shared ? `<button type="button" class="btn sm ghost" data-action="intern-doc-del" data-id="${esc(d.id)}" aria-label="ลบเอกสาร ${esc(d.title)}">${icon('trash-2', 'i16')}</button>` : ''}</div></div>`;
  /* "ดูเพิ่มเติม" (19 Dec 2026, like the history lists): the newest 10, then 10 more per tap; at the end of what is loaded and
     with more shared documents in the database, the same button fetches the next page (Store.internSharedMore) */
  const DOC_STEP = 10;
  const docShown = {};
  const sharedCount = () => (Store.internShared || []).length + (Store.internSharedAll === false ? '+' : '');
  function moreList(list, key, row) {
    const n = docShown[key] || DOC_STEP, left = list.length - n, older = left <= 0 && Store.internSharedAll === false;
    const rows = list.slice(0, n).map(row).join('');
    if (left <= 0 && !older) return rows;
    return rows + `<div class="in-more"><button type="button" class="btn sm ghost" data-action="intern-docs-more" data-k="${esc(key)}" data-older="${older ? 1 : 0}">${icon('chevrons-down', 'i16')} ${left > 0 ? `ดูเพิ่มเติม (อีก ${esc(left)} รายการ)` : 'ดูเอกสารเก่ากว่า'}</button></div>`;
  }
  async function docsMore(b) {
    const k = b.dataset.k, canScroll = typeof window !== 'undefined' && typeof window.scrollTo === 'function', y = canScroll ? window.scrollY : 0;
    b.disabled = true;
    if (b.dataset.older === '1') { const n = await Store.internSharedMore(); if (!n) toast('ไม่มีเอกสารเก่ากว่านี้แล้ว'); }
    docShown[k] = (docShown[k] || DOC_STEP) + DOC_STEP;
    await App.render();
    if (canScroll) window.scrollTo(0, y);   // render() scrolls to the top; stay where the button was
  }
  function docSection(x) {
    const list = docsOf(x.id), edit = canDocs();
    if (!list.length && !edit) return `<div class="card" id="in-docs"><div class="card-head"><h3>${icon('folder-open', 'i16')} เอกสารที่เกี่ยวข้อง</h3></div>
      <p class="muted small iw-pad">ยังไม่มีเอกสาร · งานฝึกประสบการณ์วิชาชีพจะแนบเอกสารส่งตัวและเอกสารอื่น ๆ ไว้ที่นี่</p></div>`;
    return `<div class="card" id="in-docs"><div class="card-head"><h3>${icon('folder-open', 'i16')} เอกสารที่เกี่ยวข้อง (${list.length})</h3>
        ${edit ? `<button type="button" class="btn sm primary" data-action="intern-doc-add" data-intern="${esc(x.id)}">${icon('file-plus', 'i16')} เพิ่มเอกสาร</button>` : ''}</div>
      ${moreList(list, 'x:' + x.id, (d) => docRow(d, edit)) || '<p class="muted small iw-pad">ยังไม่มีเอกสาร · กด "เพิ่มเอกสาร" แนบเอกสารส่งตัว แผนการฝึก ฯลฯ (PDF หรือรูป) นักศึกษาและครูพี่เลี้ยงเปิดดูได้</p>'}</div>`;
  }
  const docFields = (kind) => `<div class="field"><label>ประเภทเอกสาร</label><select class="select" id="doc-kind">${opts(Object.entries(DOC_KIND), kind || 'refer')}</select></div>
      <div class="field"><label>ไฟล์ (PDF ≤ 5 MB หรือรูปภาพ · เลือกได้หลายไฟล์ ไม่เกิน 5)</label><input class="input lf-file" type="file" id="doc-files" accept="application/pdf,image/*" multiple></div>`;
  // upload the chosen files one by one (title = the file name); returns how many were saved
  async function docUpload(internId, kind, files, title) {
    const list = Array.from(files || []);
    if (list.length > 5) throw new Error('เลือกได้ครั้งละไม่เกิน 5 ไฟล์');
    for (let i = 0; i < list.length; i++) await Store.internDocAdd(internId, kind, list.length === 1 && title ? title : docTitle(list[i], kind), list[i], i);
    return list.length;
  }
  function docDialog(internId) {
    const x = (Store.interns || []).find((y) => y.id === internId); if (!x || !canDocs()) return;
    UI.dialog({
      title: 'เพิ่มเอกสารที่เกี่ยวข้อง', submitLabel: 'บันทึกเอกสาร',
      body: `<p class="muted small">${esc(fullName(x))} · นักศึกษาและครูพี่เลี้ยงเปิดดูได้ที่เมนู นิเทศ</p><div class="form-grid">${docFields('refer')}
        <div class="field full"><label>ชื่อเอกสาร (ถ้าเว้นว่าง ใช้ชื่อไฟล์)</label><input class="input" id="doc-title" maxlength="120" placeholder="เช่น หนังสือส่งตัวนักศึกษาฝึกประสบการณ์"></div></div>`,
      onSubmit: async (v, form) => {
        const files = form.querySelector('#doc-files').files;
        if (!files || !files.length) throw new Error('เลือกไฟล์ก่อน');
        const n = await docUpload(x.id, form.querySelector('#doc-kind').value, files, form.querySelector('#doc-title').value.trim());
        await Store.loadInterns(true); App.render(); toast(`เพิ่มเอกสารแล้ว ${n} ไฟล์`);
      },
    });
  }
  async function docDel(id) {
    const d = (Store.internDocs || []).find((y) => y.id === id); if (!d) return;
    if (!(await UI.confirm(`ลบเอกสาร "${d.title}"? นักศึกษาจะไม่เห็นเอกสารนี้อีก`, { title: 'ลบเอกสาร', ok: 'ลบเอกสาร', tone: 'danger' }))) return;
    await Store.internDocRemove(id); App.render(); toast('ลบเอกสารแล้ว');
  }
  /* ---------------------------------------------------------------- เอกสารรวม (19 Dec 2026): one file for many student teachers at once
     (hr_intern_shared_docs): who sees = everyone · universities · chosen people. Managed on the staff tab เอกสาร (intern job);
     each student teacher sees the ones that reach them together with their own documents (menu นิเทศ). */
  const AUD = { all: 'นักศึกษาทุกคน', uni: 'ตามมหาวิทยาลัย', pick: 'เลือกรายคน' };
  const uniOf = (x) => String((x && x.university) || '').trim();
  // student teachers only receive rows that reach them (RLS; the audience columns are not read in intern mode)
  const reaches = (d, x) => !!x && (Store.isIntern() || d.audience === 'all' || (d.audience === 'uni' && (d.unis || []).includes(uniOf(x))) || (d.audience === 'pick' && (d.ids || []).includes(x.id)));
  const sharedFor = (x) => (Store.internShared || []).filter((d) => reaches(d, x)).map((d) => ({ ...d, shared: true }));
  const reachList = (d) => (Store.interns || []).filter((x) => reaches(d, x));
  const audText = (d) => (d.audience === 'all' ? 'นักศึกษาทุกคน' : d.audience === 'uni' ? (d.unis || []).join(', ') : `เลือก ${(d.ids || []).length} คน`);
  function sharedRow(d, edit) {
    const n = reachList(d).length;
    return `<div class="list-row in-doc"><span class="in-docic">${isPdf(d.file) ? icon('file-text', 'i20')
        : `<button type="button" class="hr-thumb" data-action="intern-leave-file" data-path="${esc(d.file)}" aria-label="เปิดรูป ${esc(d.title)}">${UI.picImg('hr-intern', d.file, 'alt="" loading="lazy"')}</button>`}</span>
      <div class="grow"><b>${esc(d.title)}</b> <span class="badge b-info">${esc(DOC_KIND[d.kind] || d.kind)}</span>
        <div class="small in-aud">${icon(d.audience === 'all' ? 'users' : d.audience === 'uni' ? 'school' : 'user-check', 'i16')} ${esc(audText(d))} <span class="muted">· เห็น ${esc(n)} คน</span></div>
        <div class="muted small">${esc(fmtDate(d.at, true))}${d.by_name ? ' · ' + esc(d.by_name) : ''}</div></div>
      <div class="in-docact"><button type="button" class="btn sm ghost" data-action="intern-leave-file" data-path="${esc(d.file)}">${icon('external-link', 'i16')} เปิด</button>
      ${edit ? `<button type="button" class="btn sm blue" data-action="intern-shared-edit" data-id="${esc(d.id)}">${icon('users', 'i16')} ใครเห็น</button>
        <button type="button" class="btn sm ghost" data-action="intern-shared-del" data-id="${esc(d.id)}" aria-label="ลบเอกสาร ${esc(d.title)}">${icon('trash-2', 'i16')}</button>` : ''}</div></div>`;
  }
  function docsTab(q) {
    const edit = canDocs(), qq = String(q.dq || '').trim().toLowerCase();
    const list = (Store.internShared || []).filter((d) => !qq || (d.title + ' ' + audText(d)).toLowerCase().includes(qq));
    const own = (Store.internDocs || []).length;
    return `<div class="card" id="in-shared"><div class="card-head"><h3>${icon('folder-open', 'i16')} เอกสารรวม (${esc(sharedCount())})</h3>
        ${edit ? `<button type="button" class="btn sm primary" data-action="intern-shared-new">${icon('file-plus', 'i16')} เพิ่มเอกสาร</button>` : ''}</div>
      <p class="muted small iw-pad">${edit ? 'แนบครั้งเดียว แล้วเลือกว่าใครเห็น: นักศึกษาทุกคน (รวมคนที่ลงทะเบียนภายหลัง) · ตามมหาวิทยาลัย · เลือกรายคน นักศึกษาเปิดดูได้ที่เมนู นิเทศ ครูพี่เลี้ยงเห็นเอกสารที่ส่งถึงนักศึกษาในความดูแล'
        : 'เอกสารที่งานฝึกประสบการณ์วิชาชีพส่งถึงนักศึกษาในความดูแลของคุณ'}${own ? ` · เอกสารรายบุคคล (เช่น เอกสารส่งตัว) อยู่ในหน้าของนักศึกษาแต่ละคน ${esc(own)} ไฟล์` : ''}</p>
      ${(Store.internShared || []).length > 5 ? `<form class="toolbar" data-filter><input type="hidden" name="tab" value="docs"><input class="input" type="search" name="dq" value="${esc(q.dq || '')}" placeholder="ค้นหาชื่อเอกสาร / มหาวิทยาลัย" aria-label="ค้นหาเอกสาร"></form>` : ''}
      ${qq && Store.internSharedAll === false ? `<p class="muted small iw-pad">ค้นหาจาก ${esc((Store.internShared || []).length)} รายการล่าสุด · กด "ดูเอกสารเก่ากว่า" ท้ายรายการเพื่อค้นต่อ</p>` : ''}
      ${moreList(list, 'tab:' + qq, (d) => sharedRow(d, edit)) || UI.empty(edit ? 'ยังไม่มีเอกสารรวม · กด "เพิ่มเอกสาร"' : 'ยังไม่มีเอกสาร', 'folder-open')}</div>`;
  }
  // who sees: radios + university ticks + a searchable people list (tick all shown / clear), live count
  function audHtml(d) {
    const all = (Store.interns || []).slice().sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || fullName(a).localeCompare(fullName(b), 'th'));
    const unis = [...new Set(all.map(uniOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const aud = (d && d.audience) || 'all', selU = new Set((d && d.unis) || []), selI = new Set((d && d.ids) || []);
    return `<fieldset class="field full in-audf"><legend>ใครเห็นเอกสารนี้ <span class="req">*</span></legend>
        <div class="in-audr">${Object.entries(AUD).map(([k, t]) => `<label class="ic-chip"><input type="radio" name="aud" value="${k}"${aud === k ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>
        <div class="in-audp" data-p="uni"${aud === 'uni' ? '' : ' hidden'}>${unis.length ? unis.map((u) => `<label class="in-audi"><input type="checkbox" name="uni" value="${esc(u)}"${selU.has(u) ? ' checked' : ''}><span>${esc(u)} <span class="muted small">(${all.filter((x) => uniOf(x) === u).length} คน)</span></span></label>`).join('')
          : '<p class="muted small">ยังไม่มีนักศึกษาที่กรอกมหาวิทยาลัย</p>'}</div>
        <div class="in-audp" data-p="pick"${aud === 'pick' ? '' : ' hidden'}>
          <div class="in-audtool"><input class="input" type="search" id="aud-q" placeholder="พิมพ์ชื่อ / ชื่อเล่น / มหาวิทยาลัย" aria-label="ค้นหานักศึกษา">
            <select class="select" id="aud-u" aria-label="กรองมหาวิทยาลัย">${opts(unis.map((u) => [u, u]), '', 'ทุกมหาวิทยาลัย')}</select>
            <label class="in-audi"><input type="checkbox" id="aud-act" checked><span>เฉพาะที่กำลังฝึก</span></label></div>
          <div class="in-audbtn"><button type="button" class="btn sm blue" id="aud-all">${icon('check-check', 'i16')} เลือกทั้งหมดที่แสดง</button><button type="button" class="btn sm ghost" id="aud-none">${icon('x', 'i16')} ล้างที่เลือก</button></div>
          <div class="in-audlist">${all.map((x) => `<label class="in-audi" data-name="${esc((fullName(x) + ' ' + (x.nick || '') + ' ' + uniOf(x)).toLowerCase())}" data-uni="${esc(uniOf(x))}" data-act="${x.active ? 1 : 0}"><input type="checkbox" name="pick" value="${esc(x.id)}"${selI.has(x.id) ? ' checked' : ''}><span>${esc(fullName(x))}${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''} <span class="muted small">· ${esc(uniOf(x) || 'ไม่ระบุมหาวิทยาลัย')}${x.active ? '' : ' · จบการฝึกแล้ว'}</span></span></label>`).join('')}</div>
        </div>
        <p class="in-audn" id="aud-n" aria-live="polite"></p></fieldset>`;
  }
  function audValue(form) {
    const aud = (form.querySelector('input[name="aud"]:checked') || {}).value || 'all';
    return { audience: aud, unis: aud === 'uni' ? [...form.querySelectorAll('input[name="uni"]:checked')].map((i) => i.value) : [],
      ids: aud === 'pick' ? [...form.querySelectorAll('input[name="pick"]:checked')].map((i) => i.value) : [] };
  }
  function audBind(form) {
    const panes = form.querySelectorAll('.in-audp'), n = form.querySelector('#aud-n');
    const count = () => { const v = audValue(form); n.textContent = `นักศึกษาที่จะเห็นเอกสารนี้ ${reachList(v).length} คน${v.audience === 'all' ? ' (รวมคนที่ลงทะเบียนภายหลัง)' : ''}`; };
    const filter = () => {
      const q = (form.querySelector('#aud-q').value || '').trim().toLowerCase(), u = form.querySelector('#aud-u').value, act = form.querySelector('#aud-act').checked;
      form.querySelectorAll('.in-audlist .in-audi').forEach((l) => { l.hidden = !((!q || l.dataset.name.includes(q)) && (!u || l.dataset.uni === u) && (!act || l.dataset.act === '1')); });
    };
    form.addEventListener('change', (e) => {
      if (e.target.name === 'aud') panes.forEach((p) => { p.hidden = p.dataset.p !== e.target.value; });
      if (e.target.id === 'aud-u' || e.target.id === 'aud-act') filter();
      count();
    });
    form.querySelector('#aud-q').addEventListener('input', filter);
    const tick = (on) => { form.querySelectorAll('.in-audlist .in-audi').forEach((l) => { if (!l.hidden) l.querySelector('input').checked = on; }); count(); };
    form.querySelector('#aud-all').addEventListener('click', () => tick(true));
    form.querySelector('#aud-none').addEventListener('click', () => { form.querySelectorAll('input[name="pick"]').forEach((i) => { i.checked = false; }); count(); });
    filter(); count();
  }
  function audCheck(v) {
    if (v.audience === 'uni' && !v.unis.length) throw new Error('เลือกมหาวิทยาลัยอย่างน้อย 1 แห่ง');
    if (v.audience === 'pick' && !v.ids.length) throw new Error('เลือกนักศึกษาอย่างน้อย 1 คน');
  }
  function sharedDialog(id) {
    if (!canDocs()) return;
    const d = id ? (Store.internShared || []).find((y) => y.id === id) : null;
    if (id && !d) return;
    const dlg = UI.dialog({
      title: d ? 'แก้เอกสาร · ใครเห็น' : 'เพิ่มเอกสารรวม', submitLabel: d ? 'บันทึก' : 'บันทึกเอกสาร', size: 'lg',
      body: `<div class="form-grid">${d ? `<div class="field"><label>ประเภทเอกสาร</label><select class="select" id="doc-kind">${opts(Object.entries(DOC_KIND), d.kind)}</select></div>` : docFields('other')}
        <div class="field full"><label for="doc-title">ชื่อเอกสาร${d ? ' <span class="req">*</span>' : ' (ถ้าเว้นว่าง ใช้ชื่อไฟล์)'}</label><input class="input" id="doc-title" maxlength="120"${d ? ' required' : ''} value="${esc(d ? d.title : '')}" placeholder="เช่น คู่มือการฝึกประสบการณ์วิชาชีพ"></div>
        ${audHtml(d)}</div>`,
      onSubmit: async (v, form) => {
        const a = audValue(form); audCheck(a);
        const kind = form.querySelector('#doc-kind').value, title = form.querySelector('#doc-title').value.trim();
        if (d) {
          await Store.internSharedSave({ id: d.id, kind, title, ...a });
          await Store.loadInterns(true); App.render(); toast('บันทึกแล้ว'); return;
        }
        const files = Array.from(form.querySelector('#doc-files').files || []);
        if (!files.length) throw new Error('เลือกไฟล์ก่อน');
        if (files.length > 5) throw new Error('เลือกได้ครั้งละไม่เกิน 5 ไฟล์');
        for (let i = 0; i < files.length; i++) await Store.internSharedAdd(files[i], { kind, title: files.length === 1 && title ? title : docTitle(files[i], kind), ...a }, i);
        await Store.loadInterns(true); App.render(); toast(`เพิ่มเอกสารแล้ว ${files.length} ไฟล์ · นักศึกษาที่เห็น ${reachList(a).length} คน`);
      },
    });
    audBind(dlg.form);
  }
  async function sharedDel(id) {
    const d = (Store.internShared || []).find((y) => y.id === id); if (!d) return;
    if (!(await UI.confirm(`ลบเอกสาร "${d.title}"? นักศึกษาทุกคนที่เห็นอยู่จะไม่เห็นเอกสารนี้อีก`, { title: 'ลบเอกสารรวม', ok: 'ลบเอกสาร', tone: 'danger' }))) return;
    await Store.internSharedRemove(id); App.render(); toast('ลบเอกสารแล้ว');
  }
  // the timetable of one student teacher, all periods at once (intern job; one call ≤ 100 removals, a person has ≤ 80 cells)
  async function ttClear(internId) {
    const x = (Store.interns || []).find((y) => y.id === internId), tt = Store.internTts.get(internId);
    if (!x || !tt || !canTt()) return;
    const ids = (tt.slots || []).map((s) => s.id);
    if (!ids.length) return;
    const ok = await UI.confirm(`ล้างตารางสอนของ ${fullName(x)} ทั้งหมด ${ids.length} คาบ? (ภาคเรียนที่ ${tt.term}/${tt.year}) เพิ่มใหม่ได้จาก "เพิ่มคาบจากตารางครู"`, {
      title: 'ล้างตารางสอนทั้งหมด', ok: 'ล้างทั้งหมด', tone: 'danger',
      run: async () => { try { await Store.internSlotsSave(internId, [], ids); await Store.internTt(internId, true); } catch (er) { toast('ล้างไม่สำเร็จ: ' + errText(er)); return false; } } });
    if (ok) { toast(`ล้างตารางสอนแล้ว ${ids.length} คาบ`); App.render(); }
  }
  function evalSection(x) {
    const list = evalsOf(x.id), act = list.filter((e) => !e.cancelled_at).length, can = canDeduct(x), full = act >= 5;
    const rows = list.map((e) => `<div class="list-row ic-eval${e.cancelled_at ? ' is-cancelled' : ''}"><div class="grow"><div class="ic-lhead"><b>${esc(dateTh(e.eval_date))}</b> <span class="badge b-info">${esc(evalSum(e))} / 25</span></div>
        <div class="ic-evitems">${EVAL_ITEMS.map(([k, t]) => `<span>${esc(t)} <b>${esc((e.scores && e.scores[k]) ?? '—')}</b></span>`).join('')}</div>
        ${e.note ? `<p class="ic-lreason">${esc(e.note)}</p>` : ''}
        ${(e.photos || []).length ? `<div class="ic-lfiles">${e.photos.map((f, i) => `<button type="button" class="hr-thumb" data-action="intern-leave-file" data-path="${esc(f)}" aria-label="เปิดรูปแนบ ${i + 1}">${UI.picImg('hr-intern', f, 'alt="" loading="lazy"')}</button>`).join('')}</div>` : ''}
        <div class="muted small">โดย ${esc(e.by_name || '')}</div>${e.cancelled_at ? cancelNote(e) : ''}</div>
        ${canEditEval(x, e) || canCancelEval(e) ? `<div class="ic-lact">${canEditEval(x, e) ? `<button type="button" class="btn sm blue" data-action="intern-eval-edit" data-id="${esc(e.id)}">${icon('pencil', 'i16')} แก้ไข</button>` : ''}${canCancelEval(e) ? `<button type="button" class="btn sm ghost" data-action="intern-eval-cancel" data-id="${esc(e.id)}">${icon('undo-2', 'i16')} ยกเลิก</button>` : ''}</div>` : ''}</div>`).join('');
    return `<div class="card" id="in-eval"><div class="card-head"><h3>${icon('clipboard-check', 'i16')} การประเมิน / นิเทศ <span class="badge ${act < 2 ? 'b-warning' : 'b-success'}">${esc(act)} / 5</span></h3>${can && !full ? `<button type="button" class="btn sm blue" data-action="intern-eval-new" data-intern="${esc(x.id)}">${icon('plus', 'i16')} บันทึกการประเมิน</button>` : ''}</div>
      ${act < 2 ? `<div class="notice warn">${icon('triangle-alert', 'i16')}<span>ยังประเมินไม่ครบ 2 ครั้ง</span></div>` : ''}
      ${can && full ? `<p class="muted small ic-pad">ประเมินครบ 5 ครั้งแล้ว · ยกเลิกครั้งที่ไม่ใช้ก่อนจึงบันทึกเพิ่มได้</p>` : ''}
      ${rows || UI.empty('ยังไม่มีการประเมิน', 'clipboard-check')}</div>`;
  }
  const ptsField = () => `<div class="field full"><label>คะแนนที่หัก <span class="req">*</span></label><div class="ic-marks" role="radiogroup" aria-label="คะแนนที่หัก">${[1, 2, 3, 4, 5].map((n) => `<label class="ic-mark absent"><input type="radio" name="points" value="${n}" required><span>${n}</span></label>`).join('')}</div></div>`;
  function dedDialog(internId) {
    const x = (Store.interns || []).find((y) => y.id === internId); if (!x || !canDeduct(x)) return;
    UI.dialog({
      title: 'หักคะแนน', submitLabel: 'บันทึกการหักคะแนน', submitClass: 'accent',
      body: `<p class="muted small">${esc(fullName(x))} · หักได้ครั้งละ 1–5 คะแนน (คะแนนส่วนนี้เต็ม 20)</p><div class="form-grid">${ptsField()}
        <div class="field full"><label for="dd-reason">เหตุผล <span class="req">*</span></label><textarea class="textarea" id="dd-reason" name="reason" required maxlength="300" rows="3"></textarea></div></div>`,
      onSubmit: async (v) => {
        const pts = Number(v.points), reason = String(v.reason || '').trim();
        if (!(pts >= 1 && pts <= 5)) throw new Error('เลือกคะแนนที่หัก 1–5');
        if (!reason) throw new Error('ใส่เหตุผล');
        await Store.internDeduct(internId, pts, reason); App.render();
      },
    });
  }
  async function dedCancel(id) {
    const d = (Store.internDeds || []).find((y) => y.id === id); if (!d || !canCancelDed()) return;
    const ok = await UI.confirm(`ยกเลิกการหักคะแนน −${d.points} นี้? (รายการยังอยู่ในประวัติ ขีดฆ่าไว้)`, { title: 'ยกเลิกการหักคะแนน', ok: 'ยกเลิกการหัก', cancel: 'ไม่ยกเลิก', tone: 'warn',
      run: async () => { try { await Store.internDeductCancel(id); } catch (e) { toast('ไม่สำเร็จ: ' + errText(e)); return false; } } });
    if (ok) { toast('ยกเลิกการหักคะแนนแล้ว'); App.render(); }
  }
  function evalDialog(internId, editId) {
    const x = (Store.interns || []).find((y) => y.id === internId); if (!x) return;
    const e = editId ? (Store.internEvals || []).find((y) => y.id === editId) : null;
    if (editId ? !(e && canEditEval(x, e)) : !canDeduct(x)) return;
    const kept = e ? (e.photos || []).slice() : [];
    const today = bkk();
    const group = ([k, t]) => `<div class="field full"><label>${esc(t)} <span class="req">*</span></label><div class="ic-marks" role="radiogroup" aria-label="${esc(t)}">${[1, 2, 3, 4, 5].map((n) => `<label class="ic-mark ok"><input type="radio" name="s_${k}" value="${n}" required${e && Number(e.scores && e.scores[k]) === n ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div></div>`;
    const dlg = UI.dialog({
      title: e ? 'แก้ไขการประเมิน' : 'บันทึกการประเมิน', submitLabel: e ? 'บันทึกการแก้ไข' : 'บันทึกการประเมิน', size: 'lg',
      body: `<p class="muted small">${esc(fullName(x))} · ให้คะแนนแต่ละด้าน 1–5 (5 = ดีมาก)</p><div class="form-grid">
        <div class="field"><label for="ev-date">วันที่ประเมิน <span class="req">*</span></label><input class="input" type="date" id="ev-date" name="eval_date" required${x.start_date ? ` min="${esc(x.start_date)}"` : ''} max="${esc(today)}" value="${esc(e ? e.eval_date : today)}"></div>
        ${EVAL_ITEMS.map(group).join('')}
        <div class="field full"><label for="ev-note">ข้อเสนอแนะ</label><textarea class="textarea" id="ev-note" name="note" maxlength="1000" rows="3">${esc(e ? e.note || '' : '')}</textarea></div>
        <div class="field full"><label for="ev-files">รูปแนบ (ไม่เกิน 3 รูป)</label><div id="ev-kept" class="ic-lfiles"></div><input class="input lf-file" type="file" id="ev-files" name="files" accept="image/*" multiple></div></div>`,
      onSubmit: async (v, form) => {
        const files = Array.from(form.querySelector('#ev-files').files || []);
        if (kept.length + files.length > 3) throw new Error('แนบรูปได้ไม่เกิน 3 รูป');
        const scores = {};
        for (const [k] of EVAL_ITEMS) { const n = Number(v['s_' + k]); if (!(n >= 1 && n <= 5)) throw new Error('ให้คะแนนให้ครบ 5 ด้าน'); scores[k] = n; }
        if (!v.eval_date || v.eval_date > today || (x.start_date && v.eval_date < x.start_date)) throw new Error('วันที่ประเมินต้องอยู่ระหว่างวันเริ่มฝึกถึงวันนี้');
        const p = { intern_id: internId, eval_date: v.eval_date, scores, note: String(v.note || '').trim(), photos: kept.slice() }; // the FULL list of photos to keep (edit)
        if (e) p.id = e.id;
        await Store.internEvalSave(p, files); App.render();
      },
    });
    const box = dlg.form.querySelector('#ev-kept');
    const draw = () => {
      box.innerHTML = kept.map((f, i) => `<span class="ic-kept"><span class="hr-thumb" role="img" aria-label="รูปแนบ ${i + 1}">${UI.picImg('hr-intern', f, 'alt="" loading="lazy"')}</span><button type="button" class="ic-rm" data-rm="${i}" aria-label="เอารูปที่ ${i + 1} ออก">✕</button></span>`).join('');
      UI.refreshIcons(); UI.hydratePhotos(box);
    };
    box.addEventListener('click', (ev) => { const b = ev.target.closest && ev.target.closest('[data-rm]'); if (b) { kept.splice(Number(b.dataset.rm), 1); draw(); } });
    draw();
  }
  async function evalCancel(id) {
    const e = (Store.internEvals || []).find((y) => y.id === id); if (!e || !canCancelEval(e)) return;
    const ok = await UI.confirm('ยกเลิกการประเมินครั้งนี้? (รายการยังอยู่ในประวัติ ขีดฆ่าไว้ และไม่นับในคะแนน)', { title: 'ยกเลิกการประเมิน', ok: 'ยกเลิกการประเมิน', cancel: 'ไม่ยกเลิก', tone: 'warn',
      run: async () => { try { await Store.internEvalCancel(id); } catch (er) { toast('ไม่สำเร็จ: ' + errText(er)); return false; } } });
    if (ok) { toast('ยกเลิกการประเมินแล้ว'); App.render(); }
  }

  /* ---------------------------------------------------------------- one student teacher, staff view (officer / mentor / reader) */
  const kvGrid = (x) => `<div class="kv-grid">
        <div class="kv"><span class="muted">ภาคเรียน</span><b>${esc(termText(x) || '—')}</b></div>
        <div class="kv"><span class="muted">ช่วงฝึก</span><b>${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))}</b></div>
        <div class="kv"><span class="muted">ครูพี่เลี้ยง</span><b>${esc(mentorName(x) || '—')}</b></div>
        <div class="kv"><span class="muted">อาจารย์นิเทศ</span><b>${esc(x.supervisor || '—')}</b></div>
        <div class="kv"><span class="muted">วิชา / ห้องที่สอน</span><b>${esc(x.subjects || '—')}</b></div>
        <div class="kv"><span class="muted">ติดต่อ</span><b>${esc([phoneFmt(x.phone), x.email].filter(Boolean).join(' · ') || '—')}</b></div>
      </div>`;
  // วันที่มาฝึก card: the same numbers on the staff detail page and the student's ปฏิทิน view
  const daysStat = (x, href) => {
    const ds = days(x.id), came = ds.filter((d) => d.in_at).length, ok = ds.filter((d) => d.status).length, cnt = (k) => ds.filter((d) => d.status === k).length;
    return stat('calendar-check', 'วันที่มาฝึก', came, 'วัน', 'green', ok ? `สาย ${cnt('late')} · ขาด ${cnt('absent')} · ลา ${cnt('leave')}` : 'รอครูพี่เลี้ยงเช็ค', href);
  };
  function detailHtml(x, q = {}) {
    const ds = days(x.id);
    const head = joinNotice(x, Store.isIntern()) + `<div class="card"><div class="list-row hr-intern-head">${avatar(x, 'lg')}<div class="grow">
        <b class="hr-name">${esc(fullName(x))}${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''}</b>
        <div class="muted small">${esc([x.university, x.major].filter(Boolean).join(' · ') || 'ยังไม่ระบุมหาวิทยาลัย / สาขา')}</div></div>
        ${!x.active ? '<span class="badge b-neutral">สิ้นสุดการฝึกแล้ว</span>' : ''}</div>
      ${kvGrid(x)}</div>`;
    const base = '#/intern?id=' + x.id + '&';
    const canRev = canReview(x);
    const dayRows = ds.length ? ds.map((d) => `<tr><td class="nowrap">${esc(dateTh(d.day))}</td><td>${dayCell(d, 'in')}</td><td>${dayCell(d, 'out')}</td>
        <td>${stBadge(d)}${d.status ? ` <span class="muted small">${esc(d.ok_name || '')}</span>` : ''}${d.note ? `<div class="muted small hr-cellw">${esc(d.note)}</div>` : ''}</td>
        ${canRev ? `<td>${d.in_at || d.out_at ? `<button class="btn sm ${d.status ? 'ghost' : 'green'}" data-action="intern-day-view" data-id="${esc(d.id)}">${d.status || !canDecide(x, d.day) ? 'ดูรูป / ตำแหน่ง' : 'ตรวจ / เช็ค'}</button>`
          : canDecide(x, d.day) ? `<button class="btn sm ghost" data-action="intern-mark" data-intern="${esc(x.id)}" data-day="${esc(d.day)}">แก้ผลการเช็ค</button>` : ''}</td>` : ''}</tr>`).join('')
      : `<tr><td colspan="${canRev ? 5 : 4}">${UI.empty('ยังไม่มีการลงเวลา', 'clock')}</td></tr>`;
    return `${head}${scoreOf(x)}${ownCal(x, monthOf(q), base, canRev)}<div class="grid g4 ih-stats">${daysStat(x, base + 'go=in-days')}</div>
      ${winCard(x)}
      ${ttCard(x, Store.internTts.get(x.id), canTt())}
      ${docSection(x)}
      ${leaveSection(x, false)}
      ${fixSection(x, false)}
      ${dedSection(x)}
      ${evalSection(x)}
      ${IW().staffWork(x)}
      <div class="card" id="in-days"><div class="card-head"><h3>${icon('calendar-check', 'i16')} การลงเวลา</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>มา</th><th>กลับ</th><th>ผลการเช็ค</th>${canRev ? '<th><span class="sr-only">เช็ค</span></th>' : ''}</tr></thead><tbody>${dayRows}</tbody></table></div></div>`;
  }

  /* ---------------------------------------------------------------- ตารางสอน (17 Dec 2026): one timetable per student teacher, TK-Academic's look
     (rows = Mon–Fri, columns = periods with times). The intern, the mentor and readers see it; only the intern job adds / removes (hr_intern_slots_save). */
  const TT_DAYS = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'];
  const hm = (t) => String(t || '').slice(0, 5);
  const ttCls = (s) => (s && s.grade && s.room ? `ม.${s.grade}/${s.room}` : '');
  // periods 0–9 always (the printed school day), later periods only when this grid uses them
  const ttUsed = (periods, slots) => (periods || []).filter((p) => p.period <= 9 || (slots || []).some((s) => s.period === p.period));
  // subject (2 lines at most, full text on hover) + one line of class · place
  const ttInner = (s) => { const sub = [ttCls(s), s.place || ''].filter(Boolean).join(' · ');
    return `<b class="itt-sub" title="${esc(s.subject || '')}">${esc(s.subject || '')}</b>${sub ? `<div class="muted small itt-where">${esc(sub)}</div>` : ''}`; };
  function ttTable(periods, slots, cell) {
    const used = ttUsed(periods, slots);
    return `<div class="tbl-wrap"><table class="tbl itt-grid" data-no-page><thead><tr><th>วัน</th>${used.map((p) => `<th>${esc(p.period)}<div class="muted small">${esc(hm(p.starts))}–${esc(hm(p.ends))}</div></th>`).join('')}</tr></thead>
      <tbody>${[1, 2, 3, 4, 5].map((d) => `<tr><th>${TT_DAYS[d]}</th>${used.map((p) => cell(d, p.period)).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  // the intern's grid; edit = the intern job: "+" in empty cells, a filled cell opens edit / delete
  function ttHtml(tt, internId, edit) {
    const slots = (tt && tt.slots) || [], at = new Map(slots.map((s) => [s.day + ':' + s.period, s]));
    return ttTable(tt && tt.periods, slots, (d, p) => {
      const s = at.get(d + ':' + p), where = `${TT_DAYS[d]} คาบ ${p}`;
      // buttons sit in a div: a last column of bare buttons would be pinned right like a จัดการ column (ui.js pinActions)
      if (!s) return edit ? `<td class="itt-empty"><div class="itt-c"><button type="button" class="itt-add" data-action="intern-tt-cell" data-intern="${esc(internId)}" data-day="${d}" data-period="${esc(p)}" aria-label="เพิ่มคาบ ${esc(where)}">${icon('plus', 'i16')}</button></div></td>` : '<td></td>';
      return edit ? `<td class="itt-has"><div class="itt-c"><button type="button" class="itt-cellbtn" data-action="intern-tt-cell" data-intern="${esc(internId)}" data-day="${d}" data-period="${esc(p)}" aria-label="แก้ไข ${esc(where)}">${ttInner(s)}</button></div></td>`
        : `<td class="itt-has">${ttInner(s)}</td>`;
    });
  }
  function ttCard(x, tt, edit) {
    const term = tt && tt.year ? ` <span class="muted small">ภาคเรียนที่ ${esc(tt.term)}/${esc(tt.year)}</span>` : '';
    const btn = edit && tt ? `<div class="in-ttbtns">${(tt.slots || []).length ? `<button type="button" class="btn sm ghost" data-action="intern-tt-clear" data-intern="${esc(x.id)}">${icon('eraser', 'i16')} ล้างตารางทั้งหมด</button>` : ''}<button type="button" class="btn sm blue" data-action="intern-tt-pick" data-intern="${esc(x.id)}">${icon('copy-plus', 'i16')} เพิ่มคาบจากตารางครู</button></div>` : '';
    const head = `<div class="card" id="in-tt"><div class="card-head"><h3>${icon('calendar-days', 'i16')} ตารางสอน${term}</h3>${btn}</div>`;
    if (!tt) return head + `<p class="muted ic-pad">ยังเปิดตารางสอนไม่ได้ในตอนนี้ ลองโหลดหน้าใหม่อีกครั้ง</p></div>`;
    const n = (tt.slots || []).length;
    const note = n ? `สอน ${n} คาบต่อสัปดาห์${edit ? ' · แตะช่องว่างเพื่อเพิ่มคาบ แตะคาบเพื่อแก้ไขหรือลบ' : ''}`
      : edit ? 'ยังไม่มีคาบสอน · กด "เพิ่มคาบจากตารางครู" แล้วติ๊กคาบที่นักศึกษาสอน หรือแตะช่องว่างเพื่อเพิ่มเอง' : 'ยังไม่มีตารางสอน · งานฝึกประสบการณ์จะเพิ่มให้';
    return head + ttHtml(tt, x.id, edit) + `<p class="muted small ic-pad">${esc(note)}</p></div>`;
  }
  // a teacher's slot → a row the database accepts (class needs both grade and room; lengths capped like the table)
  const ttRow = (day, period, s, src) => { const c = s.grade && s.room; return { day, period, subject: String(s.subject || '').trim().slice(0, 120), grade: c ? Number(s.grade) : null, room: c ? Number(s.room) : null, place: String(s.place || '').trim().slice(0, 60), src: String(src || '').slice(0, 80) }; };
  const canTt = () => !Store.isIntern() && Store.job('intern');
  // one cell: add / edit / delete (intern job)
  function ttCellDialog(internId, day, period) {
    const x = (Store.interns || []).find((y) => y.id === internId), tt = Store.internTts.get(internId);
    if (!x || !tt || !canTt()) return;
    const s = (tt.slots || []).find((y) => y.day === day && y.period === period);
    const p = (tt.periods || []).find((y) => y.period === period);
    const d = UI.dialog({
      title: s ? 'แก้ไขคาบสอน' : 'เพิ่มคาบสอน', submitLabel: s ? 'บันทึกการแก้ไข' : 'เพิ่มคาบ',
      body: `<p class="muted small">${esc(fullName(x))} · วัน${esc(TT_DAYS[day])} คาบ ${esc(period)}${p ? ` (${esc(hm(p.starts))}–${esc(hm(p.ends))} น.)` : ''}</p><div class="form-grid">
        <div class="field full"><label for="tt-subj">วิชา <span class="req">*</span></label><input class="input" id="tt-subj" name="subject" required maxlength="120" value="${esc(s ? s.subject : '')}"></div>
        <div class="field"><label for="tt-grade">ชั้น</label><select class="select" id="tt-grade" name="grade">${opts([1, 2, 3, 4, 5, 6].map((g) => [g, 'ม.' + g]), s && s.grade, '— ไม่ระบุ —')}</select></div>
        <div class="field"><label for="tt-room">ห้อง</label><input class="input" type="number" id="tt-room" name="room" min="1" max="40" inputmode="numeric" value="${esc(s && s.room ? s.room : '')}"></div>
        <div class="field full"><label for="tt-place">ห้องเรียน / สถานที่</label><input class="input" id="tt-place" name="place" maxlength="60" value="${esc(s && s.place ? s.place : '')}" placeholder="เช่น 321, ห้องคอมพิวเตอร์ 2"></div>
        ${s ? `<div class="field full"><button type="button" class="btn danger" id="tt-del">${icon('trash-2', 'i16')} ลบคาบนี้</button></div>` : ''}</div>`,
      onSubmit: async (v) => {
        const grade = v.grade ? Number(v.grade) : null, room = v.room ? Number(v.room) : null;
        if ((grade == null) !== (room == null)) throw new Error('ใส่ทั้งชั้นและห้อง หรือเว้นว่างทั้งคู่');
        await Store.internSlotsSave(internId, [{ day, period, subject: String(v.subject || '').trim(), grade, room, place: String(v.place || '').trim(), src: s ? s.src || '' : '' }], []);
        await Store.internTt(internId, true); App.render();
      },
    });
    const del = d.form.querySelector('#tt-del');
    if (del) del.addEventListener('click', async () => {
      const ok = await UI.confirm(`ลบคาบ "${s.subject}" วัน${TT_DAYS[day]} คาบ ${period} ออกจากตารางสอน?`, { title: 'ลบคาบสอน', ok: 'ลบคาบ', tone: 'danger',
        run: async () => { try { await Store.internSlotsSave(internId, [], [s.id]); await Store.internTt(internId, true); } catch (er) { toast('ลบไม่สำเร็จ: ' + errText(er)); return false; } } });
      if (ok) { d.close(); toast('ลบคาบแล้ว'); App.render(); }
    });
  }
  // copy ticked class periods of a teacher's TK-Academic timetable (the mentor first; any teacher may be chosen)
  async function ttPickDialog(internId) {
    const x = (Store.interns || []).find((y) => y.id === internId), tt = Store.internTts.get(internId);
    if (!x || !tt || !canTt()) return;
    let names = [];
    try { names = await Store.ttTeachers(tt.year, tt.term); } catch (er) { toast('โหลดรายชื่อครูไม่สำเร็จ: ' + errText(er)); return; }
    const mentor = (Store.people || []).find((p) => p.id === x.mentor_id);
    const mine = mentor && mentor.user_id ? names.find((n) => n.confirmed && n.user_id === mentor.user_id) : null;
    const uniq = [...new Set(names.map((n) => n.name))];
    const have = new Set((tt.slots || []).map((s) => s.day + ':' + s.period));
    const d = UI.dialog({
      title: 'เพิ่มคาบจากตารางครู', size: 'lg', submitLabel: 'เพิ่มคาบที่เลือก',
      body: `<p class="muted small">${esc(fullName(x))} · เลือกครู แล้วติ๊กคาบที่นักศึกษาสอน (เลือกครูคนอื่นต่อได้) · คาบที่ช่องนั้นมีอยู่แล้วจะถูกแทนที่</p>
        <div class="field"><label for="tt-t">ครู (ชื่อตามตารางสอน TK-Academic)</label><input class="input" id="tt-t" list="tt-tl" autocomplete="off" value="${esc(mine ? mine.name : '')}" placeholder="พิมพ์ชื่อครู">
          <datalist id="tt-tl">${uniq.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>${mine ? '<p class="muted small">ขึ้นชื่อครูพี่เลี้ยงไว้ให้</p>' : ''}</div>
        <div id="tt-pk"></div><p class="muted small" id="tt-cnt"></p>`,
      onSubmit: async () => {
        const add = [...picked.values()];  // ticks of every teacher looked at, one per cell
        if (!add.length) throw new Error('ติ๊กคาบที่ต้องการก่อน');
        const r = await Store.internSlotsSave(internId, add, []);
        await Store.internTt(internId, true);
        d.close(); App.render();
        toast(`เพิ่ม ${r && r.added != null ? r.added : add.length} คาบแล้ว`);
        return false;
      },
    });
    const box = d.form.querySelector('#tt-pk'), inp = d.form.querySelector('#tt-t'), cnt = d.form.querySelector('#tt-cnt');
    const picked = new Map();  // "d:p" → row, kept across teachers
    const count = () => { cnt.textContent = picked.size ? `เลือกแล้ว ${picked.size} คาบ` : ''; };
    let seq = 0;
    const load = async () => {
      const name = inp.value.trim(), my = ++seq;
      if (!uniq.includes(name)) { box.innerHTML = name ? `<p class="muted small">ไม่พบชื่อนี้ในตารางสอน · เลือกจากรายการ</p>` : ''; return; }
      box.innerHTML = `<p class="muted small">กำลังโหลด…</p>`;
      let slots = [];
      try { slots = await Store.ttTeacherSlots(name, tt.year, tt.term); } catch (er) { if (my === seq) box.innerHTML = `<p class="muted small">โหลดไม่สำเร็จ: ${esc(errText(er))}</p>`; return; }
      if (my !== seq) return;
      if (!slots.length) { box.innerHTML = `<p class="muted small">ครูคนนี้ไม่มีคาบสอนในภาคเรียนนี้</p>`; return; }
      const at = new Map(slots.map((s) => [s.day + ':' + s.period, s]));
      box.innerHTML = ttTable(tt.periods, slots, (dd, p) => {
        const s = at.get(dd + ':' + p), k = dd + ':' + p;
        if (!s) return '<td></td>';
        const row = ttRow(dd, p, s, name);
        return `<td class="itt-has"><label class="itt-pick"><input type="checkbox" name="pk" value="${esc(JSON.stringify(row))}" data-k="${esc(k)}"${picked.has(k) && picked.get(k).src === name ? ' checked' : ''}>${ttInner(s)}${have.has(k) ? '<span class="badge b-warning">มีแล้ว · จะแทนที่</span>' : ''}</label></td>`;
      });
      UI.refreshIcons();
    };
    box.addEventListener('change', (e) => {
      const b = e.target.closest && e.target.closest('input[name=pk]'); if (!b) return;
      if (b.checked) picked.set(b.dataset.k, JSON.parse(b.value)); else picked.delete(b.dataset.k);
      count();
    });
    inp.addEventListener('change', load);
    inp.addEventListener('input', () => { if (uniq.includes(inp.value.trim())) load(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); load(); } });
    if (inp.value) load();
  }

  /* ---------------------------------------------------------------- the student teacher's own app (16 Dec 2026): one screen per bottom-bar view
     home = profile + score (deductions behind the ring) + help · checkin = today + history · cal = calendar + days + leave · eval = supervision */
  const VIEWS = ['checkin', 'cal', 'eval', 'work'];
  const viewOf = (q) => (VIEWS.includes(q && q.v) ? q.v : 'home');  // main.js drawNav uses the same rule
  const viewTitle = (v) => ({ checkin: 'ลงเวลา', cal: 'ปฏิทิน', eval: 'นิเทศ', work: 'ภาระงานเพิ่มเติม' }[v] || 'หน้าแรก');
  const chip = (ic, label, val, wide) => `<span class="ih-chip${wide ? ' wide' : ''}">${icon(ic, 'i16')}<span><small>${esc(label)}</small>${esc(val)}</span></span>`;
  // the ring + three parts inside the hero; tap = คะแนนของฉัน (parts + deduction list)
  function heroRing(s) {
    const r = 46, c = 2 * Math.PI * r, has = s && s.total != null, t = has ? Number(s.total) : 0, frac = Math.max(0, Math.min(1, t / 100));
    const max = 20 + (s && s.att && s.att.score != null ? 50 : 0) + (s && s.ev && s.ev.score != null ? 30 : 0), pct = has ? t / max : 0;
    const lv = !has ? 'watch' : pct >= 0.8 ? 'good' : pct >= 0.6 ? 'watch' : 'risk';
    const part = (label, p, mx) => `<span class="ih-part"><span>${esc(label)}</span><b>${p && p.score != null ? esc(num1(p.score)) + '<small>/' + mx + '</small>' : '—'}</b></span>`;
    return `<button type="button" class="ih-ring" data-action="intern-score" aria-label="${has ? 'คะแนน ' + esc(num1(t)) + ' จาก 100' : 'ยังไม่มีคะแนน'} · ดูคะแนนและรายการหักคะแนน">
        <svg class="pv-ring lv-${lv}" viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="${r}" class="track"/><circle cx="56" cy="56" r="${r}" class="fill" stroke-dasharray="${(c * frac).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 56 56)"/>
          <text x="56" y="58" class="num">${has ? esc(num1(t)) : '—'}</text><text x="56" y="78" class="of">จาก 100</text></svg>
        <span class="ih-parts"><b class="ih-ptitle">คะแนนการฝึก</b>${part('การมาปฏิบัติงาน', s && s.att, 50)}${part('คะแนนพฤติกรรม', s && s.ded, 20)}${part('การประเมิน / นิเทศ', s && s.ev, 30)}
          <span class="ih-more">ดูรายละเอียด ${icon('chevron-right', 'i16')}</span></span></button>`;
  }
  function heroHtml(x) {
    const sc = (Store.internScores && Store.internScores.get(x.id)) || null;
    const contact = [phoneFmt(x.phone), x.email].filter(Boolean).join(' · ');
    return `<section class="ih-hero" aria-label="ข้อมูลของฉัน">
      <div class="ih-who"><button type="button" class="ih-avbtn" data-action="intern-photo-view" aria-label="${x.photo ? 'ดูรูปโปรไฟล์ แก้ไข / ลบรูป' : 'เพิ่มรูปโปรไฟล์'}">${avatar(x, 'ih-av')}<span class="ih-avcam" aria-hidden="true">${icon(x.photo ? 'pencil' : 'camera', 'i12')}</span></button><div class="ih-name">
        <span class="ih-kicker">${icon('graduation-cap', 'i16')} นักศึกษาฝึกประสบการณ์วิชาชีพ</span>
        <h2>${esc(fullName(x))}</h2>
        ${x.nick ? `<span class="ih-nick">ชื่อเล่น ${esc(x.nick)}</span>` : ''}
        <span class="ih-uni">${esc([x.university, x.major].filter(Boolean).join(' · ') || 'ยังไม่ระบุมหาวิทยาลัย / สาขา')}</span>
        ${!x.active ? '<span class="badge b-neutral">สิ้นสุดการฝึกแล้ว</span>' : ''}</div></div>
      <div class="ih-chips">
        ${chip('calendar-range', 'ช่วงฝึก', `${dateTh(x.start_date)} – ${dateTh(x.end_date)}`)}
        ${chip('book-open', 'ภาคเรียน', termText(x) || '—')}
        ${chip('user-round-check', 'ครูพี่เลี้ยง', mentorName(x) || '—')}
        ${chip('school', 'อาจารย์นิเทศ', x.supervisor || '—')}
        ${chip('presentation', 'วิชา / ห้องที่สอน', x.subjects || '—')}
        ${chip('phone', 'ติดต่อ', contact || '—', true)}</div>
      ${heroRing(sc)}</section>`;
  }
  // today's arrival / departure (big buttons; the camera starts from them)
  function todayCard(x, now = hmNow()) {
    const today = bkk(), td = days(x.id).find((d) => d.day === today);
    const wIn = inWin('in', now, x), wOut = inWin('out', now, x);
    return `<div class="card hr-check"><div class="card-head"><h3>${icon('clock', 'i16')} ลงเวลาวันนี้ · ${esc(dateTh(today))}</h3></div>
        ${x.join_pending ? joinNotice(x, true) : inPeriod(x, today) && x.active !== false ? `<div class="hr-check-row">
          <button class="btn primary hr-big" data-action="intern-in"${(td && td.in_at) || !wIn ? ' disabled' : ''}>${icon('log-in', 'i20')}<span>ลงเวลามา<small>${td && td.in_at ? esc(timeTh(td.in_at)) : wIn ? 'ยังไม่ลงเวลา' : 'เปิด ' + winText('in', x)}</small></span></button>
          <button class="btn accent hr-big" data-action="intern-out"${!td || !td.in_at || td.out_at || !wOut ? ' disabled' : ''}>${icon('log-out', 'i20')}<span>ลงเวลากลับ<small>${td && td.out_at ? esc(timeTh(td.out_at)) : wOut ? 'ยังไม่ลงเวลา' : 'เปิด ' + winText('out', x)}</small></span></button></div>
          ${td && (td.in_photo || td.out_photo) ? `<div class="ic-today">${td.in_at ? `<div><span class="muted small">มา</span>${dayCell(td, 'in')}</div>` : ''}${td.out_at ? `<div><span class="muted small">กลับ</span>${dayCell(td, 'out')}</div>` : ''}</div>` : ''}
          <p class="muted small hr-pad">ลงเวลามาได้ ${esc(winText('in', x))} · ลงเวลากลับได้ ${esc(winText('out', x))} · ${onlineDay(today) ? '<b>วันนี้สอนออนไลน์</b> ลงเวลาได้จากที่ไหนก็ได้ ไม่ตรวจพื้นที่โรงเรียน แต่ยังต้องถ่ายรูปตัวเองจากกล้องสด' : 'กดแล้วถ่ายรูปตัวเองจากกล้องสด และเปิดตำแหน่ง (GPS) · ระบบตรวจว่าอยู่ในพื้นที่โรงเรียน'} · ลงได้วันละครั้ง</p>
          <div class="hr-pad ic-fixbtn"><button type="button" class="btn blue" data-action="intern-fix-new">${icon('history', 'i16')} ลืมสแกน / มาสาย · ขอลงเวลาย้อนหลัง</button></div>`
        : x.active === false ? `<div class="notice">${icon('info', 'i16')}<span>สิ้นสุดการฝึกแล้ว · ลงเวลาไม่ได้อีก</span></div>`
        : `<div class="notice">${icon('info', 'i16')}<span>วันนี้อยู่นอกช่วงฝึกประสบการณ์ (${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))})</span></div>`}</div>`;
  }
  // history filter from the address: from / to yyyy-mm-dd (default = this month up to today; bad dates ignored, reversed range swapped), k = in | out | ''
  const isoOk = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
  function histRange(q, today = bkk()) {
    let from = isoOk(q && q.from) ? q.from : today.slice(0, 7) + '-01', to = isoOk(q && q.to) ? q.to : today;
    if (from > to) [from, to] = [to, from];
    return { from, to, k: ['in', 'out'].includes(q && q.k) ? q.k : '' };
  }
  const KIND_TH = { in: 'มา', out: 'กลับ' };
  function checkinHistory(x, q = {}, today = bkk()) {
    const r = histRange(q, today);
    const rows = days(x.id).filter((d) => d.day >= r.from && d.day <= r.to)
      .flatMap((d) => ['in', 'out'].filter((k) => d[k + '_at'] && (!r.k || r.k === k)).map((k) => ({ d, k })))
      .sort((a, b) => String(b.d[b.k + '_at']).localeCompare(String(a.d[a.k + '_at'])));  // newest first
    const pic = (d, k) => `<div class="ic-cell">${d[k + '_photo'] ? `<button type="button" class="hr-thumb" data-action="intern-day-view" data-id="${esc(d.id)}" aria-label="ดูรูปและตำแหน่ง">${UI.picImg('hr-intern', d[k + '_photo'], 'alt="" loading="lazy"')}</button>` : '<span class="muted small">ไม่มีรูป</span>'}${flagBadge(d[k + '_flag'], d[k + '_dist'])}</div>`;
    const body = rows.length ? rows.map(({ d, k }) => `<tr class="ih-hrow"><td class="nowrap">${esc(dateTh(d.day))}</td><td><span class="badge ${k === 'in' ? 'b-info' : 'b-neutral'}">${esc(KIND_TH[k])}</span></td>
        <td class="nowrap">${esc(timeTh(d[k + '_at']))}</td><td>${pic(d, k)}</td><td>${stBadge(d)}</td></tr>`).join('')
      : `<tr><td colspan="5">${UI.empty('ไม่พบการลงเวลาในช่วงนี้', 'clock')}</td></tr>`;
    return `<div class="card" id="in-hist"><div class="card-head"><h3>${icon('history', 'i16')} ประวัติการลงเวลา</h3></div>
      <form class="toolbar ih-htool" data-filter><input type="hidden" name="v" value="checkin">
        <label class="ih-f"><span>ประเภท</span><select class="select" name="k">${opts([['', 'ทั้งหมด'], ['in', 'มา'], ['out', 'กลับ']], r.k)}</select></label>
        <label class="ih-f"><span>ตั้งแต่</span><input class="input" type="date" name="from" value="${esc(r.from)}" max="${esc(today)}"></label>
        <label class="ih-f"><span>ถึง</span><input class="input" type="date" name="to" value="${esc(r.to)}" max="${esc(today)}"></label>
        <span class="muted small ih-count">พบ ${rows.length} รายการ</span></form>
      <div class="tbl-wrap"><table class="tbl ih-htbl" data-no-page><thead><tr><th>วันที่</th><th>มา / กลับ</th><th>เวลา</th><th>รูป / ตำแหน่ง</th><th>ผลการเช็ค</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  }
  function selfView(x, v, q = {}) {
    v = VIEWS.includes(v) ? v : 'home';
    if (v === 'checkin') return IW().reminder(x) + todayCard(x) + fixSection(x, true) + checkinHistory(x, q);
    if (v === 'cal') return ownCal(x, monthOf(q), '#/intern?v=cal&', false) + eventsCard(monthOf(q)) + `<div class="grid g4 ih-stats">${daysStat(x, '#/intern?v=checkin')}</div>` + leaveSection(x, true);
    if (v === 'eval') return ttCard(x, Store.internTts.get(x.id), false) + docSection(x) + evalSection(x);
    if (v === 'work') return IW().selfWork(x);
    return IW().reminder(x) + (typeof window !== 'undefined' && window.Push ? window.Push.slot() : '') + heroHtml(x) + IW().feedbackCard(x) + helpCard(x) + accountCard();
  }
  // บัญชีของฉัน on the student teacher's home (20 Dec 2026): own e-mail + เปลี่ยนรหัสผ่าน (main.js passwordDialog)
  const accountCard = () => `<div class="card ih-acct"><div class="ih-acct-row">${icon('key-round', 'i16')}<div class="grow"><b>บัญชีของฉัน</b><div class="muted small">${esc((Store.profile && Store.profile.email) || '')}</div></div>
    <button type="button" class="btn sm blue" data-action="change-password">${icon('key-round', 'i16')} เปลี่ยนรหัสผ่าน</button></div></div>`;
  // คะแนนของฉัน: the score parts + the deduction list (read only for the student; shown nowhere else on the student's page)
  function scoreDialog() {
    const x = Store.intern; if (!x) return;
    UI.dialog({ title: 'คะแนนของฉัน', cancelLabel: 'ปิด', body: `<div class="ih-score">${scoreOf(x)}${dedSection(x)}</div>` });
  }

  /* ---------------------------------------------------------------- help / suggestion messages + announcements (16 Dec 2026)
     Student teachers send ขอความช่วยเหลือ / ข้อเสนอแนะ; the mentor or the intern job replies (database: hr_intern_help_reply).
     The intern job posts announcements; student teachers read them (and the replies) behind the bell. Every value goes through esc(). */
  const HELP_KIND = { help: ['b-orange', 'ขอความช่วยเหลือ'], suggest: ['b-info', 'ข้อเสนอแนะ'] };
  const kindBadge = (k) => { const v = HELP_KIND[k] || HELP_KIND.help; return `<span class="badge ${v[0]}">${esc(v[1])}</span>`; };
  const helpSt = (h) => (h.status === 'done' ? ['b-neutral', 'ปิดเรื่องแล้ว'] : h.reply_at ? ['b-success', 'ตอบแล้ว'] : ['b-warning', 'รอคำตอบ']);
  const stBadgeH = (h) => { const v = helpSt(h); return `<span class="badge ${v[0]}">${esc(v[1])}</span>`; };
  const lines = (t) => esc(t || '').replace(/\n/g, '<br>');
  const byAtDesc = (a, b) => String(b.at || '').localeCompare(String(a.at || ''));
  const helpOf = (id) => (Store.internHelp || []).filter((h) => h.intern_id === id).sort(byAtDesc);
  const newsShown = () => (Store.internNews || []).filter((n) => !n.hidden_at).sort(byAtDesc);
  const canReply = (x) => !Store.isIntern() && !!(Store.job('intern') || (x && Store.me && x.mentor_id === Store.me.id));
  const isHttps = (u) => typeof u === 'string' && /^https:\/\/[^\s"'<>\\]+$/.test(u);
  // an announcement picture: a stored file (signed link) or an https link (hidden when it fails, see bindPics); anything else = no picture
  const newsPic = (img, cls) => (!img ? '' : /^news\/\d{10,14}\.jpg$/.test(img) ? UI.picImg('hr-intern', img, `class="${cls}" alt="" loading="lazy"`)
    : isHttps(img) ? `<img class="${cls}" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-ext>` : '');
  const extErr = (root) => { if (root) root.querySelectorAll('img[data-ext]').forEach((i) => { if (i.complete && !i.naturalWidth && i.src) i.hidden = true; else i.addEventListener('error', () => { i.hidden = true; }, { once: true }); }); };
  const bindPics = (root) => { if (!root) return; extErr(root); UI.hydratePhotos(root); };
  const helpCard = (x) => {
    const mine = helpOf(x.id).slice(0, 5);
    return `<div class="card" id="in-help"><div class="card-head"><h3>${icon('life-buoy', 'i16')} ขอความช่วยเหลือ / ข้อเสนอแนะ</h3></div>
      <p class="muted small ih-pad">ติดปัญหาการฝึก หรืออยากเสนอแนะอะไร ส่งถึงครูพี่เลี้ยงและผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ · คำตอบขึ้นที่กระดิ่งมุมขวาบน</p>
      ${x.active === false ? `<div class="notice ih-ended">${icon('lock', 'i16')}<span>สิ้นสุดการฝึกแล้ว · ส่งข้อความไม่ได้</span></div>` : `<div class="ih-helpbtn"><button class="btn primary" data-action="intern-help">${icon('message-circle-question', 'i16')} ขอความช่วยเหลือ / ข้อเสนอแนะ</button></div>`}
      ${mine.length ? `<div class="ih-msgs"><h4 class="ih-msgs-h">ข้อความล่าสุดของฉัน</h4>${mine.map((h) => `<div class="ih-msg">
        <div class="ih-msg-top">${kindBadge(h.kind)}${stBadgeH(h)}<span class="muted small">${esc(fmtDate(h.at, true))}</span></div>
        <p class="ih-msg-t">${lines(h.message)}</p>
        ${h.reply ? `<div class="ih-reply">${icon('message-square-reply', 'i16')}<div><b>คำตอบจาก ${esc(h.reply_by_name || 'ครู')}</b><p>${lines(h.reply)}</p></div></div>` : ''}</div>`).join('')}</div>`
        : '<p class="muted small ih-pad">ยังไม่เคยส่งข้อความ</p>'}</div>`;
  };
  function helpDialog() {
    if (!Store.isIntern()) return;
    if (Store.intern && Store.intern.active === false) { toast('สิ้นสุดการฝึกแล้ว · ส่งข้อความไม่ได้'); return; }
    UI.dialog({
      title: 'ขอความช่วยเหลือ / ข้อเสนอแนะ', submitLabel: 'ส่งข้อความ',
      body: `<div class="notice">${icon('send', 'i16')}<span>ข้อความถึงครูพี่เลี้ยงและผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ · คำตอบขึ้นที่กระดิ่งมุมขวาบน</span></div>
        <div class="field full"><label>ประเภท <span class="req">*</span></label><div class="ic-marks" role="radiogroup" aria-label="ประเภทข้อความ">
          ${Object.entries(HELP_KIND).map(([k, v], i) => `<label class="ic-mark ${k === 'help' ? 'late' : 'leave'}"><input type="radio" name="kind" value="${k}"${i ? '' : ' checked'} required><span>${esc(v[1])}</span></label>`).join('')}</div></div>
        <div class="field full"><label for="ih-msg">ข้อความ <span class="req">*</span></label><textarea class="textarea" id="ih-msg" name="message" rows="5" maxlength="1000" required placeholder="เล่าปัญหาหรือข้อเสนอแนะ (ไม่เกิน 1000 ตัวอักษร)"></textarea>
          <span class="help ih-left" aria-live="polite">เหลือ 1000 ตัวอักษร · ส่งได้วันละไม่เกิน 5 เรื่อง</span></div>`,
      onSubmit: async (v) => {
        if (!String(v.message || '').trim()) throw new Error('พิมพ์ข้อความ');
        await Store.internHelpSend(v.kind, v.message.trim());
        toast('ส่งข้อความแล้ว');
        App.render();
      },
    });
    const ta = document.getElementById('ih-msg'), left = document.querySelector('.ih-left');
    if (ta && left) ta.addEventListener('input', () => { left.textContent = `เหลือ ${1000 - ta.value.length} ตัวอักษร · ส่งได้วันละไม่เกิน 5 เรื่อง`; });
  }

  /* the student teacher's bell: visible announcements + replies to own messages, newest first. Seen per device in localStorage
     hr-bell-seen:<account> = { 'n:<id>': updated_at, 'h:<id>': reply_at }; no storage (private mode / blocked) = everything counts, nothing throws */
  const bellKey = () => 'hr-bell-seen:' + ((Store.profile && Store.profile.id) || 'me');
  function seenGet() {
    try { const v = JSON.parse(localStorage.getItem(bellKey()) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }
  function bellItems() {
    const me = Store.intern && Store.intern.id;
    const news = newsShown().map((n) => ({ key: 'n:' + n.id, val: n.updated_at || n.at || '', at: n.at || '', kind: 'news', x: n }));
    const replies = (me ? helpOf(me) : []).filter((h) => h.reply_at).map((h) => ({ key: 'h:' + h.id, val: h.reply_at, at: h.reply_at, kind: 'help', x: h }));
    const fixes = (me ? fixesOf(me) : []).filter((f) => f.decide_at && (f.status === 'approved' || f.status === 'rejected')).map((f) => ({ key: 'f:' + f.id, val: f.decide_at, at: f.decide_at, kind: 'fix', x: f }));
    const docs = (me ? docsOf(me) : []).map((d) => ({ key: 'd:' + d.id, val: d.at, at: d.at, kind: 'doc', x: d }));
    return news.concat(replies, fixes, docs).sort(byAtDesc);
  }
  const bellCount = () => { const s = seenGet(); return bellItems().filter((i) => s[i.key] !== i.val).length; };
  function markSeen(items = bellItems()) {
    try { const s = {}; items.forEach((i) => { s[i.key] = i.val; }); localStorage.setItem(bellKey(), JSON.stringify(s)); } catch (e) { /* storage blocked: the count stays */ }
  }
  function updateBell() {
    if (typeof document === 'undefined') return;
    const n = Store.isIntern() ? bellCount() : 0;
    document.querySelectorAll('.hr-ibell .bell-n').forEach((b) => { b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n; });
    document.querySelectorAll('.hr-ibell').forEach((b) => b.setAttribute('aria-label', n ? `การแจ้งเตือน · ใหม่ ${n} รายการ` : 'การแจ้งเตือน'));
    if (Store.isIntern() && typeof window !== 'undefined' && window.Push) window.Push.badge(n);  // red number on the installed app's icon
  }
  const clip = (t, n) => { const s = String(t || ''); return s.length > n ? s.slice(0, n) + '…' : s; };
  function bellHtml(items, seen) {
    if (!items.length) return `<div class="ib-empty">${icon('bell-off', 'i28')}<b>ยังไม่มีการแจ้งเตือน</b><span class="muted small">ประกาศจากงานฝึกประสบการณ์และคำตอบของครูจะขึ้นที่นี่</span></div>`;
    return `<div class="ib-list">${items.map((i) => {
      const fresh = seen[i.key] !== i.val;
      if (i.kind === 'news') {
        const n = i.x, pic = newsPic(n.image, 'ib-img');
        return `<button type="button" class="ib-card${fresh ? ' new' : ''}" data-bn="${esc(n.id)}">
          ${pic ? `<span class="ib-pic">${pic}</span>` : `<span class="ib-ic">${icon('megaphone', 'i20')}</span>`}
          <span class="ib-txt"><span class="ib-kick">ประกาศ${fresh ? ' · ใหม่' : ''}</span><b class="ib-title">${esc(n.title)}</b>
            ${n.body ? `<span class="ib-body">${esc(clip(n.body, 160))}</span>` : ''}<span class="ib-date">${esc(fmtDate(n.at, true))}</span></span></button>`;
      }
      if (i.kind === 'doc') {
        const d = i.x;
        return `<div class="ib-card${fresh ? ' new' : ''}"><span class="ib-ic">${icon('folder-open', 'i20')}</span>
          <span class="ib-txt"><span class="ib-kick">เอกสารที่เกี่ยวข้อง${fresh ? ' · ใหม่' : ''}</span><b class="ib-title">${esc(d.title)}</b>
            <span class="ib-body">${esc(DOC_KIND[d.kind] || '')} · เปิดดูที่เมนู นิเทศ</span><span class="ib-date">${esc(fmtDate(d.at, true))}</span></span></div>`;
      }
      if (i.kind === 'fix') {
        const f = i.x, okd = f.status === 'approved';
        return `<div class="ib-card${fresh ? ' new' : ''}"><span class="ib-ic">${icon(okd ? 'circle-check' : 'circle-x', 'i20')}</span>
          <span class="ib-txt"><span class="ib-kick">ขอลงเวลาย้อนหลัง${fresh ? ' · ใหม่' : ''}</span><b class="ib-title">${esc(dateTh(f.day))} · ${okd ? (f.decision === 'late' ? 'อนุมัติ (สาย)' : 'อนุมัติ (มา)') : 'ไม่อนุมัติ'}</b>
            ${f.decide_note ? `<span class="ib-body">${esc(clip(f.decide_note, 160))}</span>` : ''}<span class="ib-date">${esc(fmtDate(f.decide_at, true))}</span></span></div>`;
      }
      const h = i.x;
      return `<div class="ib-card reply${fresh ? ' new' : ''}"><span class="ib-ic">${icon('message-square-reply', 'i20')}</span>
        <span class="ib-txt"><span class="ib-kick">คำตอบ${fresh ? ' · ใหม่' : ''}</span>
          <span class="ib-mine"><small>ข้อความของคุณ:</small> ${esc(clip(h.message, 160))}</span>
          <span class="ib-ans"><b>คำตอบจาก ${esc(h.reply_by_name || 'ครู')}:</b> ${lines(h.reply)}</span>
          <span class="ib-date">${esc(fmtDate(h.reply_at, true))}</span></span></div>`;
    }).join('')}</div>`;
  }
  // one announcement in full: picture, text with line breaks, an https link only
  const newsFull = (n) => `<div class="ib-full">${newsPic(n.image, 'ib-fullimg')}<h3>${esc(n.title)}</h3>
      <p class="muted small">${esc(fmtDate(n.at, true))}${n.by_name ? ' · ' + esc(n.by_name) : ''}</p>
      ${n.body ? `<div class="ib-fullbody">${lines(n.body)}</div>` : ''}
      ${isHttps(n.link) ? `<p><a class="btn primary" href="${esc(n.link)}" target="_blank" rel="noopener">${icon('external-link', 'i16')} เปิดลิงก์</a></p>` : ''}</div>`;
  function bellDialog() {
    if (!Store.isIntern()) return;
    const items = bellItems(), seen = seenGet();
    const d = UI.dialog({ title: 'การแจ้งเตือน', cancelLabel: 'ปิด', body: bellHtml(items, seen) });
    markSeen(items);
    updateBell();
    bindPics(d.form);
    d.form.querySelectorAll('[data-bn]').forEach((b) => b.addEventListener('click', () => newsDialog(b.dataset.bn)));
  }
  function newsDialog(id) {
    const n = (Store.internNews || []).find((y) => y.id === id && !y.hidden_at);
    if (!n) return;
    const d = UI.dialog({ title: 'ประกาศ', body: newsFull(n),
      footer: `<button type="button" class="btn ghost" data-back>${icon('arrow-left', 'i16')} การแจ้งเตือนทั้งหมด</button><button type="button" class="btn primary" data-close>ปิด</button>` });
    bindPics(d.form);
    const back = d.form.querySelector('[data-back]');
    if (back) back.addEventListener('click', bellDialog);
    d.form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', updateBell));
  }

  /* staff: ข้อความจากนักศึกษา (rows come from RLS: own mentees, everyone for readers) and ประกาศ (intern job) */
  const HELP_FILTER = [['', 'ทุกสถานะ'], ['wait', 'รอคำตอบ'], ['replied', 'ตอบแล้ว'], ['done', 'ปิดเรื่องแล้ว']];
  function helpTab(all, q) {
    const f = HELP_FILTER.some(([k]) => k === q.hs) ? q.hs : '';
    const key = (h) => (h.status === 'done' ? 'done' : h.reply_at ? 'replied' : 'wait');
    const rows = (Store.internHelp || []).filter((h) => !f || key(h) === f)
      .sort((a, b) => (key(a) === 'wait' ? 0 : 1) - (key(b) === 'wait' ? 0 : 1) || byAtDesc(a, b));  // waiting first, then newest
    const who = (id) => all.find((y) => y.id === id);
    return `<div class="card" id="in-helps"><form class="toolbar" data-filter><input type="hidden" name="tab" value="help">
        <select class="select" name="hs" aria-label="สถานะ">${opts(HELP_FILTER, f)}</select><span class="muted small">พบ ${rows.length} เรื่อง</span></form>
      <div class="tbl-wrap"><table class="tbl ih-helptbl"><thead><tr><th>นักศึกษา</th><th>ประเภท</th><th>ข้อความ</th><th>วันที่</th><th>สถานะ</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>
      ${rows.length ? rows.map((h) => { const x = who(h.intern_id);
        return `<tr><td>${x ? `<a href="#/intern?id=${esc(x.id)}"><b>${esc(fullName(x))}</b></a>` : '<span class="muted">นักศึกษา</span>'}</td><td>${kindBadge(h.kind)}</td>
          <td><div class="hr-cellw">${lines(h.message)}${h.reply ? `<div class="ih-reply sm">${icon('message-square-reply', 'i16')}<div><b>${esc(h.reply_by_name || 'ครู')}</b><p>${lines(h.reply)}</p></div></div>` : ''}</div></td>
          <td class="nowrap">${esc(fmtDate(h.at, true))}</td><td>${stBadgeH(h)}</td>
          <td>${canReply(x) ? `<button class="btn sm ${h.status === 'done' ? 'ghost' : 'primary'}" data-action="intern-help-reply" data-id="${esc(h.id)}">${icon('reply', 'i16')} ${h.reply_at || h.status === 'done' ? 'ดู / ตอบ' : 'ตอบ'}</button>` : ''}</td></tr>`; }).join('')
        : `<tr><td colspan="6">${UI.empty(f ? 'ไม่พบตามเงื่อนไข' : 'ยังไม่มีข้อความจากนักศึกษา', 'message-circle')}</td></tr>`}
      </tbody></table></div></div>`;
  }
  function replyDialog(id) {
    const h = (Store.internHelp || []).find((y) => y.id === id); if (!h) return;
    const x = (Store.interns || []).find((y) => y.id === h.intern_id);
    const closed = h.status === 'done';
    if (!canReply(x)) { toast('ตอบได้เฉพาะครูพี่เลี้ยงของนักศึกษาคนนี้ หรือผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ'); return; }
    const d = UI.dialog({
      title: 'ตอบข้อความนักศึกษา', submitLabel: 'บันทึกคำตอบ',
      body: `<div class="ih-qbox"><div class="ih-msg-top">${kindBadge(h.kind)}${stBadgeH(h)}<span class="muted small">${esc(x ? fullName(x) : 'นักศึกษา')} · ${esc(fmtDate(h.at, true))}</span></div><p>${lines(h.message)}</p></div>
        ${h.reply ? `<div class="ih-reply">${icon('message-square-reply', 'i16')}<div><b>คำตอบเดิมจาก ${esc(h.reply_by_name || 'ครู')} · ${esc(fmtDate(h.reply_at, true))}</b><p>${lines(h.reply)}</p></div></div>` : ''}
        <div class="field full"><label for="ih-rep">${h.reply ? 'คำตอบใหม่ (แทนคำตอบเดิม)' : 'คำตอบ'}</label><textarea class="textarea" id="ih-rep" name="reply" rows="4" maxlength="1000" placeholder="พิมพ์คำตอบ (ไม่เกิน 1000 ตัวอักษร)"></textarea></div>
        ${closed ? `<p class="muted small full">${icon('check-circle-2', 'i16')} ปิดเรื่องแล้ว · พิมพ์คำตอบใหม่ได้ถ้าต้องการแก้คำตอบ</p>` : '<label class="check full"><input type="checkbox" name="done"> ปิดเรื่อง (ดำเนินการเสร็จแล้ว)</label>'}`,
      onSubmit: async (v) => {
        const reply = String(v.reply || '').trim(), done = closed || v.done === 'on';
        if (!reply && closed) { d.close(); return false; } // a closed message with no new answer: nothing to send, no success toast
        if (!reply && !done) throw new Error('พิมพ์คำตอบ หรือติ๊ก "ปิดเรื่อง"');
        await Store.internHelpReply(h.id, reply, done);
        App.render();
      },
    });
  }
  function newsTab() {
    const list = newsShown();
    return `<div class="card" id="in-news"><div class="card-head"><h3>${icon('megaphone', 'i16')} ประกาศถึงนักศึกษาฝึกประสบการณ์</h3>
        <button class="btn primary sm" data-action="intern-news-new">${icon('plus', 'i16')} เพิ่มประกาศ</button></div>
      <p class="muted small ih-pad">นักศึกษาเห็นประกาศเมื่อกดกระดิ่งมุมขวาบน · ลบแล้วนักศึกษาจะไม่เห็นอีก</p>
      ${list.length ? `<div class="in-news">${list.map((n) => { const pic = newsPic(n.image, 'in-news-img');
        return `<div class="in-news-item">${pic ? `<span class="in-news-pic">${pic}</span>` : `<span class="in-news-pic none">${icon('megaphone', 'i28')}</span>`}
          <div class="in-news-txt"><b>${esc(n.title)}</b><span class="muted small">${esc(fmtDate(n.at, true))}${n.by_name ? ' · ' + esc(n.by_name) : ''}${n.updated_at && n.at && n.updated_at > n.at ? ' · แก้ไขแล้ว' : ''}</span>
            ${n.body ? `<p>${esc(clip(n.body, 200))}</p>` : ''}${isHttps(n.link) ? `<a class="small" href="${esc(n.link)}" target="_blank" rel="noopener">${icon('external-link', 'i16')} ลิงก์เพิ่มเติม</a>` : ''}</div>
          <div class="row-acts"><button class="icon-btn" data-action="intern-news-edit" data-id="${esc(n.id)}" title="แก้ไข" aria-label="แก้ไขประกาศ ${esc(n.title)}">${icon('pencil')}</button>
            <button class="icon-btn" data-action="intern-news-hide" data-id="${esc(n.id)}" title="ลบ" aria-label="ลบประกาศ ${esc(n.title)}">${icon('trash-2')}</button></div></div>`; }).join('')}</div>`
        : `<div class="ih-pad">${UI.empty('ยังไม่มีประกาศ · กด "เพิ่มประกาศ"', 'megaphone')}</div>`}</div>`;
  }
  function newsEditDialog(id) {
    if (!Store.job('intern')) { toast('เฉพาะผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ'); return; }
    const n = id ? (Store.internNews || []).find((y) => y.id === id && !y.hidden_at) : null;
    if (id && !n) return;
    const stored = n && /^news\//.test(n.image || '') ? n.image : '';
    const mode = !n || !n.image ? 'none' : stored ? 'upload' : 'url';
    const d = UI.dialog({
      title: n ? 'แก้ไขประกาศ' : 'เพิ่มประกาศ', size: 'lg', submitLabel: n ? 'บันทึกประกาศ' : 'ประกาศ',
      body: `<div class="form-grid">
        <div class="field full"><label for="nw-title">หัวข้อ <span class="req">*</span></label><input class="input" id="nw-title" name="title" maxlength="120" required value="${esc((n && n.title) || '')}"></div>
        <div class="field full"><label for="nw-body">เนื้อหา</label><textarea class="textarea" id="nw-body" name="body" rows="6" maxlength="3000">${esc((n && n.body) || '')}</textarea></div>
        <div class="field full"><label>ภาพประกอบ</label><div class="ic-marks" role="radiogroup" aria-label="ภาพประกอบ">
          ${[['upload', 'อัปโหลดรูป'], ['url', 'ลิงก์รูปภาพ'], ['none', 'ไม่มีรูป']].map(([k, t]) => `<label class="ic-mark ok"><input type="radio" name="imode" value="${k}"${mode === k ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></div>
        <div class="field full" data-im="upload"><label for="nw-file">ไฟล์รูป${stored ? ' (ไม่เลือก = ใช้รูปเดิม)' : ''}</label><input class="input" type="file" id="nw-file" accept="image/*">
          <div class="nw-prev">${stored ? UI.picImg('hr-intern', stored, 'alt="รูปเดิม"') : ''}</div></div>
        <div class="field full" data-im="url"><label for="nw-url">ลิงก์รูปภาพ (https://)</label><input class="input" type="url" id="nw-url" name="image_url" maxlength="600" placeholder="https://…" value="${esc(n && !stored && n.image ? n.image : '')}">
          <div class="nw-prev" data-url-prev></div></div>
        <div class="field full"><label for="nw-link">ลิงก์เพิ่มเติม (ไม่บังคับ)</label><input class="input" type="url" id="nw-link" name="link" maxlength="600" placeholder="https://…" value="${esc((n && n.link) || '')}"></div>
      </div>`,
      onSubmit: async (v, form) => {
        const p = { title: String(v.title || '').trim(), body: String(v.body || '').trim(), link: String(v.link || '').trim(), image: '' };
        if (!p.title) throw new Error('ใส่หัวข้อ');
        if (p.link && !isHttps(p.link)) throw new Error('ลิงก์ต้องขึ้นต้นด้วย https://');
        let file = null;
        if (v.imode === 'upload') { file = form.querySelector('#nw-file').files[0] || null; if (!file && !stored) throw new Error('เลือกไฟล์รูป หรือเลือก "ไม่มีรูป"'); if (!file) p.image = stored; }
        if (v.imode === 'url') { p.image = String(v.image_url || '').trim(); if (!isHttps(p.image)) throw new Error('ลิงก์รูปต้องขึ้นต้นด้วย https://'); }
        if (n) { p.id = n.id; p.seen = n.updated_at; }
        try { await Store.internNewsSave(p, file); } catch (e) {
          if (e && e.code === '40001') { toast('มีคนแก้ประกาศนี้ก่อน · โหลดใหม่แล้วลองอีกครั้ง'); await Store.loadInterns(true).catch(() => null); d.close(); App.render(); return false; }
          throw e;
        }
        App.render();
      },
    });
    const f = d.form;
    const show = () => { const m = (f.querySelector('input[name="imode"]:checked') || {}).value || 'none'; f.querySelectorAll('[data-im]').forEach((el) => { el.hidden = el.dataset.im !== m; }); };
    f.querySelectorAll('input[name="imode"]').forEach((r) => r.addEventListener('change', show));
    show();
    const prevBox = f.querySelector('[data-im="upload"] .nw-prev');
    f.querySelector('#nw-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (!/^image\//.test(file.type || '')) { toast('แนบได้เฉพาะรูปภาพ'); e.target.value = ''; return; }
      const img = document.createElement('img'); img.alt = 'รูปที่เลือก'; img.src = URL.createObjectURL(file);
      prevBox.replaceChildren(img);
    });
    const urlIn = f.querySelector('#nw-url'), urlPrev = f.querySelector('[data-url-prev]');
    const urlShow = () => { const u = urlIn.value.trim(); urlPrev.replaceChildren(); if (!isHttps(u)) return; const img = document.createElement('img'); img.alt = 'ตัวอย่างรูป'; img.referrerPolicy = 'no-referrer'; img.addEventListener('error', () => { img.hidden = true; }); img.src = u; urlPrev.appendChild(img); };
    urlIn.addEventListener('change', urlShow); urlShow();
    UI.hydratePhotos(f);
  }
  async function newsHide(id) {
    const n = (Store.internNews || []).find((y) => y.id === id && !y.hidden_at); if (!n) return;
    if (!(await UI.confirm(`ลบประกาศ "${n.title}"? นักศึกษาจะไม่เห็นประกาศนี้อีก`, { title: 'ลบประกาศ', ok: 'ลบ', tone: 'danger' }))) return;
    await Store.internNewsHide(id);
    toast('ลบประกาศแล้ว');
    App.render();
  }

  /* ---------------------------------------------------------------- reports (16 Dec 2026): one student teacher / everyone / one university; the same numbers as the score ring (Store.internScores) */
  const scoreOfId = (id) => (Store.internScores && Store.internScores.get(id)) || null;
  const partNum = (p) => (p && p.score != null ? num1(p.score) : '—');
  const totalNum = (s) => (s && s.total != null ? num1(s.total) : '—');
  // every date of the period (up to today) that is a weekday, plus any date that has a record
  function reportDays(x, today = bkk()) {
    const have = new Map(days(x.id).map((d) => [d.day, d])), set = new Set(have.keys());
    if (x.start_date) {
      const end = x.end_date && x.end_date < today ? x.end_date : today;
      for (let k = x.start_date, i = 0; k <= end && i < 400; k = addDays(k, 1), i++) if (!weekend(k)) set.add(k);
    }
    return [...set].sort().map((k) => ({ k, d: have.get(k) || null, hol: isHoliday(k) }));
  }
  const dayStatusText = (r) => (r.d ? (r.d.status && STATUS[r.d.status] ? STATUS[r.d.status][1] : 'รอเช็ค') : r.hol ? 'วันหยุด · ' + r.hol : 'ไม่ได้ลงเวลา');
  const monthTh = (m) => new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(m + '-01T00:00:00Z'));
  const reportHead = (title) => `<div class="rp-head"><div><b>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</b><div class="small">กลุ่มบริหารงานบุคคล · งานฝึกประสบการณ์วิชาชีพ</div></div><span class="rp-secret">เอกสารลับ</span></div><h2>${esc(title)}</h2>`;
  const rpSigns = () => `<div class="rp-sign"><div>ลงชื่อ ................................................<br>(................................................)<br>ครูพี่เลี้ยง</div><div>ลงชื่อ ................................................<br>(................................................)<br>ผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ</div></div>`;
  // workdays (Mon–Fri, not a holiday) from the start to min(end, today) that have no live day row; display only, the score still comes from Store.internScores
  function unrecorded(x, today = bkk()) {
    if (!x.start_date) return 0;
    const live = new Set(days(x.id).filter(isLive).map((d) => d.day)), end = x.end_date && x.end_date < today ? x.end_date : today;
    let n = 0;
    for (let k = x.start_date, i = 0; k <= end && i < 400; k = addDays(k, 1), i++) if (!weekend(k) && !isHoliday(k) && !live.has(k)) n++;
    return n;
  }
  function reportOne(x) {
    const sc = scoreOfId(x.id), att = (sc && sc.att) || {}, rows = reportDays(x);
    const months = [...new Set(rows.map((r) => r.k.slice(0, 7)))];
    const mt = months.map((m) => `<h3>${esc(monthTh(m))}</h3><table class="rp-tbl" data-no-page><thead><tr><th>วันที่</th><th>ผลการเช็ค</th><th>มา</th><th>กลับ</th></tr></thead><tbody>${rows.filter((r) => r.k.startsWith(m)).map((r) => `<tr><td class="nowrap">${esc(WD[new Date(r.k + 'T00:00:00Z').getUTCDay()])} ${esc(dateTh(r.k))}</td><td>${esc(dayStatusText(r))}</td><td>${esc(r.d ? timeTh(r.d.in_at) : '—')}</td><td>${esc(r.d ? timeTh(r.d.out_at) : '—')}</td></tr>`).join('')}</tbody></table>`).join('');
    const deds = dedsOf(x.id).filter((d) => !d.cancelled_at), evs = evalsOf(x.id).filter((e) => !e.cancelled_at);
    const dedTot = deds.reduce((n, d) => n + (Number(d.points) || 0), 0);
    return `<div class="rp ir rp-a4">${reportHead('รายงานการฝึกประสบการณ์วิชาชีพรายบุคคล')}
      <table class="rp-kv" data-no-page><tbody><tr><th>ชื่อ - สกุล</th><td>${esc(fullName(x))}</td></tr><tr><th>มหาวิทยาลัย / สาขา</th><td>${esc([x.university, x.major].filter(Boolean).join(' · ') || '—')}</td></tr>
        <tr><th>ช่วงฝึก</th><td>${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))}${termText(x) ? ' · ภาคเรียน ' + esc(termText(x)) : ''}</td></tr><tr><th>ครูพี่เลี้ยง</th><td>${esc(mentorName(x) || '—')}</td></tr></tbody></table>
      <h3>1. สรุปการมาปฏิบัติงาน</h3><table class="rp-tbl" data-no-page><thead><tr><th>มา</th><th>มาสาย</th><th>ขาด</th><th>ลา</th><th>รอเช็ค</th><th>ยังไม่บันทึก</th></tr></thead><tbody><tr><td>${esc(att.present ?? 0)}</td><td>${esc(att.late ?? 0)}</td><td>${esc(att.absent ?? 0)}</td><td>${esc(att.leave ?? 0)}</td><td>${esc(att.pending ?? 0)}</td><td>${esc(unrecorded(x))}</td></tr></tbody></table>
      <h3>2. คะแนน</h3><table class="rp-tbl" data-no-page><thead><tr><th>การมาปฏิบัติงาน (50)</th><th>พฤติกรรม (20)</th><th>การประเมิน / นิเทศ (30)</th><th>รวม (100)</th></tr></thead><tbody><tr><td>${esc(partNum(sc && sc.att))}</td><td>${esc(partNum(sc && sc.ded))}</td><td>${esc(partNum(sc && sc.ev))}</td><td><b>${esc(totalNum(sc))}</b></td></tr></tbody></table>
      <h3>3. การหักคะแนน</h3>${deds.length ? `<table class="rp-tbl" data-no-page><thead><tr><th>วันที่</th><th>เหตุผล</th><th>หัก</th><th>โดย</th></tr></thead><tbody>${deds.map((d) => `<tr><td class="nowrap">${esc(fmtDate(d.at, true))}</td><td>${esc(d.reason || '')}</td><td>${esc(d.points)}</td><td>${esc(d.by_name || '')}</td></tr>`).join('')}<tr><td colspan="2"><b>รวม</b></td><td colspan="2"><b>${esc(dedTot)}</b></td></tr></tbody></table>` : '<p>ไม่มีการหักคะแนน</p>'}
      <h3>4. การประเมิน / นิเทศ</h3>${evs.length ? `<table class="rp-tbl" data-no-page><thead><tr><th>วันที่</th>${EVAL_ITEMS.map(([, t]) => `<th>${esc(t)}</th>`).join('')}<th>รวม (25)</th><th>โดย</th></tr></thead><tbody>${evs.map((e) => `<tr><td class="nowrap">${esc(dateTh(e.eval_date))}</td>${EVAL_ITEMS.map(([k]) => `<td>${esc((e.scores && e.scores[k]) ?? '—')}</td>`).join('')}<td>${esc(evalSum(e))}</td><td>${esc(e.by_name || '')}</td></tr>`).join('')}</tbody></table>` : '<p>ยังไม่มีการประเมิน</p>'}
      ${evs.length < 2 ? '<p><b>ยังประเมินไม่ครบ 2 ครั้ง</b></p>' : ''}
      ${IW().reportPart(x)}
      <h3>8. รายละเอียดการลงเวลา</h3>${mt || '<p>ยังไม่มีข้อมูล</p>'}${rpSigns()}</div>`;
  }
  function reportTable(list, title) {
    return `<div class="rp ir rp-a4">${reportHead(title)}<p>จำนวน ${esc(list.length)} คน</p><table class="rp-tbl" data-no-page><thead><tr><th>ที่</th><th>ชื่อ - สกุล</th><th>มหาวิทยาลัย</th><th>การมา (50)</th><th>พฤติกรรม (20)</th><th>ประเมิน (30)</th><th>รวม (100)</th></tr></thead><tbody>
      ${list.map((x, i) => { const sc = scoreOfId(x.id); return `<tr><td>${i + 1}</td><td>${esc(fullName(x))}</td><td>${esc(x.university || '—')}</td><td>${esc(partNum(sc && sc.att))}</td><td>${esc(partNum(sc && sc.ded))}</td><td>${esc(partNum(sc && sc.ev))}</td><td><b>${esc(totalNum(sc))}</b></td></tr>`; }).join('') || '<tr><td colspan="7">ไม่มีข้อมูล</td></tr>'}</tbody></table>${rpSigns()}</div>`;
  }
  function reportHtml(type, list) {
    list = list || [];
    if (type === 'cert') return IW().certHtml(list);
    if (type === 'one') return list[0] ? reportOne(list[0]) : `<div class="rp ir rp-a4">${reportHead('รายงานการฝึกประสบการณ์วิชาชีพรายบุคคล')}<p>เลือกนักศึกษาก่อน</p></div>`;
    const u = type === 'uni' && list[0] ? ' · ' + (list[0].university || '') : '';
    return reportTable(list, (type === 'uni' ? 'รายงานคะแนนการฝึกประสบการณ์วิชาชีพ ตามมหาวิทยาลัย' : 'รายงานคะแนนการฝึกประสบการณ์วิชาชีพ ทั้งหมด') + u);
  }
  // sheets for Excel as arrays of rows (pure, tested); reportXlsx writes them
  function reportSheets(type, list) {
    list = list || [];
    const head = ['ชื่อ - สกุล', 'มหาวิทยาลัย', 'สาขา', 'การมาปฏิบัติงาน (50)', 'พฤติกรรม (20)', 'การประเมิน (30)', 'รวม (100)'];
    const line = (x) => { const s = scoreOfId(x.id); return [fullName(x), x.university || '', x.major || '', partNum(s && s.att), partNum(s && s.ded), partNum(s && s.ev), totalNum(s)]; };
    if (type !== 'one') return { 'คะแนน': [head, ...list.map(line)] };  // cert = the same score sheet as "ทั้งหมด"
    const x = list[0]; if (!x) return { 'สรุป': [['ไม่มีข้อมูล']] };
    const att = (scoreOfId(x.id) || {}).att || {};
    return {
      'สรุป': [head, line(x), [], ['มา', 'มาสาย', 'ขาด', 'ลา', 'รอเช็ค', 'ยังไม่บันทึก'], [att.present ?? 0, att.late ?? 0, att.absent ?? 0, att.leave ?? 0, att.pending ?? 0, unrecorded(x)]],
      'การลงเวลา': [['วันที่', 'ผลการเช็ค', 'มา', 'กลับ'], ...reportDays(x).map((r) => [r.k, dayStatusText(r), r.d ? timeTh(r.d.in_at) : '', r.d ? timeTh(r.d.out_at) : ''])],
      'การหักคะแนน': [['วันที่', 'เหตุผล', 'คะแนนที่หัก', 'โดย'], ...dedsOf(x.id).filter((d) => !d.cancelled_at).map((d) => [d.at ? bkk(new Date(d.at)) : '', d.reason || '', d.points, d.by_name || ''])],
      'การประเมิน': [['วันที่', ...EVAL_ITEMS.map(([, t]) => t), 'รวม (25)', 'โดย'], ...evalsOf(x.id).filter((e) => !e.cancelled_at).map((e) => [e.eval_date, ...EVAL_ITEMS.map(([k]) => (e.scores && e.scores[k]) ?? ''), evalSum(e), e.by_name || ''])],
      ...IW().reportSheets(x),
    };
  }
  async function reportXlsx(type, list) {
    const X = await UI.loadXlsx(), wb = X.utils.book_new(), sh = reportSheets(type, list);
    Object.entries(sh).forEach(([n, aoa]) => X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(aoa), n));
    X.writeFile(wb, `รายงานฝึกประสบการณ์-${bkk()}.xlsx`);
  }
  // print only the sheet: copy it into #print-sheet (styles.css hides everything else while body.printing-sheet)
  function printSheet(html) {
    let el = document.getElementById('print-sheet');
    if (!el) { el = document.createElement('div'); el.id = 'print-sheet'; document.body.appendChild(el); }
    el.innerHTML = html;
    document.body.classList.add('printing-sheet');
    const done = () => { document.body.classList.remove('printing-sheet'); el.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  let lastReport = { type: 'one', list: [] };
  const reportList = (all, q) => {
    const type = ['one', 'all', 'uni', 'cert'].includes(q.rt) ? q.rt : 'one';
    const unis = [...new Set(all.map((x) => x.university).filter(Boolean))].sort();
    const rid = q.rid && all.some((x) => x.id === q.rid) ? q.rid : (all[0] && all[0].id) || '';
    const ru = q.ru && unis.includes(q.ru) ? q.ru : unis[0] || '';
    // official summary (17 Dec 2026): rc = '*' everyone shown · 'u:<university>' · one student teacher id
    const rc = typeof q.rc === 'string' && (q.rc === '*' || (q.rc.startsWith('u:') && unis.includes(q.rc.slice(2))) || all.some((x) => x.id === q.rc)) ? q.rc : rid;
    const list = type === 'one' ? all.filter((x) => x.id === rid) : type === 'uni' ? all.filter((x) => x.university === ru)
      : type === 'cert' ? (rc === '*' ? all : rc.startsWith('u:') ? all.filter((x) => x.university === rc.slice(2)) : all.filter((x) => x.id === rc)) : all;
    return { type, unis, rid, ru, rc, list };
  };
  function reportTab(all, q) {
    const r = reportList(all, q);
    lastReport = { type: r.type, list: r.list };
    return `<div class="card no-print"><form class="toolbar" data-filter>
        <select class="select" name="rt" aria-label="ประเภทรายงาน">${opts([['one', 'รายบุคคล'], ['all', 'ทั้งหมด'], ['uni', 'ตามมหาวิทยาลัย'], ['cert', 'ใบสรุปผลการฝึก (ทางการ)']], r.type)}</select>
        ${r.type === 'cert' ? `<select class="select" name="rc" aria-label="ออกใบสรุปให้">${opts([['*', 'ทุกคน (คนละหน้า)'], ...r.unis.map((u) => ['u:' + u, 'มหาวิทยาลัย: ' + u]), ...all.map((x) => [x.id, fullName(x)])], r.rc)}</select>${Store.job('intern') ? `<button type="button" class="btn ghost" data-action="iw-conf">${icon('pen-line', 'i16')} ผู้ลงนาม</button>` : ''}` : ''}
        ${r.type === 'one' ? `<select class="select" name="rid" aria-label="นักศึกษา">${opts(all.map((x) => [x.id, fullName(x)]), r.rid)}</select>` : ''}
        ${r.type === 'uni' ? `<select class="select" name="ru" aria-label="มหาวิทยาลัย">${opts(r.unis.map((u) => [u, u]), r.ru)}</select>` : ''}
        <input type="hidden" name="tab" value="report">
        <button type="button" class="btn primary" data-action="intern-report-print">${icon('printer', 'i16')} พิมพ์</button>
        <button type="button" class="btn green" data-action="intern-report-xlsx">${icon('file-down', 'i16')} ส่งออก Excel</button></form></div>
      <div class="rp-preview">${reportHtml(r.type, r.list)}</div>`;
  }

  /* ---------------------------------------------------------------- pages */
  async function page(q) {
    if (Store.isIntern()) {
      await Store.loadInterns(true);
      const x = (Store.interns || []).find((y) => y.id === Store.intern.id) || Store.intern;
      x.mentor_name = Store.intern.mentor_name;
      const v = viewOf(q);
      if (v === 'eval') await Store.internTt(x.id);
      return { title: viewTitle(v), html: selfView(x, v, q), after: () => { updateBell(); if (v === 'checkin') App.bindFilter('#/intern'); } };
    }
    const reads = Store.internReader(), off = Store.job('intern');
    await Promise.all([Store.loadInterns(), reads ? Store.loadPeople() : null, off ? Store.loadInternSite() : null]);
    const all = Store.interns || [];
    const signs = IW().mySigns(), pendSign = IW().pendingSigns().length;
    // a teacher picked to sign who is not a mentor / reader: the signing list only
    if (!reads && !all.length) return { title: 'ลงนามรับรองนักศึกษา', html: IW().signTab() };
    if (q.id) {
      const x = all.find((y) => y.id === q.id);
      if (x) await Store.internTt(x.id);
      if (!x) return { title: 'ฝึกประสบการณ์วิชาชีพ', html: `<div class="notice danger">${icon('circle-alert', 'i16')}<span>ไม่พบนักศึกษาคนนี้ หรือคุณไม่ได้เป็นครูพี่เลี้ยง</span></div>` };
      return { title: 'ฝึกประสบการณ์วิชาชีพ', actions: `<a class="btn blue" href="#/intern">${icon('arrow-left', 'i16')} กลับรายชื่อ</a>${off ? `<button class="btn primary" data-action="intern-edit" data-id="${esc(x.id)}">${icon('pencil', 'i16')} แก้ไขข้อมูล</button>` : ''}${off && x.user_id ? `<button class="btn amber" data-action="intern-temp-pw" data-id="${esc(x.id)}">${icon('key-round', 'i16')} ตั้งรหัสผ่านชั่วคราว</button>` : ''}`, html: detailHtml(x, q) };
    }
    const today = bkk();
    const term = (q.q || '').trim();
    const terms = [...new Set(all.map(termText).filter(Boolean))].sort().reverse();
    const shown = all.filter((x) => (q.active === 'no' ? !x.active : x.active) && (!term || fullName(x).includes(term) || (x.university || '').includes(term) || (x.major || '').includes(term))
      && (!q.term || termText(x) === q.term) && (q.acc !== 'none' || !x.user_id) && (q.today !== '1' || days(x.id).some((d) => d.day === today && d.in_at)) && (q.pend !== '1' || days(x.id).some((d) => !d.status)) && (q.leave !== '1' || leavesOf(x.id).some((l) => l.status === 'pending') || fixesOf(x.id).some((f) => f.status === 'pending'))
      && (q.watch !== '1' || IW().watchReasons(x).length > 0) && (q.join !== '1' || !!x.join_pending));
    const active = all.filter((x) => x.active);
    const href = (extra) => '#/intern?' + new URLSearchParams({ tab: 'list', ...extra }).toString();
    const tab = q.tab === 'report' && reads ? 'report' : q.tab === 'help' ? 'help' : q.tab === 'news' && off ? 'news' : q.tab === 'work' ? 'work' : q.tab === 'sign' ? 'sign' : q.tab === 'fb' && off ? 'fb' : q.tab === 'codes' && off ? 'codes' : q.tab === 'docs' ? 'docs' : q.tab === 'req' ? 'req'
      : q.tab === 'list' || ['acc', 'today', 'pend', 'leave', 'watch', 'join', 'q', 'term', 'active'].some((k) => q[k]) ? 'list' : 'cal';
    const watchN = active.filter((x) => IW().watchReasons(x).length).length;
    const pend = active.reduce((n, x) => n + days(x.id).filter((d) => !d.status).length, 0);
    const helpNew = (Store.internHelp || []).filter((h) => h.status === 'new' && !h.reply_at).length; // still waiting for an answer
    const pendLeave = all.reduce((n, x) => n + (canDecideLeave(x) ? leavesOf(x.id).filter((l) => l.status === 'pending').length + fixesOf(x.id).filter((f) => f.status === 'pending').length : 0), 0);
    const cards = `<div class="grid g4">
      ${stat('users', reads ? 'นักศึกษาฝึกประสบการณ์' : 'นักศึกษาในความดูแล', active.length, 'คน', '', 'ที่ยังฝึกอยู่', '#/intern?tab=list', tab === 'list' && !q.acc && !q.today && !q.pend && q.active !== 'no')}
      ${stat('calendar-check', 'มาฝึกวันนี้', active.filter((x) => days(x.id).some((d) => d.day === today && d.in_at)).length, 'คน', 'green', dateTh(today), href({ today: 1 }), q.today === '1')}
      ${stat('camera', 'รอเช็คการลงเวลา', pend, 'วัน', 'amber', 'ดูรูปและตำแหน่งแล้วเลือกผลการเช็ค', href({ pend: 1 }), q.pend === '1')}
      ${stat('message-circle-question', 'ข้อความจากนักศึกษา', helpNew, 'เรื่อง', 'amber', 'รอคำตอบ', '#/intern?tab=help', tab === 'help')}
      ${stat('calendar-x', 'คำขอรออนุมัติ', pendLeave, 'รายการ', 'amber', 'ขอลา / ขอลงเวลาย้อนหลัง · กดเพื่ออนุมัติ', '#/intern?tab=req', tab === 'req')}
      ${stat('user-x', 'ยังไม่ผูกบัญชี', active.filter((x) => !x.user_id).length, 'คน', 'red', 'นักศึกษายังไม่ได้เข้าระบบ', href({ acc: 'none' }), q.acc === 'none')}
      ${stat('triangle-alert', 'นักศึกษาที่น่าห่วง', watchN, 'คน', 'red', 'สาย / ขาด / ไม่ลงเวลา / คะแนน / นิเทศ / เวร', href({ watch: 1 }), q.watch === '1')}
      ${off ? stat('user-plus', 'สมัครใหม่ รอยืนยัน', all.filter((x) => x.join_pending).length, 'คน', 'amber', 'สมัครเองด้วยรหัสสมัคร', href({ join: 1 }), q.join === '1') : ''}
      ${signs.length ? stat('pen-line', 'รอคุณลงนามรับรอง', pendSign, 'รายการ', 'amber', 'การช่วยงานฝ่ายของนักศึกษา', '#/intern?tab=sign', tab === 'sign') : ''}</div>`;
    const actions = off ? `<button class="btn primary" data-action="intern-new">${icon('user-plus', 'i16')} เพิ่มนักศึกษา</button>
      <button class="btn green" data-action="intern-import">${icon('file-up', 'i16')} นำเข้าหลายคน</button>
      <button class="btn blue" data-action="intern-export">${icon('file-down', 'i16')} ส่งออก Excel</button>` : '';
    const help = off && tab === 'list' ? `<div class="notice">${icon('info', 'i16')}<span><b>ให้นักศึกษาสมัครเองด้วยรหัสสมัคร</b> (แท็บ รหัสสมัคร: สร้างรหัส / QR แล้วยืนยันผู้สมัคร) หรือเพิ่มรายชื่อพร้อมอีเมลก่อน แล้วให้นักศึกษาสมัครบัญชีด้วยอีเมลนั้น ระบบผูกบัญชีให้เอง · บัญชีนักศึกษาเป็นบทบาท <b>นักศึกษาฝึกประสบการณ์</b> ไม่เข้าคิวรออนุมัติของ Student Life และเห็นเฉพาะหน้าฝึกประสบการณ์ของตัวเอง</span></div>` : '';
    const site = Store.internSite;
    const siteCard = off ? `<div class="card"><div class="list-row ic-site">${icon('map-pin', 'i20')}<div class="grow"><b>พื้นที่ลงเวลา</b>
        <div class="muted small">${site ? `ลงเวลาได้ในรัศมี ${esc(Number(site.radius).toLocaleString('th-TH'))} ม. รอบจุดที่ปักไว้${site.by_name ? ' · ตั้งโดย ' + esc(site.by_name) : ''}`
          : 'ยังไม่ได้ปักหมุด · นักศึกษาลงเวลาได้ทุกที่ (ยังต้องถ่ายรูปจากกล้องสด)'}</div></div>
        <button class="btn ${site ? 'blue' : 'primary'}" data-action="intern-site">${icon('map-pin', 'i16')} ${site ? 'แก้พื้นที่' : 'ปักหมุดโรงเรียน'}</button></div></div>` : '';
    return {
      title: reads ? 'ฝึกประสบการณ์วิชาชีพ' : 'นักศึกษาในความดูแล',
      actions,
      html: cards + help + (tab === 'list' ? siteCard : '') + `<div class="tabs no-print"><button data-href="#/intern" class="${tab === 'cal' ? 'on' : ''}">${icon('calendar-days', 'i16')} ปฏิทิน</button><button data-href="#/intern?tab=list" class="${tab === 'list' ? 'on' : ''}">${icon('users', 'i16')} รายชื่อนักศึกษา</button>${reads ? `<button data-href="#/intern?tab=report" class="${tab === 'report' ? 'on' : ''}">${icon('file-text', 'i16')} รายงาน</button>` : ''}<button data-href="#/intern?tab=docs" class="${tab === 'docs' ? 'on' : ''}">${icon('folder-open', 'i16')} เอกสาร (${esc(sharedCount())})</button><button data-href="#/intern?tab=req" class="${tab === 'req' ? 'on' : ''}">${icon('calendar-x', 'i16')} คำขอรออนุมัติ (${pendLeave})</button><button data-href="#/intern?tab=help" class="${tab === 'help' ? 'on' : ''}">${icon('message-circle-question', 'i16')} ข้อความจากนักศึกษา (${helpNew})</button><button data-href="#/intern?tab=work" class="${tab === 'work' ? 'on' : ''}">${icon('briefcase', 'i16')} ช่วยงาน / เวร</button>${signs.length ? `<button data-href="#/intern?tab=sign" class="${tab === 'sign' ? 'on' : ''}">${icon('pen-line', 'i16')} ลงนามรับรอง (${pendSign})</button>` : ''}${off ? `<button data-href="#/intern?tab=news" class="${tab === 'news' ? 'on' : ''}">${icon('megaphone', 'i16')} ประกาศ</button><button data-href="#/intern?tab=fb" class="${tab === 'fb' ? 'on' : ''}">${icon('star', 'i16')} ผลประเมินจากนักศึกษา</button><button data-href="#/intern?tab=codes" class="${tab === 'codes' ? 'on' : ''}">${icon('key-round', 'i16')} รหัสสมัคร</button>` : ''}</div>`
        + (tab === 'help' ? helpTab(all, q) : tab === 'news' ? newsTab() : tab === 'work' ? IW().workTab(all, q) : tab === 'sign' ? IW().signTab() : tab === 'fb' ? IW().feedbackTab(all) : tab === 'codes' ? codesTab() : tab === 'docs' ? docsTab(q) : tab === 'req' ? reqTab(all) : tab === 'report' ? reportTab(all, q) : tab === 'cal' ? staffCal(all, monthOf(q)) + eventsCard(monthOf(q)) : `<div class="card"><form class="toolbar" data-filter>
          <input class="input" name="q" placeholder="ค้นหาชื่อ / มหาวิทยาลัย / สาขา" value="${esc(term)}" aria-label="ค้นหา">
          <select class="select" name="term" aria-label="ภาคเรียน">${opts(terms.map((t) => [t, 'ภาคเรียน ' + t]), q.term, 'ทุกภาคเรียน')}</select>
          <select class="select" name="active" aria-label="สถานะ">${opts([['', 'กำลังฝึก'], ['no', 'สิ้นสุดการฝึกแล้ว']], q.active || '')}</select>
          <input type="hidden" name="tab" value="list">${['acc', 'today', 'pend', 'leave', 'watch', 'join'].filter((k) => q[k]).map((k) => `<input type="hidden" name="${k}" value="${esc(q[k])}">`).join('')}
          <span class="muted small">พบ ${shown.length} คน</span></form>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ - สกุล</th><th>มหาวิทยาลัย / สาขา</th><th>ภาคเรียน / ช่วงฝึก</th><th>ครูพี่เลี้ยง</th><th>มาฝึก</th><th>บัญชี</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>
        ${shown.length ? shown.map((x) => `<tr><td><div class="ic-who">${avatar(x, 'sm')}<span><a href="#/intern?id=${esc(x.id)}"><b>${esc(fullName(x))}</b></a>${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''}${q.watch === '1' ? `<div class="iw-why">${IW().watchBadges(x)}</div>` : ''}${x.join_pending ? `<div class="iw-why">${joinBadge(x)}${off ? ` <button class="btn sm green" data-action="intern-confirm" data-id="${esc(x.id)}" aria-label="ยืนยันการสมัคร ${esc(fullName(x))}">${icon('check', 'i16')} ยืนยัน</button>` : ''}</div>` : ''}</span></div></td>
          <td>${esc([x.university, x.major].filter(Boolean).join(' · ') || '—')}</td>
          <td class="nowrap">${esc(termText(x) || '—')}<div class="muted small">${esc(dateTh(x.start_date))} – ${esc(dateTh(x.end_date))}</div></td>
          <td class="nowrap">${esc(mentorName(x) || '—')}</td><td class="num">${days(x.id).length} วัน</td>
          <td>${x.user_id ? `<span class="badge b-success">${icon('link', 'i16')} ผูกแล้ว</span>` : '<span class="badge b-neutral">ยังไม่ผูก</span>'}</td>
          <td><div class="row-acts"><a class="icon-btn" href="#/intern?id=${esc(x.id)}" title="ดู" aria-label="ดู ${esc(fullName(x))}">${icon('eye')}</a>
            ${off ? `<button class="icon-btn" data-action="intern-edit" data-id="${esc(x.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(fullName(x))}">${icon('pencil')}</button>
            ${x.user_id ? `<button class="icon-btn" data-action="intern-temp-pw" data-id="${esc(x.id)}" title="ตั้งรหัสผ่านชั่วคราว" aria-label="ตั้งรหัสผ่านชั่วคราว ${esc(fullName(x))}">${icon('key-round')}</button>` : ''}
            <button class="icon-btn" data-action="intern-delete" data-id="${esc(x.id)}" title="ลบ" aria-label="ลบ ${esc(fullName(x))}">${icon('trash-2')}</button>` : ''}</div></td></tr>`).join('')
          : `<tr><td colspan="7">${UI.empty(all.length ? 'ไม่พบตามเงื่อนไข' : off ? 'ยังไม่มีนักศึกษา · กด "เพิ่มนักศึกษา"' : 'ยังไม่มีนักศึกษาในความดูแลของคุณ', 'school')}</td></tr>`}
        </tbody></table></div></div>`) + `
        ${off && tab === 'list' ? '<p class="muted small">นักศึกษาที่ลบแล้วอยู่ในแท็บ "ที่ลบไว้ (30 วัน)" ของทะเบียนบุคลากร · ประวัติการแก้ไขอยู่ในแท็บ "ประวัติการเปลี่ยนแปลง"</p>' : ''}`,
      after: () => { const on = document.querySelector('.tabs .on'); if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'nearest', block: 'nearest' }); // phones: the chosen tab stays visible
        if (tab === 'list' || tab === 'report' || tab === 'help' || tab === 'work') App.bindFilter('#/intern'); if (tab === 'news') extErr(document.getElementById('content')); },
    };
  }

  /* ---------------------------------------------------------------- registration codes (19 Dec 2026)
     The intern job makes a code (8 letters, made in the database) for a round: the student opens #/join?code=… (QR / link),
     fills in their own details and signs up; the new row waits ("สมัครใหม่ · รอยืนยัน") until the intern job confirms it.
     Codes are read only by the intern job (RLS); the signed-out check returns valid / why not + the round label only. */
  const joinUrl = (code) => location.origin + location.pathname + '#/join?code=' + encodeURIComponent(code);
  const codeState = (c, now = Date.now()) => !c.active ? ['closed', 'ปิดแล้ว', 'b-neutral'] : Date.parse(c.expires_at) <= now ? ['expired', 'หมดอายุ', 'b-neutral']
    : c.used >= c.max_uses ? ['full', 'ครบจำนวน', 'b-warning'] : ['open', 'ใช้ได้', 'b-success'];
  const expDay = (c) => c && c.expires_at ? bkkOf(Date.parse(c.expires_at) - 1000) : '';   // stored = the start of the next Bangkok day
  function bkkOf(ms) { return new Date(ms + 7 * 3600e3).toISOString().slice(0, 10); }
  function codesTab() {
    const list = Store.internCodes || [];
    const waiting = (Store.interns || []).filter((x) => x.join_pending);
    return `<div class="card"><div class="card-head"><h3>${icon('key-round', 'i16')} รหัสสมัครสำหรับนักศึกษา</h3>
        <button class="btn primary" data-action="intern-code-new">${icon('plus', 'i16')} สร้างรหัสสมัคร</button></div>
      <p class="muted small hr-pad">ให้รหัส ลิงก์ หรือ QR กับนักศึกษา · นักศึกษากรอกข้อมูลและสมัครบัญชีเอง (ใช้รหัสได้ครั้งเดียวต่อคน) · ผู้สมัครขึ้นป้าย "สมัครใหม่ · รอยืนยัน" ในรายชื่อ ตรวจข้อมูล กำหนดครูพี่เลี้ยง แล้วกดยืนยัน จึงลงเวลาได้
        ${waiting.length ? ` · <a href="#/intern?tab=list&join=1"><b>รอยืนยัน ${waiting.length} คน</b></a>` : ''}</p>
      ${list.length ? `<div class="in-codes">${list.map((c) => { const [st, label, cls] = codeState(c); return `<div class="in-code${st === 'open' ? '' : ' off'}">
        <div class="in-code-top"><b>${esc(c.label)}</b><span class="badge ${cls}">${esc(label)}</span></div>
        <div class="in-code-val mono">${esc(c.code)}</div>
        <div class="muted small">${c.term && c.year ? `ภาคเรียนที่ ${esc(c.term)}/${esc(c.year)} · ` : c.year ? `ปีการศึกษา ${esc(c.year)} · ` : ''}สมัครแล้ว ${esc(c.used)} / ${esc(c.max_uses)} คน · ใช้ได้ถึง ${esc(dateTh(expDay(c)))}</div>
        <div class="in-code-acts">${st === 'open' ? `<button class="btn sm green" data-action="intern-code-qr" data-id="${esc(c.id)}">${icon('qr-code', 'i16')} QR / ลิงก์</button>` : ''}
          <button class="btn sm blue" data-action="intern-code-edit" data-id="${esc(c.id)}">${icon('pencil', 'i16')} แก้ไข</button>
          <button class="btn sm ${c.active ? 'ghost' : 'amber'}" data-action="intern-code-toggle" data-id="${esc(c.id)}">${icon(c.active ? 'circle-off' : 'circle-play', 'i16')} ${c.active ? 'ปิดรหัส' : 'เปิดรหัส'}</button></div></div>`; }).join('')}</div>`
        : UI.empty('ยังไม่มีรหัสสมัคร · กด "สร้างรหัสสมัคร"', 'key-round')}</div>`;
  }
  function codeBody(c) {
    const y = new Date().getFullYear() + 543;
    const exp = c ? expDay(c) : bkkOf(Date.now() + 30 * 86400e3);
    return `<div class="form-grid">
      <div class="field full"><label>ชื่อรุ่น / รอบ <span class="req">*</span></label><input class="input" name="label" required maxlength="80" value="${esc(c ? c.label : '')}" placeholder="เช่น นักศึกษาฝึกสอน ภาคเรียนที่ 2/${y}"></div>
      <div class="field"><label>ปีการศึกษา (พ.ศ.)</label><input class="input" type="number" name="year" min="2560" max="2700" value="${esc(c ? c.year || '' : y)}"></div>
      <div class="field"><label>ภาคเรียน</label><select class="select" name="term">${opts([['1', 'ภาคเรียนที่ 1'], ['2', 'ภาคเรียนที่ 2']], c ? String(c.term || '') : '', 'ทั้งปีการศึกษา')}</select></div>
      <div class="field"><label>วันเริ่มฝึก</label><input class="input" type="date" name="start_date" value="${esc(c ? c.start_date || '' : '')}"></div>
      <div class="field"><label>วันสิ้นสุด</label><input class="input" type="date" name="end_date" value="${esc(c ? c.end_date || '' : '')}"></div>
      <div class="field"><label>ใช้รหัสได้ถึงวันที่ <span class="req">*</span></label><input class="input" type="date" name="expires" required value="${esc(exp)}" min="${esc(bkk())}"></div>
      <div class="field"><label>รับสมัครได้ (คน) <span class="req">*</span></label><input class="input" type="number" name="max_uses" required min="1" max="500" value="${esc(c ? c.max_uses : 50)}"></div>
      <label class="check full"><input type="checkbox" name="active"${!c || c.active ? ' checked' : ''}> เปิดให้ใช้รหัสนี้</label>
      <p class="muted small full">ปีการศึกษา ภาคเรียน และช่วงฝึก ใส่ให้ผู้สมัครด้วยรหัสนี้อัตโนมัติ (แก้รายคนได้ภายหลัง) · รหัสสร้างโดยระบบ เดายาก</p></div>`;
  }
  function codeDialog(c) {
    UI.dialog({
      title: c ? 'แก้ไขรหัสสมัคร' : 'สร้างรหัสสมัคร', submitLabel: c ? 'บันทึก' : 'สร้างรหัส', body: codeBody(c),
      onSubmit: async (v, form) => {
        const p = { ...v, active: form.active.checked };
        if (c) p.id = c.id;
        if (p.start_date && p.end_date && p.end_date < p.start_date) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่มฝึก');
        const r = await Store.internCodeSave(p);
        await Store.loadInterns(true);
        App.render();
        if (!c && r && r.code) { const n = (Store.internCodes || []).find((x) => x.id === r.id); if (n) setTimeout(() => qrDialog(n), 50); }
      },
    });
  }
  let qrLib = null;
  const loadQr = () => qrLib || (qrLib = new Promise((ok, no) => { if (window.qrcode) return ok(window.qrcode);
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js'; s.crossOrigin = 'anonymous';
    s.onload = () => ok(window.qrcode); s.onerror = () => { qrLib = null; no(new Error('โหลดตัวสร้าง QR ไม่ได้')); }; document.head.appendChild(s); }));
  function qrDialog(c) {
    const url = joinUrl(c.code);
    const { form: root } = UI.dialog({
      title: 'รหัสสมัคร · ' + c.label, cancelLabel: 'ปิด',
      body: `<div class="in-qr"><div class="in-qr-box" id="in-qr">${icon('loader', 'i20')}</div>
        <div class="in-code-val mono">${esc(c.code)}</div>
        <div class="field full"><label for="in-qr-url">ลิงก์สมัคร</label><input class="input" id="in-qr-url" readonly value="${esc(url)}"></div>
        <div class="in-code-acts"><button type="button" class="btn blue" data-copy="${esc(url)}">${icon('copy', 'i16')} คัดลอกลิงก์</button><button type="button" class="btn ghost" data-copy="${esc(c.code)}">${icon('copy', 'i16')} คัดลอกรหัส</button></div>
        <p class="muted small">นักศึกษาสแกน QR หรือเปิดลิงก์ → กรอกข้อมูล → สมัคร · หรือเปิด TK HR กด "สมัครด้วยรหัสสมัคร" แล้วพิมพ์รหัส · ใช้ได้ถึง ${esc(dateTh(expDay(c)))} · รับ ${esc(c.max_uses)} คน</p></div>`,
    });
    {
        root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(b.dataset.copy); toast('คัดลอกแล้ว'); } catch (e) { const i = root.querySelector('#in-qr-url'); i.select(); toast('กด Ctrl+C / คัดลอกเอง'); }
        }));
        loadQr().then((q) => { const g = q(0, 'M'); g.addData(url); g.make(); const box = root.querySelector('#in-qr'); if (box) box.innerHTML = g.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); })
          .catch((e) => { const box = root.querySelector('#in-qr'); if (box) box.innerHTML = `<span class="muted small">${esc(errText(e))} · ใช้ลิงก์หรือรหัสแทน</span>`; });
    }
  }
  async function confirmJoin(id) {
    const x = (Store.interns || []).find((y) => y.id === id);
    if (!x) return;
    const ok = await UI.confirm(`ยืนยันการสมัครของ ${fullName(x)}? ${x.mentor_id ? '' : '\nยังไม่ได้กำหนดครูพี่เลี้ยง (กำหนดภายหลังได้ที่ แก้ไขข้อมูล)'}\nยืนยันแล้วนักศึกษาลงเวลาได้`, { title: 'ยืนยันการสมัคร', ok: 'ยืนยันการสมัคร', tone: 'info' });
    if (!ok) return;
    await Store.internConfirm(id); await Store.loadInterns(true); App.render(); toast('ยืนยันการสมัครแล้ว');
  }
  const joinBadge = (x) => x.join_pending ? `<span class="badge b-warning">${icon('user-plus', 'i16')} สมัครใหม่ · รอยืนยัน</span>` : '';
  const joinNotice = (x, self) => !x.join_pending ? '' : self
    ? `<div class="notice warn">${icon('hourglass', 'i16')}<span>สมัครเรียบร้อยแล้ว · <b>รอเจ้าหน้าที่งานฝึกประสบการณ์ยืนยันการสมัคร</b> จึงลงเวลาได้</span></div>`
    : `<div class="notice warn in-joinnote">${icon('user-plus', 'i16')}<span><b>นักศึกษาสมัครเองด้วยรหัสสมัคร · รอยืนยัน</b> ตรวจข้อมูล กำหนดครูพี่เลี้ยง แล้วกดยืนยัน (ยังลงเวลาไม่ได้)</span>${Store.job('intern') ? `<button class="btn sm green" data-action="intern-confirm" data-id="${esc(x.id)}">${icon('check', 'i16')} ยืนยันการสมัคร</button>` : ''}</div>`;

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
        ${x.join_pending && Store.job('intern') ? `<label class="check full in-joincheck"><input type="checkbox" name="confirm_join" checked> ยืนยันการสมัคร (นักศึกษาสมัครเองด้วยรหัสสมัคร · ยืนยันแล้วลงเวลาได้)</label>` : ''}
        ${creating ? '' : `<label class="check full"><input type="checkbox" name="inactive"${x.active === false ? ' checked' : ''}> สิ้นสุดการฝึกแล้ว (นักศึกษาลงเวลาไม่ได้อีก)</label>`}
        ${canDocs() ? `<div class="field full in-docbox"><label>${icon('folder-open', 'i16')} เอกสารที่เกี่ยวข้อง (ไม่บังคับ) เช่น เอกสารส่งตัว · นักศึกษาเปิดดูได้ที่เมนู นิเทศ${x.id && docsOf(x.id).length ? ` · มีแล้ว ${docsOf(x.id).length} ไฟล์` : ''}</label>
          <div class="form-grid">${docFields('refer')}</div></div>` : ''}
      </div>`,
      onSubmit: async (v, form) => {
        const p = { ...v };
        delete p.inactive; delete p.confirm_join;
        if (x.id) { p.id = x.id; p.seen = x.updated_at; p.active = !form.inactive.checked; }
        if (p.phone && !/^0\d{9}$/.test(p.phone.replace(/\D/g, ''))) throw new Error('เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0');
        if (p.start_date && p.end_date && p.end_date < p.start_date) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่มฝึก');
        const id = await Store.saveIntern(p);
        if (x.join_pending && form.confirm_join && form.confirm_join.checked) await Store.internConfirm(x.id);
        const files = form.querySelector('#doc-files') && form.querySelector('#doc-files').files;
        if (files && files.length) {
          const iid = x.id || id;
          try { const n = await docUpload(iid, form.querySelector('#doc-kind').value, files); await Store.loadInterns(true); toast(`บันทึกแล้ว · แนบเอกสาร ${n} ไฟล์`); }
          catch (e) { await Store.loadInterns(true); App.render(); toast('บันทึกข้อมูลแล้ว แต่แนบเอกสารไม่สำเร็จ: ' + errText(e) + ' · เพิ่มอีกครั้งที่หน้ารายละเอียด'); return; }
        }
        App.render();
      },
    });
  }

  function checkDialog(kind) {
    const label = kind === 'in' ? 'ลงเวลามา' : 'ลงเวลากลับ';
    let geo = null, finding = null;
    const online = onlineDay(bkk());  // no location asked: the student may be at home (the database skips the area check that day)
    const d = UI.dialog({
      title: label, submitLabel: label, submitClass: kind === 'in' ? 'primary' : 'accent',
      body: `${camField('รูปตัวเองตอนนี้')}
        ${online ? `<div class="notice">${icon('monitor-smartphone', 'i16')}<span>วันนี้สอนออนไลน์ · ลงเวลาได้จากที่ไหนก็ได้ ระบบไม่ขอตำแหน่ง</span></div>`
          : '<div class="field full"><label>ตำแหน่ง</label><div class="ic-geo" id="ic-geo"><span class="muted small">กำลังหาตำแหน่ง…</span></div></div>'}
        <p class="muted small">ถ่ายรูปให้เห็นหน้าชัด · ระบบบันทึกรูป เวลา${online ? '' : ' และตำแหน่ง'}ให้ครูพี่เลี้ยงตรวจ · ลงได้วันละครั้ง</p>`,
      onSubmit: async () => {
        if (cam.empty()) throw new Error('ถ่ายรูปตัวเองจากกล้องก่อน');
        if (!geo && finding) await finding.catch(() => null);
        await Store.internCheck(kind, cam.blob(), geo);
        App.render();
      },
    });
    const cam = liveCam(d.form, label);
    const box = d.form.querySelector('#ic-geo');
    if (online || !box) return;
    const find = () => {
      box.innerHTML = '<span class="muted small">กำลังหาตำแหน่ง…</span>';
      finding = gps().then((g) => {
        geo = g;
        box.innerHTML = `<span class="badge ${g.acc <= 150 ? 'b-success' : 'b-warning'}">${icon('map-pin', 'i16')} ได้ตำแหน่งแล้ว · คลาดได้ ±${esc(g.acc)} ม.</span>
          ${g.acc > 150 ? '<div class="muted small">ยังไม่แม่นพอ (ต้องไม่เกิน 150 ม.) ออกไปที่โล่งแล้วหาใหม่</div>' : ''}
          <button type="button" class="btn ghost sm" data-geo>${icon('locate-fixed', 'i16')} หาตำแหน่งใหม่</button>`;
      }, (e) => {
        geo = null;
        box.innerHTML = `<span class="badge b-danger">${esc(e.message)}</span> <button type="button" class="btn ghost sm" data-geo>${icon('locate-fixed', 'i16')} หาตำแหน่งใหม่</button>`;
      }).finally(() => { if (window.lucide) lucide.createIcons(); });
      return finding;
    };
    box.addEventListener('click', (e) => { if (e.target.closest('[data-geo]')) find(); });
    find();
  }

  // one day: both pictures with time and place; the mentor / intern job picks มา / มาสาย / ขาด / ลา, or cancels only the arrival or the departure
  function dayDialog(id) {
    const d = (Store.internDays || []).find((y) => y.id === id);
    if (!d) return;
    const x = (Store.interns || []).find((y) => y.id === d.intern_id) || Store.intern || {};
    const can = canReview(x) && canDecide(x, d.day), mentorLate = canReview(x) && !can && d.day <= bkk();
    const side = (k, label) => {
      if (!d[k + '_at']) return `<div class="ic-side"><b>${esc(label)}</b><p class="muted small">ยังไม่ลงเวลา</p></div>`;
      const url = mapUrl(d[k + '_lat'], d[k + '_lng']);
      return `<div class="ic-side"><b>${esc(label)} · ${esc(timeTh(d[k + '_at']))}</b>
        ${d[k + '_photo'] ? UI.picImg('hr-intern', d[k + '_photo'], `class="ic-photo" alt="" title="รูปตอน${esc(label)}"`) : '<p class="muted small">ไม่มีรูป (ลงเวลาก่อนมีระบบถ่ายรูป)</p>'}
        <div>${flagBadge(d[k + '_flag'], d[k + '_dist'])}</div>
        ${d[k + '_acc'] != null ? `<div class="muted small">ตำแหน่งคลาดได้ ±${esc(d[k + '_acc'])} ม.</div>` : ''}
        <div class="ic-sidebtns">${url ? `<a class="btn sm blue" href="${esc(url)}" target="_blank" rel="noopener">${icon('map', 'i16')} ดูตำแหน่งบนแผนที่</a>` : ''}
        ${can ? `<button type="button" class="btn sm ghost" data-action="intern-void" data-id="${esc(d.id)}" data-kind="${k}">${icon('undo-2', 'i16')} ยกเลิกการลงเวลา${esc(label)}</button>` : ''}</div></div>`;
    };
    const warn = [d.in_flag, d.out_flag].includes('check') ? `<div class="notice warn">${icon('triangle-alert', 'i16')}<span>"ตรวจสอบพิกัด" = จุดที่ลงเวลาอยู่นอกวงกลมเล็กน้อย แต่อยู่ในระยะคลาดเคลื่อนของ GPS · ดูรูปและแผนที่ก่อนเช็ค</span></div>` : '';
    const vs = Array.isArray(d.voided) ? d.voided : [];
    const voided = vs.length ? `<details class="ic-voided"><summary>ยกเลิกการลงเวลาแล้ว ${vs.length} ครั้ง</summary><ul>${vs.map((v) => `<li>${v.kind === 'in' ? 'มา' : 'กลับ'} ${esc(timeTh(v.at))} · ยกเลิกโดย ${esc(v.name || '')} · ${esc(fmtDate(v.when, true))}${v.note ? ' · ' + esc(v.note) : ''}</li>`).join('')}</ul></details>` : '';
    const result = d.status ? `<div class="ic-markfoot"><span class="muted small">ผลการเช็ค ${stBadge(d)}${d.note ? ' · ' + esc(d.note) : ''} · โดย ${esc(d.ok_name || '')} · ${esc(fmtDate(d.ok_at, true))}</span>
        ${can ? `<button type="button" class="btn sm ghost" data-unmark>${icon('undo-2', 'i16')} ยกเลิกผลการเช็ค</button>` : ''}</div>` : (can ? '' : mentorLate ? `<p class="muted small">${esc(NOTE_TODAY)}</p>` : '<p class="muted small">รอครูพี่เลี้ยงเช็ค</p>');
    const dlg = UI.dialog({
      title: 'การลงเวลา · ' + (fullName(x) || 'นักศึกษา') + ' · ' + dateTh(d.day), size: 'lg', cancelLabel: 'ปิด',
      submitLabel: 'บันทึกผลการเช็ค', submitClass: 'green',
      body: `${warn}<div class="ic-two">${side('in', 'มา')}${side('out', 'กลับ')}</div>${voided}
        ${can ? `<div class="ic-markbox">${markField(d)}</div>` : ''}${result}`,
      onSubmit: can ? async (v) => { await Store.internMark(d.intern_id, d.day, v.status, v.note); App.render(); } : undefined,
    });
    bindUnmark(dlg, d.intern_id, d.day);
    UI.hydratePhotos(dlg.form);
  }

  // the school pin + radius (intern job). Leaflet + OpenStreetMap tiles, loaded only when this dialog opens.
  let leaflet = null;
  const loadLeaflet = () => leaflet || (leaflet = new Promise((res, rej) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='; css.crossOrigin = '';
    document.head.appendChild(css);
    const sc = document.createElement('script');
    sc.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; sc.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='; sc.crossOrigin = '';
    sc.onload = () => res(window.L); sc.onerror = () => { leaflet = null; rej(new Error('โหลดแผนที่ไม่สำเร็จ')); };
    document.head.appendChild(sc);
  }));
  async function siteDialog() {
    const s = await Store.loadInternSite(true);
    const c = s || { lat: 14.0716, lng: 100.6107, radius: 200 }; // first view only (Khlong Luang); nothing is saved until the admin pins the school
    const dlg = UI.dialog({
      title: 'พื้นที่ลงเวลาของนักศึกษา', size: 'lg', submitLabel: 'บันทึกพื้นที่',
      body: `<p class="muted small">แตะบนแผนที่ (หรือลากหมุด) ตรงกลางโรงเรียน แล้วตั้งรัศมี · นักศึกษาลงเวลาได้เมื่ออยู่ในวงกลม (GPS ในอาคารคลาดได้ 20–100 ม. แนะนำ 200–300 ม.)</p>
        <div class="ic-map" id="ic-map"><span class="muted small">กำลังโหลดแผนที่…</span></div>
        <div class="form-grid">
          <div class="field"><label>ละติจูด</label><input class="input" name="lat" type="number" step="any" min="5" max="21" required value="${s ? esc(s.lat) : ''}"></div>
          <div class="field"><label>ลองจิจูด</label><input class="input" name="lng" type="number" step="any" min="97" max="106" required value="${s ? esc(s.lng) : ''}"></div>
          <div class="field"><label>รัศมี (เมตร)</label><input class="input" name="radius" type="number" min="50" max="2000" step="10" required value="${esc(c.radius)}"></div>
          <div class="field"><label class="sr-only">ตำแหน่งของฉัน</label><button type="button" class="btn secondary" id="ic-here">${icon('locate-fixed', 'i16')} ใช้ตำแหน่งที่ฉันยืนอยู่</button></div>
        </div>
        ${s ? `<p class="muted small">ตั้งล่าสุดโดย ${esc(s.by_name || '')} · ${esc(fmtDate(s.updated_at, true))}</p>
          <div><button type="button" class="btn ghost sm" id="ic-clear">${icon('map-pin-off', 'i16')} ยกเลิกพื้นที่ (ลงเวลาได้ทุกที่)</button></div>` : ''}`,
      onSubmit: async (v) => { await Store.setInternSite(Number(v.lat), Number(v.lng), Number(v.radius)); App.render(); },
    });
    const f = dlg.form;
    const clear = f.querySelector('#ic-clear');
    if (clear) clear.addEventListener('click', async () => {
      if (!(await UI.confirm('ยกเลิกพื้นที่ลงเวลา? นักศึกษาจะลงเวลาได้ทุกที่ (ยังต้องถ่ายรูป)', { title: 'ยกเลิกพื้นที่', ok: 'ยกเลิกพื้นที่', tone: 'warn' }))) return;
      await Store.setInternSite(null, null, null); dlg.close(); toast('ยกเลิกพื้นที่แล้ว'); App.render();
    });
    let map = null, pin = null, ring = null;
    const draw = () => {
      const lat = Number(f.lat.value), lng = Number(f.lng.value), r = Number(f.radius.value) || 200;
      if (!map || !f.lat.value || !f.lng.value || !isFinite(lat) || !isFinite(lng)) return;
      if (!pin) { pin = window.L.marker([lat, lng], { draggable: true }).addTo(map); pin.on('dragend', () => { const p = pin.getLatLng(); set(p.lat, p.lng, false); }); } else pin.setLatLng([lat, lng]);
      if (!ring) ring = window.L.circle([lat, lng], { radius: r, color: '#A60000', weight: 2, fillOpacity: 0.12 }).addTo(map); else { ring.setLatLng([lat, lng]); ring.setRadius(r); }
    };
    const set = (lat, lng, pan) => { f.lat.value = lat.toFixed(6); f.lng.value = lng.toFixed(6); draw(); if (pan && map) map.setView([lat, lng], 17); };
    ['lat', 'lng', 'radius'].forEach((n) => f[n].addEventListener('input', draw));
    f.querySelector('#ic-here').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { const g = await gps(); set(g.lat, g.lng, true); toast(`ได้ตำแหน่งแล้ว (คลาดได้ ±${g.acc} ม.)`); } catch (err) { toast(err.message); } finally { b.disabled = false; }
    });
    try {
      const L = await loadLeaflet();
      const el = f.querySelector('#ic-map');
      if (!el || !el.isConnected) return;
      el.innerHTML = '';
      map = L.map(el).setView([c.lat, c.lng], s ? 17 : 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
      map.on('click', (e) => set(e.latlng.lat, e.latlng.lng, false));
      draw();
      setTimeout(() => map.invalidateSize(), 60);
    } catch (err) {
      const el = f.querySelector('#ic-map');
      if (el) el.innerHTML = `<span class="muted small">${esc(err.message)} · กรอกพิกัดเอง หรือกด "ใช้ตำแหน่งที่ฉันยืนอยู่"</span>`;
    }
  }

  function importDialog() {
    let checked = null;
    const sample = 'นางสาว|สมหญิง|รักเรียน|แพร|somying@example.com|0812345678|ม.ตัวอย่าง|ภาษาไทย|2569|2|3/11/2569|26/2/2570|ชื่อ สกุลครูพี่เลี้ยง|อ.นิเทศ ตัวอย่าง|ภาษาไทย ม.1/1';
    const dlg = UI.dialog({
      title: 'นำเข้านักศึกษาหลายคน', size: 'lg', submitLabel: 'นำเข้า', submitClass: 'green',
      body: `<div class="tabs ii-tabs" role="tablist"><button type="button" class="tab on" data-ii="paste" role="tab">วางข้อความ</button><button type="button" class="tab" data-ii="file" role="tab">ไฟล์ Excel</button></div>
        <div data-ii-pane="paste">
          <div class="notice">${icon('info', 'i16')}<span>บรรทัดละ 1 คน เรียงช่อง: <b>${IMPORT.map(([, l]) => esc(l)).join(' - ')}</b><br>
            คั่นด้วย <b>-</b> หรือ <b>|</b> หรือก๊อปแถวจาก Excel มาวางตรง ๆ ก็ได้ · ใส่แค่ คำนำหน้า-ชื่อ-สกุล ก็พอ ช่องท้าย ๆ เว้นได้<br>
            ถ้าคั่นด้วย <b>-</b> ให้เขียนวันที่แบบ <b>15/1/2569</b> และเบอร์โทรเป็นตัวเลขติดกัน (อีเมลหรือนามสกุลที่มีขีด ให้คั่นด้วย <b>|</b> แทน)</span></div>
          <div class="field full"><label>ข้อความ</label><textarea class="textarea ii-text" name="text" rows="7" placeholder="${esc('นางสาว-สมหญิง-รักเรียน-แพร\nนาย-สมชาย-ใจดี')}"></textarea></div>
          <p class="muted small">ตัวอย่างครบทุกช่อง: <code class="ii-code">${esc(sample)}</code></p>
        </div>
        <div data-ii-pane="file" hidden>
          <div class="notice">${icon('info', 'i16')}<span>แถวหัวตารางใช้ชื่อ: ${IMPORT.map(([, l]) => esc(l)).join(' · ')} (หรือคอลัมน์เดียว "ชื่อ-สกุล") ไม่ต้องเรียงตามลำดับ</span></div>
          <p><button type="button" class="btn sm secondary" data-tpl>${icon('file-down', 'i16')} ดาวน์โหลดแม่แบบ Excel</button></p>
          <div class="field full"><label>ไฟล์ .xlsx / .xls / .csv</label><input class="input" type="file" name="file" accept=".xlsx,.xls,.csv"></div>
        </div>
        <p><button type="button" class="btn blue" data-check>${icon('list-checks', 'i16')} ตรวจข้อมูล</button></p>
        <div id="ii-pre"></div>`,
      onSubmit: async () => {
        if (!checked) await run();
        if (!checked || !checked.rows.length) throw new Error('ยังไม่มีแถวที่นำเข้าได้ · กด "ตรวจข้อมูล" ก่อน');
        const send = checked.rows.map(({ mentorOk, ...o }) => o);
        const r = await Store.importInterns(send);
        const skip = r.skipped.length + checked.problems.length;
        toast(`เพิ่มนักศึกษา ${r.added} คน${skip ? ' · ข้าม ' + skip + ' แถว' : ''}${r.no_mentor ? ' · ไม่พบครูพี่เลี้ยง ' + r.no_mentor + ' คน (เลือกเองที่ปุ่มแก้ไข)' : ''}`, skip || r.no_mentor ? 'info' : 'ok');
        App.render();
      },
    });
    const f = dlg.form, pre = f.querySelector('#ii-pre');
    let mode = 'paste';
    f.querySelectorAll('[data-ii]').forEach((b) => b.addEventListener('click', () => {
      mode = b.dataset.ii; checked = null; pre.innerHTML = '';
      f.querySelectorAll('[data-ii]').forEach((x) => x.classList.toggle('on', x === b));
      f.querySelectorAll('[data-ii-pane]').forEach((p) => { p.hidden = p.dataset.iiPane !== mode; });
    }));
    f.text.addEventListener('input', () => { checked = null; });
    f.file.addEventListener('change', () => { checked = null; run(); });
    f.querySelector('[data-tpl]').addEventListener('click', async () => {
      const X = await UI.loadXlsx(), wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([IMPORT.map(([, l]) => l), sample.split('|')]), 'นักศึกษาฝึกประสบการณ์');
      X.writeFile(wb, 'แม่แบบ-นักศึกษาฝึกประสบการณ์.xlsx');
    });
    async function run() {
      try {
        const list = mode === 'file' ? (f.file.files[0] ? parseSheet(await UI.readSheet(f.file.files[0], true)) : []) : parseText(f.text.value);
        if (!list.length) throw new Error(mode === 'file' ? 'เลือกไฟล์ก่อน' : 'วางข้อความก่อน');
        if (list.length > 600) throw new Error('นำเข้าได้ครั้งละไม่เกิน 600 คน');
        await Promise.all([Store.loadInterns(), Store.loadPeople()]);
        checked = checkImport(list, Store.interns || [], Store.people || []);
        const noM = checked.rows.filter((o) => !o.mentorOk).length;
        pre.innerHTML = `<div class="notice ${checked.problems.length ? 'warn' : 'success'}">${icon('file-check', 'i16')}<span>พบ ${list.length} แถว · นำเข้าได้ <b>${checked.rows.length}</b> คน${checked.problems.length ? ` · ข้าม ${checked.problems.length} แถว` : ''}${noM ? ` · ไม่พบครูพี่เลี้ยง ${noM} คน (จะเว้นว่าง)` : ''}</span></div>
          <div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>แถว</th><th>ชื่อ - สกุล</th><th>มหาวิทยาลัย / สาขา</th><th>ช่วงฝึก</th><th>ครูพี่เลี้ยง</th><th>ผลตรวจ</th></tr></thead><tbody>
          ${checked.problems.map((p) => `<tr><td class="num">${esc(p.row)}</td><td>${esc(p.name || '—')}</td><td colspan="3"></td><td><span class="badge b-danger">ข้าม · ${esc(p.reason)}</span></td></tr>`).join('')}
          ${checked.rows.map((o) => `<tr><td class="num">${esc(o.row)}</td><td><b>${esc(((o.prefix || '') + o.first_name + ' ' + (o.last_name || '')).trim())}</b>${o.nick ? ` <span class="muted">(${esc(o.nick)})</span>` : ''}</td>
            <td>${esc([o.university, o.major].filter(Boolean).join(' · ') || '—')}</td><td class="nowrap">${o.start_date || o.end_date ? esc(dateTh(o.start_date || null)) + ' – ' + esc(dateTh(o.end_date || null)) : '—'}</td>
            <td>${o.mentor ? esc(o.mentor) + (o.mentorOk ? '' : ' <span class="badge b-warning">ไม่พบในทะเบียน</span>') : '—'}</td><td><span class="badge b-success">นำเข้าได้</span></td></tr>`).join('')}
          </tbody></table></div>`;
      } catch (e) { checked = null; pre.innerHTML = `<div class="notice danger">${icon('circle-alert', 'i16')}<span>${esc(errText(e))}</span></div>`; }
      if (window.lucide) lucide.createIcons();
    }
    f.querySelector('[data-check]').addEventListener('click', run);
  }

  async function exportXlsx() {
    const X = await UI.loadXlsx();
    await Promise.all([Store.loadInterns(true), Store.loadPeople()]);
    const rows = Store.interns.map((x) => ({
      'คำนำหน้า': x.prefix || '', 'ชื่อ': x.first_name, 'นามสกุล': x.last_name || '', 'ชื่อเล่น': x.nick || '', 'มหาวิทยาลัย': x.university || '', 'สาขาวิชา': x.major || '',
      'ปีการศึกษา': x.year || '', 'ภาคเรียน': x.term || '', 'วันเริ่มฝึก': x.start_date || '', 'วันสิ้นสุด': x.end_date || '', 'ครูพี่เลี้ยง': mentorName(x), 'อาจารย์นิเทศ': x.supervisor || '',
      'วิชา / ห้องที่สอน': x.subjects || '', 'เบอร์โทร': phoneFmt(x.phone), 'อีเมล': x.email || '', 'วันที่มาฝึก': days(x.id).filter((d) => d.in_at).length, 'มาสาย (วัน)': days(x.id).filter((d) => d.status === 'late').length, 'ขาด (วัน)': days(x.id).filter((d) => d.status === 'absent').length, 'ลา (วัน)': days(x.id).filter((d) => d.status === 'leave').length, 'รอเช็ค (วัน)': days(x.id).filter((d) => !d.status).length,
      'สถานะ': x.active ? 'กำลังฝึก' : 'สิ้นสุดการฝึกแล้ว',
    }));
    const dayRows = Store.internDays.filter(isLive).map((d) => { const x = Store.interns.find((y) => y.id === d.intern_id); return { 'นักศึกษา': fullName(x), 'วันที่': d.day, 'มา': timeTh(d.in_at), 'พื้นที่ (มา)': d.in_flag ? FLAG[d.in_flag][1] : '', 'ระยะ (มา) ม.': d.in_dist ?? '', 'กลับ': timeTh(d.out_at), 'พื้นที่ (กลับ)': d.out_flag ? FLAG[d.out_flag][1] : '', 'ระยะ (กลับ) ม.': d.out_dist ?? '', 'ผลการเช็ค': d.status ? STATUS[d.status][1] : 'รอเช็ค', 'หมายเหตุ': d.note || '', 'เช็คโดย': d.ok_name || '' }; });
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ 'ชื่อ': '' }]), 'นักศึกษาฝึกประสบการณ์');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(dayRows.length ? dayRows : [{ 'นักศึกษา': '' }]), 'การลงเวลา');
    X.writeFile(wb, `ฝึกประสบการณ์วิชาชีพ-${bkk()}.xlsx`);
  }

  // temporary password (20 Dec 2026, user: staff wanted to see / change a student teacher's password; a stored password cannot be read).
  // The database writes a random THK-XXXXXX, ends the student's sessions and returns it once; the student sets an own one at the next sign-in.
  function tempPwDialog(x) {
    if (!x || !x.user_id) return;
    const u = Store.user ? Store.user() : null;
    UI.dialog({ title: 'ตั้งรหัสผ่านชั่วคราว', size: 'sm', submitLabel: 'ตั้งรหัสผ่านชั่วคราว', submitClass: 'amber',
      body: `<div class="notice info">${icon('info', 'i16')}<span>รหัสผ่านเดิมของ <b>${esc(fullName(x))}</b> ดูไม่ได้ (ระบบเก็บแบบเข้ารหัส) · ระบบจะสุ่มรหัสใหม่ใช้ได้ 24 ชั่วโมง น้องจะถูกออกจากระบบทุกเครื่อง และเข้าครั้งถัดไปต้องตั้งรหัสของตัวเอง</span></div>
        <div class="field"><label>ยืนยันด้วยรหัสผ่านของคุณ <span class="req">*</span></label><input class="input" type="password" name="password" required autocomplete="current-password">
        <span class="help">รหัสผ่านที่คุณใช้เข้าสู่ระบบ${u && u.email ? ' (' + esc(u.email) + ')' : ''} · บันทึกในประวัติ (ไม่บันทึกรหัสของน้อง)</span></div>
        <div data-pw-err></div>`,
      onSubmit: async (v, form) => {
        const err = (m) => { form.querySelector('[data-pw-err]').innerHTML = `<div class="notice danger">${icon('circle-alert', 'i16')}<span>${esc(m)}</span></div>`; UI.refreshIcons(); form.password.value = ''; form.password.focus(); return false; };
        let r;
        try { r = await Store.internTempPassword(x.id, v.password); } catch (e) { return err(errText(e)); }
        if (r && r.result === 'bad_password') return err('รหัสผ่านของคุณไม่ถูกต้อง · ผิดครบ 5 ครั้งใน 15 นาที จะทำไม่ได้ชั่วคราว');
        if (r && r.result === 'locked') return err('กรอกรหัสผ่านผิดหลายครั้ง · ลองใหม่ในอีก 15 นาที');
        if (!r || r.result !== 'ok' || !r.password) return err('ตั้งรหัสไม่สำเร็จ');
        setTimeout(() => tempPwShow(x, r), 0);
      } });
  }
  function tempPwShow(x, r) {
    const until = new Date(r.until).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' });
    UI.dialog({ title: 'รหัสผ่านชั่วคราว', size: 'sm',
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn primary" data-pw-copy>${icon('copy', 'i16')} คัดลอก</button>`,
      body: `<p>ของ <b>${esc(fullName(x))}</b>${x.email ? ` · ${esc(x.email)}` : ''}</p>
        <div class="temp-pw" id="in-temp-pw">${esc(r.password)}</div>
        <div class="notice warn">${icon('triangle-alert', 'i16')}<span>แสดงครั้งเดียว ปิดหน้าต่างแล้วดูอีกไม่ได้ · ใช้ได้ถึง ${esc(until)} น. · บอกน้องโดยตรง ไม่ส่งในกลุ่ม · น้องเข้าระบบแล้วต้องตั้งรหัสของตัวเองทันที</span></div>` });
    const d = document.querySelector('.dialog');
    const b = d && d.querySelector('[data-pw-copy]');
    if (b) b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(r.password); toast('คัดลอกแล้ว'); } catch (e) { toast('เลือกรหัสแล้วกดคัดลอกเอง'); } });
  }

  const ACTIONS = {
    'intern-new': () => internDialog(null),
    'intern-edit': (b) => internDialog((Store.interns || []).find((x) => x.id === b.dataset.id)),
    'intern-delete': (b) => {
      const x = (Store.interns || []).find((y) => y.id === b.dataset.id);
      if (!x) return;
      UI.deleteDialog({ title: 'ลบนักศึกษาฝึกประสบการณ์', text: `ลบ <b>${esc(fullName(x))}</b> พร้อมการลงเวลาทั้งหมด? · กู้คืนได้ภายใน 30 วันที่ ทะเบียนบุคลากร → ที่ลบไว้`,
        run: (pw) => Store.deleteIntern(x.id, pw), onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว · กู้คืนได้ภายใน 30 วัน'); App.go('#/intern'); } else toast('ลบไม่สำเร็จ: ' + r); } });
    },
    'intern-temp-pw': (b) => tempPwDialog((Store.interns || []).find((y) => y.id === b.dataset.id)),
    'intern-export': () => exportXlsx(),
    'intern-report-print': () => printSheet(reportHtml(lastReport.type, lastReport.list)),
    'intern-report-xlsx': () => reportXlsx(lastReport.type, lastReport.list).catch((e) => toast('ส่งออกไม่สำเร็จ: ' + errText(e))),
    'intern-import': () => importDialog(),
    'intern-in': () => checkDialog('in'),
    'intern-out': () => checkDialog('out'),
    'intern-day-view': (b) => dayDialog(b.dataset.id),
    'intern-cal-day': (b) => calDayDialog(b.dataset.day),
    'intern-photo': () => photoDialog(),
    'intern-photo-view': () => photoView(),
    'intern-score': () => scoreDialog(),
    'intern-site': () => siteDialog(),
    'intern-win': (b) => winDialog(b.dataset.id),
    'intern-leave-new': () => leaveDialog(),
    'intern-leave-edit': (b) => leaveDialog(b.dataset.id),
    'intern-leave-file': (b) => leaveFile(b.dataset.path),
    'intern-leave-approve': (b) => leaveAct(b.dataset.id, 'approve'),
    'intern-leave-reject': (b) => leaveAct(b.dataset.id, 'reject'),
    'intern-leave-cancel': (b) => leaveAct(b.dataset.id, 'cancel'),
    'intern-fix-new': () => fixDialog(),
    'intern-fix-present': (b) => fixAct(b.dataset.id, 'present'),
    'intern-fix-late': (b) => fixAct(b.dataset.id, 'late'),
    'intern-fix-reject': (b) => fixAct(b.dataset.id, 'reject'),
    'intern-fix-cancel': (b) => fixAct(b.dataset.id, 'cancel'),
    'intern-fix-delete': (b) => {
      const f = (Store.internFixes || []).find((y) => y.id === b.dataset.id);
      if (!f) return;
      UI.deleteDialog({ title: 'ลบคำขอลงเวลาย้อนหลัง', text: `ลบคำขอที่ยกเลิกแล้ว วันที่ <b>${esc(dateTh(f.day))}</b>? · กู้คืนได้ภายใน 30 วันโดยผู้รับผิดชอบงานฝึกประสบการณ์ (ทะเบียนบุคลากร → ที่ลบไว้)`,
        run: (pw) => Store.internFixDelete(f.id, pw), onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว · กู้คืนได้ภายใน 30 วัน'); App.render(); } else toast('ลบไม่สำเร็จ: ' + r); } });
    },
    'intern-ded-new': (b) => dedDialog(b.dataset.intern),
    'intern-ded-cancel': (b) => dedCancel(b.dataset.id),
    'intern-eval-new': (b) => evalDialog(b.dataset.intern),
    'intern-eval-edit': (b) => { const e = (Store.internEvals || []).find((y) => y.id === b.dataset.id); if (e) evalDialog(e.intern_id, e.id); },
    'intern-eval-cancel': (b) => evalCancel(b.dataset.id),
    'intern-mark': (b) => markDialog(b.dataset.intern, b.dataset.day),
    'intern-void': (b) => voidDialog(b.dataset.id, b.dataset.kind),
    'intern-bell': () => bellDialog(),
    'intern-help': () => helpDialog(),
    'intern-help-reply': (b) => replyDialog(b.dataset.id),
    'intern-news-new': () => newsEditDialog(null),
    'intern-news-edit': (b) => newsEditDialog(b.dataset.id),
    'intern-news-hide': (b) => newsHide(b.dataset.id),
    'intern-tt-cell': (b) => ttCellDialog(b.dataset.intern, Number(b.dataset.day), Number(b.dataset.period)),
    'intern-tt-pick': (b) => ttPickDialog(b.dataset.intern),
    'intern-doc-add': (b) => docDialog(b.dataset.intern),
    'intern-shared-new': () => sharedDialog(),
    'intern-shared-edit': (b) => sharedDialog(b.dataset.id),
    'intern-shared-del': (b) => sharedDel(b.dataset.id),
    'intern-docs-more': (b) => docsMore(b),
    'intern-tt-clear': (b) => ttClear(b.dataset.intern),
    'intern-doc-del': (b) => docDel(b.dataset.id),
    'intern-ev-new': () => evDialog(null, null),
    'intern-ev-edit': (b) => (b.dataset.src ? evDialog(null, b.dataset.src) : evDialog((Store.internEvents || []).find((e) => e.id === b.dataset.id), null)),
    'intern-ev-hide': (b) => evHide(b.dataset.src),
    'intern-ev-del': (b) => evDel(b.dataset.id),
    'intern-ev-day': (b) => evDayDialog(b.dataset.day),
    'intern-confirm': (b) => confirmJoin(b.dataset.id),
    'intern-code-new': () => codeDialog(null),
    'intern-code-edit': (b) => codeDialog((Store.internCodes || []).find((c) => c.id === b.dataset.id)),
    'intern-code-qr': (b) => { const c = (Store.internCodes || []).find((y) => y.id === b.dataset.id); if (c) qrDialog(c); },
    'intern-code-toggle': async (b) => { const c = (Store.internCodes || []).find((y) => y.id === b.dataset.id); if (!c) return;
      if (c.active && !(await UI.confirm(`ปิดรหัส ${c.code}? นักศึกษาจะสมัครด้วยรหัสนี้ไม่ได้ (เปิดใหม่ได้)`, { title: 'ปิดรหัสสมัคร', ok: 'ปิดรหัส', tone: 'warn' }))) return;
      await Store.internCodeSave({ id: c.id, label: c.label, year: c.year, term: c.term, start_date: c.start_date, end_date: c.end_date, expires: expDay(c) < bkk() ? bkk() : expDay(c), max_uses: c.max_uses, active: !c.active });
      await Store.loadInterns(true); App.render(); toast(c.active ? 'ปิดรหัสแล้ว' : 'เปิดรหัสแล้ว'); },
  };

  const lib = { winOf, fullName, dateTh, timeTh, inPeriod, weekend, isHoliday, leavesOf, evalsOf, days, hmNow, unrecorded, scoreOfId, num1, EVAL_ITEMS, termText, mentorName };
  window.Intern = { page, ACTIONS, viewOf, updateBell, lib, _test: { onlineDay, moreList, docShown, DOC_STEP, docsTab, sharedRow, sharedFor, reaches, reachList, audText, audHtml, audValue, ttClear, eventsCard, evRow, evDay, evMonth, EV_KIND, calHtml, reqTab, pendingReqs, fixRow, leaveRow, FIX_NEW, FIX_KIND, codesTab, codeBody, codeState, expDay, joinUrl, joinBadge, joinNotice, docSection, docRow, docTitle, docsOf, DOC_KIND, photoView, photoDialog, WIN, winOf, winCard, inWin, hmNow, todayCard, fixSection, fixBounds, fixTimes, fixesOf, ttHtml, ttCard, ttTable, ttUsed, ttRow, bellItems, bellCount, markSeen, bellHtml, newsFull, newsPic, helpTab, newsTab, canReply, selfView, viewOf, viewTitle, histRange, checkinHistory, helpCard, heroHtml, dedSection, evalSection, EVAL_ITEMS, canDeduct, canCancelDed, canEditEval, canCancelEval, leaveSection, leaveBounds, leaveFilesHtml, canDecideLeave, canDecide, scoreRing, unrecorded, reportHtml, reportSheets, isHoliday, ownCal, staffCal, calHtml, monthOf, shiftM, expected, stBadge, markField, isLive, STATUS, avatar, addDays, inPeriod, termText, flagBadge, mapUrl, dayCell, parseText, parseSheet, checkImport, splitName, IMPORT } };
})();
