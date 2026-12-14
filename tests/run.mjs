// TK HR tests: node tests/run.mjs (exit code 1 on any failure; run WITHOUT a pipe or with set -o pipefail)
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../js/hrlib.js', import.meta.url), 'utf8'), ctx);
const HR = ctx.HR;
const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

let pass = 0, fail = 0;
let chain = Promise.resolve();  // async tests run one after another (they may share stubs)
function test(name, fn) {
  const bad = (e) => { fail++; console.log('FAIL', name, '\n  ', e.message); };
  if (fn.constructor.name === 'AsyncFunction') { chain = chain.then(fn).then(() => { pass++; }, bad); return; }
  try { fn(); pass++; } catch (e) { bad(e); }
}

test('fiscal year starts on 1 October', () => {
  assert.equal(HR.fyOf(new Date(2026, 8, 30)), 2026);
  assert.equal(HR.fyOf(new Date(2026, 9, 1)), 2027);
});
test('retirement fiscal year: age 60 is reached the day before the birthday', () => {
  assert.equal(HR.retireFY('1966-10-01'), 2026); // turns 60 on 30 Sep 2026 → retires end of FY 2026
  assert.equal(HR.retireFY('1966-10-02'), 2027); // turns 60 on 1 Oct 2026 → FY 2027
  assert.equal(HR.retireFY('1967-03-15'), 2027);
  assert.equal(HR.retireFY(''), null);
  assert.equal(HR.retireFY('not a date'), null);
});
test('years since a date', () => {
  const now = new Date(2026, 11, 14);
  assert.equal(HR.yearsSince('2000-12-14', now), 26);
  assert.equal(HR.yearsSince('2000-12-15', now), 25);
  assert.equal(HR.yearsSince(null, now), null);
});
test('Excel dates: ISO, Thai Buddhist year, serial numbers; bad dates blank', () => {
  assert.equal(HR.isoDate('2026-12-14'), '2026-12-14');
  assert.equal(HR.isoDate('14/12/2569'), '2026-12-14');
  assert.equal(HR.isoDate('1/2/2026'), '2026-02-01');
  assert.equal(HR.isoDate('2569-12-14'), '2026-12-14');
  assert.equal(HR.isoDate('46005'), '2025-12-14'); // Excel: 45000 = 15 Mar 2023
  assert.equal(HR.isoDate('31/02/2569'), '');
  assert.equal(HR.isoDate('พรุ่งนี้'), '');
  assert.equal(HR.isoDate(''), '');
});
test('staff type column', () => {
  assert.equal(HR.typeKey('ข้าราชการครู'), 'teacher_gov');
  assert.equal(HR.typeKey('temp_employee'), 'temp_employee');
  assert.equal(HR.typeKey('นักการภารโรง'), 'other');
  assert.equal(HR.typeKey(''), '');
});
test('phone from Excel gets its leading 0 back', () => {
  assert.equal(HR.phoneDigits('812345678'), '0812345678');
  assert.equal(HR.phoneDigits('081-234-5678'), '0812345678');
});
test('no browser pop-ups (confirm / alert / prompt)', () => {
  assert.ok(!/(^|[^.\w])(confirm|alert|prompt)\(/m.test(main.replace(/UI\.confirm\(/g, '')), 'use UI.confirm');
});
test('every ${…} of database text in main.js goes through esc() (spot check of the risky fields)', () => {
  for (const f of ['x.position', 'x.dept', 'x.nick', 'me.address', 'a.email', 'a.name', 'x.detail', 'x.by_name']) {
    const raw = new RegExp('\\$\\{' + f.replace('.', '\\.') + '\\}');
    assert.ok(!raw.test(main), f + ' is put in HTML without esc()');
  }
});
test('every css / js link has the same ?v= stamp (version.js included)', () => {
  const stamps = [...html.matchAll(/(?:href|src)="(?:css|js|img)\/[^"?]+\?v=([\w.-]+)"/g)].map((m) => m[1]);
  assert.ok(stamps.length >= 7);
  assert.equal(new Set(stamps).size, 1, 'stamps differ: ' + [...new Set(stamps)].join(', '));
  assert.ok(/js\/version\.js\?v=/.test(html));
});
test('the site uses only the publishable key', () => {
  const cfg = fs.readFileSync(new URL('../js/config.js', import.meta.url), 'utf8');
  assert.ok(/sb_publishable_/.test(cfg));
  assert.ok(!/service_role|sb_secret_/.test(cfg + store + main));
});
test('sign-in storage is shared with Student Life (sa-remember)', () => {
  assert.ok(store.includes("'sa-remember'"));
});

// ---- ฝึกประสบการณ์วิชาชีพ (js/intern.js): week helpers + escaping + where it is wired in
{
  const ictx = { console, UI: { esc: (s) => String(s), icon: () => '', fmtDate: (d) => d, toast() {} }, window: {} };
  ictx.Intl = Intl; vm.createContext(ictx);
  vm.runInContext(fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8'), ictx);
  const I = ictx.window.Intern._test;
  test('intern: Monday of the week, weeks from the start, newest first', () => {
    assert.equal(I.monday('2026-12-14'), '2026-12-14'); // Monday
    assert.equal(I.monday('2026-12-20'), '2026-12-14'); // Sunday
    const w = I.weeks({ start_date: '2026-11-18', end_date: null }, '2026-12-16');
    assert.deepEqual(Array.from(w), ['2026-12-14', '2026-12-07', '2026-11-30', '2026-11-23', '2026-11-16']);
    assert.equal(I.weeks({ start_date: '2027-01-04' }, '2026-12-16').length, 0);
  });
  test('intern: in period and term text', () => {
    assert.equal(I.inPeriod({ start_date: '2026-12-01', end_date: '2026-12-31' }, '2026-12-14'), true);
    assert.equal(I.inPeriod({ start_date: '2026-12-15' }, '2026-12-14'), false);
    assert.equal(I.termText({ year: 2569, term: 2 }), '2/2569');
  });
  test('intern: every database value in intern.js goes through esc()', () => {
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    const raw = src.match(/\$\{(?:x|l|d)\.(?:first_name|last_name|nick|university|major|supervisor|subjects|email|taught|problems|learned|review_note|review_name|ok_name)\}/g);
    assert.equal(raw, null, 'unescaped: ' + raw);
  });
  test('intern: script loaded before main.js, menu and student-teacher sign-in wired', () => {
    assert.ok(html.indexOf('js/intern.js') > 0 && html.indexOf('js/intern.js') < html.indexOf('js/main.js'));
    assert.ok(main.includes('Intern.page(q)') && main.includes('Intern.ACTIONS') && main.includes("p.role === 'pending' && await Store.internMe()"));
  });
}

// ---- the 5 modules menu (js/modules.js)
{
  const mctx = { console, window: {}, Store: { readsAll: () => true, interns: [] } };
  vm.createContext(mctx);
  vm.runInContext(fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8'), mctx);
  const { MODULES } = mctx.window.HRMods;
  test('modules: 5 groups, unique keys, every unbuilt job lists what it will contain', () => {
    assert.equal(MODULES.length, 5);
    const keys = MODULES.flatMap((m) => m.items.map((i) => i.k));
    assert.equal(new Set(keys).size, keys.length);
    MODULES.forEach((m) => m.items.forEach((i) => { if (!i.route) assert.ok(i.plan && i.plan.length, i.k); }));
    assert.ok(html.indexOf('js/modules.js') > 0 && html.indexOf('js/modules.js') < html.indexOf('js/main.js'));
    assert.ok(main.includes('async soon(q)') && main.includes('HRMods.MODULES'));
  });
}
// ---- งานการลา (js/leave.js)
{
  const lctx = { console, Intl, UI: { esc: (s) => String(s), icon: () => '', fmtDate: (d) => d, toast() {} }, window: {} };
  vm.createContext(lctx);
  vm.runInContext(fs.readFileSync(new URL('../js/leave.js', import.meta.url), 'utf8'), lctx);
  const L = lctx.window.Leave._test;
  test('leave: work days skip weekends and holidays; fiscal year from October', () => {
    assert.equal(L.workdays('2026-12-14', '2026-12-20', []), 5);
    assert.equal(L.workdays('2026-12-14', '2026-12-20', [{ day: '2026-12-15' }]), 4);
    assert.equal(L.workdays('2026-12-19', '2026-12-20', []), 0);
    assert.equal(L.fyOf('2026-10-01'), 2027);
    assert.equal(L.fyOf('2026-09-30'), 2026);
  });
  test('leave: only approved days of the fiscal year are summed', () => {
    const s = L.sumByKind([{ fy: 2027, status: 'approved', kind: 'sick', days: '2.0' }, { fy: 2027, status: 'pending', kind: 'sick', days: 3 }, { fy: 2026, status: 'approved', kind: 'sick', days: 4 }, { fy: 2027, status: 'approved', kind: 'personal', days: 0.5 }], 2027);
    assert.equal(s.sick, 2); assert.equal(s.personal, 0.5);
  });
  test('leave: every value from the database goes through esc()', () => {
    const src = fs.readFileSync(new URL('../js/leave.js', import.meta.url), 'utf8');
    const raw = src.match(/\$\{(?:x|h|l|p)\.(?:by_name|reason|contact|name|note|by|approve_note|check_note)\}/g);
    assert.equal(raw, null, 'unescaped: ' + raw);
    assert.ok(main.includes('Leave.page(q)') && html.indexOf('js/leave.js') < html.indexOf('js/main.js'));
  });
}
// ---- งานบุคคลอื่น ๆ (js/records.js)
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rctx = { console, Intl, UI: { esc, icon: () => '', fmtDate: (d) => d, toast() {}, empty: (t) => t }, window: {},
    Store: { profile: { id: 'me' }, has: () => false, isOfficer: () => false, readsAll: () => false, records: {} } };
  vm.createContext(rctx);
  vm.runInContext(fs.readFileSync(new URL('../js/records.js', import.meta.url), 'utf8'), rctx);
  const R = rctx.window.Records, T = R._test;
  const sql = fs.readFileSync(new URL('../db/migrations/20261214170000_hr_records.sql', import.meta.url), 'utf8') + fs.readFileSync(new URL('../db/migrations/20261214180000_hr_records_frame.sql', import.meta.url), 'utf8') + fs.readFileSync(new URL('../db/migrations/20261215090000_hr_records_team.sql', import.meta.url), 'utf8');
  test('records: the page knows every kind the database allows, and nothing else', () => {
    const m = sql.match(/kind in \(([^)]*'team'[^)]*)\)\);/);
    const dbKinds = m[1].match(/'([a-z]+)'/g).map((x) => x.slice(1, -1)).sort();
    assert.deepEqual(Object.keys(R.KINDS).sort(), dbKinds);
    Object.values(R.JOBS).flat().forEach(([k]) => assert.ok(k[0] === '@' || R.KINDS[k], k));
  });
  test('records: read / write rules mirror private.hr_rec_read / hr_rec_write', () => {
    assert.equal(T.readRule('news'), 'all'); assert.equal(T.readRule('discipline'), 'secret'); assert.equal(T.readRule('frame'), 'readers'); assert.equal(T.readRule('trip'), 'own'); assert.equal(T.readRule('team'), 'all');
    assert.equal(T.writeRule('trip'), 'self'); assert.equal(T.writeRule('discipline'), 'secret'); assert.equal(T.writeRule('news'), 'officer');
    assert.equal(T.jobOf('trip'), 'develop'); assert.equal(T.jobOf('frame'), 'manpower');
  });
  test('records: a teacher sees no discipline register and no reader-only job', () => {
    assert.equal(R.visible('discipline'), true); // ethics part is public
    assert.equal(R.visible('employees'), false); assert.equal(R.visible('project'), false); assert.equal(R.visible('office'), false);
    assert.equal(R.visible('welfare'), true);
  });
  test('records: expiry picks the nearest date; the table escapes database text', () => {
    const x = { kind: 'employee', d2: '2030-01-01', data: { visa_exp: '2027-01-01', passport_exp: '2028-01-01' }, title: '<b>x</b>', status: 'open', files: [] };
    assert.deepEqual([...T.nearest(x)], ['Visa', '2027-01-01']);
    assert.equal(T.daysTo('2026-12-24', '2026-12-14'), 10);
    const h = T.table('employee', [{ ...x, id: 'a"b', data: { ...x.data, group: '<i>', position: '<script>' } }]);
    assert.ok(!h.includes('<script>') && !h.includes('<b>x</b>') && !h.includes('a"b'));
  });
  test('records: wired into the menu, the router and index.html', () => {
    const mods = fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8');
    Object.keys(R.JOBS).forEach((j) => assert.ok(mods.includes("route: 'r?k=" + j + "'"), j));
    assert.ok(main.includes('Records.page(q)') && main.includes('Records.ACTIONS'));
    assert.ok(html.indexOf('js/records.js') > html.indexOf('js/modules.js') && html.indexOf('js/records.js') < html.indexOf('js/main.js'));
  });
}
// ---- แนะนำบุคลากรกลุ่มงาน (js/team.js)
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let officer = false, admin = false;
  const dirRows = [{ id: 'p1', user_id: 'u1', prefix: 'นาย', first_name: '<img src=x>', last_name: 'ใจดี', position: 'ครู' }, { id: 'p2', user_id: null, prefix: 'นาง', first_name: 'สมศรี', last_name: 'ทดสอบ', position: '' }];
  const teamRows = [
    { id: 't1', kind: 'team', person_id: 'p1', title: 'หัวหน้ากลุ่มบริหารงานบุคคล', status: 'open', data: { job: 'lead', role: 'head' } },
    { id: 't2', kind: 'team', person_id: 'p2', title: 'หัวหน้างาน', status: 'open', data: { job: 'leave', role: 'head' } },
    { id: 't3', kind: 'team', person_id: 'p2', title: 'เจ้าหน้าที่', status: 'cancelled', data: { job: 'news', role: 'staff' } },
    { id: 't4', kind: 'team', person_id: 'gone', title: 'เจ้าหน้าที่', status: 'open', data: { job: 'docs', role: 'staff' } }];
  const tctx = { console, Intl, window: {}, App: { bindFilter() {} },
    UI: { esc, icon: () => '', toast() {}, empty: (t) => t, staffInitial: (n) => String(n || '').slice(0, 1) },
    Store: { readsAll: () => false, interns: [], isOfficer: () => officer || admin, isAdmin: () => admin, loadDirectory: async () => dirRows, loadRecords: async () => teamRows,
      loadTeamPhotos: async () => new Map([['p1', 'https://example.com/a.jpg?x="><b>']]) } };
  vm.createContext(tctx);
  vm.runInContext(fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8'), tctx);
  tctx.HRMods = tctx.window.HRMods; tctx.Records = { visible: () => true };
  vm.runInContext(fs.readFileSync(new URL('../js/team.js', import.meta.url), 'utf8'), tctx);
  const Tm = tctx.window.Team;
  test('team: every job of the original brief (20) has a card, the leaders come first', async () => {
    const keys = Tm._test.jobs().flatMap((m) => m.items.map((i) => i.k));
    assert.equal(keys.length, 20); assert.ok(!keys.includes('me') && !keys.includes('team') && !keys.includes('license'));
    officer = true;
    const h = (await Tm.page({})).html;
    officer = false;
    assert.ok(h.indexOf('tm-sec lead') > 0 && h.indexOf('tm-sec lead') < h.indexOf('บุคลากรงานการลา'));
    assert.ok(h.includes('บุคลากรงานทะเบียนประวัติบุคลากร') && h.includes('บุคลากรงานฝึกประสบการณ์วิชาชีพ'));
    const t = (await Tm.page({})).html;  // a teacher sees only jobs that have people
    assert.ok(!t.includes('บุคลากรงานทะเบียนประวัติบุคลากร') && t.includes('บุคลากรงานการลา'));
  });
  test('team: names escaped, removed / unknown people hidden, buttons only for officers', async () => {
    officer = false;
    let h = (await Tm.page({})).html;
    assert.ok(!h.includes('<img src=x>') && h.includes('&lt;img src=x&gt;'));
    assert.equal((h.match(/สมศรี/g) || []).length, 1);  // the cancelled news row is not shown
    assert.ok(!h.includes('data-id="t4"') && !h.includes('team-add') && !h.includes('team-del'));
    officer = true;
    h = (await Tm.page({})).html;
    assert.ok(h.includes('data-action="team-add" data-job="lead"') && h.includes('data-action="team-del" data-id="t2"'));
    assert.ok(!h.includes('team-photo'));
    officer = false; admin = true;
    h = (await Tm.page({})).html;
    assert.ok(h.includes('data-action="team-photo" data-person="p1"'));
    assert.ok(!h.includes('x="><b>') && h.includes('&quot;&gt;&lt;b&gt;'));  // picture link escaped
    admin = false;
  });
  test('team: Drive share links become picture links; only https links pass', () => {
    const T = Tm._test;
    assert.equal(T.photoUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing'), 'https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMn=w800');
    assert.equal(T.photoUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMn'), 'https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMn=w800');
    assert.equal(T.photoUrl(' https://example.com/a.jpg '), 'https://example.com/a.jpg');
    assert.ok(T.okUrl('https://example.com/a.jpg'));
    ['javascript:alert(1)', 'http://example.com/a.jpg', 'https://x.com/a"b', 'https://x.com/' + 'a'.repeat(600)].forEach((u) => assert.ok(!T.okUrl(u), u));
  });
  test('team: search keeps matching jobs and names only', async () => {
    const h = (await Tm.page({ q: 'สมศรี' })).html;
    assert.ok(h.includes('งานการลา') && !h.includes('ประกาศ / ประชาสัมพันธ์'));
    assert.ok(main.includes('Team.page(q)') && main.includes('Team.ACTIONS'));
    assert.ok(html.indexOf('js/team.js') > html.indexOf('js/records.js') && html.indexOf('js/team.js') < html.indexOf('js/main.js'));
  });
}
await chain;
console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
