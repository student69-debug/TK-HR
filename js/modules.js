/* TK HR — the 5 modules / 20 jobs of กลุ่มบริหารงานบุคคล (user, 14 Dec 2026: "จัดเมนูเว็บจริงเป็น 5 โมดูล แล้วทำของจริงทีละงาน").
   An item with `route` is built and opens that page (most jobs: #/r?k=<key> = js/records.js); the others open #/soon?k=<key>.
   Every job is built since 14 Dec 2026; `plan` stays as the description of what each job covers.
   `show` (optional) decides who sees a built item in the menu. Plain data: no values from the database here. */
(function () {
  const MODULES = [
    { id: 'core', icon: 'database', title: 'ข้อมูลกลางและทะเบียนประวัติ', items: [
      { k: 'team', route: 'team', icon: 'network', label: 'แนะนำบุคลากรกลุ่มงาน' },
      { k: 'people', route: 'people', icon: 'users', label: () => (Store.peopleReader() ? 'ทะเบียนประวัติบุคลากร' : 'รายชื่อบุคลากร') },
      { k: 'license', route: 'r?k=license', show: () => Records.visible('license'), icon: 'badge-check', label: 'ใบอนุญาตประกอบวิชาชีพ' },
      { k: 'employees', route: 'r?k=employees', show: () => Records.visible('employees'), icon: 'contact', label: 'งานลูกจ้าง', plan: [
        'แยก 3 กลุ่ม: ลูกจ้างชาวต่างชาติ, ลูกจ้างอัตราจ้างสำนักงาน, ลูกจ้างบริษัท',
        'ลูกจ้างชาวต่างชาติ: ติดตามวันหมดอายุ Passport, Visa, Work Permit',
        'แจ้งเตือนวันสิ้นสุดสัญญาจ้างล่วงหน้า'] },
      { k: 'manpower', route: 'r?k=manpower', show: () => Records.visible('manpower'), icon: 'chart-column', label: 'วางแผนอัตรากำลัง / ย้ายข้าราชการครู', plan: [
        'Dashboard อัตรากำลังจริงเทียบกรอบอัตรากำลัง แยกตามกลุ่มสาระฯ',
        'คาดการณ์เกษียณอายุราชการรายปีงบประมาณ (ใช้วันเกิดจากทะเบียนประวัติ)',
        'ติดตามคำร้องขอย้ายของข้าราชการครู'] },
      // recruit: removed 23 Dec 2026, back 1 Jan 2027 with a new name; who holds the job is hidden from other staff (Team HIDDEN + hr_records policy, migration hr_team_hidden_jobs)
      { k: 'recruit', route: 'r?k=recruit', show: () => Records.visible('recruit'), icon: 'user-plus', label: 'งานสรรหา บรรจุแต่งตั้ง และพัฒนาอย่างเข้ม', plan: [
        'รายชื่อผู้สมัครและสถานะการคัดเลือก',
        'ติดตามการประเมินครูผู้ช่วย (พัฒนาอย่างเข้ม) ครบ 4 ไตรมาส'] },
      // a teacher a student teacher picked to sign a department help record also gets it (17 Dec 2026), as "ลงนามรับรองนักศึกษา" when not a mentor
      { k: 'intern', route: 'intern', icon: 'school', label: () => (Store.internReader() ? 'ฝึกประสบการณ์วิชาชีพ' : Store.interns && Store.interns.length ? 'นักศึกษาในความดูแล' : 'ลงนามรับรองนักศึกษา'),
        show: () => Store.internReader() || !!(Store.interns && Store.interns.length) || (Store.internAssists || []).some((h) => Store.profile && h.teacher_id === Store.profile.id) },
    ] },
    { id: 'self', icon: 'user-round', title: 'บริการตนเอง', items: [
      { k: 'me', route: 'me', icon: 'id-card', label: 'ข้อมูลของฉัน' },
      { k: 'leave', route: 'leave', icon: 'calendar-x', label: 'งานการลา', plan: [
        'มา-ลา-สาย จาก School Connex: ของฉัน และภาพรวมทั้งหมด พร้อมยอดรายเดือน / ปีงบประมาณ',
        'ปฏิทินการลา (จำนวนคนลาแต่ละวัน) · สรุปการลา · วันหยุดราชการ',
        'นำเข้าจาก School Connex (ไฟล์ หรือวางข้อความรายวัน) · จับคู่รหัส'] },
      // user, 15 Dec 2026: the old THK HUMAN site moved here (js/develop.js, #/dev); the older hours / trip registers stay at #/r?k=develop (not in the menu)
      { k: 'develop', route: 'dev', icon: 'graduation-cap', label: 'งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา' },
    ] },
    { id: 'career', icon: 'trending-up', title: 'การประเมิน ความก้าวหน้า และวินัย', items: [
      // evaluate: removed 23 Dec 2026, back 1 Jan 2027 with a new name; who holds the job is hidden from other staff (as recruit)
      { k: 'evaluate', route: 'r?k=evaluate', show: () => Records.visible('evaluate'), icon: 'clipboard-check', label: 'งานประเมินผลปฏิบัติงาน และการเลื่อนขั้นเงินเดือน', plan: [
        'ดึงสถิติการลาจากงานการลามาแสดงอัตโนมัติ',
        'อัปโหลดแบบประเมิน (PA) รอบ เม.ย. / ต.ค.',
        'ตารางคำนวณร้อยละการเลื่อนขั้นเงินเดือน'] },
      { k: 'rank', route: 'r?k=rank', show: () => Records.visible('rank'), icon: 'award', label: 'ส่งเสริมการประเมินวิทยฐานะ', plan: [
        'Checklist เอกสาร และชั่วโมง PLC / อบรม',
        'แถบติดตามสถานะการขอมี / เลื่อนวิทยฐานะ'] },
      // PA (1 Jan 2027): every teacher fills own (คศ.1 up); the PA job sees everyone and arranges presentations — js/pa.js
      { k: 'pa', route: 'pa', icon: 'presentation', label: 'งานส่งเสริมข้อตกลงในการพัฒนางาน (PA)' },
      { k: 'decoration', route: 'r?k=decoration', show: () => Records.visible('decoration'), icon: 'medal', label: 'เครื่องราชอิสริยาภรณ์', plan: [
        'คัดกรองผู้มีสิทธิ์ตามเกณฑ์อายุงานและชั้นตราเดิม',
        'ประวัติการได้รับเครื่องราชฯ ของแต่ละคน'] },
      { k: 'honor', route: 'r?k=honor', show: () => Records.visible('honor'), icon: 'trophy', label: 'ยกย่องเชิดชูเกียรติ', plan: [
        'ทำเนียบคนเก่ง (Hall of Fame)',
        'คลังรางวัลครูดีเด่น'] },
      { k: 'discipline', route: 'r?k=discipline', show: () => Records.visible('discipline'), icon: 'scale', label: 'วินัย คุณธรรม จริยธรรม', plan: [
        'ส่วนเปิดเผย: คลังระเบียบ และกิจกรรมส่งเสริมคุณธรรม',
        'ส่วนลับ: บันทึกการดำเนินการทางวินัย เห็นเฉพาะผู้บริหาร (ผอ. / รอง ผอ.) — ฐานข้อมูลปิดสิทธิ์คนอื่น ไม่ใช่แค่ซ่อนเมนู'] },
    ] },
    { id: 'office', icon: 'briefcase', title: 'สำนักงาน ธุรการ และงบประมาณ', items: [
      // office (สำนักงานกลุ่ม งานค้าง / KPI) removed from the menu by the user, 1 Jan 2027; its page code and rights stay (no one holds the job)
      // งานสารบรรณ = the school's central number register (js/saraban.js, shared with TK ONE / Student Life / THK-Academic; 27 Dec 2026)
      { k: 'sb', route: 'sb', show: () => !!(window.Sb && Sb.on()), icon: 'file-text', label: () => 'งานสารบรรณ (ขอเลขหนังสือ)' + (window.Sb && Sb.me.waiting ? ` (${Sb.me.waiting})` : '') },
      { k: 'docs', route: 'r?k=docs', show: () => Records.visible('docs'), icon: 'folder-open', label: 'ธุรการ / สารบรรณ / คำสั่ง', plan: [
        'ทะเบียนคุมเลขหนังสือรับ - ส่ง',
        'คลังคำสั่งโรงเรียน ค้นหาตามชื่อครูหรือคำสำคัญ'] },
      { k: 'project', route: 'r?k=project', show: () => Records.visible('project'), icon: 'list-checks', label: 'แผนงาน / งบประมาณ', plan: [
        'ติดตามโครงการตามแผนปฏิบัติการประจำปี',
        'สถานะการใช้งบประมาณของแต่ละโครงการ'] },
      { k: 'supplies', route: 'r?k=supplies', show: () => Records.visible('supplies'), icon: 'package', label: 'พัสดุกลุ่มงาน', plan: [
        'เบิก - จ่ายวัสดุสำนักงาน',
        'ทะเบียนคุมครุภัณฑ์ภายในกลุ่มงาน'] },
    ] },
    { id: 'comm', icon: 'megaphone', title: 'สื่อสาร สวัสดิการ และกิจกรรม', items: [
      { k: 'news', route: 'r?k=news', show: () => Records.visible('news'), icon: 'newspaper', label: 'ประกาศ / ประชาสัมพันธ์', plan: [
        'กระดานข่าวประกาศสำคัญ และกำหนดการต่าง ๆ'] },
      { k: 'welfare', route: 'r?k=welfare', show: () => Records.visible('welfare'), icon: 'heart-handshake', label: 'สวัสดิการ / สาธารณกุศล', plan: [
        'ขอรับสวัสดิการ: เยี่ยมไข้ คลอดบุตร ฌาปนกิจ',
        'สรุปยอดกองทุนสวัสดิการ'] },
      { k: 'meeting', route: 'r?k=meeting', show: () => Records.visible('meeting'), icon: 'users-round', label: 'การจัดประชุม', plan: [
        'นัดหมายประชุม และวาระการประชุม',
        'เช็กชื่อผู้เข้าประชุม และคลังรายงานการประชุม'] },
      { k: 'guest', route: 'r?k=guest', show: () => Records.visible('guest'), icon: 'hand-heart', label: 'งานปฏิคม', plan: [
        'ปฏิทินต้อนรับคณะศึกษาดูงาน / แขกผู้มาเยือน',
        'จองห้องรับรอง และรายการเตรียมการต้อนรับ'] },
    ] },
  ];
  const label = (it) => (typeof it.label === 'function' ? it.label() : it.label);
  const visible = (it) => (it.route ? (it.show ? it.show() : true) : true);
  const find = (k) => { for (const m of MODULES) { const it = m.items.find((x) => x.k === k); if (it) return { m, it }; } return null; };
  window.HRMods = { MODULES, label, visible, find };
})();
