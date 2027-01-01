/* TK HR — รายงานผลการอบรม (user, 1 Jan 2027: "ให้คุณครูบันทึกข้อมูลไว้แล้ว export ไปใช้ในงาน PA ได้ด้วย · อบรมไปใช้เกี่ยวกับนักเรียน กับไม่มีนักเรียน";
   design docs/specs/2027-01-01-dev-report-design.md). Tab "รายงานผล" of งานพัฒนาบุคลากร (#/dev?tab=report).
   A report is a row of the ชั่วโมงอบรม register (hr_records kind develop: self kind, own read; the develop job / TK HR admin /
   approvers / office job read every row — the database decides). Details live in data (data.r = 1 marks a full report);
   files: <id>/cert-* = certificate, <id>/pic-*.jpg = pictures. No database change.
   Exports: A4 memo (print / PDF), Word .doc (MHTML, pictures inside, editable), year summary for PA (print, Word, Excel).
   PA = ว PA (ก.ค.ศ.) indicators of a teacher; the round = fiscal year 1 Oct – 30 Sep. Every value goes through esc(). */
(function () {
  const { esc, icon, toast } = UI;
  const BKK = { timeZone: 'Asia/Bangkok' };
  const SCHOOL = 'โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม';
  const bkk = (d = new Date()) => new Intl.DateTimeFormat('en-CA', BKK).format(d);
  const isoOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const thaiDate = (iso) => (isoOk(iso) ? new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso + 'T00:00:00Z')) : '');
  const shortDate = (iso) => (isoOk(iso) ? new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', day: 'numeric', month: 'short', year: '2-digit' }).format(new Date(iso + 'T00:00:00Z')) : '');
  const fyOf = (iso) => Number(iso.slice(0, 4)) + (Number(iso.slice(5, 7)) >= 10 ? 1 : 0);
  const be = (y) => y + 543;
  const hrs = (n) => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 1 });
  const para = (t) => esc(t || '').replace(/\n/g, '<br>');
  const dots = '..............................................';

  /* ---------------------------------------------------------------- lists */
  const TYPES = { training: 'อบรม / สัมมนา', online: 'อบรมออนไลน์', plc: 'PLC', visit: 'ศึกษาดูงาน' };  // same keys as the register (records.js KINDS.develop)
  const TYPE_WORD = { training: 'การอบรม / สัมมนา', online: 'การอบรมออนไลน์', plc: 'กิจกรรมชุมชนการเรียนรู้ทางวิชาชีพ (PLC)', visit: 'การศึกษาดูงาน' };
  const FORMAT_TYPE = { onsite: 'training', hybrid: 'training', scholarship: 'training', online: 'online' };  // hr_trainings.format → type
  const USES = { student: 'ใช้กับนักเรียน', work: 'ใช้กับงาน (ไม่เกี่ยวกับนักเรียน)' };
  const WORKS = { dept: 'งานในกลุ่มสาระการเรียนรู้', measure: 'งานวัดและประเมินผล', care: 'งานระบบดูแลช่วยเหลือนักเรียน', academic: 'งานวิชาการ / หลักสูตร',
    office: 'งานธุรการ / สารบรรณ', tech: 'งานเทคโนโลยี / ข้อมูลสารสนเทศ', admin: 'งานบุคคล / งบประมาณ / บริหารทั่วไป', other: 'อื่น ๆ' };
  // ว PA (ก.ค.ศ.) indicators of a teacher; wording may be changed here if the school's PA form says it differently
  const PA_SIDES = [[1, 'ด้านที่ 1 การจัดการเรียนรู้'], [2, 'ด้านที่ 2 การส่งเสริมและสนับสนุนการจัดการเรียนรู้'], [3, 'ด้านที่ 3 การพัฒนาตนเองและวิชาชีพ']];
  const PA = {
    '1.1': 'สร้างและหรือพัฒนาหลักสูตร', '1.2': 'ออกแบบการจัดการเรียนรู้', '1.3': 'จัดกิจกรรมการเรียนรู้',
    '1.4': 'สร้างและหรือพัฒนาสื่อ นวัตกรรม เทคโนโลยี และแหล่งเรียนรู้', '1.5': 'วัดและประเมินผลการเรียนรู้',
    '1.6': 'ศึกษา วิเคราะห์ และสังเคราะห์ เพื่อแก้ปัญหาหรือพัฒนาการเรียนรู้', '1.7': 'จัดบรรยากาศที่ส่งเสริมและพัฒนาผู้เรียน', '1.8': 'อบรมและพัฒนาคุณลักษณะที่ดีของผู้เรียน',
    '2.1': 'จัดทำข้อมูลสารสนเทศของผู้เรียนและรายวิชา', '2.2': 'ดำเนินการตามระบบดูแลช่วยเหลือผู้เรียน', '2.3': 'ปฏิบัติงานวิชาการ และงานอื่น ๆ ของสถานศึกษา',
    '2.4': 'ประสานความร่วมมือกับผู้ปกครอง ภาคีเครือข่าย และหรือสถานประกอบการ',
    '3.1': 'พัฒนาตนเองอย่างเป็นระบบและต่อเนื่อง', '3.2': 'มีส่วนร่วมในการแลกเปลี่ยนเรียนรู้ทางวิชาชีพเพื่อพัฒนาการจัดการเรียนรู้',
    '3.3': 'นำความรู้ ความสามารถ ทักษะที่ได้จากการพัฒนาตนเองและวิชาชีพมาใช้ในการพัฒนาการจัดการเรียนรู้ การพัฒนาคุณภาพผู้เรียน และการพัฒนานวัตกรรม',
  };
  const PICS = 5;  // pictures per report (certificate + 5 = 6 of the 10 files a register row may hold)
  const MAX = { learn: 400, what: 1500, result: 1500, problem: 1000, share_note: 500 };

  /* ---------------------------------------------------------------- row helpers */
  const isReport = (x) => !!(x && x.data && x.data.r === 1);
  const filesOf = (x) => (Array.isArray(x.files) ? x.files : []);
  const picsOf = (x) => filesOf(x).filter((p) => /\/pic-[^/]+$/.test(p));
  const certOf = (x) => filesOf(x).filter((p) => !/\/pic-[^/]+$/.test(p)).slice(-1)[0] || '';  // newest non-picture file (old register files count as certificate)
  const isImg = (p) => /\.(jpe?g|png)$/i.test(p || '');
  const paOf = (x) => (Array.isArray(x.data && x.data.pa) ? x.data.pa : []).filter((c) => PA[c]).sort();
  const learnOf = (x) => (Array.isArray(x.data && x.data.learn) ? x.data.learn : []).map((s) => String(s || '').trim()).filter(Boolean);
  const fyRow = (x) => fyOf(isoOk(x.d1) ? x.d1 : bkk(new Date(x.created_at || Date.now())));
  const sumHrs = (list) => list.reduce((s, x) => s + (Number(x.num) || 0), 0);
  function span(x) {
    if (!isoOk(x.d1)) return '';
    return x.d2 && x.d2 !== x.d1 ? `${thaiDate(x.d1)} – ${thaiDate(x.d2)}` : thaiDate(x.d1);
  }
  const shortSpan = (x) => (isoOk(x.d1) ? shortDate(x.d1) + (x.d2 && x.d2 !== x.d1 ? '–' + shortDate(x.d2) : '') : '—');
  // default PA ticks: 3.1 always, 3.3 = the knowledge is used, 3.2 = PLC or shared with colleagues
  function paDefault(d) {
    const s = ['3.1', '3.3'];
    if (d.type === 'plc' || d.share) s.push('3.2');
    return s.sort();
  }
  // PA groups that apply to a way of use (side 3 always)
  const sidesFor = (use) => (use === 'student' ? [1, 3] : use === 'work' ? [2, 3] : [3]);
  const useText = (x) => (isReport(x) ? (x.data.use === 'work' ? 'ใช้กับงาน' : 'ใช้กับนักเรียน') : '');
  const workText = (d) => (d.work === 'other' ? d.work_other || 'อื่น ๆ' : WORKS[d.work] || d.work_other || '');

  /* ---------------------------------------------------------------- names (directory = work details every staff member may see) */
  let dirByUser = new Map(), dirById = new Map(), dirList = [];
  async function loadNames() {
    dirList = await Store.loadDirectory().catch(() => []);
    dirById = new Map(dirList.map((p) => [p.id, p]));
    dirByUser = new Map(dirList.filter((p) => p.user_id).map((p) => [p.user_id, p]));
  }
  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  function personOf(x) {
    const p = dirById.get(x.person_id) || dirByUser.get(x.user_id);
    if (p) return p;
    if (x.user_id && Store.profile && x.user_id === Store.profile.id && Store.me) return Store.me;
    return null;
  }
  const nameOf = (x) => pname(personOf(x)) || x.by_name || '';

  /* ---------------------------------------------------------------- rights (the database decides; these only hide buttons) */
  const mine = (x) => Store.profile && x.user_id === Store.profile.id;
  const canAll = () => Store.job('develop') || Store.readsAll();
  const canEdit = (x) => Store.job('develop') || (mine(x) && ['open', 'pending'].includes(x.status));

  /* ---------------------------------------------------------------- the memo (บันทึกข้อความ) */
  const nb = (rows) => `<table class="dr-nb" data-no-page><tbody>${rows}</tbody></table>`;
  function memoHtml(x) {
    const d = x.data || {}, p = personOf(x) || {};
    const name = nameOf(x) || dots, pos = p.position || 'ครู';
    const learn = learnOf(x), pa = paOf(x), pics = picsOf(x), cert = certOf(x);
    const typeWord = TYPE_WORD[d.type] || 'การอบรม / พัฒนาตนเอง';
    let n = 0;
    const h = (t) => `<h3>${++n}. ${esc(t)}</h3>`;
    const kv = (rows) => `<table class="ro-tbl dr-kv" data-no-page><tbody>${rows.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<tr><th class="ro-l">${esc(k)}</th><td class="ro-l">${para(String(v))}</td></tr>`).join('')}</tbody></table>`;
    const use = d.use === 'work'
      ? kv([['งานที่นำไปใช้', workText(d)], ['สิ่งที่ดำเนินการ', d.what || '']])
      : kv([['รายวิชา', d.subject || ''], ['ชั้น / ห้อง', d.classes || ''], ['จำนวนนักเรียน', d.n_students ? d.n_students + ' คน' : ''], ['วันที่นำไปใช้', thaiDate(d.used_on)], ['กิจกรรม / วิธีการที่นำไปใช้', d.what || '']]);
    const memo = `<div class="rp-official dr-memo">
      <h1 class="dr-title">บันทึกข้อความ</h1>
      <p><b>ส่วนราชการ</b> ${esc(SCHOOL)}</p>
      ${nb(`<tr><td><b>ที่</b> ${dots}</td><td><b>วันที่</b> ${esc(thaiDate(d.rdate) || dots)}</td></tr>`)}
      <p><b>เรื่อง</b> รายงานผล${esc(typeWord)}</p>
      <p><b>เรียน</b> ผู้อำนวยการ${esc(SCHOOL)}</p>
      <p class="ro-p">ด้วยข้าพเจ้า ${esc(name)} ตำแหน่ง ${esc(pos)}${p.dept ? ' ' + esc(p.dept) : ''} ได้เข้ารับ${esc(typeWord)} เรื่อง “${esc(x.title)}”${d.organizer ? ' จัดโดย ' + esc(d.organizer) : ''}${span(x) ? (x.d2 && x.d2 !== x.d1 ? ' ระหว่างวันที่ ' : ' เมื่อวันที่ ') + esc(span(x)) : ''}${d.place ? ' ณ ' + esc(d.place) : ''} จำนวน ${esc(hrs(x.num))} ชั่วโมง บัดนี้ได้เสร็จสิ้นแล้ว จึงขอรายงานผล ดังนี้</p>
      ${learn.length ? h('สาระสำคัญที่ได้เรียนรู้') + `<ol class="dr-ol">${learn.map((s) => `<li>${para(s)}</li>`).join('')}</ol>` : ''}
      ${isReport(x) ? h('การนำความรู้ไปใช้ (' + (USES[d.use] || USES.student) + ')') + use : ''}
      ${d.result ? h(d.use === 'work' ? 'ผลที่เกิดกับงาน' : 'ผลที่เกิดกับนักเรียน') + `<p class="ro-p">${para(d.result)}</p>` : ''}
      ${d.share ? h('การขยายผล / แลกเปลี่ยนเรียนรู้กับเพื่อนครู (PLC)') + `<p class="ro-p">${para(d.share_note || 'ได้ขยายผลและแลกเปลี่ยนเรียนรู้กับเพื่อนครู')}</p>` : ''}
      ${d.problem ? h('ปัญหาและแนวทางการพัฒนาต่อ') + `<p class="ro-p">${para(d.problem)}</p>` : ''}
      ${pa.length ? h('ความสอดคล้องกับข้อตกลงในการพัฒนางาน (PA)') + `<ul class="dr-pa">${pa.map((c) => `<li>☑ ${esc(c)} ${esc(PA[c])}</li>`).join('')}</ul>` : ''}
      ${cert || pics.length ? h('หลักฐานประกอบ') + `<p>${cert ? (isImg(cert) ? 'เกียรติบัตร / หลักฐานการเข้ารับการพัฒนา' : 'เกียรติบัตร / หลักฐานการเข้ารับการพัฒนา (ไฟล์ PDF แนบในระบบ)') : ''}${cert && pics.length ? ' · ' : ''}${pics.length ? 'ภาพประกอบ ' + pics.length + ' ภาพ' : ''} (ภาคผนวก)</p>` : ''}
      <p class="ro-p">จึงเรียนมาเพื่อโปรดทราบ</p>
      ${nb(`<tr><td class="dr-half"></td><td class="dr-sign">ลงชื่อ ${dots}<br>(${esc(name)})<br>${esc(pos)}<br>ผู้รายงาน</td></tr>`)}
      ${nb(`<tr><td class="dr-cm">ความคิดเห็นของหัวหน้ากลุ่มสาระการเรียนรู้<br>${dots}${dots}<br>ลงชื่อ ${dots}<br>(${dots})<br>หัวหน้ากลุ่มสาระการเรียนรู้</td>
        <td class="dr-cm">ความคิดเห็นของรองผู้อำนวยการ<br>${dots}${dots}<br>ลงชื่อ ${dots}<br>(${dots})<br>รองผู้อำนวยการกลุ่มบริหารงานบุคคล</td></tr>
        <tr><td class="dr-cm" colspan="2">ความคิดเห็นของผู้อำนวยการ &nbsp; ☐ ทราบ &nbsp; ☐ อื่น ๆ ${dots}${dots}<br>ลงชื่อ ${dots}<br>(${dots})<br>ผู้อำนวยการ${esc(SCHOOL)}</td></tr>`)}
    </div>`;
    if (!(cert && isImg(cert)) && !pics.length) return memo;
    const certRow = cert && isImg(cert) ? `<tr><td colspan="2" class="dr-picc"><img data-pic="${esc('hr-files:' + cert)}" class="dr-cert" width="560" alt="เกียรติบัตร"><br>เกียรติบัตร / หลักฐานการเข้ารับการพัฒนา</td></tr>` : '';
    const pairs = [];
    for (let i = 0; i < pics.length; i += 2) pairs.push(pics.slice(i, i + 2));
    const picRows = pairs.map((pr) => `<tr>${pr.map((p) => `<td class="dr-picc"><img data-pic="${esc('hr-files:' + p)}" class="dr-pic" width="300" alt="ภาพประกอบ"></td>`).join('')}${pr.length < 2 ? '<td></td>' : ''}</tr>`).join('');
    return memo + `<!--pb--><div class="rp-official dr-memo"><h3>ภาคผนวก · หลักฐานประกอบการรายงาน</h3><p>${esc(x.title)}</p>${nb(certRow + picRows)}</div>`;
  }

  /* ---------------------------------------------------------------- the year summary (PA) */
  function yearHtml(rows, person, fy) {
    const sorted = [...rows].sort((a, b) => String(a.d1 || '').localeCompare(String(b.d1 || '')));
    const p = person || {}, name = pname(p) || dots;
    const paCount = Object.keys(PA).map((c) => [c, sorted.filter((x) => paOf(x).includes(c)).length]).filter(([, k]) => k);
    const stu = sorted.filter((x) => isReport(x) && x.data.use !== 'work'), wrk = sorted.filter((x) => isReport(x) && x.data.use === 'work'), none = sorted.filter((x) => !isReport(x));
    return `<div class="rp-official dr-year">
      <div class="ro-head"><img src="img/school-logo.png" alt="" class="ro-logo" width="56" height="56"><h1>สรุปการพัฒนาตนเองและวิชาชีพ</h1>
        <div>ประจำปีงบประมาณ พ.ศ. ${esc(be(fy))} (รอบการประเมิน PA ${esc(thaiDate((fy - 1) + '-10-01'))} – ${esc(thaiDate(fy + '-09-30'))})</div><div>${esc(SCHOOL)}</div></div>
      <p><b>ชื่อ-สกุล</b> ${esc(name)} &nbsp; <b>ตำแหน่ง</b> ${esc(p.position || '—')}${p.dept ? ` &nbsp; <b>กลุ่มงาน / กลุ่มสาระ</b> ${esc(p.dept)}` : ''}</p>
      <h3>1. รายการพัฒนาตนเอง (${esc(sorted.length)} เรื่อง · ${esc(hrs(sumHrs(sorted)))} ชั่วโมง)</h3>
      <table class="ro-tbl dr-ytbl" data-no-page><thead><tr><th>ที่</th><th>เรื่อง / หลักสูตร</th><th>รูปแบบ · หน่วยงานที่จัด</th><th>วันที่</th><th>ชั่วโมง</th><th>การนำไปใช้</th><th>ตัวชี้วัด PA</th></tr></thead><tbody>
      ${sorted.length ? sorted.map((x, i) => `<tr><td>${i + 1}</td><td class="ro-l">${esc(x.title)}</td><td class="ro-l">${esc([TYPES[x.data.type] || '', x.data.organizer || ''].filter(Boolean).join(' · '))}</td>
        <td>${esc(shortSpan(x))}</td><td>${esc(hrs(x.num))}</td><td class="ro-l">${esc(isReport(x) ? (x.data.use === 'work' ? workText(x.data) || 'ใช้กับงาน' : [x.data.subject, x.data.classes].filter(Boolean).join(' ') || 'ใช้กับนักเรียน') : 'ยังไม่ได้รายงานผล')}</td><td>${esc(paOf(x).join(', '))}</td></tr>`).join('')
        : '<tr><td colspan="7">ยังไม่มีรายการในปีงบประมาณนี้</td></tr>'}
      <tr><td colspan="4" class="ro-l"><b>รวม</b></td><td><b>${esc(hrs(sumHrs(sorted)))}</b></td><td colspan="2"></td></tr></tbody></table>
      <h3>2. สรุปการนำความรู้ไปใช้</h3>
      <p>ใช้กับนักเรียน ${esc(stu.length)} เรื่อง · ใช้กับงาน ${esc(wrk.length)} เรื่อง${none.length ? ` · ยังไม่ได้รายงานผล ${esc(none.length)} เรื่อง` : ''} · ขยายผล / PLC ${esc(sorted.filter((x) => x.data.share || x.data.type === 'plc').length)} เรื่อง</p>
      ${paCount.length ? `<h3>3. จำนวนเรื่องตามตัวชี้วัดข้อตกลงในการพัฒนางาน (PA)</h3><table class="ro-tbl" data-no-page><thead><tr><th>ตัวชี้วัด</th><th>จำนวนเรื่อง</th></tr></thead><tbody>
        ${paCount.map(([c, k]) => `<tr><td class="ro-l">${esc(c)} ${esc(PA[c])}</td><td>${esc(k)}</td></tr>`).join('')}</tbody></table>` : ''}
      <p class="ro-date">ข้อมูล ณ วันที่ ${esc(thaiDate(bkk()))}</p>
      ${nb(`<tr><td class="dr-sign">ลงชื่อ ${dots}<br>(${esc(name)})<br>ผู้รายงาน</td><td class="dr-sign">ลงชื่อ ${dots}<br>(${dots})<br>ผู้บังคับบัญชา / ผู้รับรอง</td></tr>`)}
    </div>`;
  }

  /* ---------------------------------------------------------------- print + Word */
  // print only the sheet: copy it into #print-sheet (styles.css hides everything else while body.printing-sheet); wait for pictures first
  async function printSheet(html) {
    let el = document.getElementById('print-sheet');
    if (!el) { el = document.createElement('div'); el.id = 'print-sheet'; document.body.appendChild(el); }
    el.innerHTML = html;
    await Promise.all([...el.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 4000); }))));
    document.body.classList.add('printing-sheet');
    const done = () => { document.body.classList.remove('printing-sheet'); el.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  const WORD_CSS = `@page WordSection1{size:595.3pt 841.9pt;margin:2.0cm 2.0cm 2.0cm 2.5cm}div.WordSection1{page:WordSection1}
    body,p,td,th,li,div{font-family:"TH SarabunPSK","TH Sarabun New",Sarabun;font-size:16.0pt;line-height:1.15}
    h1{font-size:24.0pt;text-align:center;margin:0 0 6pt}h3{font-size:16.0pt;font-weight:bold;margin:8pt 0 2pt}
    p{margin:0 0 4pt}.ro-p{text-indent:36pt}.ro-head{text-align:center}.ro-date{text-align:right}
    table.ro-tbl{border-collapse:collapse;width:100%}table.ro-tbl td,table.ro-tbl th{border:solid windowtext 1.0pt;padding:1pt 5pt;vertical-align:top}
    table.dr-nb{border-collapse:collapse;width:100%}table.dr-nb td{border:none;vertical-align:top;padding:4pt}
    .dr-sign{text-align:center}.dr-picc{text-align:center}ul.dr-pa{list-style:none;margin:0;padding-left:12pt}`;
  const b64 = (bytes) => { let s = ''; const B = 0x8000; for (let i = 0; i < bytes.length; i += B) s += String.fromCharCode.apply(null, bytes.subarray(i, i + B)); return btoa(s); };
  const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
  // HTML → Word .doc (MHTML: the page and its pictures in one file; Word opens it and saves as .docx)
  async function toWord(html, filename) {
    const tags = html.match(/<img\b[^>]*>/g) || [];
    const paths = tags.map((t) => ((t.match(/data-pic="hr-files:([^"]+)"/) || [])[1] || '').replace(/&amp;/g, '&')).filter(Boolean);
    const signed = paths.length ? await Store.signedUrls('hr-files', paths) : new Map();
    const parts = [];
    let i = 0, out = html.replace('<!--pb-->', '<br clear="all" style="page-break-before:always">');
    for (const t of tags) {
      const pic = (t.match(/data-pic="hr-files:([^"]+)"/) || [])[1];
      const rel = (t.match(/src="(img\/[^"]+)"/) || [])[1];
      const url = pic ? signed.get(pic.replace(/&amp;/g, '&')) : rel ? new URL(rel, location.href).href : '';
      let rep = '';
      if (url) {
        try {
          const res = await fetch(url);
          if (res.ok) {
            const type = /png/i.test(res.headers.get('content-type') || rel || pic || '') ? 'image/png' : 'image/jpeg';
            const name = `file:///C:/dr/img${++i}.${type === 'image/png' ? 'png' : 'jpg'}`;
            parts.push({ name, type, data: b64(new Uint8Array(await res.arrayBuffer())) });
            const w = (t.match(/width="(\d+)"/) || [])[1], hgt = (t.match(/height="(\d+)"/) || [])[1];
            rep = `<img src="${name}"${w ? ` width="${w}"` : ''}${hgt ? ` height="${hgt}"` : ''} alt="">`;
          }
        } catch (e) { /* picture left out; the rest of the document still downloads */ }
      }
      out = out.replace(t, rep);
    }
    const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(filename)}</title><style>${WORD_CSS}</style></head><body><div class="WordSection1">${out}</div></body></html>`;
    const B = '----=_TKHR_' + Date.now().toString(36);
    const enc = new TextEncoder();
    let mht = `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="${B}"; type="text/html"\r\n\r\n--${B}\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: base64\r\nContent-Location: file:///C:/dr/report.htm\r\n\r\n${wrap76(b64(enc.encode(doc)))}`;
    parts.forEach((p) => { mht += `\r\n--${B}\r\nContent-Type: ${p.type}\r\nContent-Transfer-Encoding: base64\r\nContent-Location: ${p.name}\r\n\r\n${wrap76(p.data)}`; });
    mht += `\r\n--${B}--\r\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([mht], { type: 'application/msword' }));
    a.download = filename.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) + '.doc';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------------------------------------------------------------- Excel */
  const XL_HEAD = ['ลำดับ', 'เรื่อง / หลักสูตร', 'รูปแบบ', 'หน่วยงานที่จัด', 'สถานที่', 'วันที่เริ่ม', 'วันที่สิ้นสุด', 'ชั่วโมง', 'สิ่งที่ได้เรียนรู้', 'การนำไปใช้',
    'รายวิชา / งาน', 'ชั้น / ห้อง', 'จำนวนนักเรียน', 'กิจกรรม / สิ่งที่ดำเนินการ', 'ผลที่เกิดขึ้น', 'ขยายผล / PLC', 'ปัญหาและแนวทางพัฒนา', 'ตัวชี้วัด PA', 'วันที่รายงาน'];
  function xlRow(x, i) {
    const d = x.data || {}, r = isReport(x);
    return [i + 1, x.title, TYPES[d.type] || '', d.organizer || '', d.place || '', x.d1 || '', x.d2 || '', Number(x.num) || 0, learnOf(x).join(' | '),
      r ? (d.use === 'work' ? 'ใช้กับงาน' : 'ใช้กับนักเรียน') : 'ยังไม่ได้รายงานผล', r ? (d.use === 'work' ? workText(d) : d.subject || '') : '', r && d.use !== 'work' ? d.classes || '' : '',
      r && d.use !== 'work' && d.n_students ? Number(d.n_students) : '', d.what || '', d.result || '', d.share ? 'ใช่' + (d.share_note ? ': ' + d.share_note : '') : '',
      d.problem || '', paOf(x).join(', '), d.rdate || ''];
  }
  async function excel(rows, filename, withName) {
    const X = await UI.loadXlsx(), wb = X.utils.book_new();
    const sorted = [...rows].sort((a, b) => (withName ? nameOf(a).localeCompare(nameOf(b), 'th') : 0) || String(a.d1 || '').localeCompare(String(b.d1 || '')));
    const head = withName ? ['ชื่อ-สกุล', 'ตำแหน่ง', ...XL_HEAD] : XL_HEAD;
    const aoa = [head, ...sorted.map((x, i) => (withName ? [nameOf(x), (personOf(x) || {}).position || '', ...xlRow(x, i)] : xlRow(x, i)))];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(aoa), 'รายงานผลการอบรม');
    X.writeFile(wb, filename + '.xlsx');
  }

  /* ---------------------------------------------------------------- page */
  const H = (o) => '#/dev?' + new URLSearchParams(Object.entries({ tab: 'report', ...o }).filter(([, v]) => v != null && v !== '')).toString();
  let view = { rows: [], fy: 0, who: null };  // what the year buttons / Excel export use
  function stat(ic, label, val, unit, tone, link, on) {
    return `<a class="card stat link${on ? ' on' : ''}" href="${esc(link)}"><div class="lbl"><span class="ic ${tone}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(val)}<small> ${esc(unit)}</small></div></a>`;
  }
  const paChips = (x) => paOf(x).map((c) => `<span class="badge dr-pa-chip" title="${esc(PA[c])}">${esc(c)}</span>`).join(' ');
  function rowHtml(x) {
    const r = isReport(x);
    const acts = `<div class="row-acts">${r ? `<button type="button" class="icon-btn" data-action="dr-view" data-id="${esc(x.id)}" title="ดู / พิมพ์ / Word" aria-label="ดูรายงาน ${esc(x.title)}">${icon('file-text')}</button>` : ''}
      ${canEdit(x) ? `<button type="button" class="${r ? 'icon-btn' : 'btn sm primary'}" data-action="dr-edit" data-id="${esc(x.id)}" title="${r ? 'แก้ไข' : 'เขียนรายงาน'}" aria-label="${r ? 'แก้ไข' : 'เขียนรายงาน'} ${esc(x.title)}">${icon(r ? 'pencil' : 'pen-line', 'i16')}${r ? '' : ' เขียนรายงาน'}</button>
        <button type="button" class="icon-btn" data-action="dr-del" data-id="${esc(x.id)}" title="ลบ" aria-label="ลบ ${esc(x.title)}">${icon('trash-2')}</button>` : ''}</div>`;
    return `<tr><td><span class="hr-cellw"><b>${esc(x.title)}</b><br><span class="muted small">${esc(shortSpan(x))}${x.data.type ? ' · ' + esc(TYPES[x.data.type] || '') : ''}${x.data.organizer ? ' · ' + esc(x.data.organizer) : ''}</span></span></td>
      <td class="nowrap">${esc(hrs(x.num))}</td>
      <td>${r ? `<span class="badge ${x.data.use === 'work' ? 'b-info' : 'b-success'}">${esc(useText(x))}</span>${x.data.share ? ' <span class="badge">PLC / ขยายผล</span>' : ''}` : '<span class="badge b-warning">ยังไม่ได้รายงานผล</span>'}</td>
      <td>${paChips(x) ? `<span class="dr-pacell">${paChips(x)}</span>` : '—'}</td><td>${acts}</td></tr>`;
  }
  function listCard(rows, head, buttons) {
    return `<div class="card"><div class="card-head dr-head"><h3>${icon('file-text', 'i16')} ${esc(head)}</h3><div class="actions">${buttons}</div></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>เรื่อง / หลักสูตร</th><th>ชั่วโมง</th><th>การนำไปใช้</th><th>ตัวชี้วัด PA</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>
      ${rows.length ? rows.map(rowHtml).join('') : `<tr><td colspan="5">${UI.empty('ยังไม่มีรายงานในปีงบประมาณนี้', 'file-text')}</td></tr>`}</tbody></table></div></div>`;
  }
  const useFilter = (rows, use) => (use === 'student' ? rows.filter((x) => isReport(x) && x.data.use !== 'work') : use === 'work' ? rows.filter((x) => isReport(x) && x.data.use === 'work') : use === 'none' ? rows.filter((x) => !isReport(x)) : rows);
  function cards(rows, base, use) {
    return `<div class="grid g4">
      ${stat('file-text', 'รายงานทั้งหมด', rows.length, 'เรื่อง', 'red', H({ ...base }), !use)}
      ${stat('clock', 'ชั่วโมงพัฒนารวม', hrs(sumHrs(rows)), 'ชั่วโมง', 'blue', H({ ...base }), false)}
      ${stat('users-round', 'ใช้กับนักเรียน', useFilter(rows, 'student').length, 'เรื่อง', 'green', H({ ...base, use: 'student' }), use === 'student')}
      ${stat('briefcase-business', 'ใช้กับงาน', useFilter(rows, 'work').length, 'เรื่อง', 'amber', H({ ...base, use: 'work' }), use === 'work')}</div>
      ${useFilter(rows, 'none').length ? `<p class="no-print"><a class="badge b-warning" href="${esc(H({ ...base, use: 'none' }))}">ยังไม่ได้รายงานผล ${esc(useFilter(rows, 'none').length)} เรื่อง · กดเพื่อดู</a></p>` : ''}`;
  }
  function fyBar(q, years, fy, extra = '') {
    return `<form class="toolbar dr-bar no-print" data-filter>${q.rv ? `<input type="hidden" name="rv" value="${esc(q.rv)}">` : ''}${q.who ? `<input type="hidden" name="who" value="${esc(q.who)}">` : ''}
      <label class="dr-fy">ปีงบประมาณ <select class="select" name="fy" aria-label="ปีงบประมาณ">${years.map((y) => `<option value="${y}"${y === fy ? ' selected' : ''}>พ.ศ. ${be(y)}</option>`).join('')}</select></label>${extra}</form>
      <p class="muted small no-print">ปีงบประมาณ = รอบการประเมิน PA (1 ตุลาคม – 30 กันยายน)</p>`;
  }

  async function tab(q) {
    const all = await Store.loadRecords(['develop']);
    await loadNames();
    const curFy = fyOf(bkk());
    const years = [...new Set([curFy, ...all.map(fyRow)])].sort((a, b) => b - a);
    const fy = years.includes(Number(q.fy)) ? Number(q.fy) : curFy;
    const inFy = all.filter((x) => fyRow(x) === fy);
    const subs = canAll() ? `<div class="chips no-print"><a class="chip${q.rv !== 'all' ? ' on' : ''}" href="${esc(H({ fy }))}">รายงานของฉัน</a><a class="chip${q.rv === 'all' ? ' on' : ''}" href="${esc(H({ rv: 'all', fy }))}">ภาพรวมบุคลากร</a></div>` : '';
    const use = ['student', 'work', 'none'].includes(q.use) ? q.use : '';

    if (q.rv === 'all' && canAll()) {
      const who = q.who && dirByUser.has(q.who) ? q.who : '';
      if (who) {
        const rows = inFy.filter((x) => x.user_id === who), p = dirByUser.get(who);
        view = { rows, fy, who: p };
        return subs + fyBar(q, years, fy) + `<p><a class="btn sm ghost" href="${esc(H({ rv: 'all', fy }))}">${icon('arrow-left', 'i16')} กลับภาพรวม</a></p>` + cards(rows, { rv: 'all', who, fy }, use)
          + listCard(useFilter(rows, use), `${pname(p)} · ปีงบประมาณ ${be(fy)}`, `<button type="button" class="btn blue" data-action="dr-year">${icon('printer', 'i16')} สรุปทั้งปี (PA)</button>`);
      }
      const staff = dirList.filter((p) => p.user_id);
      const term = (q.q || '').trim().replace(/\s+/g, '').toLowerCase();
      const st = ['done', 'none'].includes(q.st) ? q.st : '';
      const per = staff.map((p) => { const rs = inFy.filter((x) => x.user_id === p.user_id); return { p, rs, h: sumHrs(rs) }; });
      const done = per.filter((r) => r.rs.length);
      const list = per.filter((r) => (!term || (pname(r.p) + (r.p.nick || '') + (r.p.dept || '')).replace(/\s+/g, '').toLowerCase().includes(term)) && (!st || (st === 'done') === !!r.rs.length))
        .sort((a, b) => b.rs.length - a.rs.length || pname(a.p).localeCompare(pname(b.p), 'th'));
      view = { rows: inFy, fy, who: null };
      const chip = (v, l) => `<a class="chip${st === v ? ' on' : ''}" href="${esc(H({ rv: 'all', fy, st: v, q: q.q }))}">${esc(l)}</a>`;
      return subs + fyBar(q, years, fy, `<input class="input" name="q" value="${esc(q.q || '')}" placeholder="ค้นหาชื่อ / กลุ่มงาน" aria-label="ค้นหาชื่อ" autocomplete="off">${st ? `<input type="hidden" name="st" value="${esc(st)}">` : ''}`)
        + `<div class="grid g4">${stat('users', 'บุคลากรที่รายงานแล้ว', done.length + ' / ' + staff.length, 'คน', 'red', H({ rv: 'all', fy, st: 'done' }), st === 'done')}
          ${stat('file-text', 'รายงานทั้งหมด', inFy.length, 'เรื่อง', 'blue', H({ rv: 'all', fy }), !st)}
          ${stat('clock', 'ชั่วโมงพัฒนารวม', hrs(sumHrs(inFy)), 'ชั่วโมง', 'green', H({ rv: 'all', fy }), false)}
          ${stat('user-x', 'ยังไม่มีรายงาน', staff.length - done.length, 'คน', 'amber', H({ rv: 'all', fy, st: 'none' }), st === 'none')}</div>
        <div class="card"><div class="card-head dr-head"><h3>${icon('users', 'i16')} รายงานผลการอบรมรายบุคคล · ปีงบประมาณ ${esc(be(fy))}</h3>
          <div class="actions"><button type="button" class="btn green" data-action="dr-xlsx">${icon('file-down', 'i16')} ส่งออก Excel ทุกรายงาน</button></div></div>
          <div class="chips no-print dr-chips">${chip('', 'ทั้งหมด')}${chip('done', 'รายงานแล้ว')}${chip('none', 'ยังไม่มีรายงาน')}</div>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ-สกุล</th><th>ตำแหน่ง / กลุ่มงาน</th><th>เรื่อง</th><th>ชั่วโมง</th><th>ใช้กับนักเรียน</th><th>ใช้กับงาน</th><th><span class="sr-only">ดู</span></th></tr></thead><tbody>
          ${list.length ? list.map((r) => `<tr><td>${esc(pname(r.p))}</td><td><span class="hr-cellw">${esc([r.p.position, r.p.dept].filter(Boolean).join(' · ') || '—')}</span></td>
            <td>${esc(r.rs.length)}</td><td>${esc(hrs(r.h))}</td><td>${esc(useFilter(r.rs, 'student').length)}</td><td>${esc(useFilter(r.rs, 'work').length)}</td>
            <td>${r.rs.length ? `<a class="btn sm blue" href="${esc(H({ rv: 'all', fy, who: r.p.user_id }))}">${icon('eye', 'i16')} ดู</a>` : ''}</td></tr>`).join('')
            : `<tr><td colspan="7">${UI.empty('ไม่พบบุคลากร', 'search-x')}</td></tr>`}</tbody></table></div></div>`;
    }

    const rows = inFy.filter(mine);
    view = { rows, fy, who: Store.me || dirByUser.get(Store.profile.id) || null };
    return subs + fyBar(q, years, fy) + cards(rows, { fy }, use)
      + listCard(useFilter(rows, use), `รายงานผลการอบรมของฉัน · ปีงบประมาณ ${be(fy)}`,
        `<button type="button" class="btn primary" data-action="dr-new">${icon('plus', 'i16')} รายงานผลการอบรม</button>
         <button type="button" class="btn blue" data-action="dr-year">${icon('printer', 'i16')} สรุปทั้งปี (PA)</button>
         <button type="button" class="btn green" data-action="dr-xlsx">${icon('file-down', 'i16')} Excel</button>`)
      + `<div class="notice no-print">${icon('info', 'i16')}<span>รายงาน 1 เรื่อง = 1 การอบรม · กดไอคอนเอกสารเพื่อดู พิมพ์ (PDF) หรือดาวน์โหลด Word ไปใส่แฟ้ม PA · "สรุปทั้งปี" รวมทุกเรื่องในปีงบประมาณพร้อมชั่วโมงและตัวชี้วัด PA</span></div>`;
  }

  /* ---------------------------------------------------------------- form */
  const opt = (o, cur, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + Object.entries(o).map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const ta = (name, label, val, max, req, hint, idp = '') => `<div class="field full"><label for="dr-${idp}${name}">${esc(label)}${req ? ' <span class="req">*</span>' : ''}</label>
    <textarea class="input" id="dr-${idp}${name}" name="${name}" rows="3" maxlength="${max}"${req ? ' required' : ''}>${esc(val || '')}</textarea>${hint ? `<span class="help">${esc(hint)}</span>` : ''}</div>`;
  function paHtml(cur) {
    return PA_SIDES.map(([s, t]) => `<fieldset class="dr-paside" data-side="${s}"><legend>${esc(t)}</legend>
      ${Object.keys(PA).filter((c) => c.startsWith(s + '.')).map((c) => `<label class="check"><input type="checkbox" name="pa" value="${c}"${cur.includes(c) ? ' checked' : ''}> ${esc(c)} ${esc(PA[c])}</label>`).join('')}</fieldset>`).join('');
  }
  function formDialog(x) {
    const d = { ...(x ? x.data : {}) };
    const isNew = !x;
    const report = x && isReport(x);
    const learn = learnOf(x || { data: d });
    const pa = report ? paOf(x) : paDefault(d);
    const cert = x ? certOf(x) : '', pics = x ? picsOf(x) : [];
    const trainings = ((Store.dev && Store.dev.trainings) || []).map((t) => {
      const ds = (Array.isArray(t.date_time_groups) ? t.date_time_groups : []).map((g) => g && g.date).filter(isoOk).sort();
      return { t, d1: ds[0] || '', d2: ds[ds.length - 1] || '' };
    }).sort((a, b) => b.d1.localeCompare(a.d1)).slice(0, 200);
    const dlg = UI.dialog({
      title: isNew ? 'รายงานผลการอบรม' : report ? 'แก้ไขรายงานผลการอบรม' : 'เขียนรายงานผลการอบรม', size: 'lg', submitLabel: 'บันทึกรายงาน',
      body: `<fieldset class="dr-sec"><legend>1. ข้อมูลการอบรม</legend><div class="form-grid">
          ${trainings.length ? `<div class="field full"><label for="dr-tid">เลือกจากการอบรมในระบบ (ถ้ามี)</label><select class="select" id="dr-tid" name="tid">
            <option value="">— พิมพ์เอง (อบรมจากหน่วยงานอื่น) —</option>${trainings.map(({ t, d1 }) => `<option value="${esc(t.id)}"${d.tid === t.id ? ' selected' : ''}>${esc(t.name)}${d1 ? ' · ' + esc(shortDate(d1)) : ''}</option>`).join('')}</select>
            <span class="help">เลือกแล้วระบบเติมชื่อ วันที่ ชั่วโมง และสถานที่ให้ แก้ต่อได้</span></div>` : ''}
          <div class="field full"><label for="dr-title">ชื่อเรื่อง / หลักสูตร <span class="req">*</span></label><input class="input" id="dr-title" name="title" maxlength="300" required value="${esc(x ? x.title : '')}"></div>
          <div class="field"><label for="dr-type">รูปแบบ <span class="req">*</span></label><select class="select" id="dr-type" name="type" required>${opt(TYPES, d.type || 'training')}</select></div>
          <div class="field"><label for="dr-org">หน่วยงานที่จัด</label><input class="input" id="dr-org" name="organizer" maxlength="200" value="${esc(d.organizer || '')}"></div>
          <div class="field full"><label for="dr-place">สถานที่</label><input class="input" id="dr-place" name="place" maxlength="200" value="${esc(d.place || '')}" placeholder="เช่น โรงเรียน… / ออนไลน์ (Zoom)"></div>
          <div class="field"><label for="dr-d1">วันที่เริ่ม <span class="req">*</span></label><input class="input" type="date" id="dr-d1" name="d1" required value="${esc(x && x.d1 ? x.d1 : '')}"></div>
          <div class="field"><label for="dr-d2">วันที่สิ้นสุด</label><input class="input" type="date" id="dr-d2" name="d2" value="${esc(x && x.d2 ? x.d2 : '')}"></div>
          <div class="field"><label for="dr-num">จำนวนชั่วโมง <span class="req">*</span></label><input class="input" type="number" id="dr-num" name="num" min="0.5" max="500" step="0.5" inputmode="decimal" required value="${esc(x && x.num != null ? Number(x.num) : '')}"></div>
          <div class="field"><label for="dr-cert">เกียรติบัตร / หลักฐาน (PDF หรือรูป)</label><input class="input" type="file" id="dr-cert" name="cert" accept="application/pdf,image/*">
            ${cert ? `<span class="help dr-kept">${icon('paperclip', 'i12')} มีไฟล์แล้ว · เลือกไฟล์ใหม่ = แทนที่ <label class="check"><input type="checkbox" name="cert_del"> ลบไฟล์เดิม</label></span>` : ''}</div>
          <div class="field full"><label>สิ่งที่ได้เรียนรู้ (สาระสำคัญ 1–3 ข้อ) <span class="req">*</span></label>
            ${[0, 1, 2].map((i) => `<textarea class="input dr-learn" name="learn${i}" rows="2" maxlength="${MAX.learn}" aria-label="สิ่งที่ได้เรียนรู้ ข้อ ${i + 1}" placeholder="ข้อ ${i + 1}"${i ? '' : ' required'}>${esc(learn[i] || '')}</textarea>`).join('')}</div>
        </div></fieldset>
        <fieldset class="dr-sec"><legend>2. การนำความรู้ไปใช้</legend>
          <div class="dr-uses" role="radiogroup" aria-label="การนำความรู้ไปใช้">${Object.entries(USES).map(([k, l]) => `<label class="dr-use"><input type="radio" name="use" value="${k}" required${d.use === k ? ' checked' : ''}><span>${icon(k === 'student' ? 'users-round' : 'briefcase-business', 'i20')} ${esc(l)}</span></label>`).join('')}</div>
          <div class="form-grid dr-blk" data-blk="student"${d.use === 'student' ? '' : ' hidden'}>
            <div class="field"><label for="dr-subj">รายวิชา</label><input class="input" id="dr-subj" name="subject" maxlength="120" value="${esc(d.subject || '')}"></div>
            <div class="field"><label for="dr-cls">ชั้น / ห้อง</label><input class="input" id="dr-cls" name="classes" maxlength="120" value="${esc(d.classes || '')}" placeholder="เช่น ม.2/1, ม.2/3"></div>
            <div class="field"><label for="dr-ns">จำนวนนักเรียน (คน)</label><input class="input" type="number" id="dr-ns" name="n_students" min="1" max="2000" inputmode="numeric" value="${esc(d.n_students || '')}"></div>
            <div class="field"><label for="dr-uo">วันที่นำไปใช้</label><input class="input" type="date" id="dr-uo" name="used_on" value="${esc(d.used_on || '')}"></div>
            ${ta('what', 'กิจกรรม / วิธีสอน / สื่อที่นำไปใช้', d.use === 'student' ? d.what : '', MAX.what, true, '', 's-')}
            ${ta('result', 'ผลที่เกิดกับนักเรียน', d.use === 'student' ? d.result : '', MAX.result, true, 'เชิงปริมาณ (เช่น ร้อยละของนักเรียนที่ผ่านเกณฑ์) และเชิงคุณภาพ (สิ่งที่เห็นจากนักเรียน)', 's-')}
          </div>
          <div class="form-grid dr-blk" data-blk="work"${d.use === 'work' ? '' : ' hidden'}>
            <div class="field"><label for="dr-work">นำไปใช้กับงาน</label><select class="select" id="dr-work" name="work">${opt(WORKS, d.work || 'dept')}</select></div>
            <div class="field"><label for="dr-wo">ระบุงาน (ถ้าเลือก อื่น ๆ)</label><input class="input" id="dr-wo" name="work_other" maxlength="120" value="${esc(d.work_other || '')}"></div>
            ${ta('what', 'สิ่งที่ดำเนินการ', d.use === 'work' ? d.what : '', MAX.what, true, '', 'w-')}
            ${ta('result', 'ผลที่เกิดกับงาน', d.use === 'work' ? d.result : '', MAX.result, true, '', 'w-')}
          </div>
          <label class="check dr-share"><input type="checkbox" name="share"${d.share ? ' checked' : ''}> ขยายผลให้เพื่อนครู / แลกเปลี่ยนเรียนรู้ (PLC)</label>
          <div class="field dr-sharenote"${d.share ? '' : ' hidden'}><label for="dr-sn">ขยายผลอย่างไร</label><textarea class="input" id="dr-sn" name="share_note" rows="2" maxlength="${MAX.share_note}">${esc(d.share_note || '')}</textarea></div>
          <div class="form-grid">${ta('problem', 'ปัญหาและแนวทางการพัฒนาต่อ', d.problem, MAX.problem, false)}</div>
          <div class="field"><label for="dr-pics">รูปภาพประกอบ (ไม่เกิน ${PICS} รูป)</label><input class="input" type="file" id="dr-pics" name="pics" accept="image/*" multiple>
            ${pics.length ? `<div class="dr-thumbs">${pics.map((p) => `<label class="dr-thumb"><img data-pic="${esc('hr-files:' + p)}" alt=""><span class="check"><input type="checkbox" name="pic_del" value="${esc(p)}"> ลบ</span></label>`).join('')}</div>` : ''}
            <span class="help">ภาพกิจกรรม ผลงานนักเรียน หรือหลักฐานการนำไปใช้ · ระบบย่อรูปให้อัตโนมัติ</span></div>
        </fieldset>
        <fieldset class="dr-sec"><legend>3. ความสอดคล้องกับข้อตกลงในการพัฒนางาน (PA)</legend>
          <p class="muted small">ระบบติ๊กให้ตามข้อมูลที่กรอก แก้ได้ · ตัวชี้วัดตามเกณฑ์ ว PA ของ ก.ค.ศ.</p>${paHtml(pa)}</fieldset>
        <fieldset class="dr-sec"><legend>4. วันที่รายงาน</legend>
          <div class="field"><label for="dr-rdate">วันที่ในบันทึกข้อความ</label><input class="input" type="date" id="dr-rdate" name="rdate" value="${esc(d.rdate || bkk())}"></div></fieldset>`,
      onSubmit: async (v, form) => {
        const use = (form.querySelector('[name=use]:checked') || {}).value;
        const blk = form.querySelector(`.dr-blk[data-blk="${use}"]`);
        const val = (n) => ((blk && blk.querySelector(`[name="${n}"]`)) || form.querySelector(`[name="${n}"]`) || {}).value || '';
        if (v.d2 && v.d1 && v.d2 < v.d1) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
        const learnV = [0, 1, 2].map((i) => (form.querySelector(`[name=learn${i}]`).value || '').trim()).filter(Boolean);
        const paV = [...form.querySelectorAll('[name=pa]:checked')].filter((c) => !c.closest('[hidden]')).map((c) => c.value);
        const picFiles = [...(form.querySelector('[name=pics]').files || [])];
        const delPics = [...form.querySelectorAll('[name=pic_del]:checked')].map((c) => c.value);
        if (pics.length - delPics.length + picFiles.length > PICS) throw new Error(`รูปภาพรวมไม่เกิน ${PICS} รูป (ติ๊ก "ลบ" รูปเดิมก่อน)`);
        const certFile = (form.querySelector('[name=cert]').files || [])[0] || null;
        if (certFile && certFile.type === 'application/pdf' && certFile.size > 10 * 1024 * 1024) throw new Error('ไฟล์ PDF ใหญ่เกิน 10 MB');
        if (certFile && certFile.type !== 'application/pdf' && !/^image\//.test(certFile.type)) throw new Error('เกียรติบัตรต้องเป็น PDF หรือรูปภาพ');
        const data = {
          ...(x ? x.data : {}), r: 1, tid: v.tid || null, type: v.type, organizer: (v.organizer || '').trim(), place: (v.place || '').trim(), learn: learnV, use,
          subject: use === 'student' ? val('subject').trim() : '', classes: use === 'student' ? val('classes').trim() : '',
          n_students: use === 'student' && val('n_students') ? Number(val('n_students')) : null, used_on: use === 'student' ? val('used_on') : '',
          work: use === 'work' ? val('work') : '', work_other: use === 'work' ? val('work_other').trim() : '',
          what: val('what').trim(), result: val('result').trim(), share: !!form.querySelector('[name=share]').checked,
          share_note: form.querySelector('[name=share]').checked ? (v.share_note || '').trim() : '', problem: (v.problem || '').trim(), pa: paV, rdate: v.rdate || bkk(),
        };
        let certUp = null;
        if (certFile) {
          certUp = certFile.type === 'application/pdf' ? { blob: certFile, ext: 'pdf', type: 'application/pdf' } : { blob: await UI.shrinkImage(certFile, 2000, 0.85), ext: 'jpg', type: 'image/jpeg' };
        }
        const picUp = [];
        for (const f of picFiles) picUp.push(await UI.shrinkImage(f, 1600, 0.82));
        const remove = [...delPics, ...((certFile || form.querySelector('[name=cert_del]:checked')) && cert ? [cert] : [])];
        await Store.devReportSave({ id: x ? x.id : null, seen: x ? x.updated_at : null, kind: 'develop', user_id: x ? x.user_id : Store.profile.id, person_id: x ? x.person_id : null,
          title: v.title.trim(), d1: v.d1, d2: v.d2 || null, num: Number(v.num), data }, { cert: certUp, pics: picUp, remove });
        App.render();
      },
    });
    bindForm(dlg.form, trainings);
    if (pics.length) UI.hydratePhotos(dlg.form);
  }
  // show the block of the chosen way of use; hidden blocks are disabled (their required fields and values are ignored)
  function bindForm(form, trainings) {
    const sync = () => {
      const use = (form.querySelector('[name=use]:checked') || {}).value || '';
      form.querySelectorAll('.dr-blk').forEach((b) => {
        const on = b.dataset.blk === use;
        b.hidden = !on;
        b.querySelectorAll('input,select,textarea').forEach((el) => { el.disabled = !on; });
      });
      form.querySelectorAll('.dr-paside').forEach((f) => { f.hidden = !sidesFor(use).includes(Number(f.dataset.side)); });
      const share = form.querySelector('[name=share]');
      form.querySelector('.dr-sharenote').hidden = !share.checked;
    };
    const tick32 = () => {
      const on = form.querySelector('[name=type]').value === 'plc' || form.querySelector('[name=share]').checked;
      const c = form.querySelector('[name=pa][value="3.2"]');
      if (on && c) c.checked = true;
    };
    form.addEventListener('change', (e) => {
      if (e.target.name === 'use' || e.target.name === 'share') sync();
      if (e.target.name === 'type' || e.target.name === 'share') tick32();
      if (e.target.name === 'tid' && e.target.value) {
        const hit = trainings.find((r) => r.t.id === e.target.value);
        if (!hit) return;
        const set = (n, val) => { const el = form.querySelector(`[name=${n}]`); if (el && val != null && val !== '') el.value = val; };
        set('title', hit.t.name); set('d1', hit.d1); set('d2', hit.d2 !== hit.d1 ? hit.d2 : '');
        set('num', hit.t.pd_hours); set('place', hit.t.location); set('organizer', hit.t.instructor); set('type', FORMAT_TYPE[hit.t.format] || 'training');
        tick32();
      }
    });
    sync();
  }

  /* ---------------------------------------------------------------- view dialog */
  function viewDialog(x) {
    const d = UI.dialog({
      title: 'รายงานผลการอบรม', size: 'lg',
      body: `<p class="muted small no-print">${icon('info', 'i12')} ตัวอย่างก่อนพิมพ์ · ขนาด A4 · Word แก้ไขต่อได้ (เปิดด้วย Microsoft Word แล้วบันทึกเป็น .docx)</p><div class="rp-preview dr-prev">${memoHtml(x)}</div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button>
        <button type="button" class="btn blue" data-dr-word>${icon('file-type', 'i16')} Word</button>
        <button type="button" class="btn primary" data-dr-print>${icon('printer', 'i16')} พิมพ์ / PDF</button>`,
    });
    UI.hydratePhotos(d.form);
    const cert = certOf(x);
    if (cert && !isImg(cert)) {
      d.form.querySelector('.dr-prev').insertAdjacentHTML('beforebegin', `<p class="no-print"><button type="button" class="btn sm ghost" data-action="rec-file" data-path="${esc(cert)}">${icon('paperclip', 'i16')} เปิดไฟล์เกียรติบัตร (PDF)</button></p>`);
      UI.refreshIcons();
    }
    d.form.querySelector('[data-dr-print]').addEventListener('click', () => printSheet(d.form.querySelector('.dr-prev').innerHTML));
    d.form.querySelector('[data-dr-word]').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await toWord(memoHtml(x), 'รายงานผลการอบรม ' + x.title); toast('ดาวน์โหลดไฟล์ Word แล้ว', 'ok'); } catch (err) { toast('สร้างไฟล์ Word ไม่สำเร็จ: ' + err.message); }
      b.disabled = false;
    });
  }
  function yearDialog() {
    const { rows, fy, who } = view;
    const html = yearHtml(rows, who, fy);
    const d = UI.dialog({
      title: `สรุปการพัฒนาตนเอง ปีงบประมาณ ${be(fy)}`, size: 'lg',
      body: `<div class="rp-preview dr-prev">${html}</div>`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button>
        <button type="button" class="btn green" data-dr-xl>${icon('file-down', 'i16')} Excel</button>
        <button type="button" class="btn blue" data-dr-word>${icon('file-type', 'i16')} Word</button>
        <button type="button" class="btn primary" data-dr-print>${icon('printer', 'i16')} พิมพ์ / PDF</button>`,
    });
    const nm = pname(who) || 'บุคลากร';
    d.form.querySelector('[data-dr-print]').addEventListener('click', () => printSheet(d.form.querySelector('.dr-prev').innerHTML));
    d.form.querySelector('[data-dr-xl]').addEventListener('click', () => excel(rows, `สรุปการพัฒนาตนเอง ${nm} ${be(fy)}`, false).catch((err) => toast('ส่งออกไม่สำเร็จ: ' + err.message)));
    d.form.querySelector('[data-dr-word]').addEventListener('click', () => toWord(html, `สรุปการพัฒนาตนเอง ${nm} ปีงบประมาณ ${be(fy)}`).then(() => toast('ดาวน์โหลดไฟล์ Word แล้ว', 'ok'), (err) => toast('สร้างไฟล์ Word ไม่สำเร็จ: ' + err.message)));
  }

  const find = (id) => ((Store.records && Store.records.develop) || []).find((x) => x.id === id);
  const ACTIONS = {
    'dr-new': async () => { await Store.loadDev().catch(() => null); formDialog(null); },
    'dr-edit': async (b) => { const x = find(b.dataset.id); if (!x) return; await Store.loadDev().catch(() => null); formDialog(x); },
    'dr-view': (b) => { const x = find(b.dataset.id); if (x) viewDialog(x); },
    'dr-year': () => yearDialog(),
    'dr-xlsx': () => excel(view.rows, `รายงานผลการอบรม ปีงบประมาณ ${be(view.fy)}`, !view.who || !mine({ user_id: view.who.user_id })),
    'dr-del': (b) => {
      const x = find(b.dataset.id);
      if (!x) return;
      UI.deleteDialog({ title: 'ลบรายงานผลการอบรม', text: `ลบ <b>${esc(x.title)}</b>? · ชั่วโมงอบรมของเรื่องนี้จะหายไปด้วย · กู้คืนได้ภายใน 30 วัน (ติดต่อผู้ดูแลเว็บ)`,
        run: (pw) => Store.recordDelete(x.id, pw), onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว'); App.render(); } else toast('ลบไม่สำเร็จ: ' + r); } });
    },
  };

  window.DevReport = { tab, ACTIONS, _test: { memoHtml, yearHtml, paDefault, sidesFor, isReport, certOf, picsOf, fyOf, fyRow, xlRow, useFilter, PA, TYPES, WORKS, MAX, PICS } };
})();
