/* TK HR — เว็บกลุ่มบริหารงานบุคคล: sign-in, routes and pages (round 1: home, my data, staff registry, rights).
   Every value from the database or the user goes through esc() before it is put in HTML. Hiding a button is never the
   protection: the database functions check every right again. */
(function () {
  const { esc, icon, fmtDate, toast, refreshIcons } = UI;
  const gateEl = document.getElementById('gate');
  const shell = document.querySelector('.shell');
  const content = document.getElementById('content');

  const { STAFF_TYPES, fyOf, retireFY, isoDate, typeKey, phoneDigits } = HR;
  const yearsSince = (d) => HR.yearsSince(d);
  const RANKS = ['ครูผู้ช่วย', 'ครู', 'ครูชำนาญการ', 'ครูชำนาญการพิเศษ', 'ครูเชี่ยวชาญ', 'ครูเชี่ยวชาญพิเศษ', 'รองผู้อำนวยการชำนาญการ', 'รองผู้อำนวยการชำนาญการพิเศษ', 'รองผู้อำนวยการเชี่ยวชาญ', 'ผู้อำนวยการชำนาญการพิเศษ', 'ผู้อำนวยการเชี่ยวชาญ'];
  const DEPTS = ['กลุ่มสาระการเรียนรู้ภาษาไทย', 'กลุ่มสาระการเรียนรู้คณิตศาสตร์', 'กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี', 'กลุ่มสาระการเรียนรู้สังคมศึกษา ศาสนา และวัฒนธรรม', 'กลุ่มสาระการเรียนรู้สุขศึกษาและพลศึกษา', 'กลุ่มสาระการเรียนรู้ศิลปะ', 'กลุ่มสาระการเรียนรู้การงานอาชีพ', 'กลุ่มสาระการเรียนรู้ภาษาต่างประเทศ', 'กิจกรรมพัฒนาผู้เรียน', 'ฝ่ายบริหาร', 'ธุรการ / การเงิน / พัสดุ'];
  const PREFIXES = ['นาย', 'นาง', 'นางสาว', 'ว่าที่ร้อยตรี', 'ว่าที่ร้อยตรีหญิง', 'ดร.'];
  const ROLE_TH = { hr_admin: 'ผู้ดูแลเว็บ TK HR', hr_approver: 'ผู้อนุมัติ (ผอ. / รองฯ)' };
  const SL_ROLE = { teacher: 'ครู', inspector: 'สารวัตรนักเรียน', grade_head: 'หัวหน้าระดับ', counselor: 'ครูแนะแนว', admin: 'ผู้ดูแล Student Life', executive: 'ผู้บริหาร' };
  const STUDENT_LIFE = 'https://student69-debug.github.io/Student-Affairs---Thk/';

  /* ---------------------------------------------------------------- small helpers */
  const fullName = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const deptOf = (p) => (p ? p.dept || p.dept_acad || '' : '');  // registry dept, else THK-Academic's learning area (Store.withAcadDept)
  const today = () => new Date();
  const be = (y) => (y ? y + 543 : '');
  const dateTh = (d) => (d ? fmtDate(d + 'T00:00:00') : '—');
  const phoneFmt = (p) => (p && /^0\d{9}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}` : p || '');
  function stat(ic, label, val, unit, tone, hint, href, on) {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="card stat${href ? ' link' : ''}${on ? ' on' : ''}"${href ? ` href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone || ''}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(val)}<small> ${esc(unit)}</small></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</${tag}>`;
  }
  const opts = (list, cur, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const datalist = (id, list) => `<datalist id="${id}">${list.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;
  const errText = (e) => (e && e.message) || String(e);
  // Supabase Auth answers in English; the common ones in Thai (20 Dec 2026: "For security purposes, you can only request this after n seconds" on ลืมรหัสผ่าน)
  function authText(e) {
    const t = errText(e), n = (t.match(/after (\d+) seconds?/i) || [])[1];
    if (n) return `ขอลิงก์ได้อีกครั้งในอีก ${n} วินาที (ระบบกันการกดซ้ำ) · ลิงก์ที่ส่งไปก่อนหน้านี้ยังใช้ได้ ดูในกล่องจดหมายและจดหมายขยะ`;
    if (/rate limit|too many/i.test(t)) return 'ขอบ่อยเกินไป ระบบจำกัดจำนวนอีเมลต่อชั่วโมง · ลองใหม่ภายหลัง หรือติดต่อผู้ดูแลเว็บ TK HR';
    if (/should be different|same as the old|new password should/i.test(t)) return 'รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม';
    if (/pwned|leaked|compromised|breach/i.test(t)) return 'รหัสผ่านนี้เคยหลุดในอินเทอร์เน็ต ระบบไม่ให้ใช้ · เลือกรหัสใหม่';
    if (/weak|at least|characters|too short/i.test(t)) return 'รหัสผ่านง่ายหรือสั้นเกินไป · ใช้อย่างน้อย 8 ตัว ผสมตัวอักษรและตัวเลข';
    if (/reauthenticat|nonce/i.test(t)) return 'ต้องยืนยันตัวตนใหม่ · ออกจากระบบ แล้วใช้ "ลืมรหัสผ่าน?" ที่หน้าเข้าสู่ระบบ';
    if (/session/i.test(t) && /missing|expired|not found/i.test(t)) return 'ลิงก์หมดอายุหรือถูกใช้ไปแล้ว · ขอลิงก์ใหม่ที่ "ลืมรหัสผ่าน?"';
    return t;
  }
  // "ลืมรหัสผ่าน?" waits 60 s between requests (Supabase allows one e-mail a minute per address); kept per tab so a reload does not reset it
  const RESET_WAIT = 60;
  const resetLeft = () => { let u = 0; try { u = Number(sessionStorage.getItem('hr-reset-until')) || 0; } catch (e) { /* */ } return Math.max(0, Math.ceil((u - Date.now()) / 1000)); };
  const resetHold = (s) => { try { sessionStorage.setItem('hr-reset-until', String(Date.now() + s * 1000)); } catch (e) { /* */ } };

  /* ---------------------------------------------------------------- routes */
  function parse() {
    const h = location.hash || '#/';
    const [path, qs] = h.slice(1).split('?');
    return { path: path || '/', q: Object.fromEntries(new URLSearchParams(qs || '')) };
  }
  const go = (h) => { if (location.hash === h) render(); else location.hash = h; };

  // menu = the 5 modules of js/modules.js; built jobs open their page, the others the "กำลังพัฒนา" page
  const itemHref = (it) => (it.route ? '#/' + it.route : '#/soon?k=' + it.k);
  const curKey = (cur, q) => (cur === 'dev' ? 'develop' : cur === 'soon' ? q.k : cur === 'r' ? (Records.JOBS[q.k] ? q.k : Object.keys(Records.JOBS).find((j) => Records.JOBS[j].some(([k]) => k === q.k))) : cur);
  function navLink(href, ic, l, on, soon) {
    return `<a href="${esc(href)}" class="${on ? 'active' : ''}${soon ? ' soon' : ''}"${on ? ' aria-current="page"' : ''}>${icon(ic, 'i16')}<span>${esc(l)}</span>${soon ? '<span class="sr-only"> (เร็ว ๆ นี้)</span>' : ''}</a>`;
  }
  // menu search (user, 15 Dec 2026): filters the menu as you type; Thai text, spaces ignored
  let navQ = '';
  function filterNav(nav) {
    const t = navQ.replace(/\s+/g, '').toLowerCase();
    let any = false;
    nav.querySelectorAll('.nav-grp').forEach((g) => {
      const head = g.querySelector('.nav-label').textContent.replace(/\s+/g, '').toLowerCase();
      let n = 0;
      g.querySelectorAll('a').forEach((a) => { const ok = !t || head.includes(t) || a.textContent.replace(/\s+/g, '').toLowerCase().includes(t); a.hidden = !ok; if (ok) n++; });
      g.hidden = !n; if (n) any = true;
    });
    const none = nav.querySelector('.nav-none'); if (none) none.hidden = any || !t;
  }
  function drawNav(path, q) {
    const cur = path.split('/')[1] || '';
    const key = curKey(cur, q);
    const nav = document.getElementById('nav');
    // student teacher: one screen per view (16 Dec 2026); unknown v = home (Intern.viewOf = the one rule), used for the sidebar AND the bar
    const iv = Store.isIntern() ? Intern.viewOf(q) : null;
    if (iv) {
      nav.innerHTML = `<div class="nav-label">ฝึกประสบการณ์วิชาชีพ</div>` + navLink('#/intern', 'house', 'หน้าแรก', iv === 'home') + navLink('#/intern?v=checkin', 'scan-face', 'ลงเวลา', iv === 'checkin') +
        navLink('#/intern?v=cal', 'calendar-days', 'ปฏิทิน', iv === 'cal') + navLink('#/intern?v=work', 'briefcase-business', 'ภาระงานเพิ่มเติม', iv === 'work') + navLink('#/intern?v=eval', 'clipboard-check', 'นิเทศ', iv === 'eval');
    } else {
      // TK Life asked (17 Dec 2026): back to TK Life's department chooser, like THK-Academic / TK-ONE (staff only: student teachers use TK HR alone)
      nav.innerHTML = `<a href="../TK-Life/" class="nav-hub" title="กลับไปหน้าเลือกฝ่าย (TK Life)">${icon('arrow-left', 'i16')}<span>กลับไปหน้าเลือกฝ่าย</span></a>` + navLink('#/', 'house', 'หน้าแรก', cur === '') +
        `<div class="nav-search" role="search"><span aria-hidden="true">${icon('search', 'i16')}</span><input type="search" id="nav-q" placeholder="ค้นหาเมนู" aria-label="ค้นหาเมนู" autocomplete="off" value="${esc(navQ)}"></div>` +
        HRMods.MODULES.map((m) => {
          const items = m.items.filter((it) => HRMods.visible(it) && Store.menuAllowed(it.k));
          return items.length ? `<div class="nav-grp"><div class="nav-label">${esc(m.title)}</div>` + items.map((it) => navLink(itemHref(it), it.icon, HRMods.label(it), key === it.k, !it.route)).join('') + '</div>' : '';
        }).join('') + '<div class="nav-none" hidden>ไม่พบเมนูที่ค้นหา</div>' +
        (Store.isAdmin() ? `<div class="nav-label">ตั้งค่า</div>` + navLink('#/admin', 'shield-check', 'ตั้งสิทธิ์ TK HR', cur === 'admin') + navLink('#/menus', 'list-checks', 'ตั้งค่าเมนู', cur === 'menus') : '');
    }
    const nq = nav.querySelector('#nav-q');
    if (nq) {
      nq.addEventListener('input', () => { navQ = nq.value; filterNav(nav); });
      nq.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { nq.value = ''; navQ = ''; filterNav(nav); }
        if (e.key === 'Enter') { e.preventDefault(); const a = nav.querySelector('.nav-grp a:not([hidden])'); if (a) { navQ = ''; go(a.getAttribute('href')); } }
      });
      filterNav(nav);
    }
    const mark = (a, on) => { a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); };
    document.querySelectorAll('.tabbar a[data-tb]').forEach((a) => mark(a, a.dataset.tb === cur));
    document.querySelectorAll('.tabbar a[data-tv]').forEach((a) => mark(a, a.dataset.tv === iv));  // student teacher bar items by view
  }

  /* top-bar user chip like Student Life (user, 20 Dec 2026): picture + name + TK HR role; staff only (student teachers have their own red header).
     Name = own registry name, else the account name; role = TK HR role, else position / staff type, else "บุคลากร". Redrawn only when it changes. */
  function drawUser() {
    const el = document.getElementById('hr-uchip');
    if (!el) return;
    const p = Store.profile;
    if (!p || !Store.isStaff() || Store.isIntern()) { el.hidden = true; return; }
    const me = Store.me;
    const name = (me && fullName(me)) || p.name || '';
    const role = (Store.isAdmin() && ROLE_TH.hr_admin) || (Store.roles.includes('hr_approver') && ROLE_TH.hr_approver) || (me && (me.position || STAFF_TYPES[me.staff_type])) || 'บุคลากร';
    el.hidden = false;
    const key = p.id + '|' + name + '|' + role;
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.title = name + ' · ' + role;
    el.innerHTML = UI.staffAvatar(p.id, name) + `<div class="uname"><b>${esc(name)}</b><span>${esc(role)}</span></div>`;
    UI.hydratePhotos(el);
  }

  async function render() {
    drawUser();
    const { path, q } = parse();
    shell.classList.remove('nav-open');
    drawNav(path, q);
    const seg = Store.isIntern() ? 'intern' : path.split('/')[1] || '';
    const page = PAGES[seg] || PAGES[''];
    content.innerHTML = `<div class="card"><div class="empty">${icon('loader', 'i28')}<div>กำลังโหลด…</div></div></div>`;
    refreshIcons();
    try {
      const out = await page(q);
      document.getElementById('page-title').textContent = out.title;
      document.title = out.title + ' · TK HR';
      content.innerHTML = `<h2 class="sr-only">${esc(out.title)}</h2>` + (out.actions ? `<div class="page-head acts-only"><div class="actions">${out.actions}</div></div>` : '') + out.html;
      refreshIcons();
      if (out.after) out.after();
      UI.paginate(content);
      UI.hydratePhotos(content);
      if (window.Push) Push.fillAll(content);
      if (q.go) { const el = document.getElementById(q.go); if (el) el.scrollIntoView({ block: 'start' }); } else window.scrollTo(0, 0);
    } catch (e) {
      content.innerHTML = `<div class="notice danger">${icon('circle-alert', 'i16')}<span>โหลดหน้านี้ไม่สำเร็จ: ${esc(errText(e))}</span></div>`;
      refreshIcons();
    }
  }

  // greeting by Bangkok hour (user, 15 Dec 2026: icon in front, emoji at the end)
  const greeting = (h) => (h >= 5 && h < 12 ? ['สวัสดีตอนเช้า', 'sunrise', '🌤️'] : h >= 12 && h < 16 ? ['สวัสดีตอนบ่าย', 'sun', '☀️'] : h >= 16 && h < 19 ? ['สวัสดีตอนเย็น', 'sunset', '🌇'] : ['สวัสดีตอนดึก', 'moon', '🌙']);
  // Thai school year: term 1 = mid May – October, term 2 = November – April (approximate; the school's real term dates live in Student Life)
  function schoolTerm(d) {
    const [y, mo] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit' }).format(d).split('-').map(Number);
    return { year: (mo >= 5 ? y : y - 1) + 543, term: mo >= 5 && mo <= 10 ? 1 : 2 };
  }
  // own registry data + education (home and ข้อมูลของฉัน)
  // เจ้าหน้าที่ยืนยันข้อมูล (owner, 1 Jan 2027): teachers edit everything at once; the people job may press ยืนยัน = "checked on …"
  function chkState(x) {
    if (!x || !x.checked_at) return 'none';
    return new Date(x.updated_at).getTime() > new Date(x.checked_at).getTime() + 5000 ? 'edited' : 'ok';
  }
  function chkBadge(x) {
    const st = chkState(x);
    if (st === 'ok') return `<span class="badge b-success">${icon('badge-check', 'i12')} ตรวจสอบแล้ว ${esc(dateTh(String(x.checked_at).slice(0, 10)))}</span>`;
    if (st === 'edited') return `<span class="badge b-warning">${icon('pencil', 'i12')} แก้ไขหลังตรวจสอบ</span>`;
    return '<span class="badge b-neutral">ยังไม่ตรวจสอบ</span>';
  }
  function meDetail(me, edit) {
    const tenure = yearsSince(me.start_date), age = yearsSince(me.birth_date), fy = retireFY(me.birth_date);
    const row = (l, v) => `<div class="kv"><span class="muted">${esc(l)}</span><b>${v || '<span class="muted">—</span>'}</b></div>`;
    const edu = (me.education || []).map((e) => `<li>${esc([e.level, e.degree, e.major].filter(Boolean).join(' · '))}${e.school ? ' — ' + esc(e.school) : ''}${e.year ? ' (' + esc(e.year) + ')' : ''}</li>`).join('');
    return `<div class="card"><div class="card-head"><h3>${icon('id-card', 'i16')} ข้อมูลของฉัน</h3>${edit ? `<button type="button" class="btn sm ghost" data-action="me-edit">${icon('pencil', 'i16')} แก้ไข</button>` : ''}</div>
        <div class="kv-grid">
          ${row('ชื่อ - สกุล', esc(fullName(me)) + (me.nick ? ` <span class="muted">(${esc(me.nick)})</span>` : ''))}${row('ประเภทบุคลากร', esc(STAFF_TYPES[me.staff_type] || ''))}
          ${row('ตำแหน่ง', esc(me.position))}${row('วิทยฐานะ', esc(me.academic_rank))}${row('กลุ่มสาระ / ฝ่าย', esc(deptOf(me)))}${row('งานที่รับผิดชอบ', esc(me.duty))}
          ${row('วันบรรจุ / เริ่มงาน', me.start_date ? esc(dateTh(me.start_date)) + (tenure != null ? ` <span class="muted">(${tenure} ปี)</span>` : '') : '')}
          ${row('วันเกิด', me.birth_date ? esc(dateTh(me.birth_date)) + (age != null ? ` <span class="muted">(อายุ ${age} ปี)</span>` : '') : '')}
          ${row('เกษียณอายุราชการ', fy ? 'ปีงบประมาณ ' + be(fy) : '')}
          ${row('เบอร์โทร', esc(phoneFmt(me.phone)))}${row('อีเมล', esc(me.email))}${row('ที่อยู่', esc(me.address))}
          ${row('ผู้ติดต่อฉุกเฉิน', esc([me.emergency_name, phoneFmt(me.emergency_phone)].filter(Boolean).join(' · ')))}
        </div></div>
      <div class="card"><div class="card-head"><h3>${icon('graduation-cap', 'i16')} วุฒิการศึกษา</h3></div>${edu ? `<ul class="hr-edu">${edu}</ul>` : UI.empty('ยังไม่ได้กรอกวุฒิการศึกษา', 'graduation-cap')}</div>
      <p class="muted small hr-chk">${chkState(me) === 'ok' ? `${icon('badge-check', 'i16')} เจ้าหน้าที่บุคคลตรวจสอบและอัปเดตแล้วเมื่อ ${esc(fmtDate(me.checked_at, true))}${me.checked_by ? ' โดย ' + esc(me.checked_by) : ''} · `
        : chkState(me) === 'edited' ? `มีการแก้ไขหลังเจ้าหน้าที่ตรวจสอบ (ตรวจสอบล่าสุด ${esc(fmtDate(me.checked_at, true))}) · ` : ''}แก้ล่าสุด ${esc(fmtDate(me.updated_at, true))}${me.updated_by_name ? ' โดย ' + esc(me.updated_by_name) : ''}</p>`;
  }
  // people page before a search: no names, just what the page is for
  const SEARCH_FIRST = `<div class="hr-gate-note">${icon('shield-check', 'i28')}<div><b>ค้นหาข้อมูลบุคลากร</b>
      <p>ใช้สำหรับค้นหาข้อมูลบุคลากรของโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม เพื่อการปฏิบัติงานภายในโรงเรียนเท่านั้น
      พิมพ์ชื่อ นามสกุล หรือชื่อเล่น หรือเลือกกลุ่มสาระ / ฝ่าย เพื่อแสดงรายชื่อ</p>
      <p class="muted small">ข้อมูลส่วนบุคคลได้รับความคุ้มครองตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 ห้ามคัดลอก เผยแพร่ หรือนำไปใช้นอกเหนือวัตถุประสงค์ของทางราชการ</p></div></div>`;

  /* ---------------------------------------------------------------- pages */
  const PAGES = {
    team: (q) => Team.page(q),
    dev: (q) => Develop.page(q),
    pa: (q) => PA.page(q),
    // งานสารบรรณ (shared js/saraban.js): '#/sb/<path>?…' → Sb.mount draws inside #srb-root; the database decides what each person sees
    sb: async (q) => {
      const rest = parse().path.split('/').slice(2).join('/');
      if (!window.Sb || !Sb.on()) return { title: 'งานสารบรรณ', html: UI.empty('งานสารบรรณปิดให้บริการชั่วคราว', 'file-text') };
      return { title: Sb.title(rest), html: '<div id="srb-root"></div>', after: () => Sb.mount(document.getElementById('srb-root'), rest, new URLSearchParams(q)) };
    },
    // ---- home
    async ''(q) {
      const me = Store.me || await Store.loadMe().catch(() => null);
      const p = Store.profile;
      const now = today();
      const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', hourCycle: 'h23' }).format(now));
      const [hi, hiIcon, emoji] = greeting(hour);
      const day = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
      const t = schoolTerm(now);
      const role = (me && (me.position || STAFF_TYPES[me.staff_type])) || (Store.roles.length ? ROLE_TH[Store.roles[0]] : 'บุคลากร');
      const name = me ? fullName(me) : p.name || '';
      const hero = `<section class="hr-hero" aria-label="ทักทาย">
          <div class="hr-hero-txt">
            <div class="hr-hero-hi">${icon(hiIcon, 'i16')}<span>${esc(hi)}</span><span class="hr-hero-emoji" aria-hidden="true">${emoji}</span></div>
            <h2>${esc(name)}</h2>
            <div class="hr-hero-line">${icon('calendar', 'i16')}<span>${esc(day)}</span><span class="hr-hero-sep" aria-hidden="true">|</span><span>${esc(role)}</span></div>
            <div class="hr-hero-line">${icon('graduation-cap', 'i16')}<span>ภาคเรียนที่ ${t.term} ปีการศึกษา ${t.year}</span>${me ? `<button type="button" class="hr-hero-edit" data-action="me-edit">${icon('settings', 'i16')} แก้ไขข้อมูล</button>` : ''}</div>
          </div>
          <div class="hr-hero-av">${UI.staffAvatar(p.id, name, 'lg')}</div>
        </section>`;
      // แจ้งเตือนของฉัน + ปฏิทินกลาง + ข่าว / ประกาศ (js/home.js, 27 Dec 2026); a failure there never blanks the home page
      const dash = window.HomeDash ? await HomeDash.html(me, q || {}).catch(() => '') : '';
      return { title: 'หน้าแรก', html: hero + (window.Push ? Push.slot() : '') + dash + (me ? meDetail(me) : `<div class="notice">${icon('info', 'i16')}<span>ยังไม่มีข้อมูลของคุณในทะเบียนบุคลากร · <a href="#/me">เพิ่มข้อมูลของฉัน</a> หรือรอเจ้าหน้าที่บุคคลเพิ่มให้</span></div>`) };
    },

    // ---- my own data
    async me() {
      const me = await Store.loadMe();
      if (!me) {
        return {
          title: 'ข้อมูลของฉัน',
          html: `<div class="card"><div class="empty">${icon('id-card', 'i28')}<div>ยังไม่มีข้อมูลของคุณในทะเบียนบุคลากร</div>
            <button class="btn primary" data-action="me-create">${icon('plus', 'i16')} เพิ่มข้อมูลของฉัน</button></div></div>`,
        };
      }
      return {
        title: 'ข้อมูลของฉัน',
        html: meDetail(me, true),
      };
    },

    // ---- registry (officers / approvers: full; everyone else: colleagues' work details)
    async people(q) {
      if (!Store.peopleReader()) {
        const dir = await Store.loadDirectory();
        const term = (q.q || '').trim();
        const shown = dir.filter((x) => (!term || fullName(x).includes(term) || (x.nick || '').includes(term)) && (!q.dept || deptOf(x) === q.dept));
        const depts = [...new Set(dir.map(deptOf).filter(Boolean))].sort();
        return {
          title: 'รายชื่อบุคลากร',
          html: `<div class="card"><form class="toolbar" data-filter>
              <input class="input" name="q" placeholder="ค้นหาชื่อ / ชื่อเล่น" value="${esc(term)}" aria-label="ค้นหาชื่อ">
              <select class="select" name="dept" aria-label="กลุ่มสาระ / ฝ่าย">${opts(depts.map((d) => [d, d]), q.dept, 'ทุกกลุ่มสาระ / ฝ่าย')}</select></form>
            ${!term && !q.dept ? SEARCH_FIRST : `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ - สกุล</th><th>ตำแหน่ง / วิทยฐานะ</th><th>กลุ่มสาระ / ฝ่าย</th></tr></thead><tbody>
            ${shown.length ? shown.map((x) => `<tr><td><span class="hr-who">${UI.staffAvatar(x.user_id, fullName(x))}<span>${esc(fullName(x))}${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''}</span></span></td>
              <td>${esc([x.position, x.academic_rank].filter(Boolean).join(' · ') || '—')}</td><td>${esc(deptOf(x) || '—')}</td></tr>`).join('')
              : `<tr><td colspan="3">${UI.empty('ไม่พบรายชื่อ', 'users')}</td></tr>`}</tbody></table></div>`}</div>
            <p class="muted small">แสดงเฉพาะข้อมูลการทำงาน · ข้อมูลส่วนตัว (วันเกิด ที่อยู่ เบอร์โทร) เห็นเฉพาะเจ้าตัวและเจ้าหน้าที่บุคคล</p>`,
          after: () => bindFilter('#/people'),
        };
      }
      const tab = q.tab || 'list';
      const off = Store.job('people');
      const tabs = `<div class="tabs no-print">${[['list', 'รายชื่อบุคลากร'], ...(off ? [['history', 'ประวัติการเปลี่ยนแปลง'], ['trash', 'ที่ลบไว้ (30 วัน)']] : [])]
        .map(([k, l]) => `<button data-href="#/people?tab=${k}" class="${k === tab ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
      const actions = off ? `<button class="btn primary" data-action="person-new">${icon('user-plus', 'i16')} เพิ่มบุคลากร</button>
        <button class="btn green" data-action="people-import">${icon('file-up', 'i16')} นำเข้าจาก Excel</button>
        <button class="btn blue" data-action="people-export">${icon('file-down', 'i16')} ส่งออก Excel</button>
        <button class="btn amber" data-action="people-seed">${icon('users-round', 'i16')} สร้างจากบัญชีผู้ใช้</button>` : '';

      if (tab === 'history' && off) {
        const h = await Store.loadHistory();
        return { title: 'ทะเบียนบุคลากร', actions, html: tabs + `<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>เวลา</th><th>เมนู</th><th>รายการ</th><th>รายละเอียด</th><th>โดย</th></tr></thead><tbody>
          ${h.length ? h.map((x) => `<tr><td class="nowrap">${esc(fmtDate(x.at, true))}</td><td>${esc(x.menu)}</td><td>${esc(x.action)}</td><td>${esc(x.detail || '')}</td><td>${esc(x.by_name || '')}</td></tr>`).join('') : `<tr><td colspan="5">${UI.empty('ยังไม่มีประวัติ', 'history')}</td></tr>`}</tbody></table></div></div>` };
      }
      if (tab === 'trash' && off) {
        const t = await Store.loadTrash(true);
        return { title: 'ทะเบียนบุคลากร', actions, html: tabs + `<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>ลบเมื่อ</th><th>ลบโดย</th><th>ลบถาวรวันที่</th><th></th></tr></thead><tbody>
          ${t.length ? t.map((x) => `<tr><td>${esc(x.name)}${x.kind === 'intern' ? ' <span class="badge b-info">นักศึกษาฝึกประสบการณ์</span>' : x.kind === 'intern_fix' || x.kind === 'intern_work' ? ' <span class="badge b-info">ฝึกประสบการณ์</span>' : x.kind === 'record' ? ' <span class="badge b-neutral">งานบุคคล</span>' : ''}</td><td>${esc(fmtDate(x.deleted_at, true))}</td><td>${esc(x.deleted_by_name || '')}</td><td>${esc(fmtDate(new Date(new Date(x.deleted_at).getTime() + 30 * 864e5).toISOString()))}</td>
            <td><button class="btn sm green" data-action="person-restore" data-id="${esc(x.id)}">${icon('undo-2', 'i16')} กู้คืน</button></td></tr>`).join('') : `<tr><td colspan="5">${UI.empty('ถังขยะว่าง', 'trash-2')}</td></tr>`}</tbody></table></div></div>` };
      }

      const all = await Store.loadPeople();
      const fy = fyOf(today());
      const term = (q.q || '').trim();
      const shown = all.filter((x) => (q.active === 'no' ? !x.active : x.active)
        && (!term || fullName(x).includes(term) || (x.nick || '').includes(term) || (x.email || '').toLowerCase().includes(term.toLowerCase()))
        && (!q.type || x.staff_type === q.type) && (!q.dept || deptOf(x) === q.dept)
        && (!q.retire || String(retireFY(x.birth_date)) === q.retire) && (q.acc !== 'none' || !x.user_id)
        && (!q.chk || (q.chk === 'ok' ? chkState(x) === 'ok' : chkState(x) !== 'ok')));
      const active = all.filter((x) => x.active);
      const depts = [...new Set(all.map(deptOf).filter(Boolean))].sort();
      const href = (extra) => '#/people?' + new URLSearchParams(extra).toString();
      const cards = `<div class="grid g4">
        ${stat('users', 'บุคลากรทั้งหมด', active.length.toLocaleString(), 'คน', '', 'ที่ยังปฏิบัติงานอยู่', '#/people?all=1', q.all === '1')}
        ${stat('badge-check', 'ข้าราชการครู', active.filter((x) => x.staff_type === 'teacher_gov').length.toLocaleString(), 'คน', 'green', 'ประเภทบุคลากร', href({ type: 'teacher_gov' }), q.type === 'teacher_gov')}
        ${stat('hourglass', 'เกษียณปีงบประมาณนี้', active.filter((x) => retireFY(x.birth_date) === fy).length.toLocaleString(), 'คน', 'amber', 'ปีงบ ' + be(fy) + ' (คำนวณจากวันเกิด)', href({ retire: fy }), q.retire === String(fy))}
        ${stat('user-x', 'ยังไม่ผูกบัญชีผู้ใช้', active.filter((x) => !x.user_id).length.toLocaleString(), 'คน', 'red', 'ผูกได้ที่ปุ่มแก้ไข', href({ acc: 'none' }), q.acc === 'none')}
      </div>`;
      const searched = !!(term || q.type || q.dept || q.retire || q.acc || q.active || q.all || q.chk);
      const byType = Object.keys(STAFF_TYPES).map((k) => [k, active.filter((x) => x.staff_type === k).length]).filter(([, n]) => n);
      const typeRow = `<div class="chips hr-types">${byType.map(([k, n]) => `<a class="chip${q.type === k ? ' on' : ''}" href="${esc(href({ type: k }))}">${esc(STAFF_TYPES[k])} ${n}</a>`).join('')}</div>`;
      return {
        title: 'ทะเบียนบุคลากร',
        actions,
        html: cards + tabs + `<div class="card" id="people-list"><form class="toolbar" data-filter>
            <input class="input" name="q" placeholder="ค้นหาชื่อ / ชื่อเล่น / อีเมล" value="${esc(term)}" aria-label="ค้นหา">
            <select class="select" name="type" aria-label="ประเภทบุคลากร">${opts(Object.entries(STAFF_TYPES), q.type, 'ทุกประเภท')}</select>
            <select class="select" name="dept" aria-label="กลุ่มสาระ / ฝ่าย">${opts(depts.map((d) => [d, d]), q.dept, 'ทุกกลุ่มสาระ / ฝ่าย')}</select>
            <select class="select" name="active" aria-label="สถานะ">${opts([['', 'ปฏิบัติงานอยู่'], ['no', 'พ้นสภาพ / ย้ายออก']], q.active || '')}</select>
            ${off ? `<select class="select" name="chk" aria-label="การตรวจสอบข้อมูล">${opts([['', 'ทุกสถานะการตรวจสอบ'], ['todo', 'ยังไม่ตรวจสอบ / แก้ไขใหม่'], ['ok', 'ตรวจสอบแล้ว']], q.chk || '')}</select>` : ''}
            ${q.retire ? `<input type="hidden" name="retire" value="${esc(q.retire)}">` : ''}${q.acc ? `<input type="hidden" name="acc" value="${esc(q.acc)}">` : ''}${q.all ? '<input type="hidden" name="all" value="1">' : ''}
            ${searched ? `<span class="muted small">พบ ${shown.length.toLocaleString()} คน</span>` : ''}</form>
          ${typeRow}
          ${!searched ? SEARCH_FIRST : `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ - สกุล</th><th>ประเภท</th><th>ตำแหน่ง / วิทยฐานะ</th><th>กลุ่มสาระ / ฝ่าย</th><th>อายุราชการ</th><th>เกษียณ (ปีงบ)</th><th>บัญชีผู้ใช้</th>${off ? '<th><span class="sr-only">จัดการ</span></th>' : ''}</tr></thead><tbody>
          ${shown.length ? shown.map((x) => {
            const t = yearsSince(x.start_date), r = retireFY(x.birth_date);
            return `<tr><td><span class="hr-who">${UI.staffAvatar(x.user_id, fullName(x))}<span>${esc(fullName(x))}${x.nick ? ` <span class="muted">(${esc(x.nick)})</span>` : ''}${off ? `<br>${chkBadge(x)}` : ''}</span></span></td>
              <td>${esc(STAFF_TYPES[x.staff_type] || '')}</td><td>${esc([x.position, x.academic_rank].filter(Boolean).join(' · ') || '—')}</td><td>${esc(deptOf(x) || '—')}</td>
              <td class="num">${t != null ? t + ' ปี' : '—'}</td><td class="num">${r ? (r === fy ? `<span class="badge b-warning">${be(r)}</span>` : be(r)) : '—'}</td>
              <td>${x.user_id ? `<span class="badge b-success">${icon('link', 'i16')} ผูกแล้ว</span>` : '<span class="badge b-neutral">ยังไม่ผูก</span>'}</td>
              ${off ? `<td><div class="row-acts"><button class="icon-btn" data-action="person-confirm" data-id="${esc(x.id)}" title="ยืนยันว่าตรวจสอบข้อมูลแล้ว" aria-label="ยืนยันข้อมูล ${esc(fullName(x))}">${icon('badge-check')}</button><button class="icon-btn" data-action="person-edit" data-id="${esc(x.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(fullName(x))}">${icon('pencil')}</button>
                <button class="icon-btn" data-action="person-delete" data-id="${esc(x.id)}" title="ลบ" aria-label="ลบ ${esc(fullName(x))}">${icon('trash-2')}</button></div></td>` : ''}</tr>`;
          }).join('') : `<tr><td colspan="${off ? 8 : 7}">${UI.empty(all.length ? 'ไม่พบตามเงื่อนไข' : 'ยังไม่มีข้อมูลในทะเบียน · กด "สร้างจากบัญชีผู้ใช้" เพื่อเริ่มจากบัญชีครูที่มีอยู่', 'users')}</td></tr>`}
          </tbody></table></div>`}</div>`,
        after: () => bindFilter('#/people'),
      };
    },

    // ---- a job not built yet: what it will contain (from the user's brief, 14 Dec 2026)
    async soon(q) {
      const f = HRMods.find(q.k);
      if (!f || f.it.route) { go('#/'); return { title: 'หน้าแรก', html: '' }; }
      const { m, it } = f;
      return {
        title: HRMods.label(it),
        html: `<div class="card"><div class="empty">${icon(it.icon, 'i28')}<div><b>${esc(HRMods.label(it))}</b></div>
            <div class="muted">${esc(m.title)} · กำลังพัฒนา เปิดใช้ทีละงาน</div></div>
          <div class="card-head"><h3>${icon('list-checks', 'i16')} สิ่งที่จะมีในงานนี้</h3></div>
          <ul class="hr-plan">${(it.plan || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
          <p class="muted small">ข้อมูลบุคลากรทุกงานดึงจากทะเบียนประวัติกลางชุดเดียว ไม่ต้องกรอกซ้ำ</p>`,
      };
    },

    // ---- ฝึกประสบการณ์วิชาชีพ (js/intern.js)
    intern: (q) => Intern.page(q),
    leave: (q) => Leave.page(q),
    r: (q) => Records.page(q),

    // ---- TK HR rights (hr_admin)
    async admin(q) {
      if (!Store.isAdmin()) return { title: 'ตั้งสิทธิ์ TK HR', html: `<div class="notice danger">${icon('lock', 'i16')}<span>หน้านี้สำหรับผู้ดูแลเว็บ TK HR เท่านั้น</span></div>` };
      const [acc] = await Promise.all([Store.loadAccounts(), Team.load().catch(() => null)]);
      Store._accounts = acc;
      const term = (q.q || '').trim().toLowerCase();
      const withRole = acc.filter((a) => a.roles.length);
      const shown = acc.filter((a) => (q.only === 'all' ? true : term ? true : a.roles.length) && (!term || (a.name || '').toLowerCase().includes(term) || (a.email || '').toLowerCase().includes(term)));
      return {
        title: 'ตั้งสิทธิ์ TK HR',
        html: `<div class="notice">${icon('info', 'i16')}<span>สิทธิ์ของ TK HR แยกจาก Student Life · ผู้ดูแล Student Life ไม่ได้เป็นผู้ดูแล TK HR โดยอัตโนมัติ<br>
            <b>ผู้ดูแลเว็บ TK HR</b> ทำได้ทุกงานและตั้งสิทธิ์ · <b>ผู้อนุมัติ</b> อนุมัติใบลา / คำร้อง และดูข้อมูลทุกงาน · คนอื่นทำงานได้เฉพาะงานที่ถูกจัดไว้ในหน้า <a href="#/team">แนะนำบุคลากรกลุ่มงาน</a></span></div>
          <div class="grid g2">${Object.entries(ROLE_TH).map(([k, l]) => stat(k === 'hr_admin' ? 'shield-check' : 'stamp', l, withRole.filter((a) => a.roles.includes(k)).length, 'คน', k === 'hr_admin' ? 'red' : 'amber')).join('')}</div>
          <div class="card"><form class="toolbar" data-filter>
            <input class="input" name="q" placeholder="ค้นหาชื่อ / อีเมลครู เพื่อให้สิทธิ์" value="${esc(q.q || '')}" aria-label="ค้นหาบัญชี">
            <select class="select" name="only" aria-label="แสดง">${opts([['', 'เฉพาะคนที่มีสิทธิ์'], ['all', 'บัญชีครู / บุคลากรทั้งหมด']], q.only || '')}</select>
            <span class="muted small">พบ ${shown.length} บัญชี</span></form>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>อีเมล</th><th>บทบาทใน Student Life</th><th>สิทธิ์ TK HR</th><th>งานที่รับผิดชอบ</th><th><span class="sr-only">แก้ไข</span></th></tr></thead><tbody>
          ${shown.length ? shown.map((a) => `<tr><td><span class="hr-who">${UI.staffAvatar(a.id, a.name)}<span>${esc(a.name || '—')}</span></span></td><td>${esc(a.email || '')}</td><td>${esc(SL_ROLE[a.role] || a.role)}</td>
            <td>${a.roles.length ? a.roles.map((r) => `<span class="badge b-info">${esc(ROLE_TH[r] || r)}</span>`).join(' ') : '<span class="muted">—</span>'}</td>
            <td>${a.roles.includes('hr_admin') ? '<span class="muted small">ทุกงาน</span>' : Team.jobCount(a.id) ? `<span class="badge b-success">${esc(Team.jobCount(a.id))} งาน</span>` : '<span class="muted">—</span>'}</td>
            <td><button class="btn sm blue" data-action="roles-edit" data-id="${esc(a.id)}">${icon('pencil', 'i16')} ตั้งสิทธิ์</button></td></tr>`).join('')
            : `<tr><td colspan="6">${UI.empty('ไม่พบบัญชี · พิมพ์ชื่อครูเพื่อค้นหา', 'search')}</td></tr>`}</tbody></table></div></div>`,
        after: () => bindFilter('#/admin'),
      };
    },

    // ---- ตั้งค่าเมนู (2 Jan 2027): admin chooses which tier sees each menu item. Display only — the route / RLS still decide access.
    async menus(q) {
      if (!Store.isAdmin()) return { title: 'ตั้งค่าเมนู', html: `<div class="notice danger">${icon('lock', 'i16')}<span>หน้านี้สำหรับผู้ดูแลเว็บ TK HR เท่านั้น</span></div>` };
      const TIERS = [['teacher', 'ครูทั่วไป'], ['job', 'ครูกลุ่มงาน'], ['admin', 'แอดมิน']];
      const prefs = Store.menuPrefs || {};
      const row = (it) => { const cur = prefs[it.k]; const on = (t) => !cur || (Array.isArray(cur) && cur.includes(t));
        return `<tr><td><span class="hr-who">${icon(it.icon, 'i16')}<span>${esc(HRMods.label(it))}</span></span></td>${TIERS.map(([t, l]) => `<td class="num"><label class="hr-mcheck"><input type="checkbox" name="m_${esc(it.k)}_${t}"${on(t) ? ' checked' : ''}><span class="sr-only">${esc(HRMods.label(it))} · ${esc(l)}</span></label></td>`).join('')}</tr>`; };
      return {
        title: 'ตั้งค่าเมนู',
        actions: `<button class="btn primary" data-action="menu-save">${icon('save', 'i16')} บันทึกการตั้งค่า</button>`,
        html: `<div class="notice">${icon('info', 'i16')}<span>เลือกว่าแต่ละเมนูจะแสดงให้กลุ่มใดเห็น · <b>เป็นการซ่อน / แสดงเมนูเท่านั้น</b> ไม่ใช่การให้สิทธิ์ — เมนูที่กลุ่มนั้นเปิดไม่ได้อยู่แล้ว จะไม่แสดงแม้ติ๊กไว้ (ฐานข้อมูลคุมสิทธิ์จริง)<br><b>ครูกลุ่มงาน</b> = ครูที่ถูกจัดให้ดูแลงานในหน้า <a href="#/team">แนะนำบุคลากรกลุ่มงาน</a> · ไม่ติ๊ก = ซ่อนจากกลุ่มนั้น</span></div>
          <form id="menu-form"><div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>เมนู</th>${TIERS.map(([, l]) => `<th class="num">${esc(l)}</th>`).join('')}</tr></thead><tbody>
          ${HRMods.MODULES.map((m) => `<tr class="hr-mgrp"><td colspan="4">${esc(m.title)}</td></tr>` + m.items.map(row).join('')).join('')}
          </tbody></table></div></div></form>`,
      };
    },
  };

  // filters: typing / choosing updates the address (keeps the tab), the page redraws from it
  function bindFilter(base) {
    const f = content.querySelector('form[data-filter]');
    if (!f) return;
    let t;
    const apply = async () => {
      const { q } = parse();
      const v = Object.fromEntries([...new FormData(f).entries()].filter(([, x]) => x !== ''));
      if (q.tab) v.tab = q.tab;
      const h = base + (Object.keys(v).length ? '?' + new URLSearchParams(v).toString() : '');
      if (location.hash === h) return;
      const typing = document.activeElement === f.q, pos = typing ? f.q.selectionStart : 0;
      history.replaceState(null, '', h);
      await render();
      // the page was drawn again: put the cursor back where the person was typing
      const n = typing && content.querySelector('form[data-filter] [name=q]');
      if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    };
    f.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
    f.querySelectorAll('select').forEach((s) => s.addEventListener('change', apply));
    if (f.q) f.q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(apply, 350); });
  }

  /* ---------------------------------------------------------------- person form */
  function eduRows(list) {
    const rows = (list && list.length ? list : [{}]).map((e, i) => `<div class="hr-edu-row" data-i="${i}">
      <select class="select" name="edu_level" aria-label="ระดับ">${opts([['ปริญญาตรี', 'ปริญญาตรี'], ['ปริญญาโท', 'ปริญญาโท'], ['ปริญญาเอก', 'ปริญญาเอก'], ['ประกาศนียบัตรบัณฑิต', 'ป.บัณฑิต'], ['ต่ำกว่าปริญญาตรี', 'ต่ำกว่าปริญญาตรี']], e.level, 'ระดับ')}</select>
      <input class="input" name="edu_degree" placeholder="วุฒิ เช่น ค.บ., กศ.ม." value="${esc(e.degree || '')}" maxlength="200" aria-label="วุฒิ">
      <input class="input" name="edu_major" placeholder="วิชาเอก" value="${esc(e.major || '')}" maxlength="200" aria-label="วิชาเอก">
      <input class="input" name="edu_school" placeholder="สถาบัน" value="${esc(e.school || '')}" maxlength="200" aria-label="สถาบัน">
      <input class="input" name="edu_year" placeholder="ปีที่จบ (พ.ศ.)" value="${esc(e.year || '')}" maxlength="4" inputmode="numeric" aria-label="ปีที่จบ">
      <button type="button" class="icon-btn" data-edu-del aria-label="ลบวุฒินี้">${icon('x')}</button></div>`).join('');
    return `<div class="field full"><label>วุฒิการศึกษา</label><div id="hr-edu">${rows}</div>
      <button type="button" class="btn sm secondary" data-edu-add>${icon('plus', 'i16')} เพิ่มวุฒิ</button></div>`;
  }
  function eduValue(form) {
    return [...form.querySelectorAll('.hr-edu-row')].map((r) => {
      const g = (n) => (r.querySelector(`[name=${n}]`).value || '').trim();
      const e = { level: g('edu_level'), degree: g('edu_degree'), major: g('edu_major'), school: g('edu_school'), year: g('edu_year') };
      Object.keys(e).forEach((k) => { if (!e[k]) delete e[k]; });
      return e;
    }).filter((e) => Object.keys(e).length);
  }
  function bindEdu(form) {
    const box = form.querySelector('#hr-edu');
    form.querySelector('[data-edu-add]').addEventListener('click', () => {
      if (box.children.length >= 10) return toast('ใส่วุฒิได้ไม่เกิน 10 รายการ');
      box.insertAdjacentHTML('beforeend', eduRows([{}]).match(/<div class="hr-edu-row"[\s\S]*?<\/button><\/div>/)[0]);
      refreshIcons();
    });
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-edu-del]'); if (b) b.closest('.hr-edu-row').remove(); });
  }

  // full = officer form (every field); otherwise the person's own contact fields + education (+ names when creating)
  function personDialog(x, full) {
    const creating = !x;
    x = x || {};
    const ph = UI.numAttrs ? UI.numAttrs('phone') : '';
    const accounts = full ? (Store._accounts || []) : [];
    const own = `
      <div class="field"><label>คำนำหน้า</label><input class="input" name="prefix" list="dl-prefix" value="${esc(x.prefix || '')}" maxlength="40">${datalist('dl-prefix', PREFIXES)}</div>
      <div class="field"><label>ชื่อ <span class="req">*</span></label><input class="input" name="first_name" required maxlength="80" value="${esc(x.first_name || '')}"></div>
      <div class="field"><label>นามสกุล</label><input class="input" name="last_name" maxlength="80" value="${esc(x.last_name || '')}"></div>
      <div class="field"><label>ชื่อเล่น</label><input class="input" name="nick" maxlength="40" value="${esc(x.nick || '')}"></div>
      <div class="field"><label>ประเภทบุคลากร</label><select class="select" name="staff_type">${opts(Object.entries(STAFF_TYPES), x.staff_type || 'teacher_gov')}</select></div>
      <div class="field"><label>ตำแหน่ง</label><input class="input" name="position" maxlength="120" value="${esc(x.position || '')}" placeholder="เช่น ครู, รองผู้อำนวยการ"></div>
      <div class="field"><label>วิทยฐานะ</label><input class="input" name="academic_rank" list="dl-rank" maxlength="80" value="${esc(x.academic_rank || '')}">${datalist('dl-rank', RANKS)}</div>
      <div class="field"><label>กลุ่มสาระ / ฝ่าย</label><input class="input" name="dept" list="dl-dept" maxlength="120" value="${esc(x.dept || '')}" placeholder="${esc(x.dept_acad ? 'ตาม THK-Academic: ' + x.dept_acad : '')}">${datalist('dl-dept', [...new Set(DEPTS.concat((Store.people || []).map((p) => p.dept).filter(Boolean)))])}</div>
      <div class="field full"><label>งานที่รับผิดชอบ</label><input class="input" name="duty" maxlength="500" value="${esc(x.duty || '')}"></div>
      <div class="field"><label>วันบรรจุ / เริ่มงาน</label><input class="input" type="date" name="start_date" value="${esc(x.start_date || '')}"></div>
      <div class="field"><label>วันเกิด</label><input class="input" type="date" name="birth_date" value="${esc(x.birth_date || '')}" max="${new Date().toISOString().slice(0, 10)}"></div>
      ${full ? `<div class="field full"><label>บัญชีผู้ใช้ที่ผูก (ให้เจ้าตัวเห็นข้อมูลของตัวเอง)</label>
        <select class="select" name="user_id">${opts(accounts.map((a) => [a.id, `${a.name || '—'} · ${a.email || ''}`]), x.user_id || '', '— ยังไม่ผูก —')}</select>
        <span class="help">${accounts.length ? '' : 'กำลังโหลดรายชื่อบัญชี…'}</span></div>` : ''}`;
    const contact = `
      <div class="field"><label>เบอร์โทร</label><input class="input" name="phone" ${ph} value="${esc(x.phone || '')}"></div>
      <div class="field"><label>อีเมล</label><input class="input" type="email" name="email" maxlength="200" value="${esc(x.email || '')}"></div>
      <div class="field full"><label>ที่อยู่</label><textarea class="textarea" name="address" maxlength="500" rows="2">${esc(x.address || '')}</textarea></div>
      <div class="field"><label>ผู้ติดต่อฉุกเฉิน</label><input class="input" name="emergency_name" maxlength="120" value="${esc(x.emergency_name || '')}" placeholder="ชื่อ (ความสัมพันธ์)"></div>
      <div class="field"><label>เบอร์ผู้ติดต่อฉุกเฉิน</label><input class="input" name="emergency_phone" ${ph} value="${esc(x.emergency_phone || '')}"></div>`;
    const extra = full ? `<div class="field full"><label>หมายเหตุ (เห็นเฉพาะเจ้าหน้าที่ / เจ้าตัว)</label><textarea class="textarea" name="note" maxlength="1000" rows="2">${esc(x.note || '')}</textarea></div>
      ${creating ? '' : `<label class="check full"><input type="checkbox" name="inactive"${x.active === false ? ' checked' : ''}> พ้นสภาพ / ย้ายออกแล้ว (ไม่แสดงในรายชื่อปกติ)</label>`}` : '';
    const d = UI.dialog({
      title: creating ? (full ? 'เพิ่มบุคลากร' : 'เพิ่มข้อมูลของฉัน') : full ? 'แก้ไขข้อมูลบุคลากร' : 'แก้ไขข้อมูลของฉัน',
      size: 'lg',
      body: `${full ? '' : `<div class="notice">${icon('info', 'i16')}<span>แก้ได้ทุกช่อง บันทึกแล้วมีผลทันที · เจ้าหน้าที่บุคคลจะตรวจสอบและกดยืนยันภายหลัง</span></div>`}
        <div class="form-grid">${own}${contact}${eduRows(x.education)}${extra}</div>`,
      onSubmit: async (v, form) => {
        const p = { ...v, education: eduValue(form) };
        ['edu_level', 'edu_degree', 'edu_major', 'edu_school', 'edu_year', 'inactive'].forEach((k) => delete p[k]);
        if (x.id) { p.id = x.id; p.seen = x.updated_at; }
        if (full && !creating) p.active = !form.inactive.checked;
        if (p.phone && !/^0\d{9}$/.test(p.phone.replace(/\D/g, ''))) throw new Error('เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0');
        await Store.savePerson(p);
        render();
      },
    });
    bindEdu(d.form);
    if (full && !Store._accounts) Store.loadAccounts().then((a) => { Store._accounts = a; const sel = d.form.user_id; if (sel) { sel.innerHTML = opts(a.map((y) => [y.id, `${y.name || '—'} · ${y.email || ''}`]), x.user_id || '', '— ยังไม่ผูก —'); sel.nextElementSibling.textContent = ''; } }).catch(() => {});
  }

  /* ---------------------------------------------------------------- Excel */
  const XL_COLS = [['prefix', 'คำนำหน้า'], ['first_name', 'ชื่อ'], ['last_name', 'นามสกุล'], ['nick', 'ชื่อเล่น'], ['staff_type', 'ประเภทบุคลากร'], ['position', 'ตำแหน่ง'],
    ['academic_rank', 'วิทยฐานะ'], ['dept', 'กลุ่มสาระ / ฝ่าย'], ['duty', 'งานที่รับผิดชอบ'], ['start_date', 'วันบรรจุ'], ['birth_date', 'วันเกิด'], ['phone', 'เบอร์โทร'], ['email', 'อีเมล']];
  async function exportPeople() {
    const X = await UI.loadXlsx();
    const rows = (await Store.loadPeople()).map((x) => Object.fromEntries(XL_COLS.map(([k, l]) => [l, k === 'staff_type' ? STAFF_TYPES[x[k]] || '' : k === 'phone' ? phoneFmt(x[k]) : x[k] || '']).concat([['สถานะ', x.active ? 'ปฏิบัติงานอยู่' : 'พ้นสภาพ'], ['เกษียณ (ปีงบ พ.ศ.)', be(retireFY(x.birth_date))]])));
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [Object.fromEntries(XL_COLS.map(([, l]) => [l, '']))]), 'ทะเบียนบุคลากร');
    X.writeFile(wb, `ทะเบียนบุคลากร-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
  function importDialog() {
    UI.dialog({
      title: 'นำเข้าทะเบียนบุคลากรจาก Excel', size: 'lg', submitLabel: 'นำเข้า',
      body: `<div class="notice">${icon('info', 'i16')}<span>แถวแรกเป็นหัวตาราง: ${XL_COLS.map(([, l]) => esc(l)).join(' · ')}<br>
          จับคู่คนเดิมด้วยอีเมลบัญชีผู้ใช้ ถ้าไม่มีใช้ชื่อ + นามสกุล · ช่องว่างไม่ลบข้อมูลเดิม · วันที่ใช้ 14/12/2569 หรือ 2026-12-14 ได้</span></div>
        <p><button type="button" class="btn sm secondary" data-tpl>${icon('file-down', 'i16')} ดาวน์โหลดไฟล์ตัวอย่าง (หัวตารางเปล่า)</button></p>
        <div class="field"><label>ไฟล์ .xlsx / .xls / .csv <span class="req">*</span></label><input class="input" type="file" name="file" accept=".xlsx,.xls,.csv" required></div>
        <div id="hr-imp-pre"></div>`,
      onSubmit: async (v, form) => {
        const rows = form.__rows;
        if (!rows || !rows.length) throw new Error('ยังไม่มีแถวที่นำเข้าได้');
        let add = 0, upd = 0, bad = [];
        for (let i = 0; i < rows.length; i += 500) {
          const r = await Store.importPeople(rows.slice(i, i + 500));
          add += r.added; upd += r.updated; bad = bad.concat((r.bad || []).map((n) => n + i));
        }
        toast(`นำเข้าแล้ว: เพิ่ม ${add} · แก้ ${upd}${bad.length ? ' · ข้าม ' + bad.length + ' แถว (แถวที่ ' + bad.slice(0, 10).join(', ') + ')' : ''}`, bad.length ? 'info' : 'ok');
        render();
      },
    });
    const form = document.querySelector('#dialog-root form');
    form.querySelector('[data-tpl]').addEventListener('click', async () => {
      const X = await UI.loadXlsx(), wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([XL_COLS.map(([, l]) => l)]), 'ทะเบียนบุคลากร');
      X.writeFile(wb, 'ตัวอย่าง-ทะเบียนบุคลากร.xlsx');
    });
    form.file.addEventListener('change', async () => {
      const box = form.querySelector('#hr-imp-pre');
      form.__rows = null;
      const f = form.file.files[0];
      if (!f) { box.innerHTML = ''; return; }
      try {
        const sheet = await UI.readSheet(f, true);
        const hi = sheet.slice(0, 10).findIndex((r) => r.some((c) => String(c).trim() === 'ชื่อ'));
        if (hi < 0) throw new Error('ไม่พบหัวตาราง "ชื่อ" ใน 10 แถวแรก');
        const head = sheet[hi].map((c) => String(c).trim());
        const idx = Object.fromEntries(XL_COLS.map(([k, l]) => [k, head.indexOf(l)]));
        const rows = sheet.slice(hi + 1).filter((r) => r.some((c) => String(c).trim())).map((r) => {
          const o = {};
          XL_COLS.forEach(([k]) => { const i = idx[k]; if (i >= 0) o[k] = String(r[i] ?? '').trim(); });
          o.start_date = isoDate(o.start_date); o.birth_date = isoDate(o.birth_date); o.staff_type = typeKey(o.staff_type);
          if (o.phone) o.phone = phoneDigits(o.phone);
          return o;
        });
        const noName = rows.filter((r) => !r.first_name).length;
        form.__rows = rows.filter((r) => r.first_name);
        box.innerHTML = `<div class="notice ${noName ? 'warn' : 'success'}">${icon('file-check', 'i16')}<span>พบ ${rows.length} แถว · นำเข้าได้ ${form.__rows.length} แถว${noName ? ` · ไม่มีชื่อ ${noName} แถว (ข้าม)` : ''}</span></div>`;
      } catch (e) { box.innerHTML = `<div class="notice danger">${icon('circle-alert', 'i16')}<span>${esc(errText(e))}</span></div>`; }
      refreshIcons();
    });
  }

  /* ---------------------------------------------------------------- actions */
  const ACTIONS = {
    'toggle-nav': () => shell.classList.toggle('nav-open'),
    account: () => accountDialog(),
    'change-password': () => passwordDialog(),
    logout: async () => { if (await UI.confirm('ออกจากระบบ TK HR และ Student Life บนเครื่องนี้?', { title: 'ออกจากระบบ', ok: 'ออกจากระบบ' })) Store.signOut(); },
    'me-create': () => personDialog(null, false),
    'me-edit': () => personDialog(Store.me, false),
    'person-confirm': async (b) => {
      const x = (Store.people || []).find((y) => y.id === b.dataset.id);
      if (!x) return;
      const yes = await UI.confirm(`ยืนยันว่าตรวจสอบข้อมูลของ ${fullName(x)} แล้ว? เจ้าตัวจะเห็นว่า "ตรวจสอบและอัปเดตแล้วเมื่อ" วันนี้`, { title: 'ยืนยันข้อมูลบุคลากร', ok: 'ยืนยัน', tone: 'info' });
      if (!yes) return;
      await Store.confirmPerson(x.id);
      toast('ยืนยันข้อมูลแล้ว');
      render();
    },
    'person-new': () => personDialog(null, true),
    'person-edit': (b) => personDialog((Store.people || []).find((x) => x.id === b.dataset.id), true),
    'person-delete': (b) => {
      const x = (Store.people || []).find((y) => y.id === b.dataset.id);
      if (!x) return;
      UI.deleteDialog({ title: 'ลบข้อมูลบุคลากร', text: `ลบ <b>${esc(fullName(x))}</b> ออกจากทะเบียน? · กู้คืนได้ภายใน 30 วันที่แท็บ "ที่ลบไว้"`,
        run: (pw) => Store.deletePerson(x.id, pw), onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว · กู้คืนได้ภายใน 30 วัน'); render(); } else toast('ลบไม่สำเร็จ: ' + r); } });
    },
    'person-restore': async (b) => { await Store.restore(b.dataset.id); toast('กู้คืนแล้ว'); render(); },
    'people-export': () => exportPeople(),
    'people-import': () => importDialog(),
    'people-seed': () => UI.confirm('สร้างรายชื่อในทะเบียนจากบัญชีครู / บุคลากรที่อนุมัติแล้วใน Student Life ทุกบัญชีที่ยังไม่มีในทะเบียน\n(แยกคำนำหน้า ชื่อ นามสกุล จากชื่อบัญชี · ข้อมูลอื่นกรอกหรือนำเข้าภายหลัง)', {
      title: 'สร้างจากบัญชีผู้ใช้', ok: 'สร้างรายชื่อ',
      run: async () => { const n = await Store.seedFromAccounts(); toast(n ? `เพิ่ม ${n} คนเข้าทะเบียนแล้ว` : 'ทุกบัญชีมีในทะเบียนแล้ว', n ? 'ok' : 'info'); render(); } }),
    'menu-save': async () => {
      const f = content.querySelector('#menu-form'); if (!f) return;
      const prefs = {};
      HRMods.MODULES.forEach((m) => m.items.forEach((it) => {
        const tiers = ['teacher', 'job', 'admin'].filter((t) => { const el = f.elements['m_' + it.k + '_' + t]; return el && el.checked; });
        if (tiers.length < 3) prefs[it.k] = tiers;   // all three = the default (shown to everyone who can open it) → not stored
      }));
      try { await Store.saveMenuPrefs(prefs); toast('บันทึกการตั้งค่าเมนูแล้ว'); render(); }
      catch (e) { toast(e.message || 'บันทึกไม่สำเร็จ', 'error'); }
    },
    'roles-edit': async (b) => {
      const a = (Store._accounts || []).find((x) => x.id === b.dataset.id);
      if (!a) return;
      const self = a.id === Store.profile.id;
      await Team.load();  // the person's jobs (hr_records kind team, same rows as แนะนำบุคลากรกลุ่มงาน)
      const d = UI.dialog({
        title: 'ตั้งสิทธิ์ TK HR',
        body: `<p><b>${esc(a.name || '—')}</b><br><span class="muted small">${esc(a.email || '')}</span></p>
          ${Object.entries(ROLE_TH).map(([k, l]) => `<label class="check"><input type="checkbox" name="r_${k}"${a.roles.includes(k) ? ' checked' : ''}${self && k === 'hr_admin' ? ' disabled' : ''}> ${esc(l)}</label>`).join('')}
          ${self ? '<p class="muted small">ถอนสิทธิ์ผู้ดูแลของตัวเองไม่ได้ (ให้ผู้ดูแลคนอื่นทำ)</p>' : ''}
          ${Team.personJobsHtml(a.id, a.roles.includes('hr_admin'))}`,
        onSubmit: async (v, form) => {
          const roles = Object.keys(ROLE_TH).filter((k) => v['r_' + k] || (self && k === 'hr_admin'));
          if (roles.slice().sort().join() !== a.roles.slice().sort().join()) await Store.setRoles(a.id, roles);
          await Team.savePersonJobs(a.id, form);
          if (self) await Store.loadRoles();  // also reloads own jobs (hr_my_jobs)
          toast('บันทึกสิทธิ์แล้ว');
          render();
        },
      });
      Team.bindPersonJobs(d.form);
    },
  };
  Object.assign(ACTIONS, Intern.ACTIONS, Leave.ACTIONS, Records.ACTIONS, Team.ACTIONS, Develop.ACTIONS, Attend.ACTIONS, window.Honor ? Honor.ACTIONS : {}, window.PA ? PA.ACTIONS : {}, window.Coach ? Coach.ACTIONS : {}, window.DevReport ? DevReport.ACTIONS : {});
  ACTIONS.theme = () => setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  ACTIONS['hr-bell'] = () => staffBell();

  /* ---------------------------------------------------------------- dark mode (17 Dec 2026)
     index.html sets html[data-theme] before the first paint (saved choice, else the device setting); the sun / moon button saves a choice */
  const THEME_BAR = { dark: '#14111A', light: '#A60000' };
  function themeBtns() {
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    document.querySelectorAll('.hr-theme').forEach((b) => { b.setAttribute('aria-pressed', String(dark)); b.setAttribute('aria-label', dark ? 'โหมดกลางวัน' : 'โหมดกลางคืน'); });
  }
  function setTheme(t, save = true) {
    document.documentElement.setAttribute('data-theme', t);
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', THEME_BAR[t] || THEME_BAR.light);
    themeBtns();
    if (save) { try { localStorage.setItem('hr-theme', t); } catch (e) { /* private mode */ } }
  }
  setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', false);
  try {
    // no saved choice = follow the device when it switches (e.g. automatic night mode)
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { let saved = null; try { saved = localStorage.getItem('hr-theme'); } catch (x) { /* */ } if (!saved) setTheme(e.matches ? 'dark' : 'light', false); });
  } catch (e) { /* old browser */ }

  /* ---------------------------------------------------------------- staff bell (17 Dec 2026)
     own hr_notices (written by private.push_notify for every hr-… tag, RLS = own rows); the red number = unread; read once a minute while visible */
  const bellUrl = (u) => (typeof u === 'string' && /^#\/[^\s"'<>]*$/.test(u) ? u : '#/');
  function staffBellCount() {
    const n = (Store.notices || []).filter((x) => !x.read_at).length;
    document.querySelectorAll('.hr-sbell .bell-n').forEach((b) => { b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n; });
    document.querySelectorAll('.hr-sbell').forEach((b) => b.setAttribute('aria-label', n ? `การแจ้งเตือน · ใหม่ ${n} รายการ` : 'การแจ้งเตือน'));
    if (window.Push) Push.badge(n);
    return n;
  }
  let bellBusy = false;
  async function pollBell() {
    if (bellBusy || document.hidden || !Store.isStaff() || Store.isIntern()) return;
    bellBusy = true;
    try { await Store.loadNotices(); staffBellCount(); sbNotice(); } catch (e) { /* offline: keep the old count */ } finally { bellBusy = false; }
  }
  // a newer งานสารบรรณ notice (tag hr-saraban: a letter routed to the department, a number issued) → reload sb_me once for the menu
  let sbSeen = null;
  function sbNotice() {
    const top = (Store.notices || []).find((x) => String(x.tag || '').startsWith('hr-saraban'));
    if (top && sbSeen !== null && top.at > sbSeen && window.Sb) Sb.onNotice();
    sbSeen = top ? top.at : sbSeen || '';
  }
  function staffBellHtml(list) {
    if (!list.length) return `<div class="ib-empty">${icon('bell-off', 'i28')}<b>ยังไม่มีการแจ้งเตือน</b><span class="muted small">งานที่รอคุณ ผลใบลา และคำขอต่าง ๆ จะขึ้นที่นี่ (เก็บไว้ 30 วัน)</span></div>`;
    return `<div class="ib-list">${list.map((x) => `<a class="ib-card${x.read_at ? '' : ' new'}" href="${esc(bellUrl(x.url))}" data-bell-go>
        <span class="ib-ic">${icon('bell', 'i20')}</span>
        <span class="ib-txt"><span class="ib-kick">${x.read_at ? 'การแจ้งเตือน' : 'ใหม่'}</span><b class="ib-title">${esc(x.title || '')}</b>
          ${x.body ? `<span class="ib-body">${esc(x.body)}</span>` : ''}<span class="ib-date">${esc(fmtDate(x.at, true))}</span></span></a>`).join('')}</div>`;
  }
  async function staffBell() {
    try { await Store.loadNotices(); } catch (e) { toast('โหลดการแจ้งเตือนไม่สำเร็จ: ' + errText(e)); return; }
    const list = Store.notices || [];
    const d = UI.dialog({ title: 'การแจ้งเตือน', cancelLabel: 'ปิด', body: staffBellHtml(list),
      footer: list.length ? `<button type="button" class="btn ghost" data-clear>${icon('trash-2', 'i16')} ล้างการแจ้งเตือน</button><button type="button" class="btn primary" data-close>ปิด</button>` : undefined });
    d.form.querySelectorAll('[data-bell-go]').forEach((a) => a.addEventListener('click', () => { const c = d.form.querySelector('[data-close]'); if (c) c.click(); else d.close && d.close(); }));
    const clr = d.form.querySelector('[data-clear]');
    if (clr) clr.addEventListener('click', () => UI.confirm('ล้างการแจ้งเตือนทั้งหมดในกล่องนี้? (ล้างทุกเครื่องที่เข้าด้วยบัญชีนี้)', { title: 'ล้างการแจ้งเตือน', ok: 'ล้าง',
      run: async () => { await Store.bellClear(list[0].at); staffBellCount(); const c = d.form.querySelector('[data-close]'); if (c) c.click(); toast('ล้างการแจ้งเตือนแล้ว'); } }));
    if (list.some((x) => !x.read_at)) Store.noticesSeen().then(staffBellCount, () => {});
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-href]');
    if (t && !e.target.closest('[data-action]')) { e.preventDefault(); go(t.dataset.href); return; }
    const b = e.target.closest('[data-action]');
    if (!b || !ACTIONS[b.dataset.action]) return;
    e.preventDefault();
    Promise.resolve().then(() => ACTIONS[b.dataset.action](b)).catch((err) => toast('ไม่สำเร็จ: ' + errText(err)));
  });
  window.addEventListener('hashchange', () => { if (Store.profile && !shell.hidden) render(); });

  /* ---------------------------------------------------------------- sign-in screens */
  // every screen before the app (sign-in, sign-up, password, waiting …) has the sun / moon button top right, like THK-Academic (user, 19 Dec 2026)
  const GATE_THEME = '<button type="button" class="icon-btn hr-theme hr-gtheme" data-action="theme" aria-label="โหมดกลางคืน" title="โหมดกลางคืน / กลางวัน"><i data-lucide="moon" class="th-moon"></i><i data-lucide="sun" class="th-sun"></i></button>';
  function gate(html) {
    gateEl.innerHTML = GATE_THEME + html;
    themeBtns();
    gateEl.hidden = false;
    shell.hidden = true;
    hideSplash();
    refreshIcons();
  }
  function hideSplash() { const s = document.getElementById('splash'); if (s) { s.classList.add('out'); setTimeout(() => s.remove(), 250); } }

  // show / hide password eye (16 Dec 2026): wraps every password field of a form; toggles type password <-> text
  function pwEye(root) {
    root.querySelectorAll('input[type=password]').forEach((inp) => {
      if (inp.parentNode.classList.contains('pw-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'pw-wrap';
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pw-eye';
      // one constant label; aria-pressed carries the state (a label that flips would read "pressed" + the opposite action)
      b.setAttribute('aria-label', 'แสดงรหัสผ่าน');
      const draw = (show) => { b.setAttribute('aria-pressed', show ? 'true' : 'false'); b.innerHTML = icon(show ? 'eye-off' : 'eye', 'i16'); };
      draw(false);
      // mouse / touch: the caret stays in the field (no focus move); keyboard (e.detail === 0): focus stays on the eye
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; draw(show); refreshIcons(); if (e.detail === 0) b.focus(); else inp.focus(); });
      wrap.appendChild(b);
    });
    refreshIcons();
  }

  function authScreen(note) {
    document.body.classList.add('auth-body');
    gate(`<div class="hr-auth">
      <div class="hr-auth-card card">
        <div class="hr-auth-logo"><img class="lg-l" src="img/logo-full.png?v=20261214c" alt="TK HR"><img class="lg-d" src="img/logo-full-dark.png?v=20261219h" alt="TK HR" loading="lazy"><span>กลุ่มบริหารงานบุคคล<br>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</span></div>
        <h2 class="hr-auth-title">เข้าสู่ระบบ</h2>
        <p class="muted small">ใช้บัญชีเดียวกับ Student Life · ครูที่ยังไม่มีบัญชี สมัครที่ <a href="${STUDENT_LIFE}" target="_blank" rel="noopener">Student Life</a> แล้วรอผู้ดูแลอนุมัติ</p>
        ${note ? `<div class="notice ${note.tone || 'danger'}">${icon('circle-alert', 'i16')}<span>${esc(note.text)}</span></div>` : ''}
        <form class="hr-login" id="hr-login" novalidate>
          <div class="field"><label for="li-email">อีเมล</label><div class="input-ic">${icon('mail', 'i16')}<input class="input" id="li-email" type="email" name="email" required autocomplete="username"></div></div>
          <div class="field"><div class="field-head"><label for="li-pw">รหัสผ่าน</label><a href="#" data-forgot>ลืมรหัสผ่าน?</a></div><div class="input-ic">${icon('lock', 'i16')}<input class="input" id="li-pw" type="password" name="password" required autocomplete="current-password"></div></div>
          <label class="check"><input type="checkbox" name="remember" checked> จดจำฉัน 30 วัน</label>
          <button class="btn primary" type="submit">${icon('log-in', 'i16')} เข้าสู่ระบบ</button>
          <button class="btn secondary" type="button" data-google>${icon('chrome', 'i16')} เข้าสู่ระบบด้วยบัญชี Google</button>
          <div id="li-msg" aria-live="polite"></div>
        </form>
        <div class="hr-join-row"><span class="muted small">นักศึกษาฝึกประสบการณ์ที่ยังไม่มีบัญชี</span><a class="btn green" href="#/join" data-join>${icon('user-plus', 'i16')} สมัครด้วยรหัสสมัคร</a></div>
      </div></div>`);
    const f = document.getElementById('hr-login'), msg = document.getElementById('li-msg');
    gateEl.querySelector('[data-join]').addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', location.pathname + '#/join'); joinScreen(''); });
    pwEye(f);
    const say = (t, tone = 'danger') => { msg.innerHTML = `<div class="notice ${tone}">${icon('circle-alert', 'i16')}<span>${esc(t)}</span></div>`; refreshIcons(); };
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!f.checkValidity()) { f.reportValidity(); return; }
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try { await Store.signIn(f.email.value.trim(), f.password.value, f.remember.checked); location.reload(); }
      catch (err) { say(/invalid/i.test(errText(err)) ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' : 'เข้าสู่ระบบไม่สำเร็จ: ' + errText(err)); btn.disabled = false; }
    });
    f.querySelector('[data-google]').addEventListener('click', async () => {
      try { if (await Store.signInWithGoogle(f.remember.checked)) location.reload(); } catch (err) { say(errText(err)); }
    });
    const fg = f.querySelector('[data-forgot]');
    let fgBusy = false, fgTimer = null;
    const fgTick = () => {
      const n = resetLeft();
      fg.textContent = n ? `ลืมรหัสผ่าน? (ขอใหม่ได้ใน ${n} วิ)` : 'ลืมรหัสผ่าน?';
      fg.setAttribute('aria-disabled', n ? 'true' : 'false');
      if (!n || !fg.isConnected) { clearInterval(fgTimer); fgTimer = null; }
    };
    const fgStart = () => { fgTick(); if (!fgTimer && resetLeft()) fgTimer = setInterval(fgTick, 1000); };
    fgStart();
    fg.addEventListener('click', async (e) => {
      e.preventDefault();
      if (fgBusy) return;
      const email = f.email.value.trim();
      if (!email || !f.email.checkValidity()) { say('กรอกอีเมลของบัญชีก่อน แล้วกด "ลืมรหัสผ่าน?" อีกครั้ง', 'info'); f.email.focus(); return; }
      const n = resetLeft();
      if (n) { say(`ขอลิงก์ได้อีกครั้งในอีก ${n} วินาที · ลิงก์ที่ส่งไปแล้วยังใช้ได้ ดูในกล่องจดหมายและจดหมายขยะ`, 'info'); return; }
      fgBusy = true; fg.textContent = 'กำลังส่ง…';
      try {
        await Store.resetPassword(email);
        resetHold(RESET_WAIT);
        say('ถ้าอีเมลนี้มีบัญชี ระบบส่งลิงก์ตั้งรหัสผ่านใหม่ไปแล้ว · เปิดอีเมล กดลิงก์ แล้วตั้งรหัสใหม่ (ไม่เห็น ดูในจดหมายขยะ)', 'success');
      } catch (err) {
        const w = (errText(err).match(/after (\d+) seconds?/i) || [])[1];
        if (w) resetHold(Number(w)); else if (/rate limit|too many/i.test(errText(err))) resetHold(RESET_WAIT);
        say(authText(err));
      } finally { fgBusy = false; fgStart(); }
    });
  }

  /* student teacher self sign-up (19 Dec 2026): #/join?code=XXXXXXXX (QR / link from the intern job). Step 1 checks the code (signed-out RPC:
     valid or why not + the round), step 2 = the student's own details + e-mail / password → signUp with meta hr_join; the shared handle_new_user
     creates the student teacher (role intern, waiting for the intern job to confirm). A wrong / full / expired code = sign-up refused by the database. */
  const JOIN_WHY = { invalid: 'ไม่พบรหัสสมัครนี้ ตรวจตัวอักษรอีกครั้ง', expired: 'รหัสสมัครนี้หมดอายุแล้ว', full: 'รหัสสมัครนี้มีผู้สมัครครบจำนวนแล้ว', closed: 'รหัสสมัครนี้ปิดแล้ว', busy: 'มีการลองรหัสผิดมากเกินไป รอสักครู่แล้วลองใหม่' };
  const joinCodeOf = (h) => (new URLSearchParams((h.split('?')[1] || '')).get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  function joinScreen(code = joinCodeOf(location.hash)) {
    document.body.classList.add('auth-body');
    gate(`<div class="hr-auth"><div class="hr-auth-card card hr-join">
      <div class="hr-auth-logo"><img class="lg-l" src="img/logo-full.png?v=20261214c" alt="TK HR"><img class="lg-d" src="img/logo-full-dark.png?v=20261219h" alt="TK HR" loading="lazy"><span>กลุ่มบริหารงานบุคคล<br>โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม</span></div>
      <h2 class="hr-auth-title">สมัครนักศึกษาฝึกประสบการณ์</h2>
      <form class="hr-login" id="jn-code" novalidate>
        <div class="field"><label for="jn-c">รหัสสมัคร (ได้จากงานฝึกประสบการณ์วิชาชีพ)</label><div class="input-ic">${icon('key-round', 'i16')}<input class="input mono" id="jn-c" name="code" required maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(code)}" placeholder="เช่น ABCD2345"></div></div>
        <button class="btn primary" type="submit">${icon('search-check', 'i16')} ตรวจรหัสสมัคร</button>
        <div id="jn-msg" aria-live="polite"></div></form>
      <form class="hr-login" id="jn-form" novalidate hidden>
        <div class="form-grid">
          <div class="field"><label for="jn-prefix">คำนำหน้า <span class="req">*</span></label><select class="select" id="jn-prefix" name="prefix" required><option value="">เลือก</option><option>นาย</option><option>นางสาว</option><option>นาง</option></select></div>
          <div class="field"><label for="jn-nick">ชื่อเล่น</label><input class="input" id="jn-nick" name="nick" maxlength="40"></div>
          <div class="field"><label for="jn-first">ชื่อ <span class="req">*</span></label><input class="input" id="jn-first" name="first_name" required maxlength="80" autocomplete="given-name"></div>
          <div class="field"><label for="jn-last">นามสกุล <span class="req">*</span></label><input class="input" id="jn-last" name="last_name" required maxlength="80" autocomplete="family-name"></div>
          <div class="field"><label for="jn-phone">เบอร์โทร <span class="req">*</span></label><input class="input" id="jn-phone" name="phone" required ${UI.numAttrs('phone')}></div>
          <div class="field"><label for="jn-uni">มหาวิทยาลัย <span class="req">*</span></label><input class="input" id="jn-uni" name="university" required maxlength="160"></div>
          <div class="field"><label for="jn-major">สาขาวิชา <span class="req">*</span></label><input class="input" id="jn-major" name="major" required maxlength="160"></div>
          <div class="field"><label for="jn-sup">อาจารย์นิเทศ (มหาวิทยาลัย)</label><input class="input" id="jn-sup" name="supervisor" maxlength="160"></div>
          <div class="field full"><label for="jn-email">อีเมล (ใช้เข้าสู่ระบบ) <span class="req">*</span></label><input class="input" id="jn-email" type="email" name="email" required maxlength="200" autocomplete="email"></div>
          <div class="field"><label for="jn-pw">รหัสผ่าน (อย่างน้อย 8 ตัว) <span class="req">*</span></label><input class="input" id="jn-pw" type="password" name="pw" minlength="8" required autocomplete="new-password"></div>
          <div class="field"><label for="jn-pw2">พิมพ์รหัสผ่านอีกครั้ง <span class="req">*</span></label><input class="input" id="jn-pw2" type="password" name="pw2" minlength="8" required autocomplete="new-password"></div>
        </div>
        <p class="muted small">สมัครแล้วเข้าสู่ระบบได้ทันที · ลงเวลาได้เมื่อเจ้าหน้าที่งานฝึกประสบการณ์ยืนยันการสมัครแล้ว</p>
        <button class="btn primary" type="submit">${icon('user-plus', 'i16')} สมัครสมาชิก</button>
        <div id="jn-msg2" aria-live="polite"></div></form>
      <a class="btn ghost" href="#/" data-back>${icon('arrow-left', 'i16')} กลับไปหน้าเข้าสู่ระบบ</a>
    </div></div>`);
    const fc = document.getElementById('jn-code'), ff = document.getElementById('jn-form');
    const say = (id, t, tone = 'danger') => { document.getElementById(id).innerHTML = t ? `<div class="notice ${tone}">${icon(tone === 'success' ? 'circle-check' : 'circle-alert', 'i16')}<span>${esc(t)}</span></div>` : ''; refreshIcons(); };
    gateEl.querySelector('[data-back]').addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', location.pathname + '#/'); authScreen(); });
    pwEye(ff);
    let ok = '';
    const checkCode = async () => {
      const c = fc.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length !== 8) { say('jn-msg', 'รหัสสมัครมี 8 ตัวอักษร'); return; }
      const btn = fc.querySelector('button'); btn.disabled = true;
      try {
        const r = await Store.joinCheck(c);
        if (!r || !r.ok) { ok = ''; ff.hidden = true; say('jn-msg', JOIN_WHY[r && r.reason] || 'รหัสสมัครใช้ไม่ได้'); return; }
        ok = c; fc.code.value = c;
        say('jn-msg', `รหัสถูกต้อง · ${r.label || ''}${r.term && r.year ? ` (ภาคเรียนที่ ${r.term}/${r.year})` : ''} · กรอกข้อมูลด้านล่าง`, 'success');
        ff.hidden = false; ff.first_name.focus();
      } catch (err) { say('jn-msg', 'ตรวจรหัสไม่สำเร็จ: ' + errText(err)); } finally { btn.disabled = false; }
    };
    fc.addEventListener('submit', (e) => { e.preventDefault(); checkCode(); });
    fc.code.addEventListener('input', () => { if (ok && fc.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '') !== ok) { ok = ''; ff.hidden = true; say('jn-msg', ''); } });
    ff.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!ok) { say('jn-msg2', 'ตรวจรหัสสมัครก่อน'); return; }
      if (!ff.checkValidity()) { ff.reportValidity(); return; }
      if (ff.pw.value !== ff.pw2.value) { say('jn-msg2', 'รหัสผ่านสองช่องไม่ตรงกัน'); return; }
      const v = Object.fromEntries(['prefix', 'first_name', 'last_name', 'nick', 'phone', 'university', 'major', 'supervisor'].map((k) => [k, ff[k].value.trim()]));
      const meta = { ...v, hr_join: ok, name: `${v.prefix}${v.first_name} ${v.last_name}`.trim() };
      const btn = ff.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        const s = await Store.signUpIntern(ff.email.value.trim(), ff.pw.value, meta);
        if (s) { history.replaceState(null, '', location.pathname + '#/'); location.reload(); return; }
        say('jn-msg2', 'สมัครแล้ว · เปิดอีเมลเพื่อยืนยัน แล้วกลับมาเข้าสู่ระบบ', 'success');
      } catch (err) {
        const t = errText(err);
        say('jn-msg2', /already|registered|exists/i.test(t) ? 'อีเมลนี้มีบัญชีแล้ว · กลับไปเข้าสู่ระบบด้วยอีเมลนี้ (ถ้าเป็นบัญชีนักศึกษาฝึกประสบการณ์ ติดต่องานฝึกประสบการณ์)'
          : /database error/i.test(t) ? 'สมัครไม่สำเร็จ: รหัสสมัครหมดอายุ ปิด หรือเต็มแล้ว หรือข้อมูลไม่ถูกต้อง · กดตรวจรหัสอีกครั้ง'
          : /password/i.test(t) ? 'รหัสผ่านง่ายเกินไปหรือสั้นเกินไป ลองรหัสผ่านอื่น' : 'สมัครไม่สำเร็จ: ' + t);
      } finally { btn.disabled = false; }
    });
    if (code.length === 8) checkCode();
  }

  /* เปลี่ยนรหัสผ่านของฉัน (user, 20 Dec 2026: "ทำเผื่อให้น้องฝึกสอนด้วย พร้อมกับการแก้ไขรหัสผ่านตัวเอง"): current + new twice; staff and student teachers */
  function passwordDialog() {
    UI.dialog({
      title: 'เปลี่ยนรหัสผ่าน', size: 'sm', submitLabel: 'เปลี่ยนรหัสผ่าน',
      body: `<p class="muted small">บัญชี ${esc((Store.profile && Store.profile.email) || '')} · ใช้ร่วมกับ Student Life (รหัสใหม่ใช้ได้ทั้งสองเว็บ)</p>
        <div class="field"><label for="cp-old">รหัสผ่านเดิม <span class="req">*</span></label><input class="input" id="cp-old" type="password" name="old" required autocomplete="current-password"></div>
        <div class="field"><label for="cp-new">รหัสผ่านใหม่ (อย่างน้อย 8 ตัว) <span class="req">*</span></label><input class="input" id="cp-new" type="password" name="pw" minlength="8" maxlength="72" required autocomplete="new-password"></div>
        <div class="field"><label for="cp-new2">พิมพ์รหัสผ่านใหม่อีกครั้ง <span class="req">*</span></label><input class="input" id="cp-new2" type="password" name="pw2" minlength="8" maxlength="72" required autocomplete="new-password"></div>
        <p class="muted small">จำรหัสเดิมไม่ได้ หรือปกติเข้าด้วย Google: ออกจากระบบ แล้วกด "ลืมรหัสผ่าน?" ที่หน้าเข้าสู่ระบบ</p>
        <div data-cp-msg aria-live="polite"></div>`,
      onSubmit: async (v, form) => {
        const m = form.querySelector('[data-cp-msg]');
        const bad = (t) => { m.innerHTML = `<div class="notice danger">${icon('circle-alert', 'i16')}<span>${esc(t)}</span></div>`; refreshIcons(); return false; };
        if (v.pw !== v.pw2) return bad('รหัสผ่านใหม่สองช่องไม่ตรงกัน');
        if (v.pw === v.old) return bad('รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม');
        try { await Store.changePassword(v.old, v.pw); }
        catch (err) {
          if (errText(err) === 'current') { form.old.value = ''; form.old.focus(); return bad('รหัสผ่านเดิมไม่ถูกต้อง · ถ้าเข้าด้วย Google และยังไม่เคยตั้งรหัสผ่าน ให้ใช้ "ลืมรหัสผ่าน?"'); }
          return bad(authText(err));
        }
        toast('เปลี่ยนรหัสผ่านแล้ว · ครั้งหน้าใช้รหัสใหม่');
      },
    });
    const d = document.querySelector('.dialog form') || document;
    pwEye(d);
  }
  function accountDialog() {
    const p = Store.profile; if (!p) return;
    const el = document.getElementById('hr-uchip');
    UI.dialog({
      title: 'บัญชีของฉัน', size: 'sm',
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button><button type="button" class="btn blue" data-action="change-password">${icon('key-round', 'i16')} เปลี่ยนรหัสผ่าน</button>`,
      body: `<div class="hr-acct">${UI.staffAvatar(p.id, p.name || '', 'lg')}<div><b>${esc((el && el.title) || p.name || '')}</b><div class="muted small">${esc(p.email || '')}</div></div></div>
        <p class="muted small">รูปโปรไฟล์เปลี่ยนได้ที่ <a href="${STUDENT_LIFE}" target="_blank" rel="noopener">Student Life</a> (กดรูปมุมขวาบน)</p>`,
    });
    const d = document.querySelector('.dialog'); if (d) UI.hydratePhotos(d);
  }

  // temp = signed in with a temporary password the intern job set (hr_temp_pw_until): an own password first, then the mark is cleared
  function recoveryScreen(temp) {
    gate(`<div class="hr-auth"><div class="hr-auth-card card"><h2>${temp ? 'ตั้งรหัสผ่านของคุณเอง' : 'ตั้งรหัสผ่านใหม่'}</h2>${temp ? '<div class="notice info"><span>คุณเข้าด้วยรหัสผ่านชั่วคราวที่เจ้าหน้าที่ตั้งให้ · ตั้งรหัสผ่านของตัวเองก่อนใช้งาน (ห้ามใช้รหัสชั่วคราวเดิม)</span></div>' : ''}<p class="muted small">รหัสใหม่ใช้กับ TK HR และ Student Life (บัญชีเดียวกัน)</p>
      <form id="hr-rec" class="hr-login" novalidate>
        <div class="field"><label for="rc-pw">รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)</label><input class="input" id="rc-pw" type="password" name="pw" minlength="8" required autocomplete="new-password"></div>
        <div class="field"><label for="rc-pw2">พิมพ์อีกครั้ง</label><input class="input" id="rc-pw2" type="password" name="pw2" minlength="8" required autocomplete="new-password"></div>
        <button class="btn primary" type="submit">บันทึกรหัสผ่าน</button>${temp ? `<button class="btn ghost" type="button" data-out>${icon('log-out', 'i16')} ออกจากระบบ</button>` : ''}<div id="rc-msg"></div></form></div></div>`);
    const out = gateEl.querySelector('[data-out]'); if (out) out.addEventListener('click', () => Store.signOut());
    const f = document.getElementById('hr-rec');
    pwEye(f);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const m = document.getElementById('rc-msg');
      if (!f.checkValidity()) { f.reportValidity(); return; }
      if (f.pw.value !== f.pw2.value) { m.innerHTML = '<div class="notice danger"><span>รหัสผ่านสองช่องไม่ตรงกัน</span></div>'; return; }
      try { await Store.updatePassword(f.pw.value); if (temp) await Store.tempPwDone().catch(() => null); location.hash = '#/'; location.reload(); } catch (err) { m.innerHTML = `<div class="notice danger"><span>${esc(authText(err))}</span></div>`; }
    });
  }

  function notStaffScreen(p) {
    const pending = p.role === 'pending';
    gate(`<div class="hr-auth"><div class="hr-auth-card card">
      <div class="hr-auth-brand"><img class="hr-mark" src="img/logo.png?v=20261214c" alt="" aria-hidden="true"><div><b>TK HR</b><span>กลุ่มบริหารงานบุคคล</span></div></div>
      <div class="notice warn">${icon('user-lock', 'i16')}<span>${p.role === 'intern' ? 'บัญชีนักศึกษาฝึกประสบการณ์นี้ยังไม่อยู่ในรายชื่อที่เปิดใช้งาน · ติดต่อผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ' : pending ? 'บัญชีนี้ยังรอผู้ดูแล Student Life อนุมัติ · เมื่ออนุมัติแล้วจึงเข้า TK HR ได้' : 'TK HR สำหรับครูและบุคลากรของโรงเรียน · บัญชีนี้ใช้ TK HR ไม่ได้'}</span></div>
      <p class="muted small">${esc(p.email || '')}</p>
      <div class="hr-login"><a class="btn secondary" href="${STUDENT_LIFE}">${icon('external-link', 'i16')} ไปที่ Student Life</a>
      <button class="btn ghost" type="button" data-out>${icon('log-out', 'i16')} ออกจากระบบ</button></div></div></div>`);
    gateEl.querySelector('[data-out]').addEventListener('click', () => Store.signOut());
  }

  /* ---------------------------------------------------------------- boot */
  async function boot() {
    try {
      if (Store.recovery()) {
        const s = await Store.session();
        if (s) return recoveryScreen();
      }
      const s = await Store.session();
      if (!s) {
        if (/^#\/join\b/.test(location.hash)) return joinScreen();
        const err = new URLSearchParams(location.hash.replace(/^#/, '')).get('error_description');
        return authScreen(err ? { text: 'เข้าสู่ระบบไม่สำเร็จ: ' + err } : null);
      }
      const p = await Store.loadProfile();
      if (!p) return authScreen();
      if (!Store.isStaff()) {
        // a student teacher (account not staff, linked by e-mail in hr_interns): own internship page only
        if (!(['pending', 'intern'].includes(p.role) && await Store.internMe().catch(() => null))) return notStaffScreen(p);
        if (await Store.tempPwUntil().catch(() => null)) return recoveryScreen(true);
        document.body.classList.add('intern-mode');
      } else {
        if (window.Sb) Sb.init({ sb: Store.sb, me: () => ({ id: Store.profile && Store.profile.id, name: (Store.me && fullName(Store.me)) || (Store.profile && Store.profile.name) }),
          site: 'hr', dept: 'hr', base: '#/sb', nav: () => { const { path, q } = parse(); drawNav(path, q); } });
        await Promise.all([Store.loadRoles(), Store.loadMe(), window.Sb ? Sb.loadMe() : null]);
        // mentors see the menu when they have student teachers (RLS returns only theirs)
        if (!Store.internReader()) await Store.loadInterns().catch(() => null);
      }
      if (/access_token|error_description/.test(location.hash) || /^#\/join\b/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');
      // installable app + notifications on this device (staff and student teachers); the staff bell reads its inbox once a minute while visible
      if (window.Push) Push.register();
      if (Store.isStaff()) { document.body.classList.add('staff-mode'); pollBell(); setInterval(pollBell, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) pollBell(); }); }
      gateEl.hidden = true;
      shell.hidden = false;
      hideSplash();
      await render();
    } catch (e) {
      gate(`<div class="hr-auth"><div class="hr-auth-card card"><div class="notice danger">${icon('wifi-off', 'i16')}<span>เชื่อมต่อฐานข้อมูลไม่ได้: ${esc(errText(e))}</span></div>
        <button class="btn primary" type="button" onclick="location.reload()">ลองอีกครั้ง</button></div></div>`);
    }
  }
  window.App = { render, go, bindFilter, hash: () => location.hash || '#/', setRoute: (h) => history.replaceState(null, '', h), _test: { fullName } };
  boot();
})();
