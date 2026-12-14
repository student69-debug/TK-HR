/* Fake Supabase for layout tests only (tests/layout.mjs). Made-up people, no real data, no network.
   Role of the signed-in person comes from ?as=admin|officer|teacher|parent in the test page address. */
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
  const roles = as === 'admin' ? ['hr_admin', 'hr_approver'] : as === 'officer' ? ['hr_officer'] : [];
  const profile = { id: ME, name: 'นายทดสอบ ระบบงานบุคคล', email: 'me@example.invalid', role: as === 'parent' ? 'parent' : as === 'intern' ? 'pending' : 'teacher' };
  const accounts = people.filter((p) => p.user_id).map((p) => ({ id: p.user_id, name: p.prefix + p.first_name + ' ' + p.last_name, email: p.email, role: 'teacher', roles: p.user_id === ME ? roles : [] }));
  const history = Array.from({ length: 12 }, (_, i) => ({ id: i, at: '2026-12-14T0' + (i % 9) + ':00:00Z', menu: 'ทะเบียนบุคลากร', by_name: 'เจ้าหน้าที่ทดสอบ', action: 'แก้ไขข้อมูลบุคลากร', detail: 'นายสมชาย ใจดี' }));
  const trash = [{ id: 't1', kind: 'person', name: 'นางทดสอบ ถังขยะ', deleted_at: '2026-12-10T03:00:00Z', deleted_by_name: 'เจ้าหน้าที่ทดสอบ' }];

  // made-up student teachers: i0 is the signed-in one when ?as=intern; p0 (the signed-in teacher) mentors i0–i2
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const iso = (n) => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const mon = (n) => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 * n); return d.toISOString().slice(0, 10); };
  const interns = Array.from({ length: 9 }, (_, i) => ({ id: 'i' + i, user_id: i === 0 && as === 'intern' ? ME : i % 3 ? 'ui' + i : null, prefix: i % 2 ? 'นางสาว' : 'นาย', first_name: 'นักศึกษา' + (i ? i : 'ทดสอบ'),
    last_name: i === 4 ? 'นามสกุลยาวมากเป็นพิเศษสำหรับทดสอบการตัดบรรทัด' : 'ฝึกสอน', nick: i % 2 ? 'แพร' : null, email: 'intern' + i + '@example.invalid', phone: '0811112222',
    university: 'มหาวิทยาลัยราชภัฏตัวอย่าง', major: i % 2 ? 'ภาษาไทย' : 'คณิตศาสตร์', year: 2569, term: 2, start_date: iso(40), end_date: iso(-60), mentor_id: i < 3 ? 'p0' : 'p' + (i + 2),
    supervisor: 'อ.ดร.นิเทศ ตัวอย่าง', subjects: 'ภาษาไทย ม.1/1–1/3', note: null, active: i !== 8, updated_at: '2026-12-14T03:00:00Z', updated_by_name: 'เจ้าหน้าที่ทดสอบ' }));
  const internDays = interns.flatMap((x, i) => Array.from({ length: 6 + i }, (_, k) => ({ id: x.id + 'd' + k, intern_id: x.id, day: iso(k + (x.id === 'i0' ? 1 : 0)), in_at: iso(k) + 'T00:41:00Z', out_at: k ? iso(k) + 'T09:05:00Z' : null, ok_name: k > 2 ? 'นายสมชาย ใจดี' : null, ok_at: k > 2 ? '2026-12-12T09:00:00Z' : null })));
  const internLogs = interns.flatMap((x, i) => [1, 2, 3].map((k) => ({ id: x.id + 'l' + k, intern_id: x.id, week_start: mon(k), taught: 'สอนเรื่องการอ่านจับใจความ ใช้กิจกรรมกลุ่ม\nบรรทัดที่สอง', problems: k === 1 ? 'นักเรียนบางคนไม่ส่งงาน' : null, learned: 'การจัดการชั้นเรียน', submitted_at: mon(k) + 'T10:00:00Z',
    review_note: k > 1 ? 'ดีมาก ปรับเรื่องเวลาในคาบ' : null, review_name: k > 1 ? 'นายสมชาย ใจดี' : null, review_at: k > 1 ? mon(k - 1) + 'T02:00:00Z' : null })));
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
  // แนะนำบุคลากรกลุ่มงาน: leaders + a few jobs (made-up people p0–p6)
  [['lead', 'principal', 'ผู้อำนวยการโรงเรียน', 'p7'], ['lead', 'head', 'หัวหน้ากลุ่มบริหารงานบุคคล', 'p1'], ['lead', 'director', 'รองผู้อำนวยการกลุ่มบริหารงานบุคคล', 'p2'], ['people', 'head', 'หัวหน้างาน', 'p0'], ['people', 'staff', 'เจ้าหน้าที่', 'p3'],
    ['leave', 'head', 'หัวหน้างาน', 'p4'], ['leave', 'assist', 'ผู้ช่วย', 'p5'], ['news', 'staff', 'เจ้าหน้าที่', 'p6'], ['docs', 'staff', 'เจ้าหน้าที่', 'p6']].forEach(([job, role, title, pid], i) => records.push({
    id: 'tm' + i, kind: 'team', user_id: null, person_id: pid, title, d1: null, d2: null, num: null, status: 'open', data: { job, role }, files: [], by_name: 'เจ้าหน้าที่ทดสอบ', created_at: '2026-12-1' + (i % 9) + 'T02:00:00Z', updated_at: '2026-12-15T02:00:00Z' }));
  // made-up portrait pictures (inline SVG, nothing fetched): a few people have one, the rest show their initial
  const portrait = (c) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="' + c + '"/><circle cx="50" cy="40" r="17" fill="#f3d5c0"/><path d="M18 100c2-24 16-34 32-34s30 10 32 34z" fill="#1f2a37"/><path d="M47 66h6l2 22-5 5-5-5z" fill="#b3262c"/></svg>');
  const teamPhotos = [['p7', '#4b5563'], ['p1', '#5b6474'], ['p0', '#3f4a5a'], ['p4', '#56606e']].map(([id, c]) => ({ person_id: id, url: portrait(c) }));
  const recRead = (r) => { const all = ['news', 'honor', 'meeting', 'guest', 'docs', 'ethics', 'team'], rd = ['employee', 'recruit', 'project', 'supplies', 'frame'];
    if (all.includes(r.kind)) return true; if (r.kind === 'discipline') return roles.includes('hr_approver'); if (rd.includes(r.kind)) return roles.length > 0; return roles.length > 0 || r.user_id === ME; };

  const reply = (data) => Promise.resolve({ data, error: null });
  function query(table) {
    let rows = { hr_people: as === 'admin' || as === 'officer' ? people : people.filter((p) => p.user_id === ME), hr_roles: roles.map((r) => ({ role: r })), profiles: [profile], hr_history: history, hr_interns: as === 'parent' || as === 'out' ? [] : mine(interns), hr_intern_days: as === 'parent' ? [] : mine(internDays), hr_intern_logs: as === 'parent' ? [] : mine(internLogs),
      hr_leaves: as === 'admin' || as === 'officer' ? leaves : leaves.filter((x) => x.user_id === ME), hr_holidays: holidays, hr_team_photos: as === 'parent' || as === 'out' || as === 'intern' ? [] : teamPhotos, hr_records: as === 'parent' || as === 'out' || as === 'intern' ? [] : records.filter(recRead) }[table] || [];
    const q = {
      select() { return q; }, order() { return q; }, limit() { return q; },
      in(col, vs) { rows = rows.filter((r) => vs.includes(r[col])); return q; },
      eq(col, v) { rows = rows.filter((r) => r[col] === undefined || r[col] === v || (table === 'hr_roles')); return q; },
      then(res, rej) { return reply(rows).then(res, rej); },
    };
    return q;
  }
  const RPC = { hr_directory: () => people.filter((p) => p.active), hr_accounts: () => accounts, hr_trash_list: () => trash,
    hr_person_save: () => 'p0', hr_seed_from_accounts: () => 0, hr_set_roles: () => null, hr_restore: () => null, hr_person_delete: () => 'bad_password', hr_import: () => ({ added: 0, updated: 0, bad: [] }),
    hr_intern_me: () => (as === 'intern' ? { ...interns[0], mentor_name: 'นายสมชาย ใจดี' } : null), hr_intern_save: () => 'i0', hr_intern_delete: () => 'bad_password',
    hr_intern_check: () => ({}), hr_leave_save: () => 'l0', hr_leave_action: () => null, hr_holiday_set: () => null, hr_leave_file: () => null, hr_intern_log_save: () => 'x', hr_intern_review: () => null, hr_intern_day_ok: () => null,
    hr_record_save: () => 'r0-0', hr_team_photo: () => null, hr_record_file: () => null, hr_record_action: () => null, hr_record_delete: () => 'bad_password' };
  window.supabase = { createClient() {
    return {
      auth: {
        getSession: () => reply({ session: as === 'out' ? null : { user: { id: ME, email: profile.email } } }),
        onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
        signOut: () => reply(null), signInWithPassword: () => reply(null), resetPasswordForEmail: () => reply(null), updateUser: () => reply(null),
      },
      from: query,
      rpc: (n) => reply(RPC[n] ? RPC[n]() : null),
      storage: { from: () => ({ createSignedUrls: (paths) => reply(paths.map((p) => ({ path: p, signedUrl: null }))) }) },
    };
  } };
})();
