/* TK HR — ยกย่องเชิดชูเกียรติ (ทำเนียบคนเก่ง) extras (owner, 2 Jan 2027:
   "เพิ่มแบบหลายคนได้ด้วย · ทำแบบวางภาพ drag ได้ · GAS มีปุ่มตั้งค่าใหม่สำหรับครูกลุ่มงานนี้ โชว์แค่ครูกลุ่มงาน").
   The honor card itself is rendered by js/records.js (hallCards); this module adds, for the honor job only:
   (1) add one award to many honorees at once (hr_honor_add_many);
   (2) a photo per card — drag a picture onto the card, or the image button → crop → the job's own Apps Script web app
       saves it in Drive (folder "TK HR ยกย่องเชิดชูเกียรติ") and shares it; the card shows it through lh3 (hr_honor_photo);
   (3) a per-job Google Drive setup button (hr_job_drive, job 'honor'), separate from แนะนำบุคลากร's store.
   Every value goes through esc(). Reuses UI.squareImage / UI.dialog. */
(function () {
  const { esc, icon, toast } = UI;
  const JOB = 'honor';
  const FOLDER = 'TK HR ยกย่องเชิดชูเกียรติ';
  const GAS_FILE = 'docs/gas/honor-photos.gs';
  const LEVELS = { school: 'ระดับโรงเรียน', area: 'ระดับเขตพื้นที่', province: 'ระดับจังหวัด / ภาค', nation: 'ระดับชาติ', intl: 'ระดับนานาชาติ' };
  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');

  let drive;   // undefined = not loaded, null = not set up
  const driveId = (u) => ((String(u || '').match(/^https:\/\/lh3\.googleusercontent\.com\/d\/([\w-]{10,})/) || [])[1] || '');
  const randSecret = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
  const toB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('อ่านไฟล์ไม่ได้')); r.readAsDataURL(blob); });
  const GAS_OK = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,200}\/exec$/;
  async function loadDrive() { if (drive === undefined) drive = await Store.jobDriveGet(JOB).catch(() => null); return drive; }

  /* ---------------------------------------------------------------- per-job Drive setup */
  function driveSetup(after) {
    const secret = (drive && drive.secret) || randSecret();
    const d = UI.dialog({
      title: 'ที่เก็บรูปยกย่องเชิดชูเกียรติ (Google Drive)', size: 'lg', submitLabel: 'บันทึก',
      body: `<p class="muted small">รูปที่ลากมาวางจะเก็บในโฟลเดอร์ "${esc(FOLDER)}" ของบัญชี Google ที่สร้างสคริปต์ และแชร์แบบ "ทุกคนที่มีลิงก์ดูได้" เพื่อให้การ์ดแสดงรูป (ทำครั้งเดียว · เป็นคนละที่เก็บกับแนะนำบุคลากร)</p>
        <ol class="tm-steps">
          <li>เปิด <a href="https://script.google.com/home/start" target="_blank" rel="noopener">script.google.com</a> ด้วยบัญชีที่จะเก็บรูป → <b>โปรเจกต์ใหม่</b></li>
          <li>ลบโค้ดเดิม แล้ว <button type="button" class="btn sm blue" id="hn-copy">${icon('copy', 'i16')} คัดลอกโค้ดสคริปต์</button> ไปวาง (รหัสลับใส่ให้แล้ว) → บันทึก</li>
          <li><b>ทำให้ใช้งานได้ → การทำให้ใช้งานได้รายการใหม่</b> → ประเภท <b>เว็บแอป</b> · เรียกใช้ในฐานะ <b>ฉัน</b> · ผู้มีสิทธิ์เข้าถึง <b>ทุกคน</b> → กดอนุญาตสิทธิ์</li>
          <li>คัดลอก <b>URL ของเว็บแอป</b> (ลงท้ายด้วย /exec) มาวางด้านล่าง</li></ol>
        <div class="field"><label for="hn-gas">URL ของเว็บแอป</label><input class="input" id="hn-gas" name="url" type="url" maxlength="260" value="${esc((drive && drive.url) || '')}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">
          <span class="help">เว้นว่างแล้วบันทึก = ยกเลิกการเชื่อม (รูปเดิมยังอยู่) · บัญชีโรงเรียนที่ห้ามแชร์ "ทุกคนที่มีลิงก์" จะเปิดรูปไม่ได้ ให้ใช้บัญชีที่แชร์ได้</span></div>
        ${drive && drive.set_by ? `<p class="muted small">ตั้งค่าล่าสุดโดย ${esc(drive.set_by)} · ${esc(UI.fmtDate(drive.set_at, true))}</p>` : ''}`,
      onSubmit: async (v) => {
        const url = (v.url || '').trim();
        if (url && !GAS_OK.test(url)) throw new Error('URL ต้องเป็นเว็บแอป Apps Script ที่ลงท้ายด้วย /exec');
        await Store.jobDriveSet(JOB, url, url ? secret : null);
        drive = url ? { url, secret } : null;
        toast(url ? 'บันทึกแล้ว · ลากรูปมาวางบนการ์ดได้เลย' : 'ยกเลิกการเชื่อมแล้ว');
        if (url && after) after(); else App.render();
      },
    });
    d.form.querySelector('#hn-copy').addEventListener('click', async () => {
      try {
        const code = await (await fetch(GAS_FILE, { cache: 'no-store' })).text();
        await navigator.clipboard.writeText(code.replace('__SECRET__', secret));
        toast('คัดลอกโค้ดแล้ว');
      } catch { toast('คัดลอกไม่ได้ ลองใหม่อีกครั้ง'); }
    });
  }

  /* ---------------------------------------------------------------- crop + upload (same as แนะนำบุคลากร) */
  function cropRect(w, h, V, z, x, y) {
    const s = (V / Math.min(w, h)) * z;
    const cx = Math.min(0, Math.max(V - w * s, x)), cy = Math.min(0, Math.max(V - h * s, y));
    return { s, x: cx, y: cy, sx: cx ? -cx / s : 0, sy: cy ? -cy / s : 0, size: V / s };
  }
  function cropDialog(recId, curUrl, file, name) {
    const src = URL.createObjectURL(file);
    const img = new Image();
    let V = 0, z = 1, x = 0, y = 0, drag = null;
    const d = UI.dialog({
      title: 'ครอบรูป' + (name ? ' · ' + name : ''), submitLabel: 'อัปโหลด',
      body: `<div class="tm-crop" id="hn-crop"><img alt="" draggable="false"><span class="tm-crop-ring" aria-hidden="true"></span></div>
        <div class="tm-crop-zoom"><span aria-hidden="true">${icon('zoom-out', 'i16')}</span><input type="range" id="hn-zoom" min="1" max="4" step="0.01" value="1" aria-label="ซูม"><span aria-hidden="true">${icon('zoom-in', 'i16')}</span></div>
        <p class="muted small">ลากรูปเพื่อเลื่อน · เลื่อนแถบหรือหมุนล้อเมาส์เพื่อซูม · รูปจะถูกตัดเป็นสี่เหลี่ยมตามกรอบ</p>`,
      onSubmit: async () => {
        if (!img.naturalWidth) throw new Error('รูปยังโหลดไม่เสร็จ');
        const r = cropRect(img.naturalWidth, img.naturalHeight, V, z, x, y);
        const c = document.createElement('canvas'); c.width = c.height = 800;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 800);
        g.drawImage(img, r.sx, r.sy, r.size, r.size, 0, 0, 800, 800);
        const blob = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('แปลงรูปไม่ได้'))), 'image/jpeg', 0.85));
        await upload(recId, curUrl, blob);
        URL.revokeObjectURL(src);
        App.render();
      },
    });
    const box = d.form.querySelector('#hn-crop'), pic = box.querySelector('img'), zoom = d.form.querySelector('#hn-zoom');
    const draw = () => {
      const r = cropRect(img.naturalWidth, img.naturalHeight, V, z, x, y);
      x = r.x; y = r.y;
      pic.style.width = img.naturalWidth * r.s + 'px'; pic.style.height = img.naturalHeight * r.s + 'px';
      pic.style.transform = `translate(${x}px, ${y}px)`;
    };
    const setZoom = (nz, fx = V / 2, fy = V / 2) => {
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
  async function upload(recId, curUrl, file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('ลากไฟล์รูปภาพ (JPG / PNG)');
    if (file.size > 20 * 1024 * 1024) throw new Error('รูปใหญ่เกิน 20 MB');
    const blob = file.type === 'image/jpeg' && file.size < 3 * 1024 * 1024 && !file.name ? file : await UI.squareImage(file, 800, 0.85);
    const body = JSON.stringify({ secret: drive.secret, name: 'honor-' + String(recId).slice(0, 8), data: await toB64(blob), old: driveId(curUrl) });
    let j;
    try { j = await (await fetch(drive.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body })).json(); }
    catch { throw new Error('ติดต่อสคริปต์ Google ไม่ได้ · ตรวจ URL และการ Deploy (ผู้มีสิทธิ์เข้าถึง = ทุกคน)'); }
    if (!j || !j.ok || !/^[\w-]{10,}$/.test(j.id || '')) throw new Error((j && j.error) || 'อัปโหลดไม่สำเร็จ');
    const url = `https://lh3.googleusercontent.com/d/${j.id}=w800`;
    await Store.honorPhoto(recId, url);
    return url;
  }
  async function take(recId, curUrl, name, file) {
    if (!Store.job(JOB)) return;
    await loadDrive();
    if (!drive) return driveSetup(() => take(recId, curUrl, name, file));
    if (!file || !/^image\//.test(file.type)) { toast('ลากไฟล์รูปภาพ (JPG / PNG)'); return; }
    if (file.size > 20 * 1024 * 1024) { toast('รูปใหญ่เกิน 20 MB'); return; }
    cropDialog(recId, curUrl, file, name);
  }
  function bindDrop(el) {
    ['dragenter', 'dragover'].forEach((ev) => el.addEventListener(ev, (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); el.classList.add('tm-over'); }));
    ['dragleave', 'drop'].forEach((ev) => el.addEventListener(ev, () => el.classList.remove('tm-over')));
    el.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (!f) return; e.preventDefault(); take(el.dataset.rec, el.dataset.photo || '', el.dataset.name || '', f); });
  }
  // called from records.js after() for the honor page
  function afterPage() {
    if (!Store.job(JOB)) return;
    document.querySelectorAll('.hr-fame[data-rec]').forEach((el) => bindDrop(el));
  }
  // image button on a card: pick a file, then the same crop → upload
  function pickPhoto(b) {
    const card = b.closest('.hr-fame'); if (!card) return;
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (f) take(card.dataset.rec, card.dataset.photo || '', card.dataset.name || '', f); });
    inp.click();
  }
  async function clearPhoto(b) {
    const card = b.closest('.hr-fame'); if (!card) return;
    if (!(await UI.confirm('นำรูปออกจากการ์ดนี้?', { title: 'ลบรูปยกย่อง', ok: 'นำออก', tone: 'danger' }))) return;
    await Store.honorPhoto(card.dataset.rec, null);
    toast('ลบรูปแล้ว'); App.render();
  }

  /* ---------------------------------------------------------------- add one award to many honorees */
  async function addMany() {
    await Records.names.load();
    const people = Records.names.all().filter((p) => p.active !== false).sort((a, b) => pname(a).localeCompare(pname(b), 'th'));
    if (!people.length) { toast('ยังไม่มีรายชื่อบุคลากร'); return; }
    const picked = new Set();
    const rowHtml = (p) => `<label class="hn-pick-row" data-name="${esc((pname(p) + ' ' + (p.nick || '') + ' ' + (p.position || '') + ' ' + (p.dept || '')).toLowerCase())}">
        <input type="checkbox" value="${esc(p.id)}"><span>${esc(pname(p))}${p.nick ? ` (${esc(p.nick)})` : ''}<span class="muted small"> · ${esc(p.position || p.dept || '')}</span></span></label>`;
    const d = UI.dialog({
      title: 'เพิ่มผู้ได้รับการยกย่อง (หลายคน)', size: 'lg', submitLabel: 'บันทึก',
      body: `<div class="field"><label for="hn-title">ชื่อรางวัล / การยกย่อง <span class="req">*</span></label><input class="input" id="hn-title" name="title" maxlength="200" required autocomplete="off"></div>
        <div class="form-grid">
          <div class="field"><label for="hn-level">ระดับ <span class="req">*</span></label><select class="select" id="hn-level" name="level" required>${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
          <div class="field"><label for="hn-date">วันที่ได้รับ <span class="req">*</span></label><input class="input" id="hn-date" name="d1" type="date" required></div>
        </div>
        <div class="field"><label for="hn-org">หน่วยงานที่มอบ</label><input class="input" id="hn-org" name="org" maxlength="200" autocomplete="off"></div>
        <div class="field"><label for="hn-search">ผู้ได้รับรางวัล <span class="req">*</span> <span class="muted small" id="hn-count">เลือกแล้ว 0 คน</span></label>
          <input class="input" id="hn-search" placeholder="พิมพ์เพื่อค้นหาชื่อ / ตำแหน่ง / ฝ่าย" autocomplete="off">
          <div class="hn-pick" id="hn-pick">${people.map(rowHtml).join('')}</div></div>`,
      onSubmit: async () => {
        const title = d.form.querySelector('#hn-title').value.trim();
        const level = d.form.querySelector('#hn-level').value;
        const d1 = d.form.querySelector('#hn-date').value;
        const org = d.form.querySelector('#hn-org').value.trim();
        if (!title) throw new Error('กรอกชื่อรางวัล');
        if (!d1) throw new Error('เลือกวันที่ได้รับ');
        const ids = [...picked];
        if (!ids.length) throw new Error('เลือกผู้ได้รับรางวัลอย่างน้อย 1 คน');
        if (ids.length > 100) throw new Error('เลือกได้ไม่เกิน 100 คนต่อครั้ง');
        const n = await Store.honorAddMany({ title, level, org, d1 }, ids);
        toast(`บันทึกแล้ว ${n} คน`);
        App.render();
      },
    });
    const pick = d.form.querySelector('#hn-pick'), count = d.form.querySelector('#hn-count'), search = d.form.querySelector('#hn-search');
    pick.addEventListener('change', (e) => {
      const cb = e.target.closest('input[type=checkbox]'); if (!cb) return;
      if (cb.checked) picked.add(cb.value); else picked.delete(cb.value);
      count.textContent = `เลือกแล้ว ${picked.size} คน`;
    });
    search.addEventListener('input', () => {
      const t = search.value.trim().toLowerCase();
      pick.querySelectorAll('.hn-pick-row').forEach((r) => { r.style.display = !t || r.dataset.name.includes(t) ? '' : 'none'; });
    });
  }

  const ACTIONS = {
    'honor-add-many': () => addMany(),
    'honor-drive': async () => { await loadDrive(); driveSetup(); },
    'honor-photo': (b) => pickPhoto(b),
    'honor-photo-clear': (b) => clearPhoto(b),
  };
  window.Honor = { ACTIONS, afterPage, _test: { cropRect, driveId, GAS_OK, LEVELS } };
})();
