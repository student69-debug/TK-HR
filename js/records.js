/* TK HR — the remaining jobs of the 5 modules on one register engine (public.hr_records, migration hr_records).
   Each job has tabs; a tab is either a register of one record kind (list, add / edit, files, approve) or a summary page.
   Who may read / write / approve each kind is decided in the database (private.hr_rec_read / hr_rec_write / hr_rec_approval);
   the page mirrors those rules only to hide buttons. Every value goes through esc(). Route: #/r?k=<job or kind>&tab=<kind>. */
(function () {
  const { esc, icon, fmtDate, toast } = UI;
  const bkk = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d);
  const dateTh = (d) => (d ? fmtDate(d + 'T00:00:00') : '—');
  const fyOf = (iso) => Number(iso.slice(0, 4)) + (Number(iso.slice(5, 7)) >= 10 ? 1 : 0);
  const be = (y) => y + 543;
  const money = (n) => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const daysTo = (iso, from = bkk()) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5);
  const opts = (o, cur, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + Object.entries(o).map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');

  /* ---------------------------------------------------------------- kinds (rules mirror private.hr_rec_*) */
  // user, 23 Dec 2026: meeting / guest / docs / ethics / transfer / requisition only for the job (migration hr_records_teacher_view)
  const READ = { news: 'all', honor: 'all', team: 'all', employee: 'readers', recruit: 'readers', project: 'readers', supplies: 'readers', frame: 'readers', meeting: 'readers', guest: 'readers', docs: 'readers', ethics: 'readers', transfer: 'readers', requisition: 'readers', discipline: 'secret' };
  const SELF = ['develop', 'trip', 'welfare', 'rank', 'license'];
  const APPROVAL = { trip: 'approver', welfare: 'approver', transfer: 'approver', requisition: 'officer', license: 'officer' };
  // wording of the decision per kind (licence = ตรวจทาน, owner 1 Jan 2027: ถูกต้อง / ส่งกลับแก้ไข)
  const DECIDE = { license: { approve: 'ถูกต้อง', reject: 'ส่งกลับแก้ไข', note: 'สิ่งที่ต้องแก้' } };
  const decWord = (kind, act) => (DECIDE[kind] || {})[act] || { approve: 'อนุมัติ', reject: 'ไม่อนุมัติ', note: 'เหตุผล' }[act];
  // the job a kind belongs to = private.hr_kind_job (people assigned to that job on แนะนำบุคลากรกลุ่มงาน write it; 'admin' = TK HR admin only)
  const KIND_JOB = { employee: 'employees', license: 'people', frame: 'manpower', transfer: 'manpower', recruit: 'recruit', coaching: 'recruit',
    develop: 'develop', trip: 'develop', evaluate: 'evaluate', rank: 'rank', decoration: 'decoration', honor: 'honor', ethics: 'discipline',
    discipline: 'discipline', docs: 'docs', project: 'project', supplies: 'supplies', requisition: 'supplies', news: 'news', welfare: 'welfare',
    meeting: 'meeting', guest: 'guest', team: 'admin' };
  const onJob = (k) => Store.job(KIND_JOB[k] || 'admin');
  const readRule = (k) => READ[k] || 'own';
  const writeRule = (k) => (SELF.includes(k) ? 'self' : k === 'discipline' ? 'secret' : 'officer');
  const isApprover = () => Store.has('hr_approver') || Store.has('hr_admin');
  const canRead = (k) => ({ all: true, own: true, readers: Store.readsAll() || onJob(k), secret: Store.has('hr_approver') }[readRule(k)]);
  const canAdd = (k) => ({ self: true, officer: onJob(k), secret: Store.has('hr_approver') }[writeRule(k)]);
  const canEdit = (x) => {
    const w = writeRule(x.kind);
    if (w === 'secret') return Store.has('hr_approver');
    if (w === 'officer') return onJob(x.kind);
    return onJob(x.kind) || (x.user_id === Store.profile.id && (['open', 'pending'].includes(x.status) || (x.kind === 'license' && x.status === 'rejected')));
  };
  const canDecide = (x) => x.status === 'pending' && APPROVAL[x.kind] && x.user_id !== Store.profile.id && (APPROVAL[x.kind] === 'approver' ? isApprover() : onJob(x.kind));

  const STATUS = { open: ['ดำเนินการ', 'b-info'], pending: ['รออนุมัติ', 'b-warning'], approved: ['อนุมัติแล้ว', 'b-success'], rejected: ['ไม่อนุมัติ', 'b-danger'], done: ['เสร็จสิ้น', 'b-success'], cancelled: ['ยกเลิก', 'b-neutral'] };
  // f(name, label, type, extra): name = title | d1 | d2 | num | person | status (columns) or anything else (stored in data)
  const f = (n, l, t = 'text', x = {}) => ({ n, l, t, ...x });
  const DEC = ['ต.ม.', 'ต.ช.', 'ท.ม.', 'ท.ช.', 'ป.ม.', 'ป.ช.', 'ม.ว.ม.', 'ม.ป.ช.', 'จ.ม.', 'จ.ช.', 'บ.ม.', 'บ.ช.'];
  const RANKS = { 'ครูชำนาญการ': 'ครูชำนาญการ', 'ครูชำนาญการพิเศษ': 'ครูชำนาญการพิเศษ', 'ครูเชี่ยวชาญ': 'ครูเชี่ยวชาญ', 'ครูเชี่ยวชาญพิเศษ': 'ครูเชี่ยวชาญพิเศษ' };
  const QP = { '': '—', pass: 'ผ่าน', fail: 'ไม่ผ่าน' };
  const CRIT = { new: 'เกณฑ์ใหม่ (ว 19/2568) · ผ่าน / ไม่ผ่าน', old: 'เกณฑ์เดิม (ว 19/2561 และ ว 26/2561) · กรอกคะแนน' };
  const CRIT_SHORT = { new: 'ว 19/2568', old: 'ว 19/2561 · ว 26/2561' };

  const KINDS = {
    // แนะนำบุคลากรกลุ่มงาน: page of its own (js/team.js); here only so the kind list matches the database
    team: { name: 'แนะนำบุคลากรกลุ่มงาน', icon: 'network', person: 1, fields: [f('person', 'ชื่อบุคลากร', 'person', { req: 1 }), f('title', 'หน้าที่', 'text', { req: 1 })],
      cols: [['ชื่อ', (x) => esc(who(x))], ['หน้าที่', (x) => esc(x.title)]] },
    employee: { name: 'ลูกจ้าง', icon: 'contact', st: { open: 'ปฏิบัติงาน', done: 'สิ้นสุดสัญญา' }, fields: [
      f('title', 'ชื่อ - นามสกุล', 'text', { req: 1 }), f('group', 'กลุ่ม', 'select', { req: 1, o: { foreign: 'ลูกจ้างชาวต่างชาติ', office: 'ลูกจ้างอัตราจ้างสำนักงาน', company: 'ลูกจ้างบริษัท' } }),
      f('position', 'ตำแหน่ง / งานที่ทำ'), f('company', 'บริษัท / ต้นสังกัด'), f('nationality', 'สัญชาติ'), f('phone', 'เบอร์โทร'),
      f('d1', 'วันเริ่มสัญญา', 'date'), f('d2', 'วันสิ้นสุดสัญญา', 'date'),
      f('passport_exp', 'Passport หมดอายุ', 'date', { only: (v) => v.group === 'foreign' }), f('visa_exp', 'Visa หมดอายุ', 'date', { only: (v) => v.group === 'foreign' }), f('wp_exp', 'Work Permit หมดอายุ', 'date', { only: (v) => v.group === 'foreign' }),
      f('note', 'หมายเหตุ', 'textarea')],
      cols: [['ชื่อ', (x) => esc(x.title)], ['กลุ่ม', (x) => esc(opt('employee', 'group', x.data.group))], ['ตำแหน่ง', (x) => esc(x.data.position || '—')], ['ใกล้หมดอายุ', (x) => expiryCell(x)]] },
    license: { name: 'ใบอนุญาตประกอบวิชาชีพ', icon: 'badge-check', person: 1, st: { pending: 'รอตรวจทาน', approved: 'ถูกต้อง', rejected: 'ส่งกลับแก้ไข', cancelled: 'ยกเลิก' },
      files: 'ไฟล์ใบอนุญาต (ภาพถ่ายหรือ PDF)', fileReq: 1, fields: [
      f('person', 'ชื่อครู', 'person', { req: 1 }), f('type', 'ประเภท', 'select', { req: 1, o: { teacher: 'ใบอนุญาตประกอบวิชาชีพครู', admin: 'ใบอนุญาตผู้บริหารสถานศึกษา', other: 'อื่น ๆ' } }),
      f('title', 'เลขที่ใบอนุญาต', 'text', { req: 1 }), f('d1', 'วันออกใบอนุญาต', 'date'), f('d2', 'วันหมดอายุ', 'date', { req: 1 })],
      cols: [['ชื่อ', (x) => esc(who(x)), 'nowrap'], ['เลขที่', (x) => esc(x.title), 'nowrap'], ['หมดอายุ', (x) => expiryCell(x)]] },
    frame: { name: 'กรอบอัตรากำลัง', icon: 'chart-column', fields: [
      f('title', 'กลุ่มสาระ / ฝ่าย', 'text', { req: 1, list: 'depts' }), f('num', 'กรอบอัตรากำลัง (คน)', 'num', { req: 1, min: 0, step: 1 }), f('note', 'หมายเหตุ', 'textarea')],
      cols: [['กลุ่มสาระ / ฝ่าย', (x) => esc(x.title)], ['กรอบ (คน)', (x) => esc(String(Number(x.num || 0)))]] },
    transfer: { name: 'คำร้องขอย้าย', icon: 'arrow-right-left', person: 1, fields: [
      f('person', 'ผู้ขอย้าย', 'person', { req: 1 }), f('title', 'ขอย้ายไปที่ (โรงเรียน / เขตพื้นที่)', 'text', { req: 1 }), f('round', 'รอบการย้าย (เช่น ปี 2570)'),
      f('d1', 'วันที่ยื่นคำร้อง', 'date', { req: 1, def: 'today' }), f('reason', 'เหตุผลการขอย้าย', 'textarea', { req: 1 })],
      cols: [['ผู้ขอย้าย', (x) => esc(who(x))], ['ไปที่', (x) => esc(x.title)], ['ยื่นเมื่อ', (x) => esc(dateTh(x.d1))]] },
    recruit: { name: 'ผู้สมัคร', icon: 'user-plus', st: { open: 'อยู่ระหว่างคัดเลือก', done: 'จบกระบวนการ', cancelled: 'ยกเลิก' }, fields: [
      f('title', 'ชื่อผู้สมัคร', 'text', { req: 1 }), f('position', 'ตำแหน่งที่สมัคร', 'text', { req: 1 }), f('round', 'รอบการสรรหา'), f('phone', 'เบอร์โทร'),
      f('stage', 'ขั้นตอน', 'select', { req: 1, o: { apply: 'สมัคร', exam: 'สอบ / สัมภาษณ์', pass: 'ผ่านการคัดเลือก', fail: 'ไม่ผ่าน', hired: 'บรรจุ / แต่งตั้งแล้ว' } }),
      f('d1', 'วันที่สมัคร', 'date'), f('num', 'คะแนน', 'num', { min: 0 }), f('note', 'หมายเหตุ', 'textarea')],
      cols: [['ชื่อ', (x) => esc(x.title)], ['ตำแหน่ง', (x) => esc(x.data.position || '')], ['ขั้นตอน', (x) => `<span class="badge b-info">${esc(opt('recruit', 'stage', x.data.stage))}</span>`], ['คะแนน', (x) => esc(x.num == null ? '—' : String(Number(x.num)))]] },
    coaching: { name: 'พัฒนาอย่างเข้ม', icon: 'sprout', person: 1, st: { open: 'อยู่ระหว่างพัฒนา', done: 'ครบ 2 ปี / ผ่าน', cancelled: 'ยกเลิก' }, fields: [
      f('person', 'ครูผู้ช่วย', 'person', { req: 1 }), f('title', 'รุ่น / ปีที่บรรจุ', 'text', { req: 1, def: 'พัฒนาอย่างเข้ม' }), f('d1', 'วันบรรจุ', 'date'),
      f('mentor_id', 'ครูพี่เลี้ยง', 'staff', { legacy: 'mentor' }),
      f('crit', 'เกณฑ์การประเมิน', 'select', { req: 1, o: CRIT, lock: (x) => !!(x.id && window.Coach && Coach.has(x.id)), lockNote: 'มีผลประเมินแล้ว เปลี่ยนเกณฑ์ไม่ได้' }),
      f('note', 'หมายเหตุ', 'textarea')],
      // the old ครั้งที่ 1–4 ผ่าน / ไม่ผ่าน ticks and the free-text mentor stay in the row (shown when a round has no typed result)
      keep: ['mentor', 'q1', 'q2', 'q3', 'q4'],
      cols: [['ครูผู้ช่วย', (x) => esc(who(x)), 'nowrap'], ['บรรจุ', (x) => esc(dateTh(x.d1))], ['เกณฑ์', (x) => esc(CRIT_SHORT[x.data.crit] || 'ยังไม่เลือก')],
        ['ผลประเมิน', (x) => esc((window.Coach ? Coach.passCount(x) : ['q1', 'q2', 'q3', 'q4'].filter((q) => x.data[q] === 'pass').length) + ' / 4 ครั้งผ่าน')]] },
    develop: { name: 'ชั่วโมงอบรม / พัฒนาตนเอง', icon: 'graduation-cap', person: 1, fields: [
      f('person', 'ชื่อครู', 'person', { req: 1 }), f('title', 'ชื่อหลักสูตร / การอบรม', 'text', { req: 1 }),
      f('type', 'ประเภท', 'select', { req: 1, o: { training: 'อบรม / สัมมนา', plc: 'PLC', online: 'อบรมออนไลน์', visit: 'ศึกษาดูงาน' } }), f('organizer', 'หน่วยงานที่จัด'),
      f('d1', 'วันที่เริ่ม', 'date', { req: 1 }), f('d2', 'วันที่สิ้นสุด', 'date'), f('num', 'จำนวนชั่วโมง', 'num', { req: 1, min: 0, step: 0.5 })],
      files: 'เกียรติบัตร / หลักฐาน',
      cols: [['ชื่อ', (x) => esc(who(x))], ['หลักสูตร', (x) => esc(x.title)], ['ประเภท', (x) => esc(opt('develop', 'type', x.data.type))], ['วันที่', (x) => esc(dateTh(x.d1))], ['ชั่วโมง', (x) => esc(String(Number(x.num || 0)))]] },
    trip: { name: 'ขออนุมัติไปราชการ', icon: 'plane', person: 1, fields: [
      f('person', 'ผู้ไปราชการ', 'person', { req: 1 }), f('title', 'เรื่อง / งานที่ไปราชการ', 'text', { req: 1 }), f('place', 'สถานที่', 'text', { req: 1 }),
      f('d1', 'ตั้งแต่วันที่', 'date', { req: 1 }), f('d2', 'ถึงวันที่', 'date', { req: 1 }),
      f('travel', 'การเดินทาง', 'select', { o: { own: 'รถยนต์ส่วนตัว', school: 'รถโรงเรียน', public: 'รถโดยสารสาธารณะ', other: 'อื่น ๆ' } }), f('num', 'ค่าใช้จ่ายโดยประมาณ (บาท)', 'num', { min: 0 }), f('order_no', 'ตามหนังสือ / คำสั่งที่')],
      files: 'หนังสือเชิญ / คำสั่ง',
      cols: [['ผู้ไปราชการ', (x) => esc(who(x))], ['เรื่อง', (x) => esc(x.title)], ['วันที่', (x) => esc(span(x))], ['สถานที่', (x) => esc(x.data.place || '')]] },
    evaluate: { name: 'ผลการประเมิน (PA) / เลื่อนขั้น', icon: 'clipboard-check', person: 1,
      titleOf: (v) => `${v.round === 'oct' ? 'รอบ 2 (1 ตุลาคม)' : 'รอบ 1 (1 เมษายน)'} ${v.year || ''}`.trim(), fields: [
        f('person', 'ชื่อครู', 'person', { req: 1 }), f('round', 'รอบการประเมิน', 'select', { req: 1, o: { apr: 'รอบ 1 (1 เมษายน)', oct: 'รอบ 2 (1 ตุลาคม)' } }),
        f('year', 'ปี พ.ศ.', 'text', { req: 1, def: () => String(be(Number(bkk().slice(0, 4)))) }), f('score', 'คะแนนประเมิน PA', 'num', { min: 0, max: 100 }),
        f('num', 'ร้อยละการเลื่อนขั้นเงินเดือน', 'num', { min: 0, max: 10, step: 0.01 }), f('note', 'หมายเหตุ', 'textarea')],
      files: 'แบบประเมิน (PA)',
      cols: [['ชื่อ', (x) => esc(who(x))], ['รอบ', (x) => esc(x.title)], ['คะแนน', (x) => esc(x.data.score ?? '—')], ['ร้อยละเลื่อนขั้น', (x) => esc(x.num == null ? '—' : String(Number(x.num)))]] },
    rank: { name: 'การขอมี / เลื่อนวิทยฐานะ', icon: 'award', person: 1, fields: [
      f('person', 'ชื่อครู', 'person', { req: 1 }), f('title', 'วิทยฐานะที่ขอ', 'select', { req: 1, o: RANKS }),
      f('stage', 'สถานะ', 'select', { req: 1, o: { prepare: 'เตรียมเอกสาร', submit: 'ยื่นคำขอแล้ว', review: 'อยู่ระหว่างประเมิน', pass: 'ผ่าน', fail: 'ไม่ผ่าน' } }), f('d1', 'วันที่ยื่นคำขอ', 'date'),
      f('c_pa', 'ผลการประเมิน PA ย้อนหลังครบ', 'check'), f('c_plc', 'ชั่วโมง PLC ครบ', 'check'), f('c_train', 'ชั่วโมงอบรมครบ', 'check'), f('c_work', 'ผลงาน / ผลลัพธ์การเรียนรู้', 'check'), f('c_doc', 'เอกสารประกอบครบ', 'check'),
      f('note', 'หมายเหตุ', 'textarea')],
      files: 'เอกสารประกอบ',
      cols: [['ชื่อ', (x) => esc(who(x))], ['วิทยฐานะ', (x) => esc(x.title)], ['สถานะ', (x) => stageBar(x)], ['เอกสาร', (x) => esc(['c_pa', 'c_plc', 'c_train', 'c_work', 'c_doc'].filter((c) => x.data[c]).length + ' / 5')]] },
    decoration: { name: 'ประวัติเครื่องราชอิสริยาภรณ์', icon: 'medal', person: 1, fields: [
      f('person', 'ชื่อ', 'person', { req: 1 }), f('title', 'ชั้นตรา', 'text', { req: 1, list: 'decs' }), f('d1', 'วันที่ได้รับ (ตามราชกิจจานุเบกษา)', 'date', { req: 1 }), f('note', 'หมายเหตุ', 'textarea')],
      cols: [['ชื่อ', (x) => esc(who(x))], ['ชั้นตรา', (x) => esc(x.title)], ['ได้รับเมื่อ', (x) => esc(dateTh(x.d1))]] },
    honor: { name: 'ทำเนียบคนเก่ง', icon: 'trophy', person: 1, view: 'cards', fields: [
      f('person', 'ผู้ได้รับรางวัล', 'person', { req: 1 }), f('title', 'ชื่อรางวัล / การยกย่อง', 'text', { req: 1 }),
      f('level', 'ระดับ', 'select', { req: 1, o: { school: 'ระดับโรงเรียน', area: 'ระดับเขตพื้นที่', province: 'ระดับจังหวัด / ภาค', nation: 'ระดับชาติ', intl: 'ระดับนานาชาติ' } }),
      f('org', 'หน่วยงานที่มอบ'), f('d1', 'วันที่ได้รับ', 'date', { req: 1 })],
      files: 'เกียรติบัตร / ภาพ',
      cols: [['ชื่อ', (x) => esc(who(x))], ['รางวัล', (x) => esc(x.title)], ['ระดับ', (x) => esc(opt('honor', 'level', x.data.level))], ['วันที่', (x) => esc(dateTh(x.d1))]] },
    ethics: { name: 'คลังระเบียบ / กิจกรรมคุณธรรม', icon: 'book-open', fields: [
      f('type', 'ประเภท', 'select', { req: 1, o: { rule: 'ระเบียบ / ประกาศ', activity: 'กิจกรรมส่งเสริมคุณธรรม' } }), f('title', 'เรื่อง', 'text', { req: 1 }), f('d1', 'วันที่', 'date'), f('body', 'รายละเอียด', 'textarea')],
      files: 'ไฟล์ระเบียบ / ภาพกิจกรรม',
      cols: [['ประเภท', (x) => esc(opt('ethics', 'type', x.data.type))], ['เรื่อง', (x) => esc(x.title)], ['วันที่', (x) => esc(dateTh(x.d1))]] },
    discipline: { name: 'บันทึกการดำเนินการทางวินัย (ลับ)', icon: 'scale', person: 1, st: { open: 'อยู่ระหว่างดำเนินการ', done: 'ยุติ / เสร็จสิ้น' }, fields: [
      f('person', 'ผู้ถูกดำเนินการ', 'person', { req: 1 }), f('title', 'เรื่อง', 'text', { req: 1 }), f('d1', 'วันที่เริ่มดำเนินการ', 'date', { req: 1 }),
      f('step', 'ขั้นตอน', 'select', { req: 1, o: { fact: 'สืบสวนข้อเท็จจริง', inquiry: 'ตั้งกรรมการสอบสวน', punish: 'สั่งลงโทษ', end: 'ยุติเรื่อง' } }), f('penalty', 'โทษ (ถ้ามี)'), f('body', 'รายละเอียด', 'textarea')],
      files: 'เอกสาร',
      cols: [['ชื่อ', (x) => esc(who(x))], ['เรื่อง', (x) => esc(x.title)], ['ขั้นตอน', (x) => esc(opt('discipline', 'step', x.data.step))], ['เริ่ม', (x) => esc(dateTh(x.d1))]] },
    docs: { name: 'ทะเบียนหนังสือ / คำสั่ง', icon: 'folder-open', search: (x) => [x.title, x.data.no, x.data.party, x.data.names].join(' '), fields: [
      f('type', 'ประเภท', 'select', { req: 1, o: { in: 'หนังสือรับ', out: 'หนังสือส่ง', order: 'คำสั่งโรงเรียน' } }), f('no', 'เลขที่', 'text', { req: 1 }), f('d1', 'ลงวันที่', 'date', { req: 1, def: 'today' }),
      f('title', 'เรื่อง', 'text', { req: 1 }), f('party', 'จาก / ถึง'), f('names', 'รายชื่อครูในคำสั่ง (ค้นหาได้)', 'textarea')],
      files: 'ไฟล์หนังสือ / คำสั่ง',
      cols: [['ประเภท', (x) => esc(opt('docs', 'type', x.data.type))], ['เลขที่', (x) => esc(x.data.no || '')], ['ลงวันที่', (x) => esc(dateTh(x.d1))], ['เรื่อง', (x) => esc(x.title)]] },
    project: { name: 'โครงการ / งบประมาณ', icon: 'list-checks', st: { open: 'กำลังดำเนินการ', done: 'เสร็จสิ้น', cancelled: 'ยกเลิก' }, fields: [
      f('title', 'ชื่อโครงการ', 'text', { req: 1 }), f('owner', 'ผู้รับผิดชอบ'), f('plan', 'ตามแผนปฏิบัติการปี'), f('d1', 'เริ่ม', 'date'), f('d2', 'สิ้นสุด', 'date'),
      f('num', 'งบประมาณที่ได้รับ (บาท)', 'num', { min: 0 }), f('spent', 'ใช้ไปแล้ว (บาท)', 'num', { min: 0 }), f('note', 'ผลการดำเนินงาน', 'textarea')],
      files: 'เอกสารโครงการ',
      cols: [['โครงการ', (x) => esc(x.title)], ['ผู้รับผิดชอบ', (x) => esc(x.data.owner || '')], ['งบประมาณ', (x) => budgetBar(x)]] },
    supplies: { name: 'ทะเบียนครุภัณฑ์ / วัสดุ', icon: 'package', fields: [
      f('type', 'ประเภท', 'select', { req: 1, o: { asset: 'ครุภัณฑ์', material: 'วัสดุสำนักงาน' } }), f('title', 'ชื่อรายการ', 'text', { req: 1 }), f('code', 'เลขครุภัณฑ์'),
      f('num', 'จำนวนคงเหลือ', 'num', { min: 0 }), f('unit', 'หน่วยนับ'), f('location', 'ที่ตั้ง / ผู้ใช้'), f('d1', 'วันที่ได้มา', 'date')],
      cols: [['ประเภท', (x) => esc(opt('supplies', 'type', x.data.type))], ['รายการ', (x) => esc(x.title)], ['เลขครุภัณฑ์', (x) => esc(x.data.code || '—')], ['คงเหลือ', (x) => esc(`${x.num == null ? '—' : Number(x.num)} ${x.data.unit || ''}`)]] },
    requisition: { name: 'เบิกวัสดุ', icon: 'shopping-basket', person: 1, fields: [
      f('person', 'ผู้เบิก', 'person', { req: 1 }), f('title', 'รายการที่ขอเบิก', 'text', { req: 1 }), f('num', 'จำนวน', 'num', { req: 1, min: 1 }), f('unit', 'หน่วยนับ'),
      f('d1', 'วันที่ขอเบิก', 'date', { req: 1, def: 'today' }), f('purpose', 'ใช้สำหรับ')],
      cols: [['ผู้เบิก', (x) => esc(who(x))], ['รายการ', (x) => esc(x.title)], ['จำนวน', (x) => esc(`${Number(x.num || 0)} ${x.data.unit || ''}`)], ['วันที่', (x) => esc(dateTh(x.d1))]] },
    news: { name: 'ประกาศ / ประชาสัมพันธ์', icon: 'newspaper', view: 'board', fields: [
      f('title', 'หัวข้อ', 'text', { req: 1 }), f('level', 'ความสำคัญ', 'select', { req: 1, o: { normal: 'ทั่วไป', urgent: 'สำคัญ / ด่วน' } }),
      f('d1', 'วันที่ประกาศ', 'date', { req: 1, def: 'today' }), f('d2', 'แสดงถึงวันที่ (ว่าง = ตลอด)', 'date'), f('body', 'รายละเอียด / กำหนดการ', 'textarea', { req: 1 }),
      f('pin', 'ปักหมุดไว้บนสุด (หน้าแรกและกระดานประกาศ)', 'check')],
      files: 'ไฟล์แนบ · รูปภาพแรกใช้เป็นรูปปก',
      cols: [['วันที่', (x) => esc(dateTh(x.d1))], ['หัวข้อ', (x) => esc(x.title)]] },
    welfare: { name: 'ขอรับสวัสดิการ', icon: 'heart-handshake', person: 1, fields: [
      f('person', 'ผู้ขอ', 'person', { req: 1 }), f('type', 'ประเภท', 'select', { req: 1, o: { sick: 'เยี่ยมไข้', birth: 'คลอดบุตร', funeral: 'ฌาปนกิจ', other: 'อื่น ๆ' } }),
      f('title', 'รายละเอียด', 'text', { req: 1 }), f('d1', 'วันที่เกิดเหตุ', 'date', { req: 1 }), f('num', 'จำนวนเงินที่ขอ (บาท)', 'num', { min: 0 })],
      files: 'หลักฐาน',
      cols: [['ผู้ขอ', (x) => esc(who(x))], ['ประเภท', (x) => esc(opt('welfare', 'type', x.data.type))], ['รายละเอียด', (x) => esc(x.title)], ['จำนวนเงิน', (x) => esc(x.num == null ? '—' : money(x.num))]] },
    meeting: { name: 'การประชุม', icon: 'users-round', fields: [
      f('title', 'ชื่อการประชุม', 'text', { req: 1 }), f('d1', 'วันที่', 'date', { req: 1 }), f('time', 'เวลา'), f('place', 'สถานที่'),
      f('agenda', 'วาระการประชุม', 'textarea'), f('attendees', 'ผู้เข้าประชุม', 'textarea'), f('minutes', 'สรุปมติที่ประชุม', 'textarea')],
      files: 'รายงานการประชุม',
      cols: [['วันที่', (x) => esc(dateTh(x.d1) + (x.data.time ? ' · ' + x.data.time : ''))], ['เรื่อง', (x) => esc(x.title)], ['สถานที่', (x) => esc(x.data.place || '')]] },
    guest: { name: 'ต้อนรับคณะ / แขก', icon: 'hand-heart', fields: [
      f('title', 'คณะ / ผู้มาเยือน', 'text', { req: 1 }), f('d1', 'วันที่', 'date', { req: 1 }), f('time', 'เวลา'), f('num', 'จำนวนคน', 'num', { min: 0, step: 1 }),
      f('room', 'ห้องรับรอง'), f('contact', 'ผู้ประสานงาน'), f('prep', 'รายการเตรียมการต้อนรับ', 'textarea')],
      cols: [['วันที่', (x) => esc(dateTh(x.d1) + (x.data.time ? ' · ' + x.data.time : ''))], ['คณะ', (x) => esc(x.title)], ['คน', (x) => esc(x.num == null ? '—' : String(Number(x.num)))], ['ห้อง', (x) => esc(x.data.room || '')]] },
  };
  const opt = (k, n, v) => { const fl = KINDS[k].fields.find((x) => x.n === n); return (fl && fl.o && fl.o[v]) || v || '—'; };
  const span = (x) => (x.d2 && x.d2 !== x.d1 ? `${dateTh(x.d1)} – ${dateTh(x.d2)}` : dateTh(x.d1));

  /* ---------------------------------------------------------------- jobs (menu items of js/modules.js) */
  const JOBS = {
    employees: [['employee', 'ทะเบียนลูกจ้าง']],
    license: [['license', 'ใบอนุญาตประกอบวิชาชีพ']],
    manpower: [['@manpower', 'ภาพรวมอัตรากำลัง'], ['frame', 'กรอบอัตรากำลัง'], ['transfer', 'คำร้องขอย้าย']],
    recruit: [['recruit', 'ผู้สมัคร / การคัดเลือก'], ['coaching', 'ครูผู้ช่วย (พัฒนาอย่างเข้ม)'], ['@coach', 'โปรแกรมคิดคะแนน']],
    evaluate: [['evaluate', 'ผลการประเมิน (PA)'], ['@leavestat', 'สถิติการลา']],
    develop: [['develop', 'ชั่วโมงอบรม / เกียรติบัตร'], ['trip', 'ขออนุมัติไปราชการ']],
    rank: [['rank', 'การขอมี / เลื่อนวิทยฐานะ']],
    decoration: [['decoration', 'ประวัติการได้รับ'], ['@screen', 'คัดกรองผู้มีสิทธิ์']],
    honor: [['honor', 'ทำเนียบคนเก่ง']],
    discipline: [['ethics', 'คลังระเบียบ / กิจกรรมคุณธรรม'], ['discipline', 'บันทึกทางวินัย (ลับ)']],
    docs: [['docs', 'ทะเบียนหนังสือ / คำสั่ง']],
    project: [['project', 'โครงการ / งบประมาณ']],
    supplies: [['requisition', 'เบิกวัสดุ'], ['supplies', 'ทะเบียนครุภัณฑ์ / วัสดุ']],
    news: [['news', 'กระดานประกาศ']],
    welfare: [['welfare', 'ขอรับสวัสดิการ']],
    meeting: [['meeting', 'การประชุม']],
    guest: [['guest', 'ต้อนรับคณะ / แขก']],
  };
  const DASH_JOB = { '@manpower': 'manpower', '@leavestat': 'evaluate', '@screen': 'decoration', '@office': 'office', '@coach': 'recruit' };
  const tabOk = ([k]) => (k[0] === '@' ? Store.readsAll() || Store.job(DASH_JOB[k]) : canRead(k));
  const visible = (job) => !!JOBS[job] && JOBS[job].some(tabOk);
  const jobOf = (kind) => Object.keys(JOBS).find((j) => JOBS[j].some(([k]) => k === kind));

  /* ---------------------------------------------------------------- names */
  let dirById = new Map(), dirByUser = new Map();
  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const who = (x) => pname(dirById.get(x.person_id) || dirByUser.get(x.user_id)) || x.by_name || '—';
  async function loadNames() {
    const d = await Store.loadDirectory().catch(() => []);
    dirById = new Map(d.map((p) => [p.id, p])); dirByUser = new Map(d.filter((p) => p.user_id).map((p) => [p.user_id, p]));
    return d;
  }

  /* ---------------------------------------------------------------- small cells */
  const expiries = (x) => (x.kind === 'employee' ? [['สัญญา', x.d2], ['Passport', x.data.passport_exp], ['Visa', x.data.visa_exp], ['Work Permit', x.data.wp_exp]] : [['ใบอนุญาต', x.d2]]).filter(([, d]) => d);
  const nearest = (x) => expiries(x).sort((a, b) => a[1].localeCompare(b[1]))[0] || null;
  // licence cards (1 Jan 2027): count the newest licence of each person (a renewed one makes the old one irrelevant)
  const LICENSE_TYPES = ['teacher_gov', 'contract_teacher'];
  const licKey = (x) => x.person_id || x.user_id || x.id;
  function latestLic(rows) {
    const m = new Map();
    rows.filter((x) => x.status !== 'cancelled' && x.d2).forEach((x) => { const k = licKey(x), o = m.get(k); if (!o || x.d2 > o.d2) m.set(k, x); });
    return [...m.values()];
  }
  const licState = (x) => { const d = daysTo(x.d2); return d < 0 ? 'gone' : d <= 180 ? 'soon' : 'ok'; };
  function missingLic(rows) {
    const live = rows.filter((x) => x.status !== 'cancelled');
    const has = new Set(live.flatMap((x) => [x.person_id, x.user_id].filter(Boolean)));
    return [...dirById.values()].filter((p) => LICENSE_TYPES.includes(p.staff_type) && !has.has(p.id) && !(p.user_id && has.has(p.user_id)))
      .sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '', 'th'));
  }
  function expiryCell(x) {
    const n = nearest(x);
    if (!n) return '<span class="muted">—</span>';
    const d = daysTo(n[1]);
    const tone = d < 0 ? 'b-danger' : d <= (x.kind === 'license' ? 180 : 60) ? 'b-warning' : 'b-neutral';
    return `<span class="hr-cellw">${esc(n[0])} ${esc(dateTh(n[1]))} <span class="badge ${tone}">${esc(d < 0 ? 'หมดอายุแล้ว' : 'อีก ' + d + ' วัน')}</span></span>`;
  }
  const STAGES = ['prepare', 'submit', 'review', 'pass'];
  function stageBar(x) {
    const i = STAGES.indexOf(x.data.stage), fail = x.data.stage === 'fail';
    return `<span class="badge ${fail ? 'b-danger' : i === 3 ? 'b-success' : 'b-info'}">${esc(opt('rank', 'stage', x.data.stage))}</span>${fail ? '' : `<div class="hr-bar" aria-hidden="true"><i style="width:${Math.max(0, i + 1) * 25}%"></i></div>`}`;
  }
  function budgetBar(x) {
    const b = Number(x.num || 0), s = Number(x.data.spent || 0), p = b ? Math.min(100, Math.round((s / b) * 100)) : 0;
    return `<span class="hr-cellw">${esc(money(s))} / ${esc(money(b))} บาท <span class="muted small">(${p}%)</span><span class="hr-bar${p > 90 ? ' warn' : ''}" aria-hidden="true"><i style="width:${p}%"></i></span></span>`;
  }
  const badge = (x) => { const k = KINDS[x.kind]; const l = (k.st && k.st[x.status]) || STATUS[x.status][0]; return `<span class="badge ${STATUS[x.status][1]}">${esc(l)}</span>`; };
  function stat(ic, label, val, unit, tone, hint, href, on) {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="card stat${href ? ' link' : ''}${on ? ' on' : ''}"${href ? ` href="${esc(href)}"` : ''}><div class="lbl"><span class="ic ${tone || ''}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(val)}<small> ${esc(unit)}</small></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</${tag}>`;
  }

  /* ---------------------------------------------------------------- page */
  async function page(q) {
    let job = q.k, tab = q.tab;
    if (!JOBS[job] && KINDS[job]) { tab = job; job = jobOf(job); }
    if (tab === 'wait') tab = null;
    if (!JOBS[job] || !visible(job)) { App.go('#/'); return { title: 'หน้าแรก', html: '' }; }
    const it = HRMods.find(job);
    const title = it ? HRMods.label(it.it) : KINDS[(JOBS[job][0] || [])[0]]?.name || 'งานบุคคล';
    const tabs = JOBS[job].filter(tabOk);
    if (!tab || !tabs.some(([k]) => k === tab)) tab = tabs[0][0];
    const base = `#/r?k=${job}&tab=${tab}`;
    const tabBar = tabs.length > 1 ? `<div class="tabs no-print">${tabs.map(([k, l]) => `<button data-href="#/r?k=${esc(job)}&tab=${esc(k)}" class="${k === tab ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>` : '';
    await loadNames();
    if (tab[0] === '@') {
      const out = await DASH[tab](q);
      return { title, actions: out.actions || '', html: tabBar + out.html, after: out.after };
    }
    const kind = tab, K = KINDS[kind];
    const rows = await Store.loadRecords([kind]);
    if (kind === 'coaching' && window.Coach) await Coach.load().catch(() => null);
    const term = (q.q || '').trim().toLowerCase();
    const status = q.status === 'wait' ? 'pending' : q.status;
    const sText = (x) => (K.search ? K.search(x) : [x.title, who(x), ...Object.values(x.data || {})].join(' ')).toLowerCase();
    let list = rows.filter((x) => (!status || x.status === status) && (!term || sText(x).includes(term)) && (!q.y || (x.d1 || '').startsWith(q.y)));
    if (q.mine === '1') list = list.filter((x) => x.user_id === Store.profile.id);
    if (q.exp === '1') list = list.filter((x) => { const n = nearest(x); return n && daysTo(n[1]) <= (kind === 'license' ? 180 : 60); });
    if (kind === 'license' && (q.exp === 'soon' || q.exp === 'gone')) { const L = latestLic(list); list = list.filter((x) => L.includes(x) && licState(x) === q.exp); }

    const actions = (canAdd(kind) ? `<button class="btn primary" data-action="rec-new" data-kind="${esc(kind)}">${icon('plus', 'i16')} ${esc(kind === 'license' ? 'บันทึกใบอนุญาต' : APPROVAL[kind] ? 'ยื่นคำร้อง' : 'เพิ่ม' + K.name.replace(/ \(ลับ\)$/, ''))}</button>` : '')
      + (Store.readsAll() || onJob(kind) || readRule(kind) === 'all' ? `<button class="btn green" data-action="rec-export" data-kind="${esc(kind)}">${icon('file-down', 'i16')} ส่งออก Excel</button>` : '')
      + (kind === 'honor' && onJob('honor') ? `<button class="btn blue" data-action="honor-add-many">${icon('user-plus', 'i16')} เพิ่มหลายคน</button><button class="btn ghost" data-action="honor-drive">${icon('hard-drive', 'i16')} ที่เก็บรูป (Google Drive)</button>` : '');
    const cards = cardsFor(kind, rows, base);
    const stOpts = { ...Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, (K.st && K.st[k]) || v[0]])) };
    const usedSt = Object.fromEntries(Object.entries(stOpts).filter(([k]) => rows.some((x) => x.status === k)));
    const years = [...new Set(rows.map((x) => (x.d1 || '').slice(0, 4)).filter(Boolean))].sort().reverse();
    const filter = `<form class="toolbar" data-filter><input type="hidden" name="k" value="${esc(job)}">
      <input class="input" name="q" placeholder="ค้นหา" value="${esc(q.q || '')}" aria-label="ค้นหา">
      ${Object.keys(usedSt).length > 1 ? `<select class="select" name="status" aria-label="สถานะ">${opts(usedSt, status, 'ทุกสถานะ')}</select>` : ''}
      ${years.length > 1 ? `<select class="select" name="y" aria-label="ปี">${opts(Object.fromEntries(years.map((y) => [y, 'ปี ' + be(Number(y))])), q.y, 'ทุกปี')}</select>` : ''}
      <span class="muted small">พบ ${list.length} รายการ</span></form>`;
    const note = kind === 'discipline' ? `<div class="notice warn">${icon('lock', 'i16')}<span>รายการลับ · ฐานข้อมูลให้อ่านได้เฉพาะผู้บริหารที่มีสิทธิ์ผู้อนุมัติ TK HR เจ้าหน้าที่บุคคลและครูไม่เห็น</span></div>`
      : readRule(kind) === 'own' && !Store.readsAll() && !onJob(kind) ? `<p class="muted small">${icon('info', 'i16')} เห็นเฉพาะรายการของคุณเอง</p>` : '';
    if (kind === 'license' && q.miss === '1' && onJob(kind)) {
      const gone = missingLic(rows);
      return { title, actions, html: tabBar + cardsFor(kind, rows, base) + `<div class="card"><div class="card-head"><h3>${icon('user-x', 'i16')} ครูที่ยังไม่บันทึกใบอนุญาต (${gone.length} คน)</h3><a class="btn ghost" href="${esc(base)}">กลับไปรายการ</a></div>
        <p class="muted small">ข้าราชการครูและครูอัตราจ้างที่ยังไม่มีใบอนุญาตในระบบ (ไม่นับรายการที่ยกเลิก)</p>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>ตำแหน่ง</th><th>กลุ่มสาระ / ฝ่าย</th></tr></thead><tbody>
        ${gone.length ? gone.map((p) => `<tr><td>${esc(pname(p))}</td><td>${esc(p.position || '—')}</td><td>${esc(p.dept || p.dept_acad || '—')}</td></tr>`).join('') : `<tr><td colspan="3">${UI.empty('ครูทุกคนบันทึกใบอนุญาตแล้ว', 'badge-check')}</td></tr>`}</tbody></table></div></div>` };
    }
    const body = K.view === 'board' ? board(list) : K.view === 'cards' ? hallCards(list) : table(kind, list);
    return { title, actions, html: tabBar + cards + note + `<div class="card">${filter}${body}</div>${extraBelow(kind, rows)}`, after: () => { App.bindFilter('#/r'); if (kind === 'honor' && window.Honor) Honor.afterPage(); } };
  }

  function table(kind, list) {
    const K = KINDS[kind];
    const showSt = !!(K.st || APPROVAL[kind]);
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${K.cols.map(([l]) => `<th>${esc(l)}</th>`).join('')}${showSt ? '<th>สถานะ</th>' : ''}<th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>
      ${list.length ? list.map((x) => `<tr>${K.cols.map(([, fn, c]) => `<td${c ? ` class="${c}"` : ''}>${fn(x)}</td>`).join('')}${showSt ? `<td>${badge(x)}${x.decide_note && x.status === 'rejected' ? `<div class="muted small">${esc(x.decide_note)}</div>` : ''}</td>` : ''}<td>${acts(x)}</td></tr>`).join('')
        : `<tr><td colspan="${K.cols.length + (showSt ? 2 : 1)}">${UI.empty('ยังไม่มีรายการ', K.icon)}</td></tr>`}</tbody></table></div>`;
  }
  function acts(x) {
    return `<div class="row-acts">${(x.files || []).length ? `<span class="muted small" title="ไฟล์แนบ">${icon('paperclip', 'i16')}${x.files.length}</span>` : ''}
      <button class="icon-btn" data-action="rec-view" data-id="${esc(x.id)}" title="รายละเอียด" aria-label="รายละเอียด ${esc(x.title)}">${icon('eye')}</button>
      ${canDecide(x) ? `<button class="btn sm green" data-action="rec-act" data-act="approve" data-id="${esc(x.id)}">${esc(decWord(x.kind, 'approve'))}</button><button class="btn sm accent" data-action="rec-act" data-act="reject" data-id="${esc(x.id)}">${esc(decWord(x.kind, 'reject'))}</button>` : ''}
      ${canEdit(x) ? `<button class="icon-btn" data-action="rec-edit" data-id="${esc(x.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(x.title)}">${icon('pencil')}</button>
        <button class="icon-btn" data-action="rec-delete" data-id="${esc(x.id)}" title="ลบ" aria-label="ลบ ${esc(x.title)}">${icon('trash-2')}</button>` : ''}</div>`;
  }
  // ประกาศ (news, 27 Dec 2026): the first picture among the files is the cover; data.pin = on top (home page + board)
  const coverOf = (x) => (x.files || []).find((p) => /\.(jpe?g|png)$/i.test(p)) || '';
  const newsSort = (list) => [...list].sort((a, b) => (!!b.data.pin - !!a.data.pin) || String(b.d1 || '').localeCompare(String(a.d1 || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  function board(list) {
    const today = bkk();
    const shown = newsSort(list.filter((x) => !x.d2 || x.d2 >= today || onJob(x.kind)));
    return shown.length ? `<div class="hr-board">${shown.map((x) => { const c = coverOf(x); return `<article class="hr-post${x.data.level === 'urgent' ? ' urgent' : ''}${x.data.pin ? ' pinned' : ''}">
      ${c ? `<button type="button" class="hr-post-cover" data-action="rec-news" data-id="${esc(x.id)}" aria-label="ดูประกาศ ${esc(x.title)}"><img data-pic="${esc('hr-files:' + c)}" alt="" loading="lazy"></button>` : ''}
      <div class="hr-post-head">${x.data.pin ? `<span class="badge b-warning">${icon('pin', 'i12')} ปักหมุด</span>` : ''}${x.data.level === 'urgent' ? '<span class="badge b-danger">สำคัญ / ด่วน</span>' : ''}<span class="muted small">${esc(dateTh(x.d1))}${x.d2 && x.d2 < today ? ' · หมดเวลาแสดงแล้ว' : ''}</span></div>
      <h3><button type="button" class="hr-post-title" data-action="rec-news" data-id="${esc(x.id)}">${esc(x.title)}</button></h3><p>${esc(x.data.body || '')}</p><div class="hr-post-foot"><span class="muted small">${esc(x.by_name || '')}</span>${acts(x)}</div></article>`; }).join('')}</div>`
      : UI.empty('ยังไม่มีประกาศ', 'newspaper');
  }
  // one ประกาศ in a window: big cover, text, files (board and home page)
  function newsView(x) {
    const c = coverOf(x);
    const d = UI.dialog({
      title: x.title, cancelLabel: 'ปิด',
      body: `<p class="muted small">${icon('calendar', 'i12')} ${esc(dateTh(x.d1))} · ประกาศกลุ่มบริหารงานบุคคล${x.by_name ? ' · ' + esc(x.by_name) : ''}</p>
        ${x.data.level === 'urgent' ? '<p><span class="badge b-danger">สำคัญ / ด่วน</span></p>' : ''}
        ${c ? `<div class="dv-cover big"><img data-pic="${esc('hr-files:' + c)}" alt=""></div>` : ''}
        ${x.data.body ? `<div class="dv-desc">${esc(x.data.body)}</div>` : ''}
        ${(x.files || []).length ? `<div class="chips">${x.files.map((p, i) => `<button type="button" class="btn sm ghost" data-action="rec-file" data-path="${esc(p)}">${icon('paperclip', 'i16')} ไฟล์ ${i + 1}</button>`).join('')}</div>` : ''}`,
    });
    if (d && d.form) UI.hydratePhotos(d.form);
  }
  function hallCards(list) {
    const canPhoto = onJob('honor');
    return list.length ? `<div class="hr-hall">${list.map((x) => { const p = dirById.get(x.person_id) || dirByUser.get(x.user_id);
      const photo = x.data && x.data.photo;
      const face = photo
        ? `<button type="button" class="hr-fame-pic" data-action="honor-photo-view" data-photo="${esc(photo)}" data-name="${esc(who(x))}" title="ดูภาพเต็ม" aria-label="ดูภาพ ${esc(who(x))}"><img src="${esc(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('.hr-fame-pic').classList.add('broken')"></button>`
        : UI.staffAvatar(p && p.user_id, who(x), 'lg');
      return `<div class="hr-fame${canPhoto ? ' hr-fame-drop' : ''}"${canPhoto ? ` data-rec="${esc(x.id)}" data-photo="${esc(photo || '')}"` : ''}>${face}<div class="grow"><b>${esc(who(x))}</b><div>${icon('trophy', 'i16')} ${esc(x.title)}</div>
        <div class="muted small">${esc(opt('honor', 'level', x.data.level))} · ${esc(dateTh(x.d1))}${x.data.org ? ' · ' + esc(x.data.org) : ''}</div></div>
        ${canPhoto ? `<div class="hr-fame-photo"><button class="icon-btn" data-action="honor-photo" data-id="${esc(x.id)}" title="${photo ? 'เปลี่ยนรูป' : 'วางรูป / เพิ่มรูป'}" aria-label="รูป ${esc(who(x))}">${icon(photo ? 'image' : 'image-up')}</button>${photo ? `<button class="icon-btn" data-action="honor-photo-clear" data-id="${esc(x.id)}" title="ลบรูป" aria-label="ลบรูป ${esc(who(x))}">${icon('x')}</button>` : ''}</div>` : ''}${acts(x)}</div>`; }).join('')}</div>`
      : UI.empty('ยังไม่มีรายการ', 'trophy');
  }

  function cardsFor(kind, rows, base) {
    const me = Store.profile.id;
    const c = [];
    if (kind === 'license') {
      const L = latestLic(rows);
      const wait = rows.filter((x) => x.status === 'pending');
      c.push(stat('hourglass', 'รอตรวจทาน', wait.length, 'ใบ', 'amber', onJob(kind) ? 'รอคุณตรวจกับไฟล์' : 'รอเจ้าหน้าที่บุคคล', base + '&status=pending'));
      c.push(stat('alarm-clock', 'หมดอายุใน 6 เดือน', L.filter((x) => licState(x) === 'soon').length, 'คน', 'red', 'ภายใน 180 วัน · ใบล่าสุดของแต่ละคน', base + '&exp=soon'));
      c.push(stat('circle-x', 'หมดอายุแล้ว', L.filter((x) => licState(x) === 'gone').length, 'คน', 'red', 'ใบล่าสุดของแต่ละคน', base + '&exp=gone'));
      if (onJob(kind)) c.push(stat('user-x', 'ครูที่ยังไม่บันทึกใบอนุญาต', missingLic(rows).length, 'คน', 'blue', 'ข้าราชการครู / ครูอัตราจ้าง', base + '&miss=1'));
      return `<div class="grid g4">${c.join('')}</div>`;
    }
    if (APPROVAL[kind]) {
      const waitMe = rows.filter(canDecide).length;
      if (waitMe || (APPROVAL[kind] === 'approver' ? isApprover() : onJob(kind))) c.push(stat('hourglass', 'รอคุณอนุมัติ', waitMe, 'รายการ', 'amber', '', base + '&status=pending', false));
      c.push(stat('file-clock', 'คำร้องของฉัน', rows.filter((x) => x.user_id === me).length, 'รายการ', 'blue', 'รออนุมัติ ' + rows.filter((x) => x.user_id === me && x.status === 'pending').length, base + '&mine=1'));
      c.push(stat('check-circle', 'อนุมัติแล้ว', rows.filter((x) => x.status === 'approved').length, 'รายการ', 'green', '', base + '&status=approved'));
    }
    if (kind === 'employee' || kind === 'license') {
      const exp = rows.filter((x) => x.status !== 'done' && x.status !== 'cancelled' && nearest(x) && daysTo(nearest(x)[1]) <= (kind === 'license' ? 180 : 60));
      c.push(stat('users', kind === 'employee' ? 'ลูกจ้างทั้งหมด' : 'ใบอนุญาตที่บันทึก', rows.length, kind === 'employee' ? 'คน' : 'ใบ', '', '', base));
      c.push(stat('alarm-clock', kind === 'employee' ? 'สัญญา / เอกสารใกล้หมดอายุ' : 'ใกล้หมดอายุ (180 วัน)', exp.length, 'รายการ', exp.length ? 'red' : 'green', kind === 'employee' ? 'ภายใน 60 วัน หรือหมดแล้ว' : 'รวมที่หมดอายุแล้ว', base + '&exp=1'));
      if (kind === 'employee') ['foreign', 'office', 'company'].forEach((g) => c.push(stat('contact', opt('employee', 'group', g), rows.filter((x) => x.data.group === g).length, 'คน', 'blue', '', base + '&q=' + encodeURIComponent(opt('employee', 'group', g)))));
    }
    if (kind === 'develop') {
      const fy = fyOf(bkk());
      const mine = rows.filter((x) => x.user_id === me && x.d1 && fyOf(x.d1) === fy);
      const h = (t) => mine.filter((x) => !t || x.data.type === t).reduce((s, x) => s + Number(x.num || 0), 0);
      c.push(stat('clock', 'ชั่วโมงของฉันปีงบนี้', h(), 'ชั่วโมง', 'blue', 'ปีงบประมาณ ' + be(fy), base + '&mine=1'));
      c.push(stat('users-round', 'ชั่วโมง PLC ของฉัน', h('plc'), 'ชั่วโมง', 'green', 'ใช้ต่อในงานวิทยฐานะ', base + '&mine=1&q=PLC'));
    }
    if (kind === 'project') {
      const b = rows.reduce((s, x) => s + Number(x.num || 0), 0), s = rows.reduce((t, x) => t + Number(x.data.spent || 0), 0);
      c.push(stat('list-checks', 'โครงการ', rows.length, 'โครงการ', '', 'กำลังดำเนินการ ' + rows.filter((x) => x.status === 'open').length, base));
      c.push(stat('wallet', 'งบประมาณรวม', money(b), 'บาท', 'blue', 'ใช้ไปแล้ว ' + money(s) + ' บาท', base));
    }
    if (kind === 'welfare' && (Store.readsAll() || onJob(kind))) {
      const fy = fyOf(bkk());
      const ok = rows.filter((x) => x.status === 'approved' && x.d1 && fyOf(x.d1) === fy);
      c.push(stat('wallet', 'จ่ายสวัสดิการปีงบนี้', money(ok.reduce((s, x) => s + Number(x.num || 0), 0)), 'บาท', 'green', ok.length + ' รายการ · ปีงบ ' + be(fy), base + '&status=approved'));
    }
    if (kind === 'meeting' || kind === 'guest') {
      const t = bkk();
      c.push(stat('calendar', kind === 'meeting' ? 'ประชุมที่กำลังจะถึง' : 'คณะที่กำลังจะมา', rows.filter((x) => x.d1 >= t).length, 'รายการ', 'blue', '', base));
    }
    return c.length ? `<div class="grid g4">${c.slice(0, 4).join('')}</div>${c.length > 4 ? `<div class="grid g4">${c.slice(4).join('')}</div>` : ''}` : '';
  }
  // per-person summaries under a register (readers only; rows are already what RLS allows)
  function extraBelow(kind, rows) {
    if (kind === 'develop' && (Store.readsAll() || onJob(kind))) {
      const fy = fyOf(bkk()), m = new Map();
      rows.filter((x) => x.d1 && fyOf(x.d1) === fy).forEach((x) => { const k = x.person_id || x.user_id || x.by_name; const p = m.get(k) || { n: who(x), h: 0, plc: 0 }; p.h += Number(x.num || 0); if (x.data.type === 'plc') p.plc += Number(x.num || 0); m.set(k, p); });
      return `<div class="card"><div class="card-head"><h3>${icon('chart-bar', 'i16')} ชั่วโมงพัฒนาตนเอง รายบุคคล · ปีงบประมาณ ${be(fy)}</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>ชั่วโมงรวม</th><th>PLC</th></tr></thead><tbody>
        ${m.size ? [...m.values()].sort((a, b) => b.h - a.h).map((p) => `<tr><td>${esc(p.n)}</td><td class="num">${p.h}</td><td class="num">${p.plc}</td></tr>`).join('') : `<tr><td colspan="3">${UI.empty('ยังไม่มีชั่วโมงในปีนี้', 'clock')}</td></tr>`}</tbody></table></div></div>`;
    }
    if (kind === 'rank') {
      const mine = (Store.records.develop || []).filter((x) => x.user_id === Store.profile.id);
      if (!mine.length) return '';
      const h = (t) => mine.filter((x) => !t || x.data.type === t).reduce((s, x) => s + Number(x.num || 0), 0);
      return `<div class="notice">${icon('info', 'i16')}<span>ชั่วโมงของคุณที่บันทึกในงานพัฒนาตนเอง: รวม ${h()} ชั่วโมง · PLC ${h('plc')} ชั่วโมง</span></div>`;
    }
    return '';
  }

  /* ---------------------------------------------------------------- summary tabs */
  const DASH = {
    // โปรแกรมคิดคะแนนพัฒนาอย่างเข้ม (2 Jan 2027): js/coach.js
    '@coach': (q) => (window.Coach ? Coach.page(q) : { html: '' }),
    async '@manpower'() {
      const [ppl, frames] = await Promise.all([Store.loadPeople(), Store.loadRecords(['frame', 'transfer'])]);
      const act = ppl.filter((x) => x.active);
      const fr = new Map((Store.records.frame || []).map((x) => [x.title.trim(), Number(x.num || 0)]));
      const depts = [...new Set(act.map((x) => (x.dept || '').trim() || 'ไม่ระบุกลุ่มสาระ').concat([...fr.keys()]))].sort();
      const fy = fyOf(bkk());
      const ret = Array.from({ length: 5 }, (_, i) => fy + i).map((y) => [y, act.filter((x) => HR.retireFY(x.birth_date) === y)]);
      const noBirth = act.filter((x) => !x.birth_date).length;
      const pend = (Store.records.transfer || []).filter((x) => x.status === 'pending').length;
      return { html: `<div class="grid g4">${stat('users', 'บุคลากรที่ปฏิบัติงาน', act.length, 'คน', '', '', '#/people')}
          ${stat('chart-column', 'กรอบอัตรากำลังรวม', [...fr.values()].reduce((a, b) => a + b, 0), 'คน', 'blue', fr.size + ' กลุ่มสาระ / ฝ่าย', '#/r?k=manpower&tab=frame')}
          ${stat('hourglass', 'เกษียณปีงบนี้', ret[0][1].length, 'คน', 'amber', 'ปีงบ ' + be(fy), '#/people?retire=' + fy)}
          ${stat('arrow-right-left', 'คำร้องขอย้ายรออนุมัติ', pend, 'รายการ', 'red', '', '#/r?k=manpower&tab=transfer&status=pending')}</div>
        <div class="card"><div class="card-head"><h3>${icon('chart-column', 'i16')} อัตรากำลังจริงเทียบกรอบ แยกตามกลุ่มสาระ / ฝ่าย</h3></div>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>กลุ่มสาระ / ฝ่าย</th><th>มีจริง</th><th>กรอบ</th><th>ขาด (−) / เกิน (+)</th></tr></thead><tbody>
          ${depts.map((d) => { const n = act.filter((x) => ((x.dept || '').trim() || 'ไม่ระบุกลุ่มสาระ') === d).length, g = fr.has(d) ? fr.get(d) : null, diff = g == null ? null : n - g;
            return `<tr><td>${esc(d)}</td><td class="num">${n}</td><td class="num">${g == null ? '<span class="muted">ยังไม่กำหนด</span>' : g}</td><td class="num">${diff == null ? '—' : `<span class="badge ${diff < 0 ? 'b-danger' : diff > 0 ? 'b-warning' : 'b-success'}">${diff > 0 ? '+' : ''}${diff}</span>`}</td></tr>`; }).join('')}
          </tbody></table></div><p class="muted small">กรอบอัตรากำลังกำหนดที่แท็บ "กรอบอัตรากำลัง" (ชื่อกลุ่มสาระต้องตรงกับในทะเบียนประวัติ)</p></div>
        <div class="card"><div class="card-head"><h3>${icon('hourglass', 'i16')} คาดการณ์เกษียณอายุราชการ 5 ปีงบประมาณ</h3></div>
          <div class="tbl-wrap"><table class="tbl" data-no-page><thead><tr><th>ปีงบประมาณ</th><th>จำนวน</th><th>รายชื่อ</th></tr></thead><tbody>
          ${ret.map(([y, l]) => `<tr><td>${be(y)}</td><td class="num">${l.length}</td><td>${l.length ? l.map((x) => esc(pname(x) + (x.dept ? ' (' + x.dept + ')' : ''))).join('<br>') : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>
          ${noBirth ? `<p class="muted small">ไม่มีวันเกิดในทะเบียน ${noBirth} คน (คำนวณไม่ได้)</p>` : ''}</div>` };
    },
    async '@leavestat'(q) {
      const [ppl, leaves, ev] = await Promise.all([Store.loadPeople(), Store.loadLeaves(), Store.loadRecords(['evaluate'])]);
      const fy = Number(q.fy) || fyOf(bkk());
      const by = new Map();
      leaves.filter((x) => x.fy === fy && x.status === 'approved').forEach((x) => { const p = by.get(x.user_id) || { sick: 0, personal: 0, other: 0, n: 0 }; const k = x.kind === 'sick' || x.kind === 'personal' ? x.kind : 'other'; p[k] += Number(x.days); p.n++; by.set(x.user_id, p); });
      const act = ppl.filter((x) => x.active);
      const fys = [fy - 1, fy, fy + 1];
      return { html: `<div class="card"><form class="toolbar" data-filter><input type="hidden" name="k" value="evaluate"><input type="hidden" name="tab" value="@leavestat">
          <select class="select" name="fy" aria-label="ปีงบประมาณ">${opts(Object.fromEntries(fys.map((y) => [y, 'ปีงบประมาณ ' + be(y)])), fy)}</select>
          <span class="muted small">ดึงจากงานการลาอัตโนมัติ (เฉพาะใบลาที่อนุมัติแล้ว)</span></form>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>ลาป่วย (วัน)</th><th>ลากิจ (วัน)</th><th>ลาอื่น (วัน)</th><th>ครั้ง</th><th>PA ล่าสุด</th></tr></thead><tbody>
        ${act.map((p) => { const s = by.get(p.user_id) || { sick: 0, personal: 0, other: 0, n: 0 }; const e = ev.filter((x) => x.person_id === p.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
          return `<tr><td>${esc(pname(p))}</td><td class="num">${s.sick}</td><td class="num">${s.personal}</td><td class="num">${s.other}</td><td class="num">${s.n}</td><td>${e ? `<span class="hr-cellw">${esc(e.title + (e.data.score != null ? ' · ' + e.data.score + ' คะแนน' : ''))}</span>` : '<span class="muted">—</span>'}</td></tr>`; }).join('')}
        </tbody></table></div></div>`, after: () => App.bindFilter('#/r') };
    },
    async '@screen'() {
      const [ppl, decs] = await Promise.all([Store.loadPeople(), Store.loadRecords(['decoration'])]);
      const gov = ppl.filter((x) => x.active && ['teacher_gov', 'gov_employee', 'perm_employee'].includes(x.staff_type));
      const rows = gov.map((p) => {
        const mine = decs.filter((x) => x.person_id === p.id).sort((a, b) => (b.d1 || '').localeCompare(a.d1 || ''));
        const svc = HR.yearsSince(p.start_date), last = mine[0], since = last ? HR.yearsSince(last.d1) : null;
        const due = svc != null && svc >= 5 && (!last || since >= 5);
        return { p, svc, last, since, due };
      }).sort((a, b) => b.due - a.due || (b.svc || 0) - (a.svc || 0));
      const due = rows.filter((r) => r.due).length;
      return { html: `<div class="grid g4">${stat('medal', 'ควรตรวจสิทธิ์ปีนี้', due, 'คน', 'amber', 'รับราชการ ≥ 5 ปี และไม่ได้รับมา ≥ 5 ปี')}${stat('users', 'ข้าราชการ / ลูกจ้างประจำ', gov.length, 'คน', '', '')}</div>
        <div class="notice">${icon('info', 'i16')}<span>เป็นการคัดกรองเบื้องต้นจากอายุราชการและชั้นตราล่าสุดในระบบเท่านั้น · ตรวจเกณฑ์จริงตามระเบียบสำนักนายกรัฐมนตรีว่าด้วยการขอพระราชทานเครื่องราชอิสริยาภรณ์ก่อนเสนอขอ</span></div>
        <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ</th><th>อายุราชการ</th><th>ชั้นตราล่าสุด</th><th>ได้รับมาแล้ว</th><th>ผลคัดกรอง</th></tr></thead><tbody>
        ${rows.length ? rows.map((r) => `<tr><td>${esc(pname(r.p))}</td><td class="num">${r.svc == null ? '<span class="muted">ไม่มีวันเริ่มงาน</span>' : r.svc + ' ปี'}</td><td>${esc(r.last ? r.last.title : '—')}</td><td class="num">${r.since == null ? '—' : r.since + ' ปี'}</td>
          <td>${r.due ? '<span class="badge b-warning">ควรตรวจสิทธิ์</span>' : '<span class="badge b-neutral">ยังไม่ถึง</span>'}</td></tr>`).join('') : `<tr><td colspan="5">${UI.empty('ไม่มีข้าราชการในทะเบียน', 'medal')}</td></tr>`}</tbody></table></div></div>` };
    },
    async '@office'() {
      const kinds = Object.keys(KINDS).filter(canRead);
      const [leaves, recs, ppl] = await Promise.all([Store.loadLeaves(), Store.loadRecords(kinds), Store.loadPeople()]);
      const pl = leaves.filter((x) => x.status === 'pending' || x.status === 'checked').length;
      const pend = Object.keys(APPROVAL).map((k) => [k, recs.filter((x) => x.kind === k && x.status === 'pending').length]).filter(([, n]) => n);
      const exp = recs.filter((x) => ((x.kind === 'license' && !['cancelled', 'rejected'].includes(x.status)) || (x.kind === 'employee' && x.status === 'open')) && nearest(x) && daysTo(nearest(x)[1]) <= 60);
      const fy = fyOf(bkk()), retiring = ppl.filter((x) => x.active && HR.retireFY(x.birth_date) === fy).length;
      const t = bkk(), soon = recs.filter((x) => (x.kind === 'meeting' || x.kind === 'guest') && x.d1 >= t && daysTo(x.d1) <= 14).sort((a, b) => a.d1.localeCompare(b.d1));
      const projects = recs.filter((x) => x.kind === 'project' && x.status === 'open');
      return { html: `<div class="grid g4">${stat('calendar-x', 'ใบลารอดำเนินการ', pl, 'ใบ', 'amber', '', '#/leave?tab=wait')}
          ${stat('hourglass', 'คำร้องรออนุมัติ', pend.reduce((s, [, n]) => s + n, 0), 'รายการ', 'red', 'ไปราชการ / สวัสดิการ / ย้าย / เบิก')}
          ${stat('alarm-clock', 'ใบอนุญาต / สัญญาใกล้หมด', exp.length, 'รายการ', exp.length ? 'red' : 'green', 'ภายใน 60 วัน')}
          ${stat('hourglass', 'เกษียณปีงบนี้', retiring, 'คน', 'blue', 'ปีงบ ' + be(fy), '#/people?retire=' + fy)}</div>
        <div class="card"><div class="card-head"><h3>${icon('list-todo', 'i16')} งานค้างอนุมัติ</h3></div>
          ${pl || pend.length ? `<ul class="hr-plan">${pl ? `<li><a href="#/leave?tab=wait">ใบลา ${pl} ใบ</a></li>` : ''}${pend.map(([k, n]) => `<li><a href="#/r?k=${esc(k)}&status=pending">${esc(KINDS[k].name)} ${n} รายการ</a></li>`).join('')}</ul>` : UI.empty('ไม่มีงานค้าง', 'check-circle')}</div>
        <div class="card"><div class="card-head"><h3>${icon('calendar', 'i16')} ภารกิจ 14 วันข้างหน้า (ประชุม / ต้อนรับ)</h3></div>
          ${soon.length ? `<ul class="hr-plan">${soon.map((x) => `<li>${esc(dateTh(x.d1))}${x.data.time ? ' · ' + esc(x.data.time) : ''} · ${esc(KINDS[x.kind].name)}: ${esc(x.title)}</li>`).join('')}</ul>` : UI.empty('ไม่มีภารกิจ', 'calendar')}</div>
        <div class="card"><div class="card-head"><h3>${icon('list-checks', 'i16')} โครงการที่กำลังดำเนินการ</h3></div>
          ${projects.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>โครงการ</th><th>งบประมาณ</th></tr></thead><tbody>${projects.map((x) => `<tr><td>${esc(x.title)}</td><td>${budgetBar(x)}</td></tr>`).join('')}</tbody></table></div>` : UI.empty('ไม่มีโครงการที่เปิดอยู่', 'list-checks')}</div>` };
    },
  };

  /* ---------------------------------------------------------------- dialogs */
  function fieldHtml(F, x, kind) {
    const v = F.n === 'person' ? x.person_id : ['title', 'd1', 'd2', 'num', 'status'].includes(F.n) ? x[F.n] : (x.data || {})[F.n];
    const val = v == null || v === '' ? (F.def === 'today' ? bkk() : typeof F.def === 'function' ? F.def() : F.def ?? '') : v;
    const req = F.req ? ' required' : '', star = F.req ? ' <span class="req">*</span>' : '';
    const full = F.t === 'textarea' || F.t === 'check' ? ' full' : '';
    const only = F.only ? ` data-only="${esc(F.n)}"` : '';
    let input;
    if (F.lock && F.lock(x)) {
      const shown = F.t === 'select' && F.o ? F.o[val] || val || '—' : val;
      return `<div class="field${full}"><label>${esc(F.l)}</label><input class="input" value="${esc(shown)}" disabled><input type="hidden" name="${esc(F.n)}" value="${esc(val)}"><span class="help">${esc(F.lockNote || '')}</span></div>`;
    }
    if (F.t === 'staff') {
      const list = [...dirById.values()].sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '', 'th'));
      const old = !val && F.legacy ? (x.data || {})[F.legacy] : '';
      input = `<select class="select" name="${esc(F.n)}"${req}><option value="">— เลือกชื่อ —</option>${list.map((p) => `<option value="${esc(p.id)}"${p.id === val ? ' selected' : ''}>${esc(pname(p))}</option>`).join('')}</select>${old ? `<span class="help">บันทึกเดิม: ${esc(old)}</span>` : ''}`;
    } else if (F.t === 'person') {
      if (!onJob(kind) && writeRule(kind) === 'self') return `<div class="field full"><label>${esc(F.l)}</label><input class="input" value="${esc(Store.me ? pname(Store.me) : Store.profile.name || '')}" disabled><span class="help">ยื่นในชื่อของคุณเอง</span></div>`;
      const list = [...dirById.values()].sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '', 'th'));
      input = `<select class="select" name="person"${req}><option value="">— เลือกชื่อ —</option>${list.map((p) => `<option value="${esc(p.id)}"${p.id === val ? ' selected' : ''}>${esc(pname(p))}</option>`).join('')}</select>`;
    } else if (F.t === 'select') input = `<select class="select" name="${esc(F.n)}"${req}>${opts(F.o, val, F.req || '' in F.o ? null : '—')}</select>`;
    else if (F.t === 'textarea') input = `<textarea class="textarea" name="${esc(F.n)}" rows="3" maxlength="4000"${req}>${esc(val)}</textarea>`;
    else if (F.t === 'check') return `<div class="field"><label class="check"><input type="checkbox" name="${esc(F.n)}"${val ? ' checked' : ''}> ${esc(F.l)}</label></div>`;
    else {
      const type = F.t === 'date' ? 'date' : F.t === 'num' ? 'number' : 'text';
      const lim = F.t === 'num' ? ` min="${F.min ?? ''}"${F.max != null ? ` max="${F.max}"` : ''} step="${F.step ?? 'any'}" inputmode="decimal"` : F.t === 'text' ? ' maxlength="300"' : '';
      input = `<input class="input" type="${type}" name="${esc(F.n)}" value="${esc(val)}"${lim}${F.list ? ` list="rec-${esc(F.list)}"` : ''}${req}>`;
    }
    return `<div class="field${full}"${only}><label>${esc(F.l)}${star}</label>${input}</div>`;
  }
  function editDialog(kind, x) {
    const K = KINDS[kind];
    x = x || { kind, data: {}, files: [] };
    const depts = [...new Set([...dirById.values()].map((p) => p.dept).filter(Boolean))];
    const st = K.st && !APPROVAL[kind] && (onJob(kind) || writeRule(kind) === 'secret') ? `<div class="field"><label>สถานะ</label><select class="select" name="status">${opts(K.st, x.status || 'open')}</select></div>` : '';
    const d = UI.dialog({
      title: kind === 'license' ? (x.id ? 'แก้ไข · ' : 'บันทึก') + K.name : (x.id ? 'แก้ไข' : APPROVAL[kind] ? 'ยื่นคำร้อง · ' : 'เพิ่ม') + (x.id ? ' · ' : '') + K.name, size: 'lg',
      submitLabel: kind === 'license' ? 'บันทึกและส่งตรวจทาน' : x.id ? 'บันทึก' : APPROVAL[kind] ? 'ยื่นคำร้อง' : 'บันทึก',
      body: `${kind === 'license' ? `<div class="notice">${icon('info', 'i16')}<span>${x.status === 'rejected' ? 'เจ้าหน้าที่ส่งกลับให้แก้: ' + esc(x.decide_note || '') + ' · แก้แล้วกดบันทึก รายการจะกลับไปรอตรวจทาน' : 'แนบไฟล์ใบอนุญาต เจ้าหน้าที่บุคคลจะตรวจทานกับไฟล์ แล้วแจ้งผลทางการแจ้งเตือน'}</span></div>` : ''}${APPROVAL[kind] && !x.id && kind !== 'license' ? `<div class="notice">${icon('info', 'i16')}<span>คำร้องจะส่งให้${APPROVAL[kind] === 'approver' ? 'ผู้บริหาร' : 'เจ้าหน้าที่บุคคล'}อนุมัติ และแจ้งผลกลับทางการแจ้งเตือน</span></div>` : ''}
        <div class="form-grid">${K.fields.map((F) => fieldHtml(F, x, kind)).join('')}${st}
        ${K.files ? `<div class="field full"><label>${esc(K.files)} (JPG / PNG / PDF ไม่เกิน 10 MB ต่อไฟล์${K.fileReq ? (x.files || []).length ? ' · มีไฟล์แล้ว ' + x.files.length + ' ไฟล์' : '' : ' · ไม่บังคับ'})${K.fileReq && !(x.files || []).length ? ' <span class="req">*</span>' : ''}</label><input class="input" type="file" name="files" multiple accept="image/jpeg,image/png,application/pdf"></div>` : ''}</div>
        <datalist id="rec-depts">${depts.map((v) => `<option value="${esc(v)}">`).join('')}</datalist><datalist id="rec-decs">${DEC.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`,
      onSubmit: async (v, form) => {
        const files = form.files ? [...form.files.files] : [];
        if (files.some((fl) => fl.size > 10 * 1024 * 1024)) throw new Error('มีไฟล์ใหญ่เกิน 10 MB');
        if ((x.files || []).length + files.length > 10) throw new Error('แนบได้ไม่เกิน 10 ไฟล์ต่อรายการ');
        if (K.fileReq && !(x.files || []).length && !files.length) throw new Error('แนบไฟล์' + K.name + 'ก่อนบันทึก');
        const p = { id: x.id || null, kind, seen: x.updated_at || null, data: {} };
        (K.keep || []).forEach((k) => { if (x.data && x.data[k] != null && x.data[k] !== '') p.data[k] = x.data[k]; });
        K.fields.forEach((F) => {
          if (F.only && !F.only(v)) return;
          const val = F.t === 'check' ? !!form.elements[F.n].checked : (v[F.n] ?? '').toString().trim();
          if (F.n === 'person') p.person_id = val || null;
          else if (['title', 'd1', 'd2', 'num'].includes(F.n)) p[F.n] = val;
          else if (val !== '' && val !== false) p.data[F.n] = F.t === 'num' ? Number(val) : val;
        });
        if (K.titleOf) p.title = K.titleOf(v);
        if (v.status) p.status = v.status;
        if (p.d1 && p.d2 && p.d2 < p.d1 && kind !== 'license' && kind !== 'employee') throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
        await Store.recordSave(p, files);
        toast(kind === 'license' && !onJob(kind) ? 'บันทึกแล้ว · รอเจ้าหน้าที่ตรวจทาน' : APPROVAL[kind] && !x.id ? 'ยื่นคำร้องแล้ว · รออนุมัติ' : 'บันทึกแล้ว');
        App.render();
      },
    });
    const fm = d.form;
    const sync = () => fm.querySelectorAll('[data-only]').forEach((el) => { const F = K.fields.find((y) => y.n === el.dataset.only); el.hidden = !F.only(Object.fromEntries(new FormData(fm).entries())); });
    fm.addEventListener('change', sync); sync();
  }
  function viewDialog(x) {
    const K = KINDS[x.kind];
    const val = (F) => {
      if (F.n === 'person') return who(x);
      const v = ['title', 'd1', 'd2', 'num'].includes(F.n) ? x[F.n] : x.data[F.n] ?? (F.legacy ? x.data[F.legacy] : null);
      if (v == null || v === '') return null;
      if (F.t === 'date') return dateTh(v);
      if (F.t === 'staff') return pname(dirById.get(v)) || v;
      if (F.t === 'select') return (F.o && F.o[v]) || v;
      if (F.t === 'check') return v ? 'ครบ' : null;
      if (F.t === 'num') return Number(v).toLocaleString('th-TH');
      return String(v);
    };
    const kv = K.fields.map((F) => [F.l, val(F)]).filter(([, v]) => v != null);
    UI.dialog({
      title: K.name, size: 'lg', cancelLabel: 'ปิด',
      body: `${x.kind === 'honor' && x.data && x.data.photo ? `<img class="photo-full hr-banner-full" src="${esc(x.data.photo)}" alt="${esc(who(x))}" referrerpolicy="no-referrer">` : ''}<div class="kv-grid hr-kv-dialog">${kv.map(([l, v]) => `<div class="kv"><span class="muted">${esc(l)}</span><b class="pre">${esc(v)}</b></div>`).join('')}
          <div class="kv"><span class="muted">สถานะ</span><b>${badge(x)}</b></div>
          ${x.decide_name ? `<div class="kv"><span class="muted">ผู้พิจารณา</span><b>${esc(x.decide_name)} · ${esc(fmtDate(x.decide_at, true))}${x.decide_note ? '<br>' + esc(x.decide_note) : ''}</b></div>` : ''}
          <div class="kv"><span class="muted">บันทึกโดย</span><b>${esc(x.by_name || '—')} · ${esc(fmtDate(x.created_at, true))}</b></div></div>
        ${(x.files || []).length ? `<h4>ไฟล์แนบ</h4><div class="chips">${x.files.map((p, i) => `<button type="button" class="btn sm ghost" data-action="rec-file" data-path="${esc(p)}">${icon('paperclip', 'i16')} ไฟล์ ${i + 1}</button>
          ${canEdit(x) ? `<button type="button" class="icon-btn" data-action="rec-file-del" data-id="${esc(x.id)}" data-path="${esc(p)}" title="นำไฟล์ออก" aria-label="นำไฟล์ ${i + 1} ออก">${icon('x')}</button>` : ''}`).join('')}</div>` : ''}
        ${x.user_id === Store.profile.id && x.status === 'pending' ? `<p><button type="button" class="btn sm ghost" data-action="rec-act" data-act="cancel" data-id="${esc(x.id)}">${x.kind === 'license' ? 'ยกเลิกรายการ' : 'ยกเลิกคำร้อง'}</button></p>` : ''}`,
    });
  }
  function actDialog(x, act) {
    const T = { approve: [decWord(x.kind, 'approve'), 'green', false], reject: [decWord(x.kind, 'reject'), 'accent', true], cancel: [x.kind === 'license' ? 'ยกเลิกรายการ' : 'ยกเลิกคำร้อง', 'accent', false] }[act];
    UI.dialog({
      title: T[0] + ' · ' + KINDS[x.kind].name, size: 'sm', submitLabel: T[0], submitClass: T[1],
      body: `<p><b>${esc(who(x))}</b><br>${esc(x.title)}${x.d1 ? ' · ' + esc(span(x)) : ''}${x.num != null ? ' · ' + esc(money(x.num)) : ''}</p>
        ${x.kind === 'license' && act === 'approve' ? `<div class="notice">${icon('info', 'i16')}<span>ตรวจเลขที่และวันหมดอายุกับไฟล์ที่แนบแล้ว · เมื่อกด "ถูกต้อง" เจ้าของจะแก้ไขรายการนี้ไม่ได้</span></div>` : ''}
        <div class="field"><label>${T[2] ? esc(decWord(x.kind, 'note')) + ' <span class="req">*</span>' : 'หมายเหตุ (ไม่บังคับ)'}</label><textarea class="textarea" name="note" maxlength="500" rows="3"${T[2] ? ' required' : ''}></textarea></div>`,
      onSubmit: async (v) => { await Store.recordAction(x.id, act, v.note); toast('บันทึกแล้ว'); App.render(); },
    });
  }
  async function exportXlsx(kind) {
    const K = KINDS[kind], X = await UI.loadXlsx();
    const rows = (Store.records[kind] || []).map((x) => {
      const o = {};
      K.fields.forEach((F) => { const v = F.n === 'person' ? who(x) : ['title', 'd1', 'd2', 'num'].includes(F.n) ? x[F.n] : x.data[F.n]; o[F.l] = F.t === 'select' && F.o ? F.o[v] || v || '' : F.t === 'check' ? (v ? 'ครบ' : '') : F.t === 'staff' ? pname(dirById.get(v)) || (F.legacy ? x.data[F.legacy] : '') || '' : v ?? ''; });
      o['สถานะ'] = (K.st && K.st[x.status]) || STATUS[x.status][0]; o['บันทึกโดย'] = x.by_name || ''; o['ไฟล์แนบ'] = (x.files || []).length;
      return o;
    });
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ [K.fields[0].l]: '' }]), K.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    X.writeFile(wb, `${K.name.replace(/[\\/?*[\]:() ]+/g, '-')}-${bkk()}.xlsx`);
  }

  const rec = (id) => Object.values(Store.records).flat().find((x) => x.id === id);
  const ACTIONS = {
    'rec-new': async (b) => { await loadNames(); editDialog(b.dataset.kind, null); },
    'rec-edit': (b) => { const x = rec(b.dataset.id); if (x) editDialog(x.kind, x); },
    'rec-view': (b) => { const x = rec(b.dataset.id); if (x) viewDialog(x); },
    'rec-news': (b) => { const x = rec(b.dataset.id); if (x) newsView(x); },
    'rec-act': (b) => { const x = rec(b.dataset.id); if (x) actDialog(x, b.dataset.act); },
    'rec-export': (b) => exportXlsx(b.dataset.kind),
    'rec-file': async (b) => { const u = (await Store.signedUrls('hr-files', [b.dataset.path])).get(b.dataset.path); if (u) window.open(u, '_blank', 'noopener'); else toast('เปิดไฟล์ไม่ได้'); },
    'rec-file-del': async (b) => { if (await UI.confirm('นำไฟล์นี้ออกจากรายการ?', { title: 'นำไฟล์ออก', ok: 'นำออก', tone: 'danger' })) { await Store.recordFile(b.dataset.id, b.dataset.path, true); document.getElementById('dialog-root').innerHTML = ''; document.body.classList.remove('modal-open'); App.render(); } },
    'rec-delete': (b) => {
      const x = rec(b.dataset.id);
      if (!x) return;
      UI.deleteDialog({ title: 'ลบรายการ', text: `ลบ <b>${esc(x.title)}</b>? · เจ้าหน้าที่บุคคลกู้คืนได้ภายใน 30 วัน`,
        run: (pw) => Store.recordDelete(x.id, pw), onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว'); App.render(); } else toast('ลบไม่สำเร็จ: ' + r); } });
    },
  };

  const names = { load: loadNames, pname, byId: (id) => dirById.get(id), all: () => [...dirById.values()], who: (x) => who(x) };
  window.Records = { page, ACTIONS, visible, KINDS, JOBS, coverOf, newsSort, canRead, names, CRIT, _test: { KIND_JOB, APPROVAL, latestLic, licState, missingLic, decWord, cardsFor: (k, r, b) => cardsFor(k, r, b), setDir: (d) => { dirById = new Map(d.map((p) => [p.id, p])); dirByUser = new Map(d.filter((p) => p.user_id).map((p) => [p.user_id, p])); }, readRule, writeRule, nearest, daysTo, expiryCell, budgetBar, table: (k, l) => table(k, l), jobOf, fyOf } };
})();
