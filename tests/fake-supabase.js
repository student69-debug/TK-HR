/* Fake Supabase for layout tests only (tests/layout.mjs). Made-up people, no real data, no network.
   Role of the signed-in person comes from ?as=admin|teacher|intern|parent|out (admin = every job; teacher = no job) in the test page address. */
(function () {
  const as = new URLSearchParams(location.search).get('as') || 'admin';
  const ME = 'u-me';
  const NAMES = [['นาย', 'สมชาย', 'ใจดี'], ['นางสาว', 'สมหญิง', 'รักเรียน'], ['นาง', 'มาลี', 'ศรีสุข'], ['นาย', 'ประยุทธ', 'มั่นคงยิ่งยืนยาวนานเป็นพิเศษ'], ['', 'วิไลวรรณ', 'ทองดี'], ['ว่าที่ร้อยตรี', 'กิตติ', 'สุขสันต์']];
  const TYPES = ['teacher_gov', 'teacher_gov', 'gov_employee', 'contract_teacher', 'temp_employee', 'teacher_gov'];
  const people = [];
  for (let i = 0; i < 48; i++) {
    const n = NAMES[i % NAMES.length];
    people.push({ id: 'p' + i, user_id: i === 0 ? ME : i % 3 ? 'u' + i : null, prefix: n[0], first_name: n[1] + (i > 5 ? i : ''), last_name: n[2], nick: i % 2 ? 'ครูเอ' : null,
      staff_type: TYPES[i % TYPES.length], position: 'ครู', academic_rank: i % 4 ? 'ครูชำนาญการพิเศษ' : null, dept: i % 2 ? 'กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี' : 'กลุ่มสาระการเรียนรู้ภาษาไทย',
      duty: 'งานทะเบียน', start_date: '2010-05-17', birth_date: i % 7 === 0 ? '1966-08-20' : '1985-02-11', education: [{ level: 'ปริญญาตรี', degree: 'ค.บ.', major: 'ภาษาไทย', school: 'มหาวิทยาลัยตัวอย่าง', year: '2550' }],
      phone: '0812345678', email: 'teacher' + i + '@example.invalid', address: '99/9 ถนนตัวอย่าง ตำบลคลองหนึ่ง อำเภอคลองหลวง ปทุมธานี 12120', emergency_name: 'ผู้ติดต่อ (คู่สมรส)', emergency_phone: '0898765432',
      note: null, active: i !== 47, updated_at: '2026-12-14T03:00:00Z', updated_by_name: 'เจ้าหน้าที่ทดสอบ' });
  }
  // one person without a School Connex code, so the code-matching page has a suggestion (made-up)
  people.push({ ...people[0], id: 'p48', user_id: null, prefix: 'นาย', first_name: 'ทดลอง', last_name: 'จับคู่', nick: null, email: 'teacher48@example.invalid', active: true });
  // School Connex codes 69001–69012 = p0–p11 (p0 = the signed-in teacher); p11 does not have to scan
  people.forEach((p, i) => { p.scx_code = i < 12 ? String(69001 + i) : null; p.scan_exempt = i === 11; });
  const roles = as === 'admin' ? ['hr_admin', 'hr_approver'] : [];
  const JOBS = ['people', 'employees', 'manpower', 'recruit', 'intern', 'leave', 'develop', 'evaluate', 'rank', 'decoration', 'honor', 'discipline', 'office', 'docs', 'project', 'supplies', 'news', 'welfare', 'meeting', 'guest', 'pa'];
  // งานส่งเสริม PA (1 Jan 2027): a few rows + two rounds (made-up people)
  const paRows = [{ person_id: 'p0', rank_date: '2023-06-01', plan: true, waiting: '', cond: 'english', topic: 'การพัฒนาทักษะการคิดวิเคราะห์ด้วยกิจกรรมสะเต็มศึกษา สำหรับนักเรียนชั้นมัธยมศึกษาปีที่ 4', due_override: null, note: null, updated_at: '2026-12-20T03:00:00Z', updated_by_name: 'นายทดสอบ ระบบงานบุคคล' },
    { person_id: 'p4', rank_date: '2022-11-01', plan: false, waiting: 'announce', cond: '', topic: 'หัวข้อทดสอบ', due_override: '2027-03-31', note: 'ตรวจแล้ว', updated_at: '2026-12-21T03:00:00Z', updated_by_name: 'x' }];
  const paRounds = [{ id: 'pr1', day: '2027-02-15', at_time: '13:30', title: 'นำเสนอผลงาน PA กลุ่มสาระวิทยาศาสตร์และเทคโนโลยี', place: 'ห้องประชุม 1', people: ['p0', 'p4', 'p8'], by_name: 'x', updated_at: '2026-12-22T03:00:00Z' },
    { id: 'pr2', day: '2026-11-10', at_time: null, title: 'รอบที่ผ่านมา', place: '', people: [], by_name: 'x', updated_at: '2026-11-01T03:00:00Z' }];
  const profile = { id: ME, name: 'นายทดสอบ ระบบงานบุคคล', email: 'me@example.invalid', role: as === 'parent' ? 'parent' : as === 'intern' ? 'intern' : 'teacher' };
  const accounts = people.filter((p) => p.user_id).map((p) => ({ id: p.user_id, name: p.prefix + p.first_name + ' ' + p.last_name, email: p.email, role: 'teacher', roles: p.user_id === ME ? roles : [] }));
  const history = Array.from({ length: 12 }, (_, i) => ({ id: i, at: '2026-12-14T0' + (i % 9) + ':00:00Z', menu: 'ทะเบียนบุคลากร', by_name: 'เจ้าหน้าที่ทดสอบ', action: 'แก้ไขข้อมูลบุคลากร', detail: 'นายสมชาย ใจดี' }));
  const trash = [{ id: 't1', kind: 'person', name: 'นางทดสอบ ถังขยะ', deleted_at: '2026-12-10T03:00:00Z', deleted_by_name: 'เจ้าหน้าที่ทดสอบ' }];

  // made-up student teachers: i0 is the signed-in one when ?as=intern; p0 (the signed-in teacher) mentors i0–i2
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const iso = (n) => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const interns = Array.from({ length: 9 }, (_, i) => ({ id: 'i' + i, user_id: i === 0 && as === 'intern' ? ME : i % 3 ? 'ui' + i : null, prefix: i % 2 ? 'นางสาว' : 'นาย', first_name: 'นักศึกษา' + (i ? i : 'ทดสอบ'),
    last_name: i === 4 ? 'นามสกุลยาวมากเป็นพิเศษสำหรับทดสอบการตัดบรรทัด' : 'ฝึกสอน', nick: i % 2 ? 'แพร' : null, email: 'intern' + i + '@example.invalid', phone: '0811112222',
    university: i % 3 === 1 ? 'มหาวิทยาลัยเทคโนโลยีตัวอย่าง' : 'มหาวิทยาลัยราชภัฏตัวอย่าง', major: i % 2 ? 'ภาษาไทย' : 'คณิตศาสตร์', year: 2569, term: 2, start_date: iso(40), end_date: i === 0 ? iso(-10) : iso(-60), mentor_id: i < 3 ? 'p0' : 'p' + (i + 2),
    supervisor: 'อ.ดร.นิเทศ ตัวอย่าง', subjects: 'ภาษาไทย ม.1/1–1/3', note: null, active: i !== 8, photo: i === 1 ? 'i1/profile-1765790000001.jpg' : null, updated_at: '2026-12-14T03:00:00Z', updated_by_name: 'เจ้าหน้าที่ทดสอบ', join_pending: i === 5 ? '2026-12-18T03:00:00Z' : null, join_code_id: i === 5 ? 'cc0' : null }));
  const internCodes = [{ id: 'cc0', code: 'ABCD2345', label: 'นักศึกษาฝึกสอน 2/2569 <b>ทดสอบ</b>', year: 2569, term: 2, start_date: iso(40), end_date: iso(-60), expires_at: '2099-01-01T17:00:00Z', max_uses: 50, used: 3, active: true, by_name: 'ผู้ดูแล', created_at: '2026-12-15T03:00:00Z' }, { id: 'cc1', code: 'ZZZZ9999', label: 'รอบเก่า', year: 2569, term: 1, start_date: null, end_date: null, expires_at: '2026-06-01T17:00:00Z', max_uses: 20, used: 20, active: false, by_name: 'ผู้ดูแล', created_at: '2026-05-01T03:00:00Z' }];
  const internDays = interns.flatMap((x, i) => Array.from({ length: 6 + i }, (_, k) => ({ id: x.id + 'd' + k, intern_id: x.id, day: iso(k + (x.id === 'i0' ? 1 : 0)), in_at: iso(k) + 'T00:41:00Z', out_at: k ? iso(k) + 'T09:05:00Z' : null, ok_name: k > 2 ? 'นายสมชาย ใจดี' : null, ok_at: k > 2 ? '2026-12-12T09:00:00Z' : null, status: k > 2 ? (k === 4 ? 'late' : 'present') : null, note: k === 4 ? 'มาสาย 15 นาที' : null,
    voided: k === 2 ? [{ kind: 'out', at: iso(k) + 'T05:00:00Z', photo: null, name: 'นายสมชาย ใจดี', note: 'กดกลับผิด', when: iso(k) + 'T06:00:00Z' }] : [],
    // made-up check-in pictures / places (no file exists: the signed link comes back empty)
    in_photo: k < 4 ? x.id + '/in-176579000000' + k + '.jpg' : null, in_lat: 14.0716, in_lng: 100.6107, in_acc: 12 + k, in_dist: 40 + k * 30, in_flag: k === 1 ? 'check' : k < 4 ? 'ok' : null,
    out_photo: k && k < 4 ? x.id + '/out-176579000000' + k + '.jpg' : null, out_lat: k ? 14.0716 : null, out_lng: k ? 100.6107 : null, out_acc: k ? 30 : null, out_dist: k ? 85 : null, out_flag: k && k < 4 ? 'ok' : null })));
  internDays.push({ id: 'i0dx', intern_id: 'i0', day: iso(12), in_at: null, out_at: null, ok_name: 'นายสมชาย ใจดี', ok_at: '2026-12-12T09:00:00Z', status: 'leave', note: 'ลาป่วย', voided: [] });
  const internLeaves = [{ id: 'lv0', intern_id: 'i0', kind: 'sick', start_date: iso(0), end_date: iso(1), reason: 'เป็นไข้สูง ไปพบแพทย์ตามนัด ' + 'ยาวมากเพื่อทดสอบการตัดบรรทัด'.repeat(4), files: ['i0/leave-1765790000000.jpg', 'i0/leave-1765790000001.pdf'], status: 'pending', decide_name: null, decide_at: null, decide_note: null, by_name: 'นักศึกษาทดสอบ ฝึกสอน', created_at: '2026-12-15T02:00:00Z' },
    { id: 'lv1', intern_id: 'i0', kind: 'personal', start_date: iso(-4), end_date: iso(-4), reason: 'ธุระส่วนตัว', files: [], status: 'approved', decide_name: 'นายสมชาย ใจดี', decide_at: '2026-12-12T09:00:00Z', decide_note: null, by_name: 'x', created_at: '2026-12-10T02:00:00Z' },
    { id: 'lv2', intern_id: 'i1', kind: 'sick', start_date: iso(2), end_date: iso(2), reason: 'ปวดหัว', files: [], status: 'pending', decide_name: null, decide_at: null, decide_note: null, by_name: 'y', created_at: '2026-12-15T02:00:00Z' }];
  // back-dated check-in requests (17 Dec 2026): a waiting one with two pictures and a long reason, an approved late one, one of another intern
  const internShared = [{ id: 'sh0', kind: 'other', title: 'คู่มือการฝึกประสบการณ์วิชาชีพ <b>2569</b>', file: 'shared/doc-1765790000010.pdf', audience: 'all', unis: [], ids: [], by_name: 'ผู้ดูแล', at: '2026-12-17T03:00:00Z' },
    { id: 'sh1', kind: 'order', title: 'คำสั่งแต่งตั้งครูพี่เลี้ยง', file: 'shared/doc-1765790000011.jpg', audience: 'uni', unis: ['มหาวิทยาลัยราชภัฏตัวอย่าง'], ids: [], by_name: 'ผู้ดูแล', at: '2026-12-18T03:00:00Z' },
    { id: 'sh2', kind: 'plan', title: 'ตารางนิเทศรอบ 2', file: 'shared/doc-1765790000012.pdf', audience: 'pick', unis: [], ids: ['i0', 'i2'], by_name: 'ผู้ดูแล', at: '2026-12-19T03:00:00Z' }];
  // 12 older ones (oldest first), so the lists show "ดูเพิ่มเติม"
  for (let k = 1; k <= 12; k++) internShared.unshift({ id: 'sho' + k, kind: 'other', title: 'เอกสารเดิม ' + k, file: 'shared/doc-17656000000' + String(k).padStart(2, '0') + '.pdf', audience: 'all', unis: [], ids: [], by_name: 'ผู้ดูแล', at: '2026-12-' + String(16 - Math.ceil(k / 2)).padStart(2, '0') + 'T0' + (k % 2) + ':00:00Z' });
  const internDocs = [{ id: 'dc0', intern_id: 'i0', kind: 'refer', title: 'หนังสือส่งตัวนักศึกษา <b>ทดสอบ</b> ชื่อยาวเพื่อทดสอบการตัดบรรทัดของรายการเอกสาร', file: 'i0/doc-1765790000000.pdf', by_name: 'ผู้ดูแล', at: '2026-12-15T03:00:00Z' }, { id: 'dc1', intern_id: 'i0', kind: 'plan', title: 'ปฏิทินการฝึก', file: 'i0/doc-1765790000001.jpg', by_name: 'ผู้ดูแล', at: '2026-12-16T03:00:00Z' }];
  const internFixes = [{ id: 'fxo', intern_id: 'i0', day: iso(-1), kind: 'out', in_time: null, out_time: '16:10:00', reason: 'ลืมสแกนกลับ', files: ['i0/fix-1765790000002.jpg'], status: 'pending', decision: null, decide_name: null, decide_at: null, decide_note: null, by_name: 'x', created_at: '2026-12-16T02:01:00Z' }, { id: 'fx0', intern_id: 'i0', day: iso(-1), kind: 'in', in_time: '08:25:00', out_time: null, reason: 'ลืมสแกนหน้า <b>ทดสอบ</b> ' + 'เหตุผลยาวเพื่อทดสอบการตัดบรรทัด'.repeat(3), files: ['i0/fix-1765790000000.jpg', 'i0/fix-1765790000001.jpg'], status: 'pending', decision: null, decide_name: null, decide_at: null, decide_note: null, by_name: 'x', created_at: '2026-12-16T02:00:00Z' }, { id: 'fxc', intern_id: 'i0', day: iso(-2), kind: 'in', in_time: '07:40:00', out_time: null, reason: 'ระบบยังไม่เริ่มใช้งาน', files: ['i0/fix-1765790000003.jpg'], status: 'cancelled', decision: null, decide_name: null, decide_at: null, decide_note: null, by_name: 'x', created_at: '2026-12-16T01:00:00Z' },
    { id: 'fx1', intern_id: 'i0', day: iso(-3), kind: 'in', in_time: '08:40:00', out_time: null, reason: 'รถติด', files: ['i0/fix-1765790000002.jpg'], status: 'approved', decision: 'late', decide_name: 'นายสมชาย ใจดี', decide_at: '2026-12-15T09:00:00Z', decide_note: 'มาช้า 40 นาที', by_name: 'x', created_at: '2026-12-14T02:00:00Z' },
    { id: 'fx2', intern_id: 'i1', day: iso(-2), kind: 'out', in_time: null, out_time: '16:00:00', reason: 'ลืมสแกนกลับ', files: ['i1/fix-1765790000003.jpg'], status: 'pending', decision: null, decide_name: null, decide_at: null, decide_note: null, by_name: 'y', created_at: '2026-12-16T02:00:00Z' }];
  const internDeds = [{ id: 'dd0', intern_id: 'i0', points: 3, reason: 'มาสายหลายครั้ง <ทดสอบ> ' + 'เหตุผลยาวมากเพื่อทดสอบการตัดบรรทัด'.repeat(3), by_name: 'นายสมชาย ใจดี', at: '2026-12-12T03:00:00Z', cancelled_at: null, cancelled_name: null },
    { id: 'dd1', intern_id: 'i0', points: 2, reason: 'ลงผิดคน', by_name: 'นายสมชาย ใจดี', at: '2026-12-10T03:00:00Z', cancelled_at: '2026-12-11T03:00:00Z', cancelled_name: 'เจ้าหน้าที่ทดสอบ' }];
  const internEvals = [{ id: 'ev0', intern_id: 'i0', eval_date: iso(2), scores: { trait: 4, know: 5, teach: 4, assess: 3, manage: 4 }, note: 'ทำได้ดี <b>ควรเตรียมสื่อ</b> เพิ่ม', photos: ['i0/eval-1765790000000.jpg'], by_user: ME, by_name: 'นายทดสอบ ระบบงานบุคคล', at: '2026-12-12T03:00:00Z', cancelled_at: null, cancelled_name: null },
    { id: 'ev1', intern_id: 'i0', eval_date: iso(5), scores: { trait: 1, know: 1, teach: 1, assess: 1, manage: 1 }, note: null, photos: [], by_user: 'u-other', by_name: 'ครูคนอื่น', at: '2026-12-09T03:00:00Z', cancelled_at: '2026-12-10T03:00:00Z', cancelled_name: 'ครูคนอื่น' }];
  // made-up announcements (one stored picture: the fake gives no signed link) and help messages of i0 (one answered)
  const internNews = [{ id: 'nw0', title: 'ประกาศ: ส่งแผนการสอนสัปดาห์หน้าภายในวันศุกร์ <ทดสอบ>', body: 'นักศึกษาทุกคนส่งแผนการสอนให้ครูพี่เลี้ยงตรวจก่อนวันศุกร์\nบรรทัดที่สอง ' + 'ข้อความยาวเพื่อทดสอบการตัดบรรทัด'.repeat(4), image: 'news/1765800000001.jpg', link: 'https://example.com/plan', by_name: 'นายทดสอบ ระบบงานบุคคล', at: iso(1) + 'T02:00:00Z', updated_at: iso(1) + 'T02:00:00Z', hidden_at: null },
    { id: 'nw1', title: 'ประชุมนักศึกษาฝึกประสบการณ์', body: 'ห้องประชุม 1', image: null, link: null, by_name: 'นายทดสอบ ระบบงานบุคคล', at: iso(4) + 'T02:00:00Z', updated_at: iso(4) + 'T02:00:00Z', hidden_at: null }];
  const internHelp = [{ id: 'hp0', intern_id: 'i0', kind: 'help', message: 'ขอคำแนะนำเรื่องการคุมชั้นเรียน ม.1 ' + 'รายละเอียดยาวเพื่อทดสอบ'.repeat(4), status: 'new', reply: 'ลองใช้กติกาห้องเรียนร่วมกับนักเรียน แล้วนัดคุยกันวันพุธ', reply_by_name: 'นายสมชาย ใจดี', reply_at: iso(0) + 'T03:00:00Z', at: iso(1) + 'T05:00:00Z' },
    { id: 'hp1', intern_id: 'i0', kind: 'suggest', message: 'อยากให้มีตัวอย่างแผนการสอน', status: 'new', reply: null, reply_by_name: null, reply_at: null, at: iso(0) + 'T01:00:00Z' }];
  // work outside teaching (17 Dec 2026): helps (as0 waits for ME to sign), duties (open / missed / done / future), this week's department, feedback, signers
  const monday = (() => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
  const internAssists = [{ id: 'as0', intern_id: 'i0', intern_name: 'นายนักศึกษาทดสอบ ฝึกสอน', dept: 'academic', teacher_id: ME, teacher_name: 'นายทดสอบ ระบบงานบุคคล', task: 'จัดเตรียมเอกสารสอบกลางภาค <b>ทดสอบ</b> ' + 'รายละเอียดยาวเพื่อทดสอบการตัดบรรทัด'.repeat(3), periods: 2, at: iso(1) + 'T03:00:00Z', status: 'pending', sign: null, decide_at: null, decide_note: null },
    { id: 'as1', intern_id: 'i0', intern_name: 'นายนักศึกษาทดสอบ ฝึกสอน', dept: 'student', teacher_id: 'u2', teacher_name: 'นางสาวสมหญิง รักเรียน', task: 'ช่วยงานกีฬาสี', periods: 3, at: iso(3) + 'T03:00:00Z', status: 'approved', sign: 'i0/helpsign-1765790000001.jpg', decide_at: iso(3) + 'T05:00:00Z', decide_note: 'ขอบคุณ' },
    { id: 'as2', intern_id: 'i1', intern_name: 'นางสาวนักศึกษา1 ฝึกสอน', dept: 'budget', teacher_id: 'u2', teacher_name: 'นางสาวสมหญิง รักเรียน', task: 'ตรวจนับพัสดุ', periods: 1, at: iso(2) + 'T03:00:00Z', status: 'rejected', sign: null, decide_at: iso(2) + 'T05:00:00Z', decide_note: 'ไม่ได้มาช่วย' }];
  interns[0].photo = 'i0/profile-1765790000000.jpg';  // so the picture viewer (แก้ไขรูป / ลบรูป) is checked (19 Dec 2026)
  // more signed records of i0 so ภาระงานเพิ่มเติม shows the history buttons (19 Dec 2026)
  [3, 4, 5].forEach((n) => internAssists.push({ id: 'as' + n, intern_id: 'i0', intern_name: 'นายนักศึกษาทดสอบ ฝึกสอน', dept: 'general', teacher_id: 'u2', teacher_name: 'นางสาวสมหญิง รักเรียน', task: 'ยกโต๊ะจัดห้องประชุม ' + n, periods: 1, at: iso(n) + 'T02:30:00Z', status: 'approved', sign: 'i0/helpsign-176579000000' + n + '.jpg', decide_at: iso(n) + 'T02:30:00Z', decide_note: null }));
  // du0 runs all day so its picture button is open whatever time the layout check runs (22 Dec 2026: pictures only during the duty)
  const internDuties = [{ id: 'du0', intern_id: 'i0', day: iso(0), start_time: '00:00:00', end_time: '23:59:00', place: 'ประตูหน้าโรงเรียน', photo: null, done_at: null, by_name: 'x' },
    { id: 'du1', intern_id: 'i0', day: iso(8), start_time: '15:30:00', end_time: '16:30:00', place: 'โรงอาหาร', photo: null, done_at: null, by_name: 'x' },
    { id: 'du2', intern_id: 'i0', day: iso(2), start_time: '07:00:00', end_time: '08:00:00', place: 'ลานจอดรถ <ทดสอบ>', photo: 'i0/duty-1765790000001.jpg', done_at: iso(2) + 'T01:00:00Z', by_name: 'x' },
    { id: 'du3', intern_id: 'i1', day: iso(-3), start_time: '07:00:00', end_time: '07:45:00', place: 'ประตูหลัง', photo: null, done_at: null, by_name: 'x' }];
  const internDeptWeeks = [{ intern_id: 'i0', week: monday, dept: 'academic' }, { intern_id: 'i1', week: monday, dept: 'general' }];
  const internFeedback = [{ intern_id: 'i0', scores: { k1: 5, k2: 4, k3: 5, k4: 4, k5: 5 }, comment: 'ครูพี่เลี้ยงใจดีมาก <ทดสอบ>', at: iso(1) + 'T03:00:00Z', updated_at: iso(1) + 'T03:00:00Z' }];
  const mine = (rows) => (as === 'admin' || as === 'officer' ? rows : rows.filter((r) => ['i0', 'i1', 'i2'].includes(r.intern_id || r.id) && (as !== 'intern' || (r.intern_id || r.id) === 'i0')));

  const KINDS = ['sick', 'personal', 'sick', 'maternity', 'personal', 'other'];
  const ST = ['pending', 'checked', 'approved', 'approved', 'rejected', 'cancelled'];
  const leaves = Array.from({ length: 24 }, (_, i) => ({ id: 'l' + i, user_id: i % 4 === 0 ? ME : 'u' + i, person_id: 'p' + i, kind: KINDS[i % 6], start_date: iso(i * 3 - 10), end_date: iso(i * 3 - 10 - (i % 3)), half: null,
    days: 1 + (i % 3), fy: 2027, reason: i === 5 ? 'ไปทำธุระที่ต่างจังหวัด ติดต่อหน่วยงานราชการหลายแห่ง เหตุผลยาวเพื่อทดสอบการตัดบรรทัดในตาราง' : 'ไม่สบาย', contact: '0811112222', file: i === 2 ? 'l2/file-1.pdf' : null,
    status: ST[i % 6], check_name: null, check_at: null, check_note: null, approve_name: i % 6 === 4 ? 'ผอ.ทดสอบ' : null, approve_at: null, approve_note: i % 6 === 4 ? 'งานสำคัญ' : null,
    log: [{ at: '2026-12-10T02:00:00Z', action: 'file', by: 'ครูทดสอบ' }], by_name: i % 4 === 0 ? 'นายทดสอบ ระบบงานบุคคล' : 'นางสาวครู' + i + ' ทดสอบ', created_at: '2026-12-10T02:00:00Z' }));
  const holidays = [{ day: iso(-5), name: 'วันพ่อแห่งชาติ (ทดสอบ)' }];

  // made-up hr_records: a few rows of every kind
  const RK = ['news', 'honor', 'meeting', 'guest', 'docs', 'ethics', 'develop', 'trip', 'welfare', 'rank', 'license', 'transfer', 'evaluate', 'decoration', 'coaching', 'requisition', 'employee', 'recruit', 'project', 'supplies', 'discipline', 'frame'];
  const RST = { trip: ['pending', 'pending', 'rejected'], welfare: ['pending', 'approved', 'approved'], transfer: ['pending', 'rejected', 'approved'], requisition: ['pending', 'approved', 'approved'] };
  const records = RK.flatMap((k, j) => [0, 1, 2].map((i) => ({ id: 'r' + j + '-' + i, kind: k, user_id: i === 0 ? ME : 'u' + (i + 3), person_id: i === 0 ? 'p0' : 'p' + (i + 3),
    title: k === 'frame' ? (i ? 'กลุ่มสาระการเรียนรู้ภาษาไทย' : 'กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี') : k === 'evaluate' ? 'รอบ 1 (1 เมษายน) 2569' : k === 'decoration' ? 'ท.ช.' : k === 'rank' ? 'ครูชำนาญการพิเศษ'
      : 'รายการทดสอบ ' + k + ' ' + (i === 2 ? 'ชื่อยาวมากเป็นพิเศษเพื่อทดสอบการตัดบรรทัดในตารางและการ์ดบนมือถือ' : i),
    d1: iso(30 - i * 20), d2: k === 'license' || k === 'employee' ? iso(-20 - i * 200) : iso(28 - i * 20), num: k === 'frame' ? 20 + i : k === 'project' ? 50000 : 6 + i,
    status: (RST[k] || ['open', 'open', 'done'])[i], data: { group: ['foreign', 'office', 'company'][i], type: ['training', 'plc', 'online'][i], level: i ? 'normal' : 'urgent', stage: ['prepare', 'review', 'pass'][i], spent: 41000,
      body: 'รายละเอียดทดสอบ\nบรรทัดที่สอง', position: 'ครูผู้ช่วย', place: 'เขตพื้นที่การศึกษาตัวอย่าง', no: 'ที่ ' + (100 + i) + '/2569', q1: 'pass', q2: i ? 'pass' : '', score: 85, c_pa: true, passport_exp: iso(-10), time: '13:30', room: 'ห้องประชุม 1' },
    files: i === 0 ? ['r' + j + '-0/f-1.pdf'] : [], decide_name: i === 2 ? 'ผอ.ทดสอบ' : null, decide_at: i === 2 ? '2026-12-12T02:00:00Z' : null, decide_note: i === 2 ? 'ตามระเบียบ' : null,
    by_name: 'เจ้าหน้าที่ทดสอบ', created_at: '2026-12-1' + i + 'T02:00:00Z', updated_at: '2026-12-1' + i + 'T02:00:00Z' })));
  // coaching: criteria + made-up committee results (โปรแกรมคิดคะแนน)
  records.filter((x) => x.kind === 'coaching').forEach((x, i) => { x.data.crit = ['new', 'old', ''][i]; x.data.mentor_id = 'p4'; });
  const okNew = { pass: true, pro: { n: 10, of: 15, need: 9, pass: true }, per: { n: 8, of: 11, need: 7, pass: true } };
  const coachLv = Object.fromEntries([['a1', 6], ['a2', 6], ['a3', 11], ['a4', 5], ['a5', 7], ['a6', 5], ['b1', 6], ['b2', 3], ['b3', 2], ['b4', 2], ['b5', 1], ['b6', 1]].flatMap(([k, n]) => Array.from({ length: n }, (_, j) => [k + '.' + (j + 1), 3])));
  const coach = [1, 2, 3].map((m) => ({ id: 'ce' + m, record_id: 'r14-0', round: 1, member: m, crit: 'new', member_name: 'กรรมการทดสอบคนที่ ' + m + ' ชื่อยาวเป็นพิเศษ', member_pos: m === 1 ? 'ผู้อำนวยการสถานศึกษา' : 'ครูชำนาญการพิเศษ', eval_date: iso(-20), items: ['p1a', 'p1b', 'p1c', 'p2a', 'p2b', 'p2c', 'p3a', 'p3b', 'p4', 'p5', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], reasons: {}, notes: { suggest: 'ข้อเสนอแนะทดสอบ', strong: 'จุดเด่นทดสอบ' }, result: okNew, by_name: 'เจ้าหน้าที่ทดสอบ', updated_at: '2026-12-20T02:00:00Z' }))
    .concat([{ id: 'ce9', record_id: 'r14-1', round: 1, member: 1, crit: 'old', member_name: 'กรรมการทดสอบ', member_pos: '', eval_date: iso(-10), items: coachLv, reasons: {}, notes: {}, result: { a: 30, b: 45, total: 75, need_a: 24, need_b: 36, pass: true, topics: {} }, by_name: 'เจ้าหน้าที่ทดสอบ', updated_at: '2026-12-20T02:00:00Z' }]);
  // รายงานผลการอบรม (js/devreport.js): two of the three develop rows are full reports (with students / with work); the third is a bare register row
  records.filter((r) => r.kind === 'develop').forEach((r, i) => {
    if (i === 2) return;
    Object.assign(r.data, { r: 1, organizer: 'สำนักงานเขตพื้นที่การศึกษาตัวอย่าง', learn: ['การออกแบบกิจกรรมการเรียนรู้เชิงรุก (Active Learning) ที่ให้นักเรียนลงมือทำและสะท้อนคิด ข้อความยาวเพื่อทดสอบการตัดบรรทัด', 'การวัดผลตามสภาพจริง'],
      use: i ? 'work' : 'student', subject: 'วิทยาศาสตร์', classes: 'ม.2/1, ม.2/3', n_students: 72, used_on: iso(25), work: 'measure',
      what: 'จัดกิจกรรมทดลองเป็นกลุ่ม นักเรียนออกแบบการทดลองเอง', result: 'นักเรียนร้อยละ 85 ผ่านเกณฑ์\nนักเรียนกล้าถามมากขึ้น', share: !i, share_note: 'นำเสนอใน PLC กลุ่มสาระ', problem: 'เวลาไม่พอ · แบ่งเป็น 2 คาบ',
      pa: i ? ['2.3', '3.1'] : ['1.3', '3.1', '3.2', '3.3'], rdate: iso(20) });
    if (!i) r.files = ['r6-0/cert-1.jpg', 'r6-0/pic-1-0.jpg', 'r6-0/pic-1-1.jpg'];
  });
  // แนะนำบุคลากรกลุ่มงาน: leaders + a few jobs (made-up people p0–p6)
  [['lead', 'principal', 'ผู้อำนวยการโรงเรียน', 'p7'], ['lead', 'head', 'หัวหน้ากลุ่มบริหารงานบุคคล', 'p1'], ['lead', 'director', 'รองผู้อำนวยการกลุ่มบริหารงานบุคคล', 'p2'], ['people', 'head', 'หัวหน้างาน', 'p0'], ['people', 'staff', 'เจ้าหน้าที่', 'p3'],
    ['leave', 'head', 'หัวหน้างาน', 'p4'], ['leave', 'assist', 'ผู้ช่วย', 'p5'], ['news', 'staff', 'เจ้าหน้าที่', 'p6'], ['docs', 'staff', 'เจ้าหน้าที่', 'p6']].forEach(([job, role, title, pid], i) => records.push({
    id: 'tm' + i, kind: 'team', user_id: null, person_id: pid, title, d1: null, d2: null, num: null, status: 'open', data: { job, role }, files: [], by_name: 'เจ้าหน้าที่ทดสอบ', created_at: '2026-12-1' + (i % 9) + 'T02:00:00Z', updated_at: '2026-12-15T02:00:00Z' }));
  // made-up portrait pictures (inline SVG, nothing fetched): a few people have one, the rest show their initial
  const portrait = (c) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="' + c + '"/><circle cx="50" cy="40" r="17" fill="#f3d5c0"/><path d="M18 100c2-24 16-34 32-34s30 10 32 34z" fill="#1f2a37"/><path d="M47 66h6l2 22-5 5-5-5z" fill="#b3262c"/></svg>');
  const teamPhotos = [['p7', '#4b5563'], ['p1', '#5b6474'], ['p0', '#3f4a5a'], ['p4', '#56606e']].map(([id, c]) => ({ person_id: id, url: portrait(c) }));
  // งานพัฒนาบุคลากร (js/develop.js): made-up trainings in this month and the next, news, documents, feedback
  const at = (n, h) => iso(n) + 'T' + (h || '09:00') + ':00+07:00';
  const trainings = Array.from({ length: 7 }, (_, i) => ({ id: 'tr' + i, name: i === 3 ? 'การพัฒนาสมรรถนะครูด้านการจัดการเรียนรู้เชิงรุกและการวัดผลประเมินผลตามสภาพจริง (ชื่อยาวเพื่อทดสอบ)' : 'อบรมเชิงปฏิบัติการ ' + ['AI ในห้องเรียน', 'วPA', 'PLC', 'Coding', 'จิตวิทยาวัยรุ่น', 'ภาษาอังกฤษ', 'ความปลอดภัย'][i],
    instructor: 'วิทยากรตัวอย่าง', location: i % 2 ? 'ห้องประชุม 1 อาคาร 2' : 'Zoom', category: ['ดิจิทัล', 'วิทยฐานะ', 'การสอน'][i % 3], format: ['onsite', 'online', 'hybrid', 'scholarship'][i % 4],
    deadline: at(i * 4 - 8, '23:59'), pd_hours: 6 + i, description: 'รายละเอียดการอบรม\nบรรทัดที่สอง', register_url: 'https://example.com/register', cover_url: i % 3 ? null : portrait('#8a1c1c'),
    doc_urls: i % 2 ? [{ title: 'กำหนดการ', url: 'https://example.com/a.pdf' }] : [], is_pinned: i === 1, date_time_groups: [{ date: iso(-(i * 4 - 6)), timeStart: '09:00', timeEnd: '16:00' }, ...(i % 2 ? [{ date: iso(-(i * 4 - 5)), timeStart: '09:00', timeEnd: '12:00' }] : [])],
    tags: ['AI', 'ครู', 'วPA'].slice(0, 1 + (i % 3)), updated_at: '2026-12-15T02:00:00Z', created_at: '2026-12-1' + i + 'T02:00:00Z' }));
  const news = Array.from({ length: 5 }, (_, i) => ({ id: 'nw' + i, title: i === 2 ? 'ประกาศรับสมัครทุนพัฒนาครู ปีงบประมาณ 2570 รายละเอียดยาวเพื่อทดสอบการตัดบรรทัด' : 'ข่าวทดสอบ ' + i, content: 'เนื้อหาข่าว\nบรรทัดที่สอง', image_url: i === 0 ? portrait('#a60000') : null,
    news_date: iso(i * 3), is_pinned: i === 3, updated_at: '2026-12-15T02:00:00Z', created_at: '2026-12-15T02:00:00Z' }));
  const documents = Array.from({ length: 6 }, (_, i) => ({ id: 'dc' + i, title: 'แบบฟอร์มทดสอบ ' + i, url: 'https://example.com/doc' + i + '.pdf', doc_date: iso(i * 5), updated_at: '2026-12-15T02:00:00Z' }));
  const feedback = [{ id: 'fb0', type: 'web', user_name: 'ครูทดสอบ', rating: 4, message: 'ใช้งานง่าย', created_at: '2026-12-14T02:00:00Z' }, { id: 'fb1', type: 'topic', user_name: 'ครูทดสอบสอง', topic_title: 'การใช้ AI สร้างสื่อ', topic_link: 'https://example.com', message: 'อยากเรียน', created_at: '2026-12-13T02:00:00Z' }];
  const staff = as !== 'parent' && as !== 'out' && as !== 'intern';

  // มา-ลา-สาย (School Connex): the last month of made-up scans and leaves, one online range; the four read RPCs are built from these rows
  const scxReader = as === 'admin' || as === 'officer';
  const full = (p) => p.prefix + p.first_name + ' ' + p.last_name;
  const weekday = (d) => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return w > 0 && w < 6; };
  const scxFrom = iso(31);
  const scxCodes = people.slice(0, 12).map((p, i) => ({ code: p.scx_code, name: i === 2 ? full(p) + ' <b>x</b>' : full(p), dept: p.dept, first_day: scxFrom, last_day: today }));
  // 69013 is linked to nobody: only in the code list (no days, so the totals stay those of the 12)
  const scxCodeList = [...scxCodes, { code: '69013', name: 'นายทดลอง จับคู่', dept: people[0].dept, first_day: scxFrom, last_day: today }];
  const scxOffdays = [{ id: 'of0', d1: iso(10), d2: iso(8), kind: 'online', note: 'สอนออนไลน์ <ทดสอบ>', by_name: 'เจ้าหน้าที่ทดสอบ', updated_at: '2026-12-15T02:00:00Z' }];
  const workdays = Array.from({ length: 31 }, (_, k) => iso(k + 1)).filter((d) => weekday(d) && !holidays.some((h) => h.day === d)); // newest first, before today
  const lv = (i, code, form, a, b, amt, unit, kind) => ({ id: 'sl' + i, code, form, d1: a, d2: b, amt, unit, kind, proof: i === 0, filed: a, filed_on: a, appr: b });
  const scxLeaves = [lv(0, '69001', 'เต็มวัน', workdays[3], workdays[2], 2, 'day', 'ลาป่วย'), lv(1, '69001', 'ครึ่งวันเช้า', workdays[14], workdays[14], 0.5, 'day', 'ลากิจส่วนตัว'),
    lv(2, '69002', 'รายชั่วโมง', workdays[1], workdays[1], 2, 'hour', 'ลากิจส่วนตัว'), lv(3, '69003', 'เต็มวัน', workdays[12], workdays[8], 5, 'day', 'ลาคลอดบุตร'),
    lv(4, '69004', 'เต็มวัน', workdays[4], workdays[4], 1, 'day', 'ลากิจส่วนตัว <ทดสอบ>'),
    // 69005: an afternoon half with no scan at all (st half); 69006: a morning AND an afternoon half on one day (= a full day, st leave)
    lv(5, '69005', 'ครึ่งวันบ่าย', workdays[16], workdays[16], 0.5, 'day', 'ลาป่วย'),
    lv(6, '69006', 'ครึ่งวันเช้า', workdays[17], workdays[17], 0.5, 'day', 'ลากิจส่วนตัว'), lv(7, '69006', 'ครึ่งวันบ่าย', workdays[17], workdays[17], 0.5, 'day', 'ลาป่วย')];
  const isHalf = (l) => l.form.includes('ครึ่งวัน');
  const halvesOf = (code, d) => scxLeaves.filter((x) => x.code === code && x.d1 <= d && d <= x.d2 && isHalf(x));
  const halfFlag = (l) => (l.form.includes('บ่าย') ? 'half_pm' : 'half_am');
  // 69001 scanned on the last Saturday (weekend duty): a day that is not counted (st off)
  const lastSat = Array.from({ length: 7 }, (_, k) => iso(k + 1)).find((d) => new Date(d + 'T00:00:00Z').getUTCDay() === 6);
  const scxDayRows = scxCodes.flatMap((c, i) => [today, ...workdays].filter((d) => weekday(d)).reverse().map((d) => {
    const n = workdays.indexOf(d), t = d === today, online = d >= iso(10) && d <= iso(8);
    const l = scxLeaves.find((x) => x.code === c.code && x.d1 <= d && d <= x.d2);
    const row = { code: c.code, day: d, counted: true, st: 'came', late_min: 0, in_time: '07:' + String(20 + (i * 3 + Math.max(n, 0)) % 35).padStart(2, '0'), out_time: '16:35', in_dev: 'เครื่องสแกนประตู 1', out_dev: 'เครื่องสแกนประตู 1',
      lv_kind: l ? l.kind : null, lv_form: l ? l.form : null, lv_amt: l ? l.amt : null, lv_unit: l ? l.unit : null, flags: [] };
    const blank = () => { row.in_time = row.out_time = row.late_min = row.in_dev = row.out_dev = null; };
    if (l && !isHalf(l) && l.unit === 'day') { row.st = 'leave'; if (n === 2) row.flags = ['scan_on_leave']; else blank(); return row; }
    if (online) { row.st = 'online'; blank(); return row; }
    if (i === 11) { row.st = 'exempt'; blank(); return row; }
    const hv = halvesOf(c.code, d);
    if (new Set(hv.map(halfFlag)).size === 2) { row.st = 'leave'; row.flags = ['half_am', 'half_pm']; blank(); return row; }
    if (l && isHalf(l) && c.code === '69005' && !t) { row.st = 'half'; row.flags = [halfFlag(l)]; blank(); return row; }
    if (l) row.flags = [isHalf(l) ? halfFlag(l) : 'hours'];
    if (t) { // today: p0 scanned in only, everyone even has not scanned yet
      row.out_time = row.out_dev = null;
      if (i % 2) { row.st = 'wait'; blank(); } else row.flags.push('out_wait');
      return row;
    }
    const k = (i + n) % 11;
    if (k === 4) { row.st = 'late'; row.late_min = 5 + i; row.in_time = '08:' + String(5 + i).padStart(2, '0'); }
    else if (k === 7) { row.flags.push('no_out'); row.out_time = row.out_dev = null; }
    else if (k === 9) { row.st = 'none'; blank(); }
    else if (k === 10 && i % 2) { row.st = 'no_in'; row.in_time = row.in_dev = row.late_min = null; }
    else if (k === 10 && !l) { row.st = 'tkhr'; blank(); Object.assign(row, { lv_kind: 'sick', lv_form: null, lv_amt: 1, lv_unit: 'day' }); }
    return row;
  })).concat([{ code: '69001', day: lastSat, counted: false, st: 'off', late_min: null, in_time: '09:02', out_time: '12:10', in_dev: 'เครื่องสแกนประตู 1', out_dev: 'เครื่องสแกนประตู 1',
    lv_kind: null, lv_form: null, lv_amt: null, lv_unit: null, flags: [] }]).sort((a, b) => a.code.localeCompare(b.code) || a.day.localeCompare(b.day));
  const scxImports = [{ id: 'im1', at: today + 'T01:05:00Z', by_name: 'เจ้าหน้าที่ทดสอบ', kind: 'leave', d1: scxFrom, d2: today, rows: scxLeaves.length, people: 4, removed: 0, note: null },
    { id: 'im0', at: today + 'T01:00:00Z', by_name: 'เจ้าหน้าที่ทดสอบ', kind: 'scan', d1: scxFrom, d2: today, rows: scxDayRows.filter((r) => r.in_time || r.out_time).length, people: 12, removed: 0, note: null }];
  const scxMine = (code) => (scxReader ? code : staff ? people[0].scx_code : null); // others: their own code whatever they pass
  const inRange = (a) => (r) => r.day >= a.p_d1 && r.day <= a.p_d2;
  const scxSummary = (a) => {
    const codes = scxReader ? scxCodes : staff ? scxCodes.slice(0, 1) : [];
    return { last_day: today, people: codes.map((c) => {
      const p = people.find((x) => x.scx_code === c.code), rows = scxDayRows.filter((r) => r.code === c.code && inRange(a)(r));
      const st = (...s) => rows.filter((r) => s.includes(r.st)).length, leave = {};
      rows.filter((r) => r.counted && r.lv_form && r.lv_unit === 'day').forEach((r) => {
        const hv = halvesOf(r.code, r.day);
        if (r.flags.includes('half_am') && r.flags.includes('half_pm')) hv.forEach((x) => { leave[x.kind] = (leave[x.kind] || 0) + 0.5; });
        else leave[r.lv_kind] = (leave[r.lv_kind] || 0) + (r.lv_form.includes('ครึ่งวัน') ? 0.5 : 1);
      });
      return { code: c.code, person_id: p.id, name: full(p), dept: p.dept, linked: true, exempt: p.scan_exempt,
        counted: rows.filter((r) => r.counted).length, came: st('came', 'late'), on_time: st('came'), late: st('late'), late_min: rows.reduce((s, r) => s + (r.st === 'late' ? r.late_min : 0), 0),
        no_out: rows.filter((r) => r.flags.includes('no_out')).length, no_in: st('no_in'), none: st('none'), half: st('half'), online: st('online'), exempt_days: st('exempt'), wait: st('wait'),
        open: rows.filter((r) => r.counted && r.flags.includes('partial')).length, leave,
        leave_hours: scxLeaves.filter((l) => l.code === c.code && l.unit === 'hour' && l.d1 >= a.p_d1 && l.d1 <= a.p_d2).reduce((s, l) => s + l.amt, 0), tkhr: st('tkhr') };
    }) };
  };
  const recRead = (r) => { const all = ['news', 'honor', 'meeting', 'guest', 'docs', 'ethics', 'team'], rd = ['employee', 'recruit', 'project', 'supplies', 'frame'];
    if (all.includes(r.kind)) return true; if (r.kind === 'discipline') return roles.includes('hr_approver'); if (rd.includes(r.kind)) return roles.length > 0; return roles.length > 0 || r.user_id === ME; };

  // made-up timetable (term 2/2569): periods 0–11, a few slots incl. one with markup to prove escaping
  const ttPeriods = Array.from({ length: 12 }, (_, i) => ({ period: i, starts: String(8 + Math.floor(i * 50 / 60)).padStart(2, '0') + ':' + String((i * 50) % 60).padStart(2, '0'), ends: String(8 + Math.floor((i * 50 + 50) / 60)).padStart(2, '0') + ':' + String((i * 50 + 50) % 60).padStart(2, '0') }));
  const ttFake = { year: 2569, term: 2, periods: ttPeriods, slots: [{ id: 's1', day: 1, period: 1, subject: 'ภาษาไทย', grade: 1, room: 1, place: '231', src: 'ครูสมชาย' }, { id: 's2', day: 2, period: 3, subject: '<b>ทดสอบ</b>', grade: 1, room: 2, place: null, src: null }, { id: 's3', day: 5, period: 6, subject: 'ภาษาไทยเพิ่มเติม ชื่อวิชายาวเพื่อทดสอบ', grade: 3, room: 12, place: 'ห้องสมุด', src: 'ครูมาลี' }] };
  const ttTeach = [{ teacher: 'ครูสมชาย', day: 1, period: 1, subject: 'ภาษาไทย', grade: 1, room: 1, place: '231', kind: 'class', year: 2569, term: 2 }, { teacher: 'ครูสมชาย', day: 3, period: 2, subject: 'ภาษาไทย', grade: 1, room: 3, place: '233', kind: 'class', year: 2569, term: 2 }, { teacher: 'ครูมาลี', day: 4, period: 5, subject: 'วรรณคดี', grade: 2, room: 1, place: null, kind: 'class', year: 2569, term: 2 }];
  // staff bell inbox (hr_notices): one unread with markup in the title (must be escaped), one read
  const notices = [{ id: 2, title: 'ใบลารอตรวจ <b>x</b>', body: 'มีใบลารอคุณ 1 ใบ', url: '#/leave?tab=wait', tag: 'hr-leave-new', at: '2026-12-17T02:00:00Z', read_at: null },
    { id: 1, title: 'ทดสอบการแจ้งเตือน', body: 'การแจ้งเตือนของระบบฝ่ายบุคคลใช้งานได้แล้ว', url: 'javascript:alert(1)', tag: 'hr-test', at: '2026-12-16T02:00:00Z', read_at: '2026-12-16T03:00:00Z' }];
  const reply = (data) => Promise.resolve({ data, error: null });
  // งานสารบรรณ (shared js/saraban.js): made-up register rows, markup in the subject / names must stay text
  const sbEntries = staff ? [
    { id: 'sbe1', reg: 'out', year: 2569, seq: 12, doc_no: 'ศธ 04314.11/12', status: 'numbered', dept: 'hr', site: 'hr', doc_date: '2026-12-20', subject: 'ขอส่งรายชื่อครู <b>ทดสอบ</b> ' + 'เรื่องยาวเพื่อทดสอบการตัดบรรทัด'.repeat(2), to_text: 'สพม.', requester_id: ME, requester_name: 'นายทดสอบ <i>ระบบ</i>', files: ['sbe1/a.pdf'], dir_files: [], urgency: 'urgent', created_at: '2026-12-20T03:00:00Z', updated_at: '2026-12-20T03:00:00Z' },
    { id: 'sbe2', reg: 'memo', year: 2569, seq: null, doc_no: null, status: 'pending', dept: 'hr', site: 'hr', subject: 'ขออนุมัติจัดอบรม', requester_id: ME, requester_name: 'นายทดสอบ ระบบ', files: ['sbe2/a.pdf'], dir_files: [], urgency: 'normal', created_at: '2026-12-21T03:00:00Z', updated_at: '2026-12-21T03:00:00Z' },
    { id: 'sbe3', reg: 'in', year: 2569, seq: 7, doc_no: '7', status: 'routed', dept: null, site: 'onestop', subject: 'แจ้งการประชุมผู้บริหาร', from_text: 'สพฐ.', dir_note: 'มอบฝ่ายบุคคล <b>ด่วน</b>', requester_id: 'u2', requester_name: 'ธุรการกลาง', files: ['sbe3/a.pdf'], dir_files: [], urgency: 'normal', created_at: '2026-12-22T03:00:00Z', updated_at: '2026-12-22T03:00:00Z' }] : [];
  const sbRoutes = staff ? [{ entry_id: 'sbe3', dept: 'hr', at: '2026-12-22T04:00:00Z', by_name: 'ธุรการกลาง' }] : [];
  const sbMe = staff ? { on: true, admin: false, main: as === 'admin', clerk: as === 'admin', exec: false, depts: as === 'officer' ? [{ dept: 'hr', role: 'dept_clerk' }] : [], waiting: as === 'admin' ? 1 : 0,
    formats: { in: '{n}', out: 'ศธ 04314.11/{n}', circ: 'ศธ 04314.11/ว{n}', order: '{n}/{y}', memo: '{n}', ann: '{n}/{y}', cert: '{n}-{m}/{y}' } } : null;
  function query(table) {
    let rows = { hr_people: as === 'admin' || as === 'officer' ? people : people.filter((p) => p.user_id === ME), hr_roles: roles.map((r) => ({ role: r })), profiles: [profile], hr_history: history, hr_interns: as === 'parent' || as === 'out' ? [] : mine(interns), hr_intern_days: as === 'parent' ? [] : mine(internDays), hr_intern_leaves: as === 'parent' ? [] : mine(internLeaves), hr_intern_fixes: as === 'parent' ? [] : mine(internFixes), hr_intern_docs: as === 'parent' ? [] : mine(internDocs), hr_intern_shared_docs: as === 'parent' || as === 'out' ? [] : as === 'intern' ? internShared.slice().reverse().filter((d) => d.audience !== 'pick' || d.ids.includes('i0')).map(({ id, kind, title, file, at }) => ({ id, kind, title, file, at })) : internShared.slice().reverse(), hr_intern_codes: as === 'admin' || as === 'officer' ? internCodes : [], hr_intern_deductions: as === 'parent' ? [] : mine(internDeds), hr_intern_evals: as === 'parent' ? [] : mine(internEvals),
      hr_leaves: as === 'admin' || as === 'officer' ? leaves : leaves.filter((x) => x.user_id === ME), hr_holidays: holidays, hr_team_photos: as === 'parent' || as === 'out' || as === 'intern' ? [] : teamPhotos, hr_records: as === 'parent' || as === 'out' || as === 'intern' ? [] : records.filter(recRead),
      hr_scx_codes: scxReader ? scxCodeList : [], hr_scx_imports: scxReader ? scxImports : [], hr_scx_offdays: staff ? scxOffdays : [], hr_scx_leaves: scxReader ? scxLeaves : scxLeaves.filter((l) => l.code === scxMine()),
      hr_trainings: staff ? trainings : [], hr_news: staff ? news : [], hr_documents: staff ? documents : [], hr_settings: [], hr_pa: as === 'admin' || as === 'officer' ? paRows : staff ? paRows.filter((r) => r.person_id === 'p0') : [], hr_pa_rounds: staff ? paRounds : [], hr_coach_evals: as === 'admin' || as === 'officer' ? coach : [], hr_notices: staff ? notices : [], tt_teachers: staff ? [{ name: 'ครูสมชาย', user_id: ME, confirmed: true }, { name: 'ครูมาลี', user_id: 'u2', confirmed: true }, { name: 'ครูไม่ยืนยัน', user_id: null, confirmed: false }] : [], tt_slots: staff ? ttTeach : [], hr_intern_site: staff ? [{ lat: 14.0716, lng: 100.6107, radius: 250, by_name: 'นายทดสอบ ระบบงานบุคคล', updated_at: '2026-12-15T02:00:00Z' }] : [], hr_feedback: as === 'admin' ? feedback : [], hr_intern_news: as === 'parent' || as === 'out' ? [] : internNews, hr_intern_help: as === 'parent' || as === 'out' ? [] : mine(internHelp),
      hr_intern_helps: as === 'parent' || as === 'out' ? [] : mine(internAssists), hr_intern_duties: as === 'parent' || as === 'out' ? [] : mine(internDuties), hr_intern_dept_weeks: as === 'parent' || as === 'out' ? [] : mine(internDeptWeeks),
      hr_intern_feedback: as === 'admin' || as === 'intern' ? mine(internFeedback) : [], hr_intern_conf: staff || as === 'intern' ? [{ director_name: 'นายผู้อำนวยการ ทดสอบ', director_position: 'ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม', head_name: null, head_position: null }] : [] }[table] || [];
    if (table === 'sb_entries') rows = sbEntries; else if (table === 'sb_routes') rows = sbRoutes; else if (table === 'sb_history') rows = [{ at: '2026-12-20T03:00:00Z', by_name: 'ธุรการกลาง', action: 'approve', changes: null }];
    else if (table === 'sb_settings') rows = staff ? [{ formats: sbMe.formats, starts: {} }] : [];
    let one = false;
    const q = {
      maybeSingle() { one = true; return q; }, single() { one = true; return q; },
      select() { return q; }, order() { return q; }, limit() { return q; }, range(a, b) { rows = rows.slice(a, b + 1); return q; },
      lte(col, v) { rows = rows.filter((r) => r[col] <= v); return q; }, gte(col, v) { rows = rows.filter((r) => r[col] >= v); return q; },
      is(col, v) { rows = rows.filter((r) => r[col] === undefined || r[col] === v); return q; },
      in(col, vs) { rows = rows.filter((r) => vs.includes(r[col])); return q; },
      eq(col, v) { rows = rows.filter((r) => r[col] === undefined || r[col] === v || (table === 'hr_roles')); return q; },
      then(res, rej) { return reply(one ? rows[0] || null : rows).then(res, rej); },
    };
    return q;
  }
  const RPC = {
    hr_scx_days: (a) => scxDayRows.filter((r) => r.code === scxMine(a.p_code) && inRange(a)(r)),
    hr_scx_leaves_of: (a) => scxLeaves.filter((l) => l.code === scxMine(a.p_code) && l.d1 <= a.p_d2 && l.d2 >= a.p_d1).sort((x, y) => x.d1.localeCompare(y.d1)).map(({ code, ...l }) => l),
    hr_scx_summary: scxSummary,
    hr_scx_import_scans: (a) => ({ rows: a.p_rows.length, people: a.p_codes.length }), hr_scx_import_leaves: (a) => ({ added: a.p_rows.length, kept: 0, removed: 0 }),
    hr_scx_link: (a) => a.p.length, hr_scx_exempt: () => null, hr_scx_offday_save: () => 'of9', hr_scx_offday_delete: () => null,
    hr_directory: () => people.filter((p) => p.active), hr_accounts: () => accounts, hr_trash_list: () => trash,
    hr_person_save: () => 'p0', hr_seed_from_accounts: () => 0, hr_set_roles: () => null, hr_restore: () => null, hr_person_delete: () => 'bad_password', hr_import: () => ({ added: 0, updated: 0, bad: [] }),
    hr_intern_me: () => (as === 'intern' ? { ...interns[0], mentor_name: 'นายสมชาย ใจดี' } : null), hr_intern_save: () => 'i0', hr_intern_delete: () => 'bad_password',
    hr_intern_check: () => ({}), hr_intern_news_save: () => 'nw9', hr_intern_news_hide: () => null, hr_intern_help_send: () => 'hp9', hr_intern_help_reply: () => null, hr_intern_photo: () => null, hr_intern_site_set: () => null, hr_intern_import: () => ({ added: 1, skipped: [], no_mentor: 0 }), hr_leave_save: () => 'l0', hr_leave_action: () => null, hr_holiday_set: () => null, hr_leave_file: () => null, hr_intern_mark: () => null, hr_intern_holidays: () => [{ day: iso(3), name: 'วันหยุด<ทดสอบ>' }], hr_intern_scores: () => interns.map((x, i) => ({ intern_id: x.id, score: i % 3 === 2 ? { att: { days: 0, present: 0, late: 0, absent: 0, leave: 0, noout: 0, pending: 0, score: null }, ded: { points: 0, score: 20 }, ev: { count: 0, score: null }, total: 20 } : { att: { days: 10, present: 9, late: 1, absent: 0, leave: 0, noout: 1, pending: 0, score: 46.5 }, ded: { points: 3, score: 17 }, ev: { count: 2, score: 25.2 }, total: 88.7 } })), hr_intern_void: () => null, hr_intern_leave_save: () => 'lv9', hr_intern_leave_act: () => null, hr_intern_deduct: () => 'dd9', hr_intern_deduct_cancel: () => null, hr_intern_eval_save: () => 'ev9', hr_intern_eval_cancel: () => null, hr_intern_tt: () => (as === 'parent' || as === 'out' ? null : ttFake), hr_intern_slots_save: () => ({ added: 1, removed: 0 }), hr_intern_fix_save: () => 'fx9', hr_intern_fix_act: () => null, hr_intern_fix_delete: () => 'ok', hr_intern_temp_password: () => ({ result: 'ok', password: 'THK-7KQ2MX', until: new Date(Date.now() + 864e5).toISOString() }), hr_temp_pw_until: () => (/tmppw=1/.test(location.hash) ? new Date(Date.now() + 864e5).toISOString() : null), hr_temp_pw_done: () => true, hr_intern_teachers: () => [{ id: 'u2', name: 'นางสาวสมหญิง รักเรียน' }, { id: 'u3', name: 'นางมาลี ศรีสุข' }], hr_intern_help_save: () => 'as9', hr_intern_help_act: () => null, hr_intern_duty_set: () => ({ added: 1, skipped: 0 }), hr_intern_duty_delete: () => null, hr_intern_work_delete: () => 'ok', hr_intern_duty_done: () => null, hr_intern_dept_set: () => 1, hr_intern_feedback_save: () => null, hr_intern_conf_set: () => null, hr_intern_doc_add: () => 'dc9', hr_intern_doc_remove: () => null, hr_intern_shared_save: () => 'sh9', hr_intern_shared_remove: () => null, hr_intern_join_check: (a) => (a && a.p_code === 'ABCD2345' ? { ok: true, label: 'นักศึกษาฝึกสอน 2/2569', year: 2569, term: 2 } : { ok: false, reason: 'invalid' }), hr_intern_code_save: () => ({ id: 'cc9', code: 'NEWC2345' }), hr_intern_confirm: () => null, hr_intern_calendar: () => { const ed = as === 'admin' || as === 'officer'; const ev = [{ id: 'a1', src: 'a1', title: 'กีฬาสี<b>x</b>', start_date: iso(2), end_date: iso(1), kind: 'activity', place: 'สนามกีฬา', detail: '', origin: 'acad', hidden: false }, { id: 'e1', src: 'a2', title: 'สอนออนไซต์', start_date: iso(0), end_date: iso(0), kind: 'onsite', place: '', detail: 'มาโรงเรียนตามปกติ', origin: 'edit', hidden: false, acad_title: ed ? 'สอนออนไลน์' : undefined, acad_kind: ed ? 'online' : undefined, by_name: ed ? 'ผู้ดูแล' : undefined }, { id: 'h1', src: null, title: 'หยุดชดเชย', start_date: iso(5), end_date: iso(5), kind: 'holiday', place: '', detail: '', origin: 'hr', hidden: false, by_name: ed ? 'ผู้ดูแล' : undefined }]; if (ed) ev.push({ id: 'e2', src: 'a3', title: 'ประชุมผู้ปกครอง', start_date: iso(4), end_date: iso(4), kind: 'meeting', place: '', detail: '', origin: 'edit', hidden: true, acad_title: 'ประชุมผู้ปกครอง', acad_kind: 'meeting', by_name: 'ผู้ดูแล' }); if (/online=1/.test(location.hash)) { ev.splice(1, 1); ev.push({ id: 'on1', src: null, title: 'โรงเรียนทำการเรียนการสอนออนไลน์', start_date: iso(0), end_date: iso(0), kind: 'online', place: '', detail: '', origin: 'hr', hidden: false }); } return as === 'parent' || as === 'out' ? [] : ev; }, hr_intern_event_save: () => 'ev9', hr_intern_event_delete: () => null,
    hr_my_jobs: () => (as === 'admin' ? JOBS : []), hr_dev_save: () => 'tr0', hr_dev_pin: () => null, hr_dev_delete: () => 'bad_password', hr_feedback_send: () => 'fb9', hr_setting_set: () => null,
    sb_me: () => sbMe, sb_people_list: () => [], sb_staff: () => [],
    hr_notices_seen: () => 1, hr_bell_clear: () => 2, push_public_key: () => null, push_test: () => 0,
    hr_record_save: () => 'r0-0', hr_team_photo: () => null, hr_record_file: () => null, hr_record_action: () => null, hr_record_delete: () => 'bad_password' };
  window.supabase = { createClient() {
    return {
      auth: {
        getSession: () => reply({ session: as === 'out' ? null : { user: { id: ME, email: profile.email } } }),
        signUp: () => reply({ session: null, user: { id: "new" } }),
        onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
        signOut: () => reply(null), signInWithPassword: () => reply(null), resetPasswordForEmail: () => reply(null), updateUser: () => reply(null),
      },
      from: query,
      rpc: (n, a) => reply(RPC[n] ? RPC[n](a) : null),
      storage: { from: () => ({ createSignedUrls: (paths) => reply(paths.map((p) => ({ path: p, signedUrl: null }))), upload: (path) => reply({ path }), remove: (paths) => reply(paths.map((p) => ({ name: p }))) }) },
    };
  } };
})();
