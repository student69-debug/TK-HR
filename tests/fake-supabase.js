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
  const roles = as === 'admin' ? ['hr_admin'] : as === 'officer' ? ['hr_officer'] : [];
  const profile = { id: ME, name: 'นายทดสอบ ระบบงานบุคคล', email: 'me@example.invalid', role: as === 'parent' ? 'parent' : 'teacher' };
  const accounts = people.filter((p) => p.user_id).map((p) => ({ id: p.user_id, name: p.prefix + p.first_name + ' ' + p.last_name, email: p.email, role: 'teacher', roles: p.user_id === ME ? roles : [] }));
  const history = Array.from({ length: 12 }, (_, i) => ({ id: i, at: '2026-12-14T0' + (i % 9) + ':00:00Z', menu: 'ทะเบียนบุคลากร', by_name: 'เจ้าหน้าที่ทดสอบ', action: 'แก้ไขข้อมูลบุคลากร', detail: 'นายสมชาย ใจดี' }));
  const trash = [{ id: 't1', kind: 'person', name: 'นางทดสอบ ถังขยะ', deleted_at: '2026-12-10T03:00:00Z', deleted_by_name: 'เจ้าหน้าที่ทดสอบ' }];

  const reply = (data) => Promise.resolve({ data, error: null });
  function query(table) {
    let rows = { hr_people: as === 'admin' || as === 'officer' ? people : people.filter((p) => p.user_id === ME), hr_roles: roles.map((r) => ({ role: r })), profiles: [profile], hr_history: history }[table] || [];
    const q = {
      select() { return q; }, order() { return q; }, limit() { return q; },
      eq(col, v) { rows = rows.filter((r) => r[col] === undefined || r[col] === v || (table === 'hr_roles')); return q; },
      then(res, rej) { return reply(rows).then(res, rej); },
    };
    return q;
  }
  const RPC = { hr_directory: () => people.filter((p) => p.active), hr_accounts: () => accounts, hr_trash_list: () => trash,
    hr_person_save: () => 'p0', hr_seed_from_accounts: () => 0, hr_set_roles: () => null, hr_restore: () => null, hr_person_delete: () => 'bad_password', hr_import: () => ({ added: 0, updated: 0, bad: [] }) };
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
