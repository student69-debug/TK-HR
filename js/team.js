/* TK HR — แนะนำบุคลากรกลุ่มงาน (user, 15 Dec 2026: "เพิ่มการแนะนำบุคลากรของแต่ละฝ่าย … เอาไว้ตรงเมนู ยึดตามงานที่ผมส่งให้ตอนแรก";
   then a picture of portrait cards per job: "การแนะนำบุคลากรของแต่ละงานเอาตามภาพแนบ … ใครเอาลิงก์ภาพมาวางได้ แอดมินของ TK-HR เท่านั้น").
   Who is responsible for each job of the 5 modules (HRMods.MODULES), the group's leaders on top, one portrait card per person.
   Data = hr_records kind 'team' (data.job = menu key or 'lead', data.role = role key, title = role label, person_id = hr_people)
   + hr_team_photos (one https picture link per person; only hr_admin writes, through hr_team_photo).
   Every staff member reads it (name, role, picture); only the TK HR admin adds / removes people (the assignment is the person's right to work on that job, migration hr_job_rights) and sets pictures.
   Every value goes through esc(). Route: #/team. */
(function () {
  const { esc, icon, toast } = UI;
  const LEAD_ROLES = { principal: 'ผู้อำนวยการโรงเรียน', director: 'รองผู้อำนวยการกลุ่มบริหารงานบุคคล', head: 'หัวหน้ากลุ่มบริหารงานบุคคล', deputy: 'รองหัวหน้ากลุ่มบริหารงานบุคคล', secretary: 'เลขานุการกลุ่มบริหารงานบุคคล' };
  const JOB_ROLES = { head: 'หัวหน้างาน', deputy: 'รองหัวหน้างาน', staff: 'เจ้าหน้าที่', assist: 'ผู้ช่วย' };
  const ORDER = ['principal', 'director', 'head', 'deputy', 'secretary', 'staff', 'assist'];
  const SKIP = ['me', 'team', 'license', 'sb'];  // not jobs of the original brief (own page, this page, added later inside ทะเบียนประวัติ, sb = the school-wide งานสารบรรณ page)
  // user, 1 Jan 2027: who holds these jobs is not shown to other staff (the database hides the rows too: hr_records policy, migration hr_team_hidden_jobs — keep both lists equal)
  const HIDDEN = ['evaluate', 'recruit'];
  // user, 1 Jan 2027: no section on this page at all (the job can still be given in ตั้งสิทธิ์ TK HR)
  const NO_PAGE = ['people'];
  const LABEL = { people: 'ทะเบียนประวัติบุคลากร', intern: 'ฝึกประสบการณ์วิชาชีพ' };  // fixed names (the menu labels change with the reader's rights)

  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const jobs = () => HRMods.MODULES.map((m) => ({ ...m, items: m.items.filter((it) => !SKIP.includes(it.k)) })).filter((m) => m.items.length);
  const jobLabel = (k) => { if (k === 'lead') return 'ผู้บริหารกลุ่มบริหารงานบุคคล'; const f = HRMods.find(k); return LABEL[k] || (f ? HRMods.label(f.it) : k); };
  const secTitle = (k) => { const l = jobLabel(k); return k === 'lead' ? l : 'บุคลากร' + (l.startsWith('งาน') ? '' : 'งาน') + l; };
  const rolesOf = (job) => (job === 'lead' ? LEAD_ROLES : JOB_ROLES);
  const sortRows = (a, b) => (ORDER.indexOf(a.data.role) - ORDER.indexOf(b.data.role)) || (a.created_at || '').localeCompare(b.created_at || '');

  // a Google Drive share link → a direct picture link (the file must be shared "anyone with the link")
  function photoUrl(u) {
    u = String(u || '').trim();
    const m = u.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/([\w-]{10,})|(?:open|uc|thumbnail)\?(?:.*&)?id=([\w-]{10,}))/);
    return m ? `https://lh3.googleusercontent.com/d/${m[1] || m[2]}=w800` : u;
  }
  const okUrl = (u) => /^https:\/\/[^\s"'<>\\]+$/.test(u) && u.length >= 12 && u.length <= 600;

  let dir = new Map(), rows = [], photos = new Map();

  /* ---- drag a picture onto a card (owner, 1 Jan 2027: "drag ภาพมาวางได้ โดยใช้ GAS เป็นตัวกลาง กับไดร์ฟ … คนที่เห็นแค่ผู้ดูแลเว็บ TK HR")
     the admin's own Apps Script web app saves the JPEG in Drive and shares it "anyone with the link"; the card shows it through lh3 */
  let drive;   // undefined = not loaded, null = not set up
  const driveId = (u) => ((String(u || '').match(/^https:\/\/lh3\.googleusercontent\.com\/d\/([\w-]{10,})/) || [])[1] || '');
  const randSecret = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
  const toB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('อ่านไฟล์ไม่ได้')); r.readAsDataURL(blob); });
  const GAS_OK = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,200}\/exec$/;
  async function loadDrive() { if (drive === undefined) drive = await Store.teamDriveGet().catch(() => null); return drive; }
  function driveSetup(after) {
    const secret = (drive && drive.secret) || randSecret();
    const d = UI.dialog({
      title: 'ที่เก็บรูปบุคลากร (Google Drive)', size: 'lg', submitLabel: 'บันทึก',
      body: `<p class="muted small">รูปที่ลากมาวางจะเก็บในโฟลเดอร์ "TK HR รูปบุคลากร" ของบัญชี Google ที่สร้างสคริปต์ และแชร์แบบ "ทุกคนที่มีลิงก์ดูได้" เพื่อให้การ์ดแสดงรูป (ทำครั้งเดียว)</p>
        <ol class="tm-steps">
          <li>เปิด <a href="https://script.google.com/home/start" target="_blank" rel="noopener">script.google.com</a> ด้วยบัญชีที่จะเก็บรูป → <b>โปรเจกต์ใหม่</b></li>
          <li>ลบโค้ดเดิม แล้ว <button type="button" class="btn sm blue" id="tm-copy">${icon('copy', 'i16')} คัดลอกโค้ดสคริปต์</button> ไปวาง (รหัสลับใส่ให้แล้ว) → บันทึก</li>
          <li><b>ทำให้ใช้งานได้ → การทำให้ใช้งานได้รายการใหม่</b> → ประเภท <b>เว็บแอป</b> · เรียกใช้ในฐานะ <b>ฉัน</b> · ผู้มีสิทธิ์เข้าถึง <b>ทุกคน</b> → กดอนุญาตสิทธิ์</li>
          <li>คัดลอก <b>URL ของเว็บแอป</b> (ลงท้ายด้วย /exec) มาวางด้านล่าง</li></ol>
        <div class="field"><label for="tm-gas">URL ของเว็บแอป</label><input class="input" id="tm-gas" name="url" type="url" maxlength="260" value="${esc((drive && drive.url) || '')}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">
          <span class="help">เว้นว่างแล้วบันทึก = ยกเลิกการเชื่อม (รูปเดิมยังอยู่) · บัญชีโรงเรียนที่ห้ามแชร์ "ทุกคนที่มีลิงก์" จะเปิดรูปไม่ได้ ให้ใช้บัญชีที่แชร์ได้</span></div>
        ${drive && drive.set_by ? `<p class="muted small">ตั้งค่าล่าสุดโดย ${esc(drive.set_by)} · ${esc(UI.fmtDate(drive.set_at, true))}</p>` : ''}`,
      onSubmit: async (v) => {
        const url = (v.url || '').trim();
        if (url && !GAS_OK.test(url)) throw new Error('URL ต้องเป็นเว็บแอป Apps Script ที่ลงท้ายด้วย /exec');
        await Store.teamDriveSet(url, url ? secret : null);
        drive = url ? { url, secret } : null;
        toast(url ? 'บันทึกแล้ว · ลากรูปมาวางบนการ์ดได้เลย' : 'ยกเลิกการเชื่อมแล้ว');
        if (url && after) after(); else App.render();
      },
    });
    d.form.querySelector('#tm-copy').addEventListener('click', async () => {
      try {
        const code = await (await fetch('docs/gas/team-photos.gs', { cache: 'no-store' })).text();
        await navigator.clipboard.writeText(code.replace('__SECRET__', secret));
        toast('คัดลอกโค้ดแล้ว');
      } catch { toast('คัดลอกไม่ได้ ลองใหม่อีกครั้ง'); }
    });
  }
  // crop (owner, 2 Jan 2027: "หลังจาก drag ขอ crop ก่อน"): the square the picture is cut to, from the pan / zoom on screen
  function cropRect(w, h, V, z, x, y) {
    const s = (V / Math.min(w, h)) * z;            // screen px per picture px (z = 1 covers the square)
    const cx = Math.min(0, Math.max(V - w * s, x)), cy = Math.min(0, Math.max(V - h * s, y));
    return { s, x: cx, y: cy, sx: cx ? -cx / s : 0, sy: cy ? -cy / s : 0, size: V / s };
  }
  function cropDialog(pid, file) {
    const name = pname(dir.get(pid));
    const src = URL.createObjectURL(file);
    const img = new Image();
    let V = 0, z = 1, x = 0, y = 0, drag = null;
    const d = UI.dialog({
      title: 'ครอบรูป · ' + name, submitLabel: 'อัปโหลด',
      body: `<div class="tm-crop" id="tm-crop"><img alt="" draggable="false"><span class="tm-crop-ring" aria-hidden="true"></span></div>
        <div class="tm-crop-zoom"><span aria-hidden="true">${icon('zoom-out', 'i16')}</span><input type="range" id="tm-zoom" min="1" max="4" step="0.01" value="1" aria-label="ซูม"><span aria-hidden="true">${icon('zoom-in', 'i16')}</span></div>
        <p class="muted small">ลากรูปเพื่อเลื่อน · เลื่อนแถบหรือหมุนล้อเมาส์เพื่อซูม · รูปจะถูกตัดเป็นสี่เหลี่ยมตามกรอบ</p>`,
      onSubmit: async () => {
        if (!img.naturalWidth) throw new Error('รูปยังโหลดไม่เสร็จ');
        const r = cropRect(img.naturalWidth, img.naturalHeight, V, z, x, y);
        const c = document.createElement('canvas'); c.width = c.height = 800;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 800);
        g.drawImage(img, r.sx, r.sy, r.size, r.size, 0, 0, 800, 800);
        const blob = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('แปลงรูปไม่ได้'))), 'image/jpeg', 0.85));
        await upload(pid, blob);
        URL.revokeObjectURL(src);
        App.render();
      },
    });
    const box = d.form.querySelector('#tm-crop'), pic = box.querySelector('img'), zoom = d.form.querySelector('#tm-zoom');
    const draw = () => {
      const r = cropRect(img.naturalWidth, img.naturalHeight, V, z, x, y);
      x = r.x; y = r.y;
      pic.style.width = img.naturalWidth * r.s + 'px'; pic.style.height = img.naturalHeight * r.s + 'px';
      pic.style.transform = `translate(${x}px, ${y}px)`;
    };
    const setZoom = (nz, fx = V / 2, fy = V / 2) => {   // keep the point under the finger / centre in place
      nz = Math.min(4, Math.max(1, nz));
      const k = nz / z; x = fx - (fx - x) * k; y = fy - (fy - y) * k; z = nz; zoom.value = String(nz); draw();
    };
    img.onload = () => {
      V = box.clientWidth || 300;
      const s = V / Math.min(img.naturalWidth, img.naturalHeight);
      x = (V - img.naturalWidth * s) / 2; y = (V - img.naturalHeight * s) / 2;
      pic.src = src; draw();
    };
    img.onerror = () => toast('อ่านไฟล์รูปไม่ได้');
    img.src = src;
    box.addEventListener('pointerdown', (e) => { drag = { id: e.pointerId, px: e.clientX, py: e.clientY, x, y }; box.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', (e) => { if (!drag || drag.id !== e.pointerId) return; x = drag.x + e.clientX - drag.px; y = drag.y + e.clientY - drag.py; draw(); });
    ['pointerup', 'pointercancel'].forEach((ev) => box.addEventListener(ev, () => { drag = null; }));
    box.addEventListener('wheel', (e) => { e.preventDefault(); const b = box.getBoundingClientRect(); setZoom(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - b.left, e.clientY - b.top); }, { passive: false });
    zoom.addEventListener('input', () => setZoom(Number(zoom.value)));
  }
  async function upload(pid, file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('ลากไฟล์รูปภาพ (JPG / PNG)');
    if (file.size > 20 * 1024 * 1024) throw new Error('รูปใหญ่เกิน 20 MB');
    const blob = file.type === 'image/jpeg' && file.size < 3 * 1024 * 1024 && !file.name ? file : await UI.squareImage(file, 800, 0.85);
    const body = JSON.stringify({ secret: drive.secret, name: 'staff-' + pid.slice(0, 8), data: await toB64(blob), old: driveId(photos.get(pid)) });
    let j;
    try { j = await (await fetch(drive.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body })).json(); }
    catch { throw new Error('ติดต่อสคริปต์ Google ไม่ได้ · ตรวจ URL และการ Deploy (ผู้มีสิทธิ์เข้าถึง = ทุกคน)'); }
    if (!j || !j.ok || !/^[\w-]{10,}$/.test(j.id || '')) throw new Error((j && j.error) || 'อัปโหลดไม่สำเร็จ');
    const url = `https://lh3.googleusercontent.com/d/${j.id}=w800`;
    await Store.setTeamPhoto(pid, url);
    photos.set(pid, url);
    return url;
  }
  // the one entry for a dropped / picked picture: asks for the set-up first when there is none
  async function take(pid, file, done) {
    if (!Store.isAdmin()) return;
    await loadDrive();
    if (!drive) return driveSetup(() => take(pid, file, done));
    if (!file || !/^image\//.test(file.type)) { toast('ลากไฟล์รูปภาพ (JPG / PNG)'); return; }
    if (file.size > 20 * 1024 * 1024) { toast('รูปใหญ่เกิน 20 MB'); return; }
    cropDialog(pid, file);   // crop first, the upload runs when the person presses อัปโหลด
  }
  function bindDrop(el, pid, done) {
    ['dragenter', 'dragover'].forEach((ev) => el.addEventListener(ev, (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); el.classList.add('tm-over'); }));
    ['dragleave', 'drop'].forEach((ev) => el.addEventListener(ev, () => el.classList.remove('tm-over')));
    el.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (!f) return; e.preventDefault(); take(pid, f, done); });
  }
  async function load() {
    const [d, r, ph] = await Promise.all([Store.loadDirectory().catch(() => []), Store.loadRecords(['team']), Store.loadTeamPhotos().catch(() => new Map())]);
    dir = new Map(d.map((p) => [p.id, p]));
    rows = r.filter((x) => x.status !== 'cancelled' && x.data && x.data.job && dir.has(x.person_id));
    photos = ph;
  }
  const of = (job) => rows.filter((x) => x.data.job === job).sort(sortRows);

  function card(x) {
    const p = dir.get(x.person_id), name = pname(p), url = photos.get(x.person_id);
    const acts = (Store.isAdmin() ? `<button type="button" class="tm-act" data-action="team-photo" data-person="${esc(x.person_id)}" title="ใส่รูป (ลากมาวาง / เลือกไฟล์ / ลิงก์)" aria-label="ใส่รูปของ ${esc(name)}">${icon('image-plus')}</button>` : '')
      + (Store.isAdmin() ? `<button type="button" class="tm-act" data-action="team-del" data-id="${esc(x.id)}" title="นำออก" aria-label="นำ ${esc(name)} ออกจาก${esc(jobLabel(x.data.job))}">${icon('x')}</button>` : '');
    return `<li class="tm-card"${Store.isAdmin() ? ` data-person="${esc(x.person_id)}"` : ''}><div class="tm-photo"><span class="tm-ini" aria-hidden="true">${esc(UI.staffInitial(name))}</span>
        ${url ? `<img src="${esc(url)}" alt="${esc(name)}" loading="lazy" referrerpolicy="no-referrer">` : ''}${acts ? `<div class="tm-acts">${acts}</div>` : ''}</div>
      <div class="tm-info"><b>${esc(name)}</b><span>${esc(x.title)}</span></div></li>`;
  }
  const addBtn = (job) => (Store.isAdmin() ? `<button type="button" class="btn sm ghost" data-action="team-add" data-job="${esc(job)}">${icon('user-plus', 'i16')} จัดผู้รับผิดชอบ</button>` : '');
  function section(k, it) {
    const list = of(k);
    if (NO_PAGE.includes(k)) return '';
    if (HIDDEN.includes(k) && !Store.isAdmin()) return '';
    if (!list.length && !Store.isAdmin()) return '';
    const head = it && HRMods.visible(it) && it.route ? `<a href="#/${esc(it.route)}" class="tm-go">${esc(secTitle(k))}</a>` : esc(secTitle(k));
    return `<section class="tm-sec${k === 'lead' ? ' lead' : ''}"><div class="tm-sec-head"><h3>${icon(k === 'lead' ? 'crown' : 'users', 'i20')}<span>${head}</span>${HIDDEN.includes(k) ? ' <span class="badge b-neutral">ไม่แสดงต่อบุคลากรทั่วไป</span>' : ''}</h3>${addBtn(k)}</div>
      ${list.length ? `<ul class="tm-cards">${list.map(card).join('')}</ul>` : '<p class="muted small tm-none">ยังไม่ได้ระบุผู้รับผิดชอบ</p>'}</section>`;
  }

  async function page(q) {
    await load();
    const term = (q.q || '').trim().toLowerCase().replace(/\s+/g, '');
    const hit = (job) => !term || (jobLabel(job) + of(job).map((x) => pname(dir.get(x.person_id)) + x.title).join('')).toLowerCase().replace(/\s+/g, '').includes(term);
    const lead = hit('lead') ? section('lead') : '';
    const mods = jobs().map((m) => {
      const secs = m.items.filter((it) => hit(it.k)).map((it) => section(it.k, it)).join('');
      return secs ? `<div class="tm-mod"><h2 class="tm-mod-title">${icon(m.icon, 'i16')} ${esc(m.title)}</h2>${secs}</div>` : '';
    }).join('');
    const search = `<form class="card tm-search no-print" data-filter role="search"><div class="field"><label for="tm-q">ค้นหาชื่อบุคลากรหรือชื่องาน</label>
      <input class="input" id="tm-q" name="q" value="${esc(q.q || '')}" placeholder="เช่น งานการลา หรือชื่อครู" autocomplete="off"></div></form>`;
    const empty = !lead && !mods ? `<div class="card">${UI.empty(term ? 'ไม่พบชื่อหรืองานที่ค้นหา' : 'ยังไม่ได้จัดผู้รับผิดชอบงาน', term ? 'search-x' : 'users')}</div>` : '';
    return {
      title: 'แนะนำบุคลากรกลุ่มงาน', html: search + lead + mods + empty,
      actions: Store.isAdmin() ? `<button class="btn blue" data-action="team-drive">${icon('hard-drive', 'i16')} ที่เก็บรูป (Google Drive)</button>` : '',
      after: () => {
        App.bindFilter('#/team');
        // a picture that does not load (wrong link, Drive file not shared) leaves the initial behind
        document.querySelectorAll('.tm-photo img').forEach((img) => img.addEventListener('error', () => img.remove(), { once: true }));
        // ผู้ดูแลเว็บ: drop a picture on a card
        if (Store.isAdmin()) document.querySelectorAll('.tm-card[data-person]').forEach((li) => bindDrop(li, li.dataset.person));
      },
    };
  }

  function addDialog(job) {
    const R = rolesOf(job);
    const have = new Set(of(job).map((x) => x.person_id));
    const list = [...dir.values()].filter((p) => !have.has(p.id)).sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '', 'th'));
    // type to find (user, 16 Dec 2026): the box narrows the list; spaces ignored; name, nickname, position or department
    const key = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
    const hay = new Map(list.map((p) => [p.id, key([pname(p), p.nick, p.position, p.dept].join(' '))]));
    const opt = (p) => `<option value="${esc(p.id)}">${esc(pname(p))}${p.position ? ' · ' + esc(p.position) : ''}</option>`;
    const d = UI.dialog({
      title: 'จัดผู้รับผิดชอบ · ' + jobLabel(job), size: 'sm', submitLabel: 'เพิ่ม',
      body: `<div class="field"><label for="tm-find">ค้นหาชื่อ</label><input class="input" id="tm-find" type="search" autocomplete="off" placeholder="พิมพ์ชื่อ ชื่อเล่น ตำแหน่ง หรือกลุ่มสาระ"></div>
        <div class="field"><label>ชื่อบุคลากร <span class="req">*</span> <span class="muted small" id="tm-count">ทั้งหมด ${list.length} คน</span></label><select class="select" name="person" required><option value="">— เลือกชื่อ —</option>${list.map(opt).join('')}</select></div>
        <div class="field"><label>หน้าที่ <span class="req">*</span></label><select class="select" name="role" required>${Object.entries(R).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></div>`,
      onSubmit: async (v) => {
        if (!R[v.role] || !dir.has(v.person)) throw new Error('เลือกชื่อและหน้าที่ให้ครบ');
        await Store.recordSave({ id: null, kind: 'team', seen: null, person_id: v.person, title: R[v.role], data: { job, role: v.role } });
        toast('เพิ่มแล้ว');
        App.render();
      },
    });
    const find = d.form.querySelector('#tm-find'), sel = d.form.querySelector('[name=person]'), count = d.form.querySelector('#tm-count');
    find.addEventListener('input', () => {
      const q = key(find.value), cur = sel.value;
      const hit = q ? list.filter((p) => hay.get(p.id).includes(q)) : list;
      sel.innerHTML = `<option value="">${hit.length ? '— เลือกชื่อ —' : '— ไม่พบชื่อนี้ —'}</option>${hit.map(opt).join('')}`;
      sel.value = hit.length === 1 ? hit[0].id : hit.some((p) => p.id === cur) ? cur : '';
      count.textContent = q ? `พบ ${hit.length} คน` : `ทั้งหมด ${list.length} คน`;
    });
    find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sel.focus(); } });
  }

  function photoDialog(pid) {
    const p = dir.get(pid), cur = photos.get(pid) || '';
    if (!p) return;
    const d = UI.dialog({
      title: 'รูปบุคลากร · ' + pname(p), size: 'sm', submitLabel: 'บันทึก',
      body: `<div class="tm-drop" id="tm-drop">${icon('image-up', 'i20')}<span>ลากรูปมาวางที่นี่ หรือ</span><button type="button" class="btn sm blue" id="tm-pick">เลือกไฟล์รูป</button><input type="file" accept="image/*" id="tm-file" hidden>
          <span class="muted small">เก็บใน Google Drive ของผู้ดูแล · ย่อเป็นรูปจัตุรัสให้เอง</span></div>
        <div class="tm-preview"><span class="tm-ini" aria-hidden="true">${esc(UI.staffInitial(pname(p)))}</span>${cur ? `<img src="${esc(cur)}" alt="" referrerpolicy="no-referrer">` : ''}</div>
        <div class="field"><label for="tm-url">ลิงก์รูป (https://)</label><input class="input" id="tm-url" name="url" type="url" maxlength="600" value="${esc(cur)}" placeholder="https://drive.google.com/file/d/…" autocomplete="off">
          <span class="help">วางลิงก์รูปภาพ หรือลิงก์แชร์ไฟล์ Google Drive (ไฟล์ต้องแชร์แบบ "ทุกคนที่มีลิงก์") · เว้นว่างแล้วบันทึก = ลบรูป · รูปจัตุรัสจะพอดีการ์ดที่สุด</span></div>`,
      onSubmit: async (v) => {
        const url = photoUrl(v.url);
        if (url && !okUrl(url)) throw new Error('ลิงก์รูปต้องขึ้นต้นด้วย https:// และไม่เกิน 600 ตัวอักษร');
        await Store.setTeamPhoto(pid, url);
        toast(url ? 'บันทึกรูปแล้ว' : 'ลบรูปแล้ว');
        App.render();
      },
    });
    // live preview while typing / pasting
    const box = d.form.querySelector('.tm-preview'), inp = d.form.elements.url;
    const show = () => {
      const u = photoUrl(inp.value);
      box.querySelectorAll('img').forEach((i) => i.remove());
      if (!okUrl(u)) return;
      const img = document.createElement('img');
      img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = u;
      img.addEventListener('error', () => img.remove(), { once: true });
      box.appendChild(img);
    };
    let t;
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(show, 300); });
    // drop or pick a file = upload through the admin's Apps Script to Drive, then close
    const drop = d.form.querySelector('#tm-drop'), file = d.form.querySelector('#tm-file');
    bindDrop(drop, pid, d.close);
    d.form.querySelector('#tm-pick').addEventListener('click', () => file.click());
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) take(pid, f, d.close); });
  }

  /* ---------------------------------------------------------------- jobs of ONE person (user, 19 Dec 2026, screenshot of ตั้งสิทธิ์ TK HR: "ทำไมไม่มีฝ่ายงานให้เลือก" → "เอาเลย")
     The same hr_records kind 'team' rows as the cards above, seen per account: a tick + role per job in the ตั้งสิทธิ์ dialog (#/admin).
     The account must be linked to a person in the registry (hr_people.user_id, read through hr_directory). */
  const personOf = (userId) => [...dir.values()].find((p) => p.user_id && p.user_id === userId) || null;
  const rowsOf = (personId) => rows.filter((x) => x.person_id === personId);
  const jobCount = (userId) => { const p = personOf(userId); return p ? new Set(rowsOf(p.id).filter((x) => x.data.job !== 'lead').map((x) => x.data.job)).size : 0; };
  function personJobsHtml(userId, admin) {
    const p = personOf(userId);
    if (!p) return `<div class="notice warn tm-pj-none">${icon('link-2-off', 'i16')}<span>บัญชีนี้ยังไม่ผูกกับทะเบียนบุคลากร จึงยังเลือกงานที่รับผิดชอบไม่ได้ · ผูกได้ที่ <a href="#/people?all=1">ทะเบียนประวัติบุคลากร</a> → แก้ไข → บัญชีผู้ใช้</span></div>`;
    const mine = rowsOf(p.id);
    const row = (k, label) => {
      const R = rolesOf(k), have = mine.find((x) => x.data.job === k), on = !!have;
      return `<div class="tm-pj-row"><label class="check"><input type="checkbox" name="pj_${esc(k)}" data-pj="${esc(k)}"${on ? ' checked' : ''}> <span>${esc(label)}</span></label>
        <select class="select" name="pjr_${esc(k)}" aria-label="หน้าที่ใน${esc(label)}"${on ? '' : ' disabled'}>${Object.entries(R).map(([rk, rl]) => `<option value="${esc(rk)}"${have && have.data.role === rk ? ' selected' : ''}>${esc(rl)}</option>`).join('')}</select></div>`;
    };
    const groups = jobs().map((m) => `<div class="tm-pj-mod">${esc(m.title)}</div>${m.items.map((it) => row(it.k, jobLabel(it.k))).join('')}`).join('');
    return `<fieldset class="tm-pj${admin ? ' is-admin' : ''}"><legend>งานที่รับผิดชอบ <span class="muted small" data-pj-n></span></legend>
      <p class="muted small tm-pj-hint">ติ๊กงานแล้วเลือกหน้าที่ · ครูทำงานนั้นได้ทันที และชื่อขึ้นในหน้า แนะนำบุคลากรกลุ่มงาน</p>
      <div class="notice tm-pj-admin">${icon('shield-check', 'i16')}<span>ผู้ดูแลเว็บทำได้ทุกงานอยู่แล้ว · ติ๊กเฉพาะงานที่อยากให้ชื่อขึ้นในหน้าแนะนำบุคลากร</span></div>
      <div class="tm-pj-list">${row('lead', jobLabel('lead'))}${groups}</div></fieldset>`;
  }
  function bindPersonJobs(form) {
    const box = form.querySelector('.tm-pj'); if (!box) return;
    const count = () => { const n = box.querySelectorAll('input[data-pj]:checked:not([data-pj=lead])').length; const el = box.querySelector('[data-pj-n]'); if (el) el.textContent = n ? `(${n} งาน)` : ''; };
    box.addEventListener('change', (e) => {
      const c = e.target.closest('input[data-pj]'); if (!c) return;
      const s = box.querySelector(`select[name="pjr_${c.dataset.pj}"]`); if (s) s.disabled = !c.checked;
      count();
    });
    const adm = form.querySelector('[name=r_hr_admin]');
    if (adm) adm.addEventListener('change', () => box.classList.toggle('is-admin', adm.checked));
    count();
  }
  // ticked job without a row = add · different role = remove the old row, add the new one · unticked = remove (cancel, like ✕ on the card)
  async function savePersonJobs(userId, form) {
    const p = personOf(userId); if (!p || !form.querySelector('.tm-pj')) return 0;
    const mine = rowsOf(p.id); let n = 0;
    for (const c of form.querySelectorAll('input[data-pj]')) {
      const k = c.dataset.pj, R = rolesOf(k), have = mine.filter((x) => x.data.job === k);
      const role = (form.querySelector(`select[name="pjr_${k}"]`) || {}).value;
      const keep = c.checked && R[role] ? have.find((x) => x.data.role === role) : null;
      for (const x of have) if (x !== keep) { await Store.recordAction(x.id, 'cancel'); n++; }
      if (c.checked && R[role] && !keep) { await Store.recordSave({ id: null, kind: 'team', seen: null, person_id: p.id, title: R[role], data: { job: k, role } }); n++; }
    }
    return n;
  }

  const ACTIONS = {
    'team-add': async (b) => { await load(); addDialog(b.dataset.job); },
    'team-photo': async (b) => { await load(); photoDialog(b.dataset.person); },
    'team-drive': async () => { await loadDrive(); driveSetup(); },
    'team-del': async (b) => {
      const x = rows.find((r) => r.id === b.dataset.id);
      if (!x) return;
      const ok = await UI.confirm(`นำ ${pname(dir.get(x.person_id))} ออกจาก ${jobLabel(x.data.job)}?`, { title: 'นำผู้รับผิดชอบออก', ok: 'นำออก', tone: 'danger' });
      if (!ok) return;
      await Store.recordAction(x.id, 'cancel');
      toast('นำออกแล้ว');
      App.render();
    },
  };

  window.Team = { page, ACTIONS, load, personJobsHtml, bindPersonJobs, savePersonJobs, jobCount, _test: { cropRect, crop: (f) => { dir = dir || new Map(); cropDialog("x", f); }, driveId, GAS_OK, HIDDEN, NO_PAGE, personOf, jobs, jobLabel, secTitle, photoUrl, okUrl, LEAD_ROLES, JOB_ROLES } };
})();
