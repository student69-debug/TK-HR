/* TK HR — the 5 modules / 20 jobs of กลุ่มบริหารงานบุคคล (user, 14 Dec 2026: "จัดเมนูเว็บจริงเป็น 5 โมดูล แล้วทำของจริงทีละงาน").
   An item with `route` is built and opens that page; the others open #/soon?k=<key>, which lists what the job will contain.
   `show` (optional) decides who sees a built item in the menu. Plain data: no values from the database here. */
(function () {
  const MODULES = [
    { id: 'core', icon: 'database', title: 'ข้อมูลกลางและทะเบียนประวัติ', items: [
      { k: 'people', route: 'people', icon: 'users', label: () => (Store.readsAll() ? 'ทะเบียนประวัติบุคลากร' : 'รายชื่อบุคลากร'),
        plan: ['ใบอนุญาตประกอบวิชาชีพ: เลขที่ วันหมดอายุ และแจ้งเตือนล่วงหน้าก่อนหมดอายุ (ยังไม่ทำ)'] },
      { k: 'employees', icon: 'contact', label: 'งานลูกจ้าง', plan: [
        'แยก 3 กลุ่ม: ลูกจ้างชาวต่างชาติ, ลูกจ้างอัตราจ้างสำนักงาน, ลูกจ้างบริษัท',
        'ลูกจ้างชาวต่างชาติ: ติดตามวันหมดอายุ Passport, Visa, Work Permit',
        'แจ้งเตือนวันสิ้นสุดสัญญาจ้างล่วงหน้า'] },
      { k: 'manpower', icon: 'chart-column', label: 'วางแผนอัตรากำลัง / ย้ายข้าราชการครู', plan: [
        'Dashboard อัตรากำลังจริงเทียบกรอบอัตรากำลัง แยกตามกลุ่มสาระฯ',
        'คาดการณ์เกษียณอายุราชการรายปีงบประมาณ (ใช้วันเกิดจากทะเบียนประวัติ)',
        'ติดตามคำร้องขอย้ายของข้าราชการครู'] },
      { k: 'recruit', icon: 'user-plus', label: 'สรรหา บรรจุ แต่งตั้ง / พัฒนาอย่างเข้ม', plan: [
        'รายชื่อผู้สมัครและสถานะการคัดเลือก',
        'ติดตามการประเมินครูผู้ช่วย (พัฒนาอย่างเข้ม) ครบ 4 ไตรมาส'] },
      { k: 'intern', route: 'intern', icon: 'school', label: () => (Store.readsAll() ? 'ฝึกประสบการณ์วิชาชีพ' : 'นักศึกษาในความดูแล'),
        show: () => Store.readsAll() || !!(Store.interns && Store.interns.length) },
    ] },
    { id: 'self', icon: 'user-round', title: 'บริการตนเอง', items: [
      { k: 'me', route: 'me', icon: 'id-card', label: 'ข้อมูลของฉัน' },
      { k: 'leave', route: 'leave', icon: 'calendar-x', label: 'งานการลา', plan: [
        'ยื่นใบลาออนไลน์: ลาป่วย ลากิจ ลาคลอด ลาอุปสมบท ฯลฯ พร้อมแนบไฟล์',
        'อนุมัติตามลำดับขั้น · ปฏิทินคนลาประจำวัน · คำนวณยอดวันลาสะสม',
        'ส่งสถิติการลาให้งานประเมินผล / เลื่อนขั้นเงินเดือนอัตโนมัติ'] },
      { k: 'develop', icon: 'graduation-cap', label: 'พัฒนาตนเอง / อบรม / ไปราชการ', plan: [
        'บันทึกชั่วโมงอบรม / สัมมนา และคลังเกียรติบัตร',
        'ขออนุมัติไปราชการ',
        'ชั่วโมงอบรม / PLC ใช้ต่อในงานวิทยฐานะ'] },
    ] },
    { id: 'career', icon: 'trending-up', title: 'การประเมิน ความก้าวหน้า และวินัย', items: [
      { k: 'evaluate', icon: 'clipboard-check', label: 'ประเมินผล / เลื่อนขั้นเงินเดือน', plan: [
        'ดึงสถิติการลาจากงานการลามาแสดงอัตโนมัติ',
        'อัปโหลดแบบประเมิน (PA) รอบ เม.ย. / ต.ค.',
        'ตารางคำนวณร้อยละการเลื่อนขั้นเงินเดือน'] },
      { k: 'rank', icon: 'award', label: 'ส่งเสริมการประเมินวิทยฐานะ', plan: [
        'Checklist เอกสาร และชั่วโมง PLC / อบรม',
        'แถบติดตามสถานะการขอมี / เลื่อนวิทยฐานะ'] },
      { k: 'decoration', icon: 'medal', label: 'เครื่องราชอิสริยาภรณ์', plan: [
        'คัดกรองผู้มีสิทธิ์ตามเกณฑ์อายุงานและชั้นตราเดิม',
        'ประวัติการได้รับเครื่องราชฯ ของแต่ละคน'] },
      { k: 'honor', icon: 'trophy', label: 'ยกย่องเชิดชูเกียรติ', plan: [
        'ทำเนียบคนเก่ง (Hall of Fame)',
        'คลังรางวัลครูดีเด่น'] },
      { k: 'discipline', icon: 'scale', label: 'วินัย คุณธรรม จริยธรรม', plan: [
        'ส่วนเปิดเผย: คลังระเบียบ และกิจกรรมส่งเสริมคุณธรรม',
        'ส่วนลับ: บันทึกการดำเนินการทางวินัย เห็นเฉพาะผู้บริหาร (ผอ. / รอง ผอ.) — ฐานข้อมูลปิดสิทธิ์คนอื่น ไม่ใช่แค่ซ่อนเมนู'] },
    ] },
    { id: 'office', icon: 'briefcase', title: 'สำนักงาน ธุรการ และงบประมาณ', items: [
      { k: 'office', icon: 'layout-dashboard', label: 'สำนักงานกลุ่ม (งานค้าง / KPI)', plan: [
        'Dashboard รวมงานค้างอนุมัติจากทุกงาน',
        'KPI กลุ่มงาน และตารางภารกิจผู้บริหาร'] },
      { k: 'docs', icon: 'folder-open', label: 'ธุรการ / สารบรรณ / คำสั่ง', plan: [
        'ทะเบียนคุมเลขหนังสือรับ - ส่ง',
        'คลังคำสั่งโรงเรียน ค้นหาตามชื่อครูหรือคำสำคัญ'] },
      { k: 'project', icon: 'list-checks', label: 'แผนงาน / งบประมาณ', plan: [
        'ติดตามโครงการตามแผนปฏิบัติการประจำปี',
        'สถานะการใช้งบประมาณของแต่ละโครงการ'] },
      { k: 'supplies', icon: 'package', label: 'พัสดุกลุ่มงาน', plan: [
        'เบิก - จ่ายวัสดุสำนักงาน',
        'ทะเบียนคุมครุภัณฑ์ภายในกลุ่มงาน'] },
    ] },
    { id: 'comm', icon: 'megaphone', title: 'สื่อสาร สวัสดิการ และกิจกรรม', items: [
      { k: 'news', icon: 'newspaper', label: 'ประกาศ / ประชาสัมพันธ์', plan: [
        'กระดานข่าวประกาศสำคัญ และกำหนดการต่าง ๆ'] },
      { k: 'welfare', icon: 'heart-handshake', label: 'สวัสดิการ / สาธารณกุศล', plan: [
        'ขอรับสวัสดิการ: เยี่ยมไข้ คลอดบุตร ฌาปนกิจ',
        'สรุปยอดกองทุนสวัสดิการ'] },
      { k: 'meeting', icon: 'users-round', label: 'การจัดประชุม', plan: [
        'นัดหมายประชุม และวาระการประชุม',
        'เช็กชื่อผู้เข้าประชุม และคลังรายงานการประชุม'] },
      { k: 'guest', icon: 'hand-heart', label: 'งานปฏิคม', plan: [
        'ปฏิทินต้อนรับคณะศึกษาดูงาน / แขกผู้มาเยือน',
        'จองห้องรับรอง และรายการเตรียมการต้อนรับ'] },
    ] },
  ];
  const label = (it) => (typeof it.label === 'function' ? it.label() : it.label);
  const visible = (it) => (it.route ? (it.show ? it.show() : true) : true);
  const find = (k) => { for (const m of MODULES) { const it = m.items.find((x) => x.k === k); if (it) return { m, it }; } return null; };
  window.HRMods = { MODULES, label, visible, find };
})();
