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
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // normalise CRLF so \n-anchored assertions match on Windows checkouts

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

test('staff menu starts with กลับไปหน้าเลือกฝ่าย → TK Life (17 Dec 2026); student teachers do not get it', () => {
  const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
  const iv = main.indexOf('if (iv) {'), el = main.indexOf('} else {', iv), hub = main.indexOf('class="nav-hub"');
  assert.ok(hub > el, 'hub link only in the staff branch');
  assert.ok(/<a href="\.\.\/TK-Life\/" class="nav-hub"[^>]*>\$\{icon\('arrow-left'[^)]*\)\}<span>กลับไปหน้าเลือกฝ่าย<\/span><\/a>` \+ navLink\('#\/', 'house'/.test(main), 'first item, before หน้าแรก');
  assert.ok(/\.nav a\.nav-hub\{/.test(css), 'styled');
});
// ---- ฝึกประสบการณ์วิชาชีพ (js/intern.js): week helpers + escaping + where it is wired in
{
  const ictx = { console, UI: { esc: (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'), icon: () => '', fmtDate: (d) => d, toast() {}, picImg: (b, v) => '<img data-pic="' + b + ':' + v + '">', staffInitial: (n) => String(n || '?').slice(0, 1) }, window: {}, Store: { isIntern: () => false, job: () => false } };
  ictx.Intl = Intl; vm.createContext(ictx);
  vm.runInContext('var window = this.window;', ictx);
  vm.runInContext(fs.readFileSync(new URL('../js/hrlib.js', import.meta.url), 'utf8'), ictx);
  vm.runInContext(fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8'), ictx);
  const I = ictx.window.Intern._test;
  test('วันหยุด / กิจกรรมพิเศษ (19 Dec 2026): academic calendar + the intern job\'s own layer; only the intern job edits; hidden rows only for it; escaped; database rules', () => {
    const mig = fs.readFileSync(new URL('../db/migrations/20261219200000_hr_intern_events.sql', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
    const saved = { job: ictx.Store.job, isIntern: ictx.Store.isIntern, empty: ictx.UI.empty };
    ictx.UI.empty = (t) => '<div class="empty">' + t + '</div>';
    ictx.Store.internEvents = [
      { id: 'a1', src: 'a1', title: 'กีฬาสี<b>x</b>', start_date: '2026-12-28', end_date: '2026-12-28', kind: 'activity', origin: 'acad', hidden: false },
      { id: 'e1', src: 'a2', title: 'สอนออนไซต์', start_date: '2026-12-29', end_date: '2026-12-30', kind: 'onsite', origin: 'edit', hidden: false, acad_title: 'สอนออนไลน์' },
      { id: 'e2', src: 'a3', title: 'ซ่อนแล้ว', start_date: '2026-12-21', end_date: '2026-12-21', kind: 'meeting', origin: 'edit', hidden: true },
      { id: 'h1', src: null, title: 'หยุดชดเชย', start_date: '2026-12-31', end_date: '2026-12-31', kind: 'holiday', origin: 'hr', hidden: false }];
    ictx.Store.isIntern = () => true; ictx.Store.job = () => false;
    const ro = I.eventsCard('2026-12');
    assert.ok(ro.includes('กีฬาสี&#60;b&#62;x&#60;/b&#62;') && !ro.includes('<b>x</b>'), 'escaped');
    assert.ok(!ro.includes('ซ่อนแล้ว') && !ro.includes('data-action="intern-ev-') && !ro.includes('สอนออนไลน์'), 'student teacher: no hidden rows, no buttons, no academic original');
    assert.ok(ro.includes('สอนออนไซต์'), 'the edited version is what the student sees');
    assert.equal(I.evDay('2026-12-30').map((e) => e.id).join(), 'e1', 'a range covers each day');
    assert.equal(I.evDay('2026-12-21').length, 0, 'hidden never on the calendar');
    ictx.Store.isIntern = () => false; ictx.Store.job = (k) => k === 'intern';
    const ed = I.eventsCard('2026-12');
    assert.ok(ed.includes('data-action="intern-ev-new"') && ed.includes('ซ่อนแล้ว') && ed.includes('สอนออนไลน์') && ed.includes('ฝั่งวิชาการไม่เปลี่ยน'), 'intern job: add, hidden rows, academic original');
    assert.ok(ed.includes('data-action="intern-ev-hide" data-src="a1"') && ed.includes('data-action="intern-ev-edit" data-src="a1"') && ed.includes('คืนตามวิชาการ') && ed.includes('แสดงให้นักศึกษาเห็น'), 'edit / hide academic, restore, unhide');
    ictx.Store.job = () => false;
    assert.ok(!I.eventsCard('2026-12').includes('data-action="intern-ev-'), 'a mentor without the job only reads');
    ['intern-ev-new', 'intern-ev-edit', 'intern-ev-hide', 'intern-ev-del', 'intern-ev-day'].forEach((a) => assert.ok(ictx.window.Intern.ACTIONS[a], a));
    assert.ok(/ic-evmark/.test(I.calHtml.toString()) && /\.ic-evmark\{/.test(css) && /\.ic-day\.evt\{/.test(css), 'calendar marker + style');
    assert.ok(/hr_intern_calendar/.test(store) && /hr_intern_event_save/.test(store) && /hr_intern_event_delete/.test(store), 'store calls the RPCs');
    assert.ok(/alter table public\.hr_intern_events enable row level security/i.test(mig) && /zz_readonly_guard/.test(mig) && /as restrictive/i.test(mig), 'RLS, restrictive, guard');
    for (const f of ['hr_intern_calendar', 'hr_intern_event_save', 'hr_intern_event_delete']) {
      assert.ok(new RegExp('function public\\.' + f + '[\\s\\S]*?security definer[\\s\\S]*?set search_path = \'\'', 'i').test(mig), f + ' definer + search_path');
      assert.ok(new RegExp('revoke (all|execute) on function public\\.' + f + '[^;]*from[^;]*anon', 'i').test(mig), f + ' no anon');
    }
    assert.ok(/hr_job\('intern'\)/.test(mig) && /hr_intern_offday/.test(mig), 'intern job only; holidays count in the score');
    assert.ok(!/update public\.acad_events|insert into public\.acad_events|delete from public\.acad_events/i.test(mig), 'academic data never written');
    Object.assign(ictx.Store, { job: saved.job, isIntern: saved.isIntern }); ictx.UI.empty = saved.empty; ictx.Store.internEvents = [];
  });
  test('เอกสารรวม (19 Dec 2026): one file for everyone / universities / chosen people; only the intern job manages; each student teacher sees what reaches them; timetable clear-all', () => {
    const mig = fs.readFileSync(new URL('../db/migrations/20261219220000_hr_intern_shared_docs.sql', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    const saved = { job: ictx.Store.job, isIntern: ictx.Store.isIntern, empty: ictx.UI.empty, interns: ictx.Store.interns, docs: ictx.Store.internDocs };
    ictx.UI.empty = (t) => '<div class="empty">' + t + '</div>';
    ictx.Store.internDocs = [];
    ictx.Store.interns = [{ id: 'a', first_name: 'ก', last_name: 'ข', university: 'ราชภัฏ ก', active: true }, { id: 'b', first_name: 'ค', last_name: 'ง', university: 'ราชภัฏ ข', active: true },
      { id: 'c', first_name: 'จ', last_name: 'ฉ', university: ' ราชภัฏ ก ', active: false }];
    ictx.Store.internShared = [{ id: 's0', kind: 'other', title: 'คู่มือ <img src=x>', file: 'shared/doc-1766100000001.pdf', audience: 'all', unis: [], ids: [], at: '2026-12-19T01:00:00Z' },
      { id: 's1', kind: 'order', title: 'คำสั่ง', file: 'shared/doc-1766100000002.pdf', audience: 'uni', unis: ['ราชภัฏ ก'], ids: [], at: '2026-12-19T02:00:00Z' },
      { id: 's2', kind: 'plan', title: 'นิเทศ', file: 'shared/doc-1766100000003.jpg', audience: 'pick', unis: [], ids: ['b'], at: '2026-12-19T03:00:00Z' }];
    ictx.Store.isIntern = () => false; ictx.Store.job = () => false;
    assert.deepEqual(I.reachList(ictx.Store.internShared[1]).map((x) => x.id), ['a', 'c'], 'university match ignores spaces around the name');
    assert.equal(I.docsOf('a').map((d) => d.id).join(), 's1,s0', 'a: everyone + own university, newest first');
    assert.equal(I.docsOf('b').map((d) => d.id).join(), 's2,s0', 'b: picked + everyone');
    const ro = I.docsTab({});
    assert.ok(ro.includes('คู่มือ &#60;img src=x&#62;') && !ro.includes('<img src=x>'), 'escaped');
    assert.ok(!ro.includes('intern-shared-new') && !ro.includes('intern-shared-edit') && !ro.includes('intern-shared-del'), 'mentor reads only');
    const sec = I.docSection(ictx.Store.interns[0]);
    assert.ok(sec.includes('เอกสารรวม') && sec.includes('คำสั่ง'), 'student page shows shared docs with a badge');
    ictx.Store.job = (k) => k === 'intern';
    const ed = I.docsTab({});
    assert.ok(ed.includes('data-action="intern-shared-new"') && ed.includes('data-action="intern-shared-edit" data-id="s1"') && ed.includes('data-action="intern-shared-del" data-id="s2"'), 'intern job: add / who sees / delete');
    assert.ok(ed.includes('เห็น 2 คน') && ed.includes('เลือก 1 คน'), 'audience summary + count');
    assert.ok(!I.docSection(ictx.Store.interns[0]).includes('intern-doc-del'), 'a shared doc is never deleted from one person\'s page');
    const aud = I.audHtml(ictx.Store.internShared[1]);
    assert.ok(aud.includes('value="ราชภัฏ ก" checked') && aud.includes('name="pick" value="b"') && aud.includes('id="aud-all"'), 'picker: universities ticked, people list, select all shown');
    ictx.Store.isIntern = () => true;
    assert.equal(I.sharedFor(ictx.Store.interns[1]).length, 3, 'intern mode: every row the database returned reaches them (no audience columns read)');
    assert.ok(/this\.isIntern\(\) \? 'id,kind,title,file,at'/.test(store), 'student teachers do not read other people\'s ids');
    assert.ok(/'intern-tt-clear'/.test(src) && /data-action="intern-tt-clear"/.test(src), 'timetable clear-all button');
    ictx.Store.isIntern = () => false;
    const ttx = { id: 'a' }, slot = { id: 't1', day: 1, period: 1, subject: 'ไทย' };
    assert.ok(I.ttCard(ttx, { year: 2569, term: 2, periods: [{ period: 1, starts: '08:00', ends: '08:50' }], slots: [slot] }, true).includes('data-action="intern-tt-clear" data-intern="a"'), 'clear-all shown to the intern job when there are periods');
    assert.ok(!I.ttCard(ttx, { year: 2569, term: 2, periods: [], slots: [] }, true).includes('intern-tt-clear'), 'not on an empty timetable');
    assert.ok(!I.ttCard(ttx, { year: 2569, term: 2, periods: [], slots: [slot] }, false).includes('intern-tt-clear'), 'not for readers');
    ['intern-shared-new', 'intern-shared-edit', 'intern-shared-del', 'intern-tt-clear'].forEach((a) => assert.ok(ictx.window.Intern.ACTIONS[a], a));
    assert.ok(/alter table public\.hr_intern_shared_docs enable row level security/.test(mig) && /as restrictive/.test(mig) && /zz_readonly_guard/.test(mig), 'RLS, restrictive, guard');
    for (const f of ['hr_intern_shared_save(jsonb)', 'hr_intern_shared_remove(uuid)']) assert.ok(mig.includes('revoke all on function public.' + f + ' from public, anon'), f + ' no anon');
    assert.ok((mig.match(/security definer set search_path = ''/g) || []).length === 5 && /hr_job\('intern'\)/.test(mig), 'definer + search_path everywhere; intern job only');
    assert.ok(/push_notify\(v_users, 'ฝึกประสบการณ์: มีเอกสารใหม่'/.test(mig) && !/push_notify\([^)]*first_name/.test(mig), 'push without names');
    Object.assign(ictx.Store, { job: saved.job, isIntern: saved.isIntern, interns: saved.interns, internDocs: saved.docs, internShared: [] }); ictx.UI.empty = saved.empty;
  });
  test('online teaching day (19 Dec 2026): selfie still, no school area, badge ออนไลน์; onsite the same day wins', () => {
    const mig = fs.readFileSync(new URL('../db/migrations/20261219240000_hr_intern_online_checkin.sql', import.meta.url), 'utf8');
    const ev0 = ictx.Store.internEvents;
    ictx.Store.internEvents = [{ id: 'e1', kind: 'online', title: 'ออนไลน์', start_date: '2026-12-28', end_date: '2026-12-30', hidden: false },
      { id: 'e2', kind: 'onsite', title: 'มาโรงเรียน', start_date: '2026-12-29', end_date: '2026-12-29', hidden: false },
      { id: 'e3', kind: 'online', title: 'ซ่อน', start_date: '2027-01-04', end_date: '2027-01-04', hidden: true }];
    assert.ok(I.onlineDay('2026-12-28') && I.onlineDay('2026-12-30'), 'online days');
    assert.ok(!I.onlineDay('2026-12-29'), 'onsite the same day wins');
    assert.ok(!I.onlineDay('2027-01-04') && !I.onlineDay('2026-12-31'), 'hidden / no event = normal day');
    const b = I.flagBadge('online', 12345);
    assert.ok(b.includes('ออนไลน์') && !b.includes('ม.'), 'badge without a distance');
    assert.ok(/hr_intern_online\(v_today\)/.test(mig) && /'online'\]\)\)/.test(mig) && /revoke all on function private\.hr_intern_online\(date\) from public, anon, authenticated/.test(mig), 'database: helper, flag, closed helper');
    ictx.Store.internEvents = ev0;
  });
  test('sign-in screens have the dark / light button like THK-Academic (19 Dec 2026)', () => {
    const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
    const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
    assert.ok(/gateEl\.innerHTML = GATE_THEME \+ html;/.test(main), 'every gate screen starts with the button');
    assert.ok(/GATE_THEME = '<button type="button" class="icon-btn hr-theme hr-gtheme" data-action="theme"/.test(main), 'same action as the top-bar button');
    assert.ok(/\.gate>\.hr-gtheme\{position:fixed/.test(css) && /\.gate:has\(>\.hr-gtheme\)\{position:relative;padding-top/.test(css), 'top right; on phones above the card');
  });
  test('เอกสาร "ดูเพิ่มเติม" (19 Dec 2026): newest 10, 10 more per tap, older page fetched only when the database has more', async () => {
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const saved = { job: ictx.Store.job, isIntern: ictx.Store.isIntern, empty: ictx.UI.empty, interns: ictx.Store.interns, docs: ictx.Store.internDocs, all: ictx.Store.internSharedAll };
    ictx.UI.empty = (t) => '<div class="empty">' + t + '</div>';
    ictx.Store.isIntern = () => false; ictx.Store.job = (k) => k === 'intern';
    ictx.Store.internDocs = []; ictx.Store.interns = [{ id: 'a', first_name: 'ก', last_name: 'ข', university: 'ม', active: true }];
    const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: 'd' + i, kind: 'other', title: 'เอกสาร ' + i, file: 'shared/doc-17661000000' + String(i).padStart(2, '0') + '.pdf', audience: 'all', unis: [], ids: [], at: '2026-12-' + String(30 - i).padStart(2, '0') + 'T01:00:00Z' }));
    const rows = (h) => (h.match(/class="list-row in-doc"/g) || []).length;
    ictx.Store.internShared = mk(25); ictx.Store.internSharedAll = true;
    let h = I.docsTab({});
    assert.equal(rows(h), I.DOC_STEP, 'first 10 only');
    assert.ok(h.includes('data-action="intern-docs-more" data-k="tab:" data-older="0"') && h.includes('อีก 15 รายการ'), 'more button with the count left');
    I.docShown['tab:'] = 20; h = I.docsTab({});
    assert.equal(rows(h), 20); assert.ok(h.includes('อีก 5 รายการ'));
    I.docShown['tab:'] = 30; h = I.docsTab({});
    assert.equal(rows(h), 25); assert.ok(!h.includes('intern-docs-more'), 'everything shown, everything loaded = no button');
    ictx.Store.internSharedAll = false; h = I.docsTab({});
    assert.ok(h.includes('data-older="1"') && h.includes('ดูเอกสารเก่ากว่า') && h.includes('เอกสารรวม (25+)'), 'database has more: fetch older, count shows +');
    assert.ok(I.docsTab({ dq: 'เอกสาร 1' }).includes('ค้นหาจาก 25 รายการล่าสุด'), 'search says it only covers what is loaded');
    ictx.Store.internSharedAll = true;
    const sec = I.docSection(ictx.Store.interns[0]);
    assert.equal(rows(sec), 10); assert.ok(sec.includes('data-k="x:a"'), 'student page pages too, own key');
    ictx.Store.internShared = mk(3);
    assert.ok(!I.docSection(ictx.Store.interns[0]).includes('intern-docs-more'), 'short list: no button');
    assert.ok(ictx.window.Intern.ACTIONS['intern-docs-more'], 'action');
    const app0 = ictx.App, more0 = ictx.Store.internSharedMore; let fetched = 0, drawn = 0;
    ictx.window.App = ictx.App = { render() { drawn++; } }; ictx.Store.internSharedMore = async () => { fetched++; return 3; };
    delete I.docShown['tab:'];
    await ictx.window.Intern.ACTIONS['intern-docs-more']({ dataset: { k: 'tab:', older: '0' } });
    assert.ok(I.docShown['tab:'] === 20 && fetched === 0 && drawn === 1, 'tap = 10 more, no request');
    await ictx.window.Intern.ACTIONS['intern-docs-more']({ dataset: { k: 'tab:', older: '1' } });
    assert.ok(I.docShown['tab:'] === 30 && fetched === 1 && drawn === 2, 'at the end with more in the database = one request');
    ictx.window.App = ictx.App = app0; ictx.Store.internSharedMore = more0;
    assert.ok(store.includes('async internSharedMore()') && store.includes(".lte('at', last.at)") && store.includes('limit(SHARED_PAGE)'), 'store fetches the next page after the oldest');
    Object.keys(I.docShown).forEach((k) => delete I.docShown[k]);
    Object.assign(ictx.Store, { job: saved.job, isIntern: saved.isIntern, interns: saved.interns, internDocs: saved.docs, internShared: [], internSharedAll: saved.all }); ictx.UI.empty = saved.empty;
  });
  test('เอกสารที่เกี่ยวข้อง (19 Dec 2026): intern job adds / removes, everyone else reads; escaped; page, store and database agree', () => {
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const mig = fs.readFileSync(new URL('../db/migrations/20261219120000_hr_intern_docs.sql', import.meta.url), 'utf8');
    ictx.Store.internDocs = [{ id: 'd1', intern_id: 'a', kind: 'refer', title: 'ส่งตัว <img src=x>', file: 'a/doc-1766100000001.pdf', by_name: 'ผู้ดูแล<b>', at: '2026-12-19T03:00:00Z' },
      { id: 'd2', intern_id: 'b', kind: 'plan', title: 'อื่น', file: 'b/doc-1766100000002.jpg', at: '2026-12-19T03:00:00Z' }];
    const ro = I.docSection({ id: 'a' });
    assert.ok(ro.includes('ส่งตัว &#60;img src=x&#62;') && !ro.includes('<img src=x>') && ro.includes('ผู้ดูแล&#60;b&#62;'), 'escaped');
    assert.ok(ro.includes('id="in-docs"') && ro.includes('data-action="intern-leave-file"') && !ro.includes('intern-doc-del') && !ro.includes('intern-doc-add'), 'read only for everyone but the intern job');
    assert.ok(!ro.includes('อื่น'), 'only this student teacher\'s documents');
    ictx.Store.job = (k) => k === 'intern';
    const ed = I.docSection({ id: 'a' });
    assert.ok(ed.includes('data-action="intern-doc-add"') && ed.includes('data-action="intern-doc-del"'), 'intern job adds / removes');
    ictx.Store.job = () => false; ictx.Store.internDocs = [];
    assert.equal(I.docTitle({ name: 'หนังสือ_ส่งตัว.pdf' }, 'refer'), 'หนังสือ ส่งตัว'); assert.equal(I.docTitle({ name: '.pdf' }, 'refer'), 'เอกสารส่งตัว');
    assert.deepEqual(Object.keys(I.DOC_KIND), (mig.match(/kind in \(([^)]*)\)/) || [])[1].replace(/'/g, '').split(', '), 'kinds = table check');
    assert.ok(/v === 'eval'\) return ttCard\([^\n]*docSection\(x\)/.test(src) && /\$\{docSection\(x\)\}/.test(src), 'นิเทศ view + staff detail page');
    assert.ok(store.includes("'hr_intern_doc_add'") && store.includes("'hr_intern_doc_remove'") && store.includes('/doc-${') && store.includes(".is('removed_at', null)"), 'store');
    assert.ok(mig.includes('security definer set search_path') && /revoke all on function public\.hr_intern_doc_add[^;]*from public, anon/.test(mig) && mig.includes("private.hr_job('intern')") && mig.includes('zz_readonly_guard'), 'database rules');
  });
  test('รหัสสมัคร (19 Dec 2026): codes tab for the intern job, join screen, pending applicants confirmed before check-in; page, store and database agree', () => {
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const mig = fs.readFileSync(new URL('../db/migrations/20261219160000_hr_intern_join.sql', import.meta.url), 'utf8');
    ictx.UI.empty = (t) => '<div class="empty">' + t + '</div>';
    ictx.Store.interns = [{ id: 'p1', join_pending: '2026-12-19T03:00:00Z' }];
    ictx.Store.internCodes = [{ id: 'c1', code: 'ABCD2345', label: 'รุ่น <script>', year: 2569, term: 2, expires_at: '2099-01-01T17:00:00Z', max_uses: 5, used: 1, active: true },
      { id: 'c2', code: 'ZZZZ9999', label: 'เต็ม', expires_at: '2099-01-01T17:00:00Z', max_uses: 2, used: 2, active: true }];
    const h = I.codesTab();
    assert.ok(h.includes('รุ่น &#60;script&#62;') && !h.includes('<script>'), 'escaped');
    assert.ok(h.includes('data-action="intern-code-new"') && h.includes('data-action="intern-code-qr" data-id="c1"') && !h.includes('data-action="intern-code-qr" data-id="c2"'), 'QR only for a usable code');
    assert.ok(h.includes('รอยืนยัน 1 คน'), 'waiting applicants linked');
    assert.deepEqual(['closed', 'expired', 'full', 'open'].map((k) => k), [I.codeState({ active: false }), I.codeState({ active: true, expires_at: '2000-01-01T00:00:00Z' }), I.codeState({ active: true, expires_at: '2099-01-01T00:00:00Z', used: 2, max_uses: 2 }), I.codeState({ active: true, expires_at: '2099-01-01T00:00:00Z', used: 0, max_uses: 2 })].map((s) => s[0]));
    assert.equal(I.expDay({ expires_at: '2026-12-31T17:00:00Z' }), '2026-12-31', 'stored next Bangkok midnight → that day');
    ictx.location = { origin: 'https://x', pathname: '/TK-HR/' }; assert.equal(I.joinUrl('ABCD2345'), 'https://x/TK-HR/#/join?code=ABCD2345');
    assert.ok(I.joinNotice({ join_pending: 'x' }, true).includes('รอเจ้าหน้าที่') && I.joinNotice({}, true) === '', 'own notice');
    assert.ok(/x\.join_pending \? joinNotice\(x, true\) : inPeriod\(x, today\)/.test(src), 'no check-in buttons while waiting');
    ictx.Store.interns = []; ictx.Store.internCodes = [];
    assert.ok(main.includes("/^#\\/join\\b/.test(location.hash)) return joinScreen()") && main.includes('Store.signUpIntern(') && main.includes("hr_join: ok"), 'join screen wired, signs up with the code');
    assert.ok(store.includes("'hr_intern_join_check'") && store.includes("'hr_intern_code_save'") && store.includes("'hr_intern_confirm'") && store.includes('join_pending'), 'store');
    assert.ok(/grant execute on function public\.hr_intern_join_check\(text\) to anon, authenticated/.test(mig) && /revoke all on function public\.hr_intern_code_save\(jsonb\) from public, anon/.test(mig)
      && mig.includes("private.hr_job('intern')") && mig.includes('zz_readonly_guard') && mig.includes('join_pending is not null'), 'database rules (only the check is signed-out)');
  });
  test('back-dated requests in / out only + waiting-requests tab (19 Dec 2026): departure = one อนุมัติ, mentor sees only own, escaped', () => {
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const mig = fs.readFileSync(new URL('../db/migrations/20261219180000_hr_intern_fix_in_out.sql', import.meta.url), 'utf8');
    assert.deepEqual([...I.FIX_NEW], ['in', 'out'], 'the form offers arrival or departure only');
    assert.ok(I.FIX_KIND.both, 'old both rows keep their label');
    const out = I.fixRow({ id: 'f1', kind: 'out', status: 'pending', day: '2026-12-18', out_time: '16:00:00', reason: 'x', files: [] }, true, false);
    assert.ok(out.includes('data-action="intern-fix-present"') && !out.includes('intern-fix-late') && out.includes('intern-fix-reject'), 'departure: one อนุมัติ + ไม่อนุมัติ');
    const inn = I.fixRow({ id: 'f2', kind: 'in', status: 'pending', day: '2026-12-18', in_time: '07:30:00', reason: 'x', files: [] }, true, false);
    assert.ok(inn.includes('intern-fix-present') && inn.includes('intern-fix-late'), 'arrival: มา / สาย');
    ictx.Store.me = { id: 'p0' }; ictx.Store.job = () => false;
    ictx.Store.internLeaves = [{ id: 'l1', intern_id: 'a', kind: 'sick', status: 'pending', start_date: '2026-12-20', end_date: '2026-12-20', reason: 'ป่วย', files: [] }];
    ictx.Store.internFixes = [{ id: 'f3', intern_id: 'a', kind: 'in', status: 'pending', day: '2026-12-18', in_time: '07:30:00', reason: '<b>r</b>', files: [] },
      { id: 'f4', intern_id: 'b', kind: 'out', status: 'pending', day: '2026-12-18', out_time: '16:00:00', reason: 'อื่น', files: [] }];
    const all = [{ id: 'a', first_name: 'เอ <i>', mentor_id: 'p0' }, { id: 'b', first_name: 'บี', mentor_id: 'p9' }];
    assert.equal(I.pendingReqs(all).length, 2, 'only the mentor\'s own student teacher');
    const h = I.reqTab(all);
    assert.ok(h.includes('&#60;b&#62;r&#60;/b&#62;') && h.includes('เอ &#60;i&#62;') && !h.includes('<b>r</b>') && !h.includes('อื่น'), 'escaped, others hidden');
    assert.ok(h.includes('intern-leave-approve') && h.includes('intern-fix-present'), 'approve buttons on the tab');
    ictx.Store.me = null; ictx.Store.internLeaves = []; ictx.Store.internFixes = [];
    assert.ok(store.includes("internReader() { return this.jobs.has('intern'); }"), 'page mirror = intern job only');
    assert.ok(mig.includes("select coalesce(private.hr_job('intern'), false)") && mig.includes("v_kind not in ('in', 'out')") && mig.includes('(intern_id, day, kind) where status'), 'database rules');
  });
  test('intern: weekly logs are gone (16 Dec 2026: the school has none)', () => {
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    for (const t of ['logs(', 'waiting(', 'intern-log', 'intern-review', 'internLogs', 'บันทึกรายสัปดาห์', 'บันทึกที่ส่ง', 'รอตรวจ', 'weekLabel', 'logDialog', 'reviewDialog', "'intern-checkin'"]) assert.ok(!src.includes(t), 'intern.js still has ' + t);
    for (const t of ['hr_intern_logs', 'internLogs', 'internLogSave', 'internReview', 'hr_intern_log_save', 'hr_intern_review']) assert.ok(!store.includes(t), 'store.js still has ' + t);
    assert.equal(I.weeks, undefined); assert.equal(I.monday, undefined);
    assert.ok(src.includes("stat('message-circle-question', 'ข้อความจากนักศึกษา', helpNew, 'เรื่อง', 'amber', 'รอคำตอบ', '#/intern?tab=help', tab === 'help')"), 'staff card for help messages');
    assert.ok(!src.includes('<th>บันทึก</th>') && !/q\.wait|wait: 1|name="wait"/.test(src), 'no log column / wait filter');
  });
  test('intern timetable (17 Dec 2026): TK-Academic style grid, escaped, edit only for the intern job, page / store / database agree', () => {
    const periods = Array.from({ length: 12 }, (_, i) => ({ period: i, starts: '08:00:00', ends: '08:50:00' }));
    const slots = [{ id: 's1', day: 1, period: 1, subject: '<b>x</b>', grade: 1, room: 2, place: '<i>', src: 'a' }, { id: 's2', day: 3, period: 11, subject: 'คาบเย็น', grade: null, room: null, place: null }];
    assert.deepEqual(I.ttUsed(periods, []).map((p) => p.period), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'periods 0–9 always');
    assert.deepEqual(I.ttUsed(periods, slots).map((p) => p.period).slice(-1), [11], 'a used late period shows');
    const tt = { year: 2569, term: 2, periods, slots };
    const view = I.ttHtml(tt, 'i0', false);
    assert.ok(!view.includes('<b>x</b>') && view.includes('&#60;b&#62;x&#60;/b&#62;') && !view.includes('<i>'), 'subject / place escaped');
    assert.ok(view.includes('ม.1/2') && view.includes('data-no-page') && !view.includes('intern-tt-cell'), 'class shown, no edit buttons when viewing');
    const ed = I.ttHtml(tt, 'i0', true);
    assert.equal((ed.match(/data-action="intern-tt-cell"/g) || []).length, 5 * 11, 'every cell of the grid is a button when editing');
    assert.ok(I.ttCard({ id: 'i0' }, tt, true).includes('data-action="intern-tt-pick"') && !I.ttCard({ id: 'i0' }, tt, false).includes('intern-tt-pick'), 'pick button only for editors');
    assert.ok(I.ttCard({ id: 'i0' }, null, false).includes('ยังเปิดตารางสอนไม่ได้'), 'no access / no data = text, not an error');
    assert.ok(I.ttCard({ id: 'i0' }, { ...tt, slots: [] }, false).includes('ยังไม่มีตารางสอน'), 'empty timetable text');
    assert.ok(I.ttCard({ id: 'i0' }, tt, false).includes('ภาคเรียนที่ 2/2569'), 'term in the title');
    const r = I.ttRow(2, 3, { subject: '  ' + 'ก'.repeat(130), grade: 2, room: null, place: 'ห'.repeat(70) }, 'ครู');
    assert.ok(r.grade === null && r.room === null && r.subject.length === 120 && r.place.length === 60 && r.src === 'ครู', 'picked rows pass the database rules');
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    assert.ok(/if \(v === 'eval'\) return ttCard\(x, Store\.internTts\.get\(x\.id\), false\)/.test(src), 'นิเทศ tab of the student teacher shows the timetable (read only)');
    assert.ok(src.includes('ttCard(x, Store.internTts.get(x.id), canTt())'), 'staff detail page shows it, editable for the intern job');
    assert.ok(src.includes("const canTt = () => !Store.isIntern() && Store.job('intern')"), 'the student teacher never edits');
    const mig = fs.readFileSync(new URL('../db/migrations/20261217110000_hr_intern_timetable.sql', import.meta.url), 'utf8');
    for (const fn of ['hr_intern_tt', 'hr_intern_slots_save']) { assert.ok(store.includes("'" + fn + "'"), 'store calls ' + fn); assert.ok(mig.includes('public.' + fn), 'migration has ' + fn); }
    assert.ok(/private\.hr_job\('intern'\)/.test(mig) && /hr_intern_sees/.test(mig), 'database checks the intern job (write) and hr_intern_sees (read)');
    assert.ok(store.includes(".from('tt_slots')") && store.includes(".eq('kind', 'class')"), 'teacher picker reads class periods only');
  });
  test('check-in hours + back-dated requests (17 Dec 2026): arrival 05:00–08:00, departure 15:20–19:00, request with pictures, mentor decides มา / สาย', () => {
    const St = ictx.Store, U = ictx.UI, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    U.empty = (t) => '<div class="empty">' + t + '</div>'; U.refreshIcons = () => {}; U.hydratePhotos = () => {};
    assert.deepEqual([...I.WIN.in], ['05:00', '08:00']); assert.deepEqual([...I.WIN.out], ['15:20', '19:00']);
    assert.deepEqual(['04:59', '05:00', '07:59', '08:00', '08:01'].map((h) => I.inWin('in', h)), [false, true, true, true, false], 'arrival edges');
    assert.deepEqual(['15:19', '15:20', '19:00', '19:01'].map((h) => I.inWin('out', h)), [false, true, true, false], 'departure edges');
    assert.ok(/^\d\d:\d\d$/.test(I.hmNow()), 'Bangkok HH:MM');
    const x = { id: 'i7', first_name: 'ทดสอบ', start_date: '2026-11-01', end_date: '2099-03-01', active: true, mentor_id: 'm7' };
    St.isIntern = () => true; St.intern = x; St.interns = [x]; St.me = null; St.job = () => false; St.internDays = []; St.internLeaves = [];
    let c = I.todayCard(x, '09:10');
    assert.ok(/data-action="intern-in" disabled/.test(c) && c.includes('เปิด 05:00–08:00 น.'), 'arrival closed after 08:00, the hours shown');
    assert.ok(c.includes('data-action="intern-fix-new"'), 'the request button is under today\'s buttons');
    c = I.todayCard(x, '06:30');
    assert.ok(!/data-action="intern-in" disabled/.test(c), 'arrival open at 06:30');
    St.internDays = [{ id: 'd7', intern_id: 'i7', day: today, in_at: today + 'T00:30:00Z', status: null }];
    assert.ok(/data-action="intern-out" disabled/.test(I.todayCard(x, '12:00')) && !/data-action="intern-out" disabled/.test(I.todayCard(x, '15:20')), 'departure only 15:20–19:00');
    St.internFixes = [{ id: 'f1', intern_id: 'i7', day: today, kind: 'both', in_time: '08:25:00', out_time: '16:10:00', reason: 'ลืม<b>', files: ['i7/fix-1765790000000.jpg'], status: 'pending' },
      { id: 'f2', intern_id: 'i7', day: today, kind: 'in', in_time: '08:40:00', out_time: null, reason: 'รถติด', files: [], status: 'approved', decision: 'late', decide_name: 'ครู<i>', decide_at: today + 'T05:00:00Z' },
      { id: 'f3', intern_id: 'other', day: today, kind: 'in', in_time: '07:00:00', reason: 'x', files: [], status: 'pending' }];
    const own = I.fixSection(x, true);
    assert.ok(own.includes('id="in-fix"') && own.includes('ลืม&#60;b&#62;') && !own.includes('ลืม<b>') && own.includes('ครู&#60;i&#62;'), 'escaped');
    assert.ok(own.includes('มา 08:25 น. · กลับ 16:10 น.') && own.includes('อนุมัติแล้ว · สาย'), 'times + decision shown');
    assert.ok(own.includes('data-action="intern-fix-cancel"') && !own.includes('intern-fix-present'), 'the student teacher cancels, never approves');
    assert.ok(own.includes('รถติด') && (own.match(/class="list-row ic-leave"/g) || []).length === 2, 'only own requests (2 of 3)');
    St.isIntern = () => false; St.intern = null; St.me = { id: 'm7' };
    const staff = I.fixSection(x, false);
    for (const a of ['intern-fix-present', 'intern-fix-late', 'intern-fix-reject']) assert.ok(staff.includes('data-action="' + a + '"'), 'mentor gets ' + a);
    assert.ok(!staff.includes('intern-fix-cancel') && !staff.includes('data-action="intern-fix-new"'), 'staff cannot file or cancel');
    St.me = { id: 'zz' }; assert.ok(!I.fixSection(x, false).includes('intern-fix-present'), 'another teacher cannot decide');
    assert.deepEqual({ ...I.fixBounds({ start_date: '2026-12-15', end_date: '2027-01-01' }, '2026-12-17') }, { min: '2026-12-15', max: '2026-12-17' }, 'clipped to the period');
    assert.deepEqual({ ...I.fixBounds({}, '2026-12-17') }, { min: '2026-12-10', max: '2026-12-17' }, '7 days back, not ahead');
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    assert.ok(src.includes("if (v === 'checkin') return IW().reminder(x) + todayCard(x) + fixSection(x, true) + checkinHistory(x, q);"), 'ลงเวลา view lists the requests');
    assert.ok(src.includes('${fixSection(x, false)}'), 'staff detail page lists them');
    assert.ok(!src.includes('ลืมลงเวลาให้แจ้งครูพี่เลี้ยง'), 'old "tell the mentor" text gone');
    const mig = fs.readFileSync(new URL('../db/migrations/20261217130000_hr_intern_checkin_window.sql', import.meta.url), 'utf8');
    assert.ok(mig.includes("not between ''05:00'' and ''08:00''") && mig.includes("not between ''15:20'' and ''19:00''"), 'the database checks the same hours');
    for (const fn of ['hr_intern_fix_save', 'hr_intern_fix_act']) { assert.ok(store.includes("'" + fn + "'"), 'store calls ' + fn); assert.ok(mig.includes('public.' + fn), 'migration has ' + fn); }
    assert.ok(store.includes(".from('hr_intern_fixes')") && store.includes('/fix-${t0 + i}.jpg'), 'store reads the requests and uploads fix-<ms>.jpg');
    St.internFixes = []; St.internDays = []; St.me = null;
  });
  test('intern self views (16 Dec 2026): one screen per tab, score dialog, no weekly logs', () => {
    const St = ictx.Store, U = ictx.UI, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    U.empty = (t) => '<div class="empty">' + t + '</div>'; U.refreshIcons = () => {}; U.hydratePhotos = () => {};
    const x = { id: 'i1', prefix: 'นางสาว', first_name: 'สมหญิง<b>', last_name: 'รักเรียน', nick: 'แพร"', university: 'ม.ตัวอย่าง', major: 'ภาษาไทย', year: 2569, term: 2, start_date: '2026-11-01', end_date: '2099-03-01', active: true, mentor_id: 'm1', mentor_name: 'ครูพี่<i>', supervisor: 'อ.นิเทศ', subjects: 'ไทย ม.1', phone: '0812345678', email: 'a@example.invalid' };
    St.isIntern = () => true; St.intern = x; St.interns = [x]; St.me = null; St.job = () => false; St.people = []; St.internHolidays = [];
    St.internDays = [{ id: 'd1', intern_id: 'i1', day: today, in_at: today + 'T01:00:00Z', out_at: today + 'T09:00:00Z', status: 'present', in_photo: 'i1/in-1765790000000.jpg', in_flag: 'ok', in_dist: 30 }];
    St.internLeaves = [{ id: 'l1', intern_id: 'i1', kind: 'sick', start_date: today, end_date: today, reason: 'ไข้', status: 'pending', files: [] }];
    St.internDeds = [{ id: 'dd1', intern_id: 'i1', points: 2, reason: 'สาย<x>', by_name: 'ครู', at: today + 'T03:00:00Z' }];
    St.internEvals = [{ id: 'e1', intern_id: 'i1', eval_date: today, scores: { trait: 4, know: 4, teach: 4, assess: 4, manage: 4 }, photos: [], by_name: 'ครู', at: today + 'T03:00:00Z' }];
    St.internScores = new Map([['i1', { att: { score: 50 }, ded: { score: 18 }, ev: { score: 24 }, total: 92 }]]); St.internTts = new Map([['i1', { year: 2569, term: 2, periods: [{ period: 1, starts: '08:50', ends: '09:40' }], slots: [{ id: 's1', day: 1, period: 1, subject: 'ไทย<u>', grade: 1, room: 1 }] }]]);
    const home = I.selfView(x, 'home', {});
    for (const t of ['สมหญิง&#60;b&#62;', 'แพร&#34;', 'ครูพี่&#60;i&#62;', 'data-action="intern-score"', 'class="ih-ring"', 'class="card" id="in-help"', '<button class="btn primary" data-action="intern-help">', 'ขอความช่วยเหลือ / ข้อเสนอแนะ', 'ih-hero', '92'])
      assert.ok(home.includes(t), 'home has ' + t);
    assert.ok(home.includes('data-action="intern-photo-view"') && !home.includes('iw-work') && !home.includes('iw-duty'), 'home: tap the picture; help / duties moved to ภาระงานเพิ่มเติม');
    for (const t of ['data-action="intern-photo"', 'in-ded', 'in-leave', 'in-cal', 'บันทึกรายสัปดาห์', 'สมหญิง<b>', 'intern-in']) assert.ok(!home.includes(t), 'home must not have ' + t);
    const ci = I.selfView(x, 'checkin', {});
    for (const t of ['ลงเวลาวันนี้', 'ประวัติการลงเวลา', 'data-action="intern-in"', 'data-action="intern-out"', '<input type="hidden" name="v" value="checkin">', 'name="k"', 'name="from"', 'name="to"']) assert.ok(ci.includes(t), 'checkin has ' + t);
    for (const t of ['in-cal', 'ic-grid', 'in-help', 'intern-score']) assert.ok(!ci.includes(t), 'checkin must not have ' + t);
    const cal = I.selfView(x, 'cal', {});
    for (const t of ['id="in-cal"', 'วันที่มาฝึก', 'id="in-leave"', '#/intern?v=cal&']) assert.ok(cal.includes(t), 'cal has ' + t);
    for (const t of ['บันทึกที่ส่ง', 'รอครูพี่เลี้ยงตรวจ', 'ตรวจแล้ว', 'in-ded', 'ประวัติการลงเวลา']) assert.ok(!cal.includes(t), 'cal must not have ' + t);
    const ev = I.selfView(x, 'eval', {});
    assert.ok(ev.includes('id="in-tt"') && ev.includes('ไทย&#60;u&#62;') && !ev.includes('intern-tt-cell') && !ev.includes('intern-tt-pick'), 'นิเทศ shows the own timetable, read only');
    assert.ok(ev.includes('id="in-eval"') && !ev.includes('in-cal') && !ev.includes('intern-eval-new'), 'eval: read only');
    assert.equal(I.selfView(x, 'zzz', {}), home, 'unknown view = home');
    assert.equal(I.viewOf({ v: 'cal' }), 'cal'); assert.equal(I.viewOf({ v: 'x' }), 'home'); assert.equal(I.viewOf({}), 'home');
    assert.deepEqual(['home', 'checkin', 'cal', 'eval', 'work', 'zzz'].map(I.viewTitle), ['หน้าแรก', 'ลงเวลา', 'ปฏิทิน', 'นิเทศ', 'ภาระงานเพิ่มเติม', 'หน้าแรก']);
    assert.equal(I.viewOf({ v: 'work' }), 'work');
    // the score dialog: ring + the deduction list, read only for the student
    let cfg = null; U.dialog = (c) => { cfg = c; return { form: {} }; };
    ictx.window.Intern.ACTIONS['intern-score']();
    assert.equal(cfg.title, 'คะแนนของฉัน');
    assert.ok(cfg.body.includes('pv-ring') && cfg.body.includes('id="in-ded"') && cfg.body.includes('สาย&#60;x&#62;') && !cfg.body.includes('intern-ded-new') && !cfg.body.includes('intern-ded-cancel'));
    // a brand-new student teacher with nothing yet: calm empty states, never undefined / NaN / null
    const n = { id: 'n0', first_name: 'ใหม่', active: true };
    St.intern = n; St.interns = [n]; St.internDays = []; St.internLeaves = []; St.internDeds = []; St.internEvals = []; St.internScores = new Map();
    for (const v of ['home', 'checkin', 'cal', 'eval']) { const h = I.selfView(n, v, {}); assert.ok(!/undefined|NaN|\bnull\b/.test(h), v + ': ' + (h.match(/.{30}(undefined|NaN|\bnull\b).{30}/) || [''])[0]); }
    cfg = null; ictx.window.Intern.ACTIONS['intern-score']();
    assert.ok(cfg && !/undefined|NaN|\bnull\b/.test(cfg.body) && cfg.body.includes('ยังไม่มีการหักคะแนน'));
    St.isIntern = () => false; St.intern = null; St.internScores = new Map(); St.internDeds = []; St.internEvals = []; St.internLeaves = []; St.internDays = [];
  });
  test('intern check-in history filter', () => {
    assert.deepEqual({ ...I.histRange({}, '2026-12-16') }, { from: '2026-12-01', to: '2026-12-16', k: '' });
    assert.deepEqual({ ...I.histRange({ from: '2026-12-20', to: '2026-12-02' }, '2026-12-16') }, { from: '2026-12-02', to: '2026-12-20', k: '' });
    assert.deepEqual({ ...I.histRange({ from: 'x', to: '2026-13-45', k: 'zz' }, '2026-12-16') }, { from: '2026-12-01', to: '2026-12-16', k: '' });
    assert.equal(I.histRange({ k: 'in' }, '2026-12-16').k, 'in'); assert.equal(I.histRange({ k: 'out' }, '2026-12-16').k, 'out');
    const St = ictx.Store, U = ictx.UI; U.empty = (t) => '<div class="empty">' + t + '</div>';
    const x = { id: 'h1', first_name: 'ก', active: true };
    St.internDays = [{ id: 'a"1', intern_id: 'h1', day: '2026-12-10', in_at: '2026-12-10T01:00:00Z', out_at: '2026-12-10T09:00:00Z', status: 'late', in_photo: 'h1/in-1765790000000.jpg', in_flag: 'ok', in_dist: 20, out_flag: 'check', out_dist: 300 },
      { id: 'a2', intern_id: 'h1', day: '2026-12-03', in_at: '2026-12-03T01:00:00Z', out_at: null, status: null },
      { id: 'a3', intern_id: 'h1', day: '2026-11-20', in_at: '2026-11-20T01:00:00Z', out_at: '2026-11-20T09:00:00Z', status: 'present' },
      { id: 'a4', intern_id: 'other', day: '2026-12-10', in_at: '2026-12-10T01:00:00Z', out_at: null, status: null }];
    const rows = (h) => (h.match(/<tr class="ih-hrow/g) || []).length;
    const all = I.checkinHistory(x, { from: '2026-12-01', to: '2026-12-16' }, '2026-12-16');
    assert.equal(rows(all), 3, 'in + out of the 10th, in of the 3rd; another intern and November left out');
    assert.ok(all.indexOf('2026-12-10') < all.indexOf('2026-12-03'), 'newest first');
    assert.ok(all.includes('พบ 3 รายการ') && all.includes('data-id="a&#34;1"') && all.includes('ตรวจสอบพิกัด') && all.includes('มาสาย') && all.includes('รอเช็ค'));
    assert.equal(rows(I.checkinHistory(x, { k: 'in', from: '2026-12-01', to: '2026-12-16' }, '2026-12-16')), 2, 'arrivals only');
    assert.equal(rows(I.checkinHistory(x, { k: 'out', from: '2026-12-01', to: '2026-12-16' }, '2026-12-16')), 1, 'departures only');
    assert.equal(rows(I.checkinHistory(x, { from: '2026-12-16', to: '2026-11-01' }, '2026-12-16')), 5, 'swapped range still works');
    const none = I.checkinHistory(x, { from: '2026-10-01', to: '2026-10-31' }, '2026-12-16');
    assert.ok(rows(none) === 0 && none.includes('class="empty"') && none.includes('พบ 0 รายการ'));
    St.internDays = [];
  });
  test('intern: in period and term text', () => {
    assert.equal(I.inPeriod({ start_date: '2026-12-01', end_date: '2026-12-31' }, '2026-12-14'), true);
    assert.equal(I.inPeriod({ start_date: '2026-12-15' }, '2026-12-14'), false);
    assert.equal(I.termText({ year: 2569, term: 2 }), '2/2569');
  });
  test('intern report: all / uni tables, one student sheet, same numbers as the score, everything escaped', () => {
    const S = ictx.Store;
    S.internHolidays = [{ day: '2026-12-10', name: 'หยุด<b>' }];
    S.internScores = new Map([['a', { att: { present: 5, late: 1, absent: 1, leave: 2, pending: 1, score: 40.25 }, ded: { points: 3, score: 17 }, ev: { count: 2, score: 25.5 }, total: 82.75 }], ['b', { att: { score: null }, ded: { points: 0, score: 20 }, ev: { count: 0, score: null }, total: 20 }]]);
    S.internDays = [{ intern_id: 'a', day: '2026-12-09', in_at: '2026-12-09T02:00:00Z', out_at: null, status: 'present' }, { intern_id: 'a', day: '2026-12-11', in_at: '2026-12-11T02:00:00Z', out_at: '2026-12-11T09:00:00Z', status: null }];
    S.internDeds = [{ intern_id: 'a', points: 3, reason: '<i>สาย</i>', at: '2026-12-09T03:00:00Z', by_name: 'ครู<b>', cancelled_at: null }, { intern_id: 'a', points: 5, reason: 'ยกเลิกแล้ว', at: '2026-12-09T03:00:00Z', cancelled_at: '2026-12-10T00:00:00Z' }];
    S.internEvals = [{ intern_id: 'a', eval_date: '2026-12-09', scores: { trait: 5, know: 4, teach: 4, assess: 3, manage: 5 }, by_name: 'พี่เลี้ยง', cancelled_at: null }];
    S.people = []; S.internLeaves = [];
    const xs = [{ id: 'a', first_name: '<b>กข</b>', last_name: 'ค', university: 'ม<u>ก</u>', start_date: '2026-12-07', end_date: '2026-12-31', active: true }, { id: 'b', first_name: 'ขข', university: 'มข', active: true }, { id: 'c', first_name: 'คค', university: 'ม<u>ก</u>', active: true }];
    const all = I.reportHtml('all', xs);
    assert.equal((all.match(/<tr><td>\d+<\/td>/g) || []).length, 3, 'one row per student');
    assert.ok(all.includes('40.3') || all.includes('40.2'), 'attendance part') ; assert.ok(all.includes('82.8') || all.includes('82.7'), 'total');
    assert.ok(all.includes('<td>—</td><td>20</td><td>—</td><td><b>20</b>'), 'missing part shown as a dash, not 0');
    const uni = I.reportHtml('uni', xs.filter((x) => x.university === 'ม<u>ก</u>'));
    assert.equal((uni.match(/<tr><td>\d+<\/td>/g) || []).length, 2); assert.ok(!uni.includes('ขข'));
    const one = I.reportHtml('one', [xs[0]]);
    assert.ok(one.includes('ครูพี่เลี้ยง') && one.includes('ผู้รับผิดชอบงานฝึกประสบการณ์วิชาชีพ'), 'two signature lines');
    assert.ok(one.includes('<td>5</td><td>1</td><td>1</td><td>2</td><td>1</td>'), 'counts from the score');
    assert.ok(one.includes('ธันวาคม') && one.includes('หยุด&#60;b&#62;') && !one.includes('สัปดาห์') && one.includes('<h3>8. รายละเอียดการลงเวลา</h3>'));
    assert.ok(one.includes('&#60;i&#62;สาย') && !one.includes('ยกเลิกแล้ว') && one.includes('ยังประเมินไม่ครบ 2 ครั้ง'));
    for (const h of [all, uni, one]) assert.ok(!/<(b|u|i)>[^<]*(กข|ก<|สาย|พี่)/.test(h.replace(/<b>(\d|—)/g, '')) && !h.includes('<b>กข') && !h.includes('<u>ก') && !h.includes('<i>สาย') && !h.includes('ครู<b>'), 'hostile text escaped');
    const sh = I.reportSheets('one', [xs[0]]);
    assert.deepEqual(Object.keys(sh), ['สรุป', 'การลงเวลา', 'การหักคะแนน', 'การประเมิน']);
    assert.equal(sh['การหักคะแนน'].length, 2); assert.equal(sh['การลงเวลา'].find((r) => r[0] === '2026-12-10')[1], 'วันหยุด · หยุด<b>');
    assert.equal(Object.keys(I.reportSheets('all', xs)).length, 1); assert.equal(I.reportSheets('all', xs)['คะแนน'].length, 4);
    // Excel deduction date = the Bangkok date (UTC 20:30 on the 15th is the 16th in Bangkok)
    S.internDeds = [{ intern_id: 'a', points: 1, reason: 'x', at: '2026-12-15T20:30:00Z', by_name: 'ก', cancelled_at: null }];
    assert.equal(I.reportSheets('one', [xs[0]])['การหักคะแนน'][1][0], '2026-12-16');
    // workdays nobody recorded: Mon–Fri 7–16 Dec minus the 10 Dec holiday = 7, minus the two live days (9, 11) = 5; the end date caps it
    assert.equal(I.unrecorded(xs[0], '2026-12-16'), 5);
    assert.equal(I.unrecorded({ ...xs[0], end_date: '2026-12-09' }, '2026-12-16'), 2);
    assert.equal(I.unrecorded({ id: 'a' }, '2026-12-16'), 0);
    assert.ok(one.includes('<th>ยังไม่บันทึก</th>') && sh['สรุป'][3].includes('ยังไม่บันทึก') && sh['สรุป'][4].length === 6);
  });
  test('intern: every database value in intern.js goes through esc()', () => {
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    const raw = src.match(/\$\{(?:x|l|d)\.(?:first_name|last_name|nick|university|major|supervisor|subjects|email|taught|problems|learned|review_note|review_name|ok_name)\}/g);
    assert.equal(raw, null, 'unescaped: ' + raw);
  });
  test('intern check-in: place badge, map link only from numbers, picture cell', () => {
    assert.ok(I.flagBadge('ok', 120).includes('ในพื้นที่') && I.flagBadge('ok', 120).includes('120'));
    assert.ok(I.flagBadge('check', 260).includes('ตรวจสอบพิกัด'));
    assert.ok(!I.flagBadge('nogeo', 5).includes(' ม.'), 'no distance without an area');
    assert.equal(I.flagBadge(null), '');
    assert.ok(!I.flagBadge('<b>', 1).includes('<b>'), 'unknown flag text is never shown raw');
    assert.equal(I.mapUrl(14.07, 100.61), 'https://www.google.com/maps?q=14.07,100.61');
    assert.equal(I.mapUrl('javascript:alert(1)', 1), '');
    assert.equal(I.mapUrl(null, null), '');
    const cell = I.dayCell({ id: 'd"1', in_at: '2026-12-16T01:00:00Z', in_photo: 'i0/in-1765790000000.jpg', in_flag: 'ok', in_dist: 40 }, 'in');
    assert.ok(cell.includes('data-pic="hr-intern:i0/in-1765790000000.jpg"') && cell.includes('data-id="d&#34;1"') && cell.includes('intern-day-view'));
    assert.equal(I.dayCell({ in_at: null }, 'in'), '—');
  });
  test('intern check-in: page, store and database agree (picture required, path, flags, old 1-argument check-in gone)', () => {
    const mig = fs.readFileSync(new URL('../db/migrations/20261215150000_hr_intern_checkin.sql', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    assert.ok(mig.includes('drop function public.hr_intern_check(text);') && mig.includes("raise exception 'ถ่ายรูปจากกล้องก่อนลงเวลา'"));
    assert.ok(store.includes("`${this.intern.id}/${kind}-${Date.now()}.jpg`") && mig.includes("'/(in|out)-[0-9]{10,14}\\.jpg$'"), 'upload path matches the storage rule');
    assert.ok(store.includes("sb.storage.from('hr-intern').upload") && store.includes("p: { photo: path"));
    for (const k of ['ok', 'check', 'nogeo']) assert.ok(mig.includes("'" + k + "'") && src.includes(k + ': ['), 'flag ' + k);
    assert.ok((src.match(/type="file"[^>]*/g) || []).every((t) => /accept="\.xlsx,\.xls,\.csv"/.test(t) || /id="ic-prof-file"/.test(t) || /id="lv-files"/.test(t) || /id="ev-files"/.test(t) || /id="nw-file"/.test(t) || /id="fx-files"/.test(t) || /id="doc-files"/.test(t)), 'file inputs = the Excel import, the profile picture, the leave attachment, the evaluation photos, the announcement picture , the back-dated check-in evidence and the student teacher documents only: check-in pictures come from the live camera');
    assert.ok(src.includes('getUserMedia') && src.includes('enableHighAccuracy: true'));
  });
  test('intern import: pasted lines with -, | or tab, header line skipped', () => {
    const a = I.parseText('คำนำหน้า-ชื่อ-นามสกุล\nนางสาว-สมหญิง-รักเรียน-แพร\n\nนาย|สมชาย|ใจดี||a-b@x.com\nนาย\tเอก\tทดสอบ');
    assert.equal(a.length, 3);
    assert.deepEqual([a[0].prefix, a[0].first_name, a[0].last_name, a[0].nick, a[0].row], ['นางสาว', 'สมหญิง', 'รักเรียน', 'แพร', 2]);
    assert.equal(a[1].email, 'a-b@x.com', '| keeps a dash inside a field');
    assert.equal(a[2].last_name, 'ทดสอบ');
    assert.equal(I.IMPORT.length, 15);
  });
  test('intern import: Excel headers by name, full-name column, Excel date numbers', () => {
    const rows = I.parseSheet([['รายชื่อนักศึกษา'], ['ชื่อ - สกุล', 'อีเมล์', 'เบอร์โทรศัพท์', 'วันเริ่มฝึก', 'ครูพี่เลี้ยง'], ['น.ส.สมหญิง รักเรียน', 'S@X.com', '812345678', '46329', 'สมชาย ใจดี'], ['', '', '', '', '']]);
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].prefix, rows[0].first_name, rows[0].last_name, rows[0].row], ['นางสาว', 'สมหญิง', 'รักเรียน', 3]);
    const c = I.checkImport(rows, [], [{ prefix: 'นาย', first_name: 'สมชาย', last_name: 'ใจดี', active: true }]);
    assert.equal(c.rows.length, 1);
    assert.deepEqual([c.rows[0].email, c.rows[0].phone, c.rows[0].start_date, c.rows[0].mentorOk], ['s@x.com', '0812345678', '2026-11-03', true]);
    assert.throws(() => I.parseSheet([['a', 'b']]));
  });
  test('intern import: every reason a row is skipped, years in ค.ศ. become พ.ศ.', () => {
    const list = [
      { row: 1, first_name: 'ดี', last_name: 'หนึ่ง', year: '2026', term: '2', start_date: '3/11/2569', end_date: '26/2/2570', mentor: 'ไม่มี คนนี้' },
      { row: 2, first_name: '' }, { row: 3, first_name: 'ก', email: 'abc' }, { row: 4, first_name: 'ข', phone: '123' },
      { row: 5, first_name: 'ค', year: '1999' }, { row: 6, first_name: 'ง', term: '3' }, { row: 7, first_name: 'จ', start_date: '31/2/2569' },
      { row: 8, first_name: 'ฉ', start_date: '1/2/2570', end_date: '1/1/2570' }, { row: 9, first_name: 'ดี', last_name: 'หนึ่ง' },
      { row: 10, first_name: 'เก่า', last_name: 'คนเดิม' }, { row: 11, first_name: 'นางสาวแพร', last_name: 'ใหม่' }];
    const c = I.checkImport(list, [{ first_name: 'เก่า', last_name: 'คนเดิม' }], []);
    assert.deepEqual(Array.from(c.problems.map((p) => p.row)), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(c.rows[0].year, '2569');
    assert.equal(c.rows[0].start_date, '2026-11-03');
    assert.equal(c.rows[0].mentorOk, false);
    assert.deepEqual([c.rows[1].prefix, c.rows[1].first_name], ['นางสาว', 'แพร'], 'title written with the name is split off');
  });
  test('intern import: page, store and database agree (job check, 200 a call, function name)', () => {
    const mig = fs.readFileSync(new URL('../db/migrations/20261216090000_hr_intern_import.sql', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    assert.ok(mig.includes("private.hr_job('intern')") && mig.includes('not between 1 and 200') && mig.includes('revoke all on function public.hr_intern_import(jsonb) from public, anon'));
    assert.ok(store.includes("sb.rpc('hr_intern_import', { p_rows: rows.slice(i, i + 200) })"));
    for (const [k] of I.IMPORT) if (k !== 'mentor') assert.ok(mig.includes("'" + k + "'"), 'database reads ' + k);
    assert.ok(mig.includes("e ->> 'mentor'"));
  });
  test('intern calendar (16 Dec 2026): month grid, weekends, only marked days are buttons, bad month = this month', () => {
    const h = I.calHtml('2026-12', '#/intern?', (k) => (k === '2026-12-15' ? { cls: 'ok', sub: '3 <คน>', label: 'ม"า', attrs: 'data-action="intern-day-view" data-id="d1"' } : {}), 'L', 'ปฏิทิน<x>');
    assert.equal((h.match(/class="ic-day[ "]/g) || []).length, 33); // 31 days + 2 blanks
    assert.equal((h.match(/ic-day blank/g) || []).length, 2); // 1 Dec 2026 = Tuesday
    assert.equal((h.match(/<button type="button" class="ic-day/g) || []).length, 1);
    assert.ok(h.includes('ic-day has ok') && h.includes('aria-label="') && !h.includes('ม"า') && !h.includes('<คน>') && !h.includes('<x>'), 'label, count and title escaped');
    assert.ok(/ic-day( has \w+)? we/.test(h) && h.includes('m=2026-11') && h.includes('m=2027-01'));
    assert.equal((h.match(/ic-wd we/g) || []).length, 2, 'Sunday and Saturday names marked');
    assert.equal(I.monthOf({ m: '2026-13' }).length, 7); assert.equal(I.monthOf({ m: '2026-02' }), '2026-02');
    assert.equal(I.shiftM('2026-01', -1), '2025-12');
    const x = { active: true, start_date: '2026-12-01', end_date: '2026-12-31' };
    assert.ok(I.expected(x, '2026-12-15') && !I.expected(x, '2026-12-13') && !I.expected({ ...x, active: false }, '2026-12-15') && !I.expected(x, '2026-11-30'));
  });
  test('intern load: every read is sent once (hr_interns select, holidays rpc, scores rpc, leaves, deductions and evaluations selects)', async () => {
    const calls = {};
    const hit = (k) => { calls[k] = (calls[k] || 0) + 1; };
    // thenable builder like supabase-js: a request is sent on every .then
    const builder = (k, data) => { const b = { select: () => b, order: () => b, limit: () => b, then: (res, rej) => { hit(k); return Promise.resolve({ data, error: null }).then(res, rej); } }; return b; };
    const sbx = { auth: { onAuthStateChange() {} }, from: (t) => builder(t, t === 'hr_interns' ? [{ id: 'i1', start_date: '2026-12-01', end_date: '2027-03-01' }] : t === 'hr_intern_leaves' ? [{ id: 'l1', intern_id: 'i1', status: 'pending' }] : t === 'hr_intern_deductions' ? [{ id: 'd1' }, { id: 'd2' }] : t === 'hr_intern_evals' ? [{ id: 'e1' }] : []),
      rpc: (n) => builder('rpc:' + n, n === 'hr_intern_scores' ? [{ intern_id: 'i1', score: { total: 50 } }] : n === 'hr_intern_holidays' ? [{ day: '2026-12-10', name: 'x' }] : null) };
    const sctx = { console, Intl, window: { supabase: { createClient: () => sbx } }, SA_CONFIG: { supabaseUrl: 'u', supabaseKey: 'k' }, location: { hash: '', search: '' },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout, clearTimeout };
    vm.createContext(sctx);
    vm.runInContext(store, sctx);
    const St = sctx.window.Store;
    await St.loadInterns(true);
    assert.equal(calls.hr_interns, 1); assert.equal(calls['rpc:hr_intern_holidays'], 1); assert.equal(calls['rpc:hr_intern_scores'], 1);
    assert.equal(calls.hr_intern_days, 1); assert.equal(calls.hr_intern_logs ?? 0, 0, 'weekly logs are no longer read'); assert.equal(calls.hr_intern_leaves, 1); assert.equal(St.internLeaves.length, 1);
    assert.equal(calls.hr_intern_deductions, 1); assert.equal(calls.hr_intern_evals, 1); assert.equal(St.internDeds.length, 2); assert.equal(St.internEvals.length, 1);
    // more than 3 files: refused before anything is uploaded
    St.intern = { id: 'i1' }; sctx.window.UI = { shrinkImage: async (f) => f };
    await assert.rejects(() => St.internLeaveSave({ kind: 'sick' }, [{}, {}, {}, {}]), /ไม่เกิน 3 ไฟล์/);
    await assert.rejects(() => St.internLeaveSave({ kind: 'sick' }, [{ type: 'text/plain', size: 1 }]), /รูปภาพหรือ PDF/);
    await assert.rejects(() => St.internLeaveSave({ kind: 'sick' }, [{ type: 'application/pdf', size: 6 * 1024 * 1024 }]), /5 MB/);
    assert.equal(St.internHolidays.length, 1); assert.equal(St.internScores.get('i1').total, 50);
  });
  test('intern rights, holidays and score ring (16 Dec 2026)', () => {
    const St = ictx.Store, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    const yest = new Date(today + 'T00:00:00Z'); yest.setUTCDate(yest.getUTCDate() - 1); const y = yest.toISOString().slice(0, 10);
    const tom = new Date(today + 'T00:00:00Z'); tom.setUTCDate(tom.getUTCDate() + 1); const t2 = tom.toISOString().slice(0, 10);
    const x = { id: 'i1', active: true, mentor_id: 'm1', start_date: '2026-12-01', end_date: '2027-12-31' };
    St.me = { id: 'm1' }; St.job = () => false;
    assert.ok(I.canDecide(x, today) && !I.canDecide(x, y) && !I.canDecide(x, t2), 'mentor: today only');
    assert.ok(!I.canDecide({ ...x, mentor_id: 'other' }, today), 'not a mentee');
    St.job = (k) => k === 'intern';
    assert.ok(I.canDecide(x, y) && I.canDecide({ ...x, mentor_id: 'other' }, today) && !I.canDecide(x, t2), 'job: any day up to today, never a future day');
    St.job = () => false; St.isIntern = () => true;
    assert.ok(!I.canDecide(x, today), 'a student teacher never decides'); St.isIntern = () => false;
    St.internHolidays = [{ day: '2026-12-10', name: 'วัน<หยุด>' }]; St.internDays = [];
    assert.equal(I.isHoliday('2026-12-10'), 'วัน<หยุด>'); assert.equal(I.isHoliday('2026-12-11'), null);
    assert.ok(!I.expected(x, '2026-12-10'), 'no "not checked in" on a holiday');
    St.job = () => true;
    const h = I.ownCal(x, '2026-12', '#/intern?', true);
    assert.ok(h.includes('ic-day has hol') && h.includes('วัน&#60;หยุด&#62;') && !h.includes('วัน<หยุด>'), 'holiday cell, escaped');
    const cell = h.match(/<span class="ic-day has hol[^>]*>[\s\S]*?<\/span>/)[0];
    assert.ok(!cell.includes('<button') && !cell.includes('has wait'), 'holiday: no button, not yellow');
    St.job = () => false; St.internHolidays = [];
    const r = I.scoreRing({ total: 76.42, att: { score: 40.2 }, ded: { score: 17 }, ev: { score: null } });
    assert.ok(r.includes('76.4') && r.includes('การมาปฏิบัติงาน') && r.includes('คะแนนพฤติกรรม') && r.includes('การประเมิน / นิเทศ') && r.includes('40.2 / 50') && r.includes('17 / 20') && r.includes('ยังไม่มี'));
    const n = I.scoreRing(null); assert.ok(n.includes('>—<') && n.includes('ยังไม่มี'));
    // colour is relative to the parts that exist (finding 1): a new student teacher (only the deduction part) is not red
    const fresh = I.scoreRing({ total: 20, att: { score: null }, ded: { score: 20 }, ev: { score: null } });
    assert.ok(fresh.includes('lv-good') && !fresh.includes('lv-risk') && fresh.includes('คะแนนยังไม่ครบทุกส่วน') && fresh.includes('>20<'));
    const perfect = I.scoreRing({ total: 70, att: { score: 50 }, ded: { score: 20 }, ev: { score: null } });
    assert.ok(perfect.includes('lv-good') && perfect.includes('คะแนนยังไม่ครบทุกส่วน'));
    assert.ok(I.scoreRing({ total: 30, att: { score: 10 }, ded: { score: 20 }, ev: { score: null } }).includes('lv-risk'));
    const done = I.scoreRing({ total: 90, att: { score: 45 }, ded: { score: 18 }, ev: { score: 27 } });
    assert.ok(done.includes('lv-good') && !done.includes('คะแนนยังไม่ครบทุกส่วน'));
  });
  test('intern leave requests (16 Dec 2026): dialog, bounds, escaped list, rights, page / store / database agree', async () => {
    const St = ictx.Store, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    const add = (n) => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const x = { id: 'i1', active: true, mentor_id: 'm1', start_date: add(-3), end_date: add(10) };
    let cfg = null; const U = ictx.UI; U.dialog = (c) => { cfg = c; return { form: { querySelector: () => ({ addEventListener() {} }) } }; }; U.empty = (t) => 'EMPTY ' + t; U.refreshIcons = () => {}; U.hydratePhotos = () => {};
    const b = I.leaveBounds(x); assert.equal(b.min, add(-3)); assert.equal(b.max, add(10));
    const b2 = I.leaveBounds({ start_date: add(-100), end_date: add(100) }); assert.equal(b2.min, add(-7)); assert.equal(b2.max, add(30));
    St.intern = x; ictx.window.Intern.ACTIONS['intern-leave-new']();
    const body = cfg.body;
    assert.ok(body.includes('name="kind" value="sick"') && body.includes('name="kind" value="personal"') && body.includes('type="file"') && body.includes('accept="image/*,application/pdf"') && body.includes('multiple') && body.includes('maxlength="500"'));
    assert.equal((body.match(new RegExp('min="' + add(-3) + '" max="' + add(10) + '"', 'g')) || []).length, 2, 'from / to bounds');
    St.internLeaves = [{ id: 'l"1', intern_id: 'i1', kind: 'sick', start_date: today, end_date: today, reason: 'ไข้ <b>สูง</b>', status: 'pending', files: ['i1/leave-1765790000000.jpg', 'i1/leave-1765790000001.pdf'], decide_name: 'ครู<x>', decide_note: 'ข้อความ<i>' }];
    St.me = { id: 'm1' }; St.job = () => false; St.isIntern = () => false;
    let h = I.leaveSection(x, false);
    assert.ok(h.includes('id="in-leave"') && h.includes('ไข้ &#60;b&#62;สูง&#60;/b&#62;') && !h.includes('<b>สูง') && h.includes('ครู&#60;x&#62;') && h.includes('data-id="l&#34;1"'), 'escaped');
    assert.ok(h.includes('intern-leave-approve') && h.includes('intern-leave-reject') && !h.includes('intern-leave-cancel') && !h.includes('intern-leave-new'), 'mentor: decide buttons only');
    assert.ok(h.includes('data-pic="hr-intern:i1/leave-1765790000000.jpg"') && h.includes('PDF 2') && h.includes('data-path="i1/leave-1765790000001.pdf"'), 'jpg as picture, pdf as link');
    St.me = { id: 'other' }; h = I.leaveSection(x, false);
    assert.ok(!h.includes('intern-leave-approve') && !h.includes('intern-leave-reject'), 'another reader: read only');
    St.job = (k) => k === 'intern'; h = I.leaveSection(x, false); assert.ok(h.includes('intern-leave-approve'), 'job decides');
    St.job = () => false; St.isIntern = () => true; h = I.leaveSection(x, true);
    assert.ok(h.includes('intern-leave-new') && h.includes('intern-leave-cancel') && !h.includes('intern-leave-approve'), 'student teacher: file + cancel own pending');
    assert.ok(h.includes('data-action="intern-leave-edit"'), 'student teacher: edit own pending');
    // edit: same dialog prefilled; kept files are sent with the new ones (the full list) and the id
    const pend = St.internLeaves[0];
    const box = { innerHTML: '', addEventListener() {} };
    U.dialog = (c) => { cfg = c; return { form: { querySelector: (q) => (q === '#lv-kept' ? box : { addEventListener() {} }) } }; };
    ictx.window.Intern.ACTIONS['intern-leave-edit']({ dataset: { id: pend.id } });
    assert.ok(cfg.title === 'แก้ไขคำขอลา' && cfg.body.includes('value="sick" checked') && cfg.body.includes(`value="${today}"`) && cfg.body.includes('ไข้ &#60;b&#62;สูง&#60;/b&#62;</textarea>'), 'prefilled, escaped');
    assert.ok(box.innerHTML.includes('data-rm="0"') && box.innerHTML.includes('data-rm="1"') && box.innerHTML.includes('PDF 2'), 'kept files listed with remove');
    let sent = null; const save0 = St.internLeaveSave; St.internLeaveSave = async (p, f) => { sent = { p, f }; };
    const app0 = ictx.App; ictx.window.App = ictx.App = { render() {} };
    await cfg.onSubmit({ kind: 'personal', start_date: today, end_date: today, reason: ' ใหม่ ' }, { querySelector: () => ({ files: [] }) });
      assert.equal(sent.p.id, pend.id); assert.deepEqual(Array.from(sent.p.files), pend.files); assert.equal(sent.p.reason, 'ใหม่'); assert.equal(sent.p.kind, 'personal');
      St.internLeaveSave = save0; ictx.window.App = ictx.App = app0;
      St.internLeaves = [{ ...pend, status: 'approved' }]; h = I.leaveSection(x, true); assert.ok(!h.includes('intern-leave-cancel') && !h.includes('intern-leave-edit') && h.includes('อนุมัติแล้ว'));
    St.isIntern = () => false; St.internLeaves = [];
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8'), store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const mig = fs.readFileSync(new URL('../db/migrations/20261216200000_hr_intern_leave.sql', import.meta.url), 'utf8');
    assert.ok(store.includes("sb.rpc('hr_intern_leave_save', { p: { ...p, files: kept.concat(paths) } })") && store.includes("sb.rpc('hr_intern_leave_act', { p_id: id, p_action: action, p_note: note || null })") && store.includes("upload(path, blob, { contentType: pdf ? 'application/pdf' : 'image/jpeg' })"));
    assert.ok(store.includes("`${this.intern.id}/leave-${t0 + i}.${pdf ? 'pdf' : 'jpg'}`") && mig.includes('leave-[0-9]{10,14}'), 'upload path matches the storage rule');
    assert.ok(mig.includes('revoke all on function public.hr_intern_leave_save(jsonb) from public, anon') && mig.includes("'approve', 'reject', 'cancel'"));
    assert.ok(src.includes("q.leave !== '1'") && src.includes("'#/intern?tab=req', tab === 'req'"), 'pending-request card opens the waiting-requests tab (19 Dec 2026)');
  });
  test('intern deductions and evaluations (16 Dec 2026): dialogs, list, rights, full photo list on edit, page / store / database agree', async () => {
    const St = ictx.Store, U = ictx.UI, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    const x = { id: 'i1', first_name: 'ก', last_name: 'ข', active: true, mentor_id: 'm1', start_date: '2026-11-01', end_date: '2027-03-01' };
    let cfg = null, clickCb = null; const saved = {}, form = { querySelector: () => ({ addEventListener: (ev, cb) => { if (ev === 'click') clickCb = cb; }, files: [], set innerHTML(v) { saved.kept = v; } }) };
    U.dialog = (c) => { cfg = c; return { form }; }; U.empty = (t) => 'EMPTY ' + t; U.refreshIcons = () => {}; U.hydratePhotos = () => {};
    St.interns = [x]; St.me = { id: 'm1' }; St.profile = { id: 'u1' }; St.job = () => false; St.isIntern = () => false;
    St.internDeds = [{ id: 'd"1', intern_id: 'i1', points: 3, reason: 'สาย <b>มาก</b>', by_name: 'ครู<x>', at: '2026-12-10T03:00:00Z' },
      { id: 'd2', intern_id: 'i1', points: 2, reason: 'ผิด', by_name: 'ก', at: '2026-12-09T03:00:00Z', cancelled_at: '2026-12-10T03:00:00Z', cancelled_name: 'ผู้ยกเลิก<i>' }];
    St.internEvals = [{ id: 'e1', intern_id: 'i1', eval_date: '2026-12-05', scores: { trait: 4, know: 5, teach: 3, assess: 4, manage: 4 }, note: 'ดี <u>มาก</u>', photos: ['i1/eval-1765790000000.jpg', 'i1/eval-1765790000001.jpg'], by_user: 'u1', by_name: 'ครู<y>', at: '2026-12-06T03:00:00Z' },
      { id: 'e2', intern_id: 'i1', eval_date: '2026-12-01', scores: { trait: 1, know: 1, teach: 1, assess: 1, manage: 1 }, photos: [], by_user: 'u2', by_name: 'ก', at: '2026-12-02T03:00:00Z', cancelled_at: '2026-12-03T03:00:00Z', cancelled_name: 'ข' }];
    // lists: escaped, struck through, n / 5 + warning below 2 active, buttons per right
    let d = I.dedSection(x), e = I.evalSection(x);
    assert.ok(d.includes('id="in-ded"') && d.includes('สาย &#60;b&#62;มาก&#60;/b&#62;') && !d.includes('<b>มาก') && d.includes('ครู&#60;x&#62;') && d.includes('is-cancelled') && d.includes('ผู้ยกเลิก&#60;i&#62;') && d.includes('−3 / 20'), 'deductions escaped, cancelled shown');
    assert.ok(e.includes('id="in-eval"') && e.includes('>1 / 5<') && e.includes('ยังประเมินไม่ครบ 2 ครั้ง') && e.includes('20 / 25') && e.includes('ดี &#60;u&#62;มาก') && e.includes('ครู&#60;y&#62;') && e.includes('is-cancelled') && e.includes('data-pic="hr-intern:i1/eval-1765790000001.jpg"'), 'evaluations');
    assert.ok(d.includes('intern-ded-new') && !d.includes('intern-ded-cancel'), 'mentor deducts, cannot cancel a deduction');
    assert.ok(e.includes('intern-eval-new') && e.includes('intern-eval-edit') && e.includes('data-action="intern-eval-cancel" data-id="e1"') && !e.includes('data-action="intern-eval-edit" data-id="e2"') && !e.includes('data-action="intern-eval-cancel" data-id="e2"'), 'recorder edits / cancels own, not the cancelled one');
    St.profile = { id: 'u9' }; e = I.evalSection(x); assert.ok(!e.includes('intern-eval-edit') && !e.includes('intern-eval-cancel') && e.includes('intern-eval-new'), 'another mentor-of-intern: no edit / cancel of someone else\'s evaluation');
    St.profile = { id: 'u1' }; St.me = { id: 'other' }; e = I.evalSection(x); d = I.dedSection(x);
    assert.ok(!e.includes('intern-eval-new') && !e.includes('intern-eval-edit') && e.includes('data-action="intern-eval-cancel" data-id="e1"') && !d.includes('intern-ded-new'), 'no longer the mentor: cannot add or edit (database), recorder may still cancel');
    St.job = (k) => k === 'intern'; e = I.evalSection(x); d = I.dedSection(x);
    assert.ok(e.includes('intern-eval-edit" data-id="e1"') && e.includes('intern-eval-cancel" data-id="e1"') && d.includes('data-action="intern-ded-cancel" data-id="d&#34;1"') && !d.includes('data-id="d2"><'), 'job: edit / cancel everything active, cancel a deduction');
    assert.ok(!d.includes('intern-ded-cancel" data-id="d2"'), 'a cancelled deduction has no cancel button');
    St.job = () => false; St.isIntern = () => true; St.me = null;
    d = I.dedSection(x); e = I.evalSection(x); assert.ok(!/intern-(ded|eval)-(new|edit|cancel)/.test(d + e) && d.includes('สาย') && e.includes('20 / 25'), 'student teacher: read only');
    St.isIntern = () => false; St.me = { id: 'm1' };
    // five active: no new button
    const five = Array.from({ length: 5 }, (_, i) => ({ id: 'v' + i, intern_id: 'i1', eval_date: '2026-12-05', scores: { trait: 5, know: 5, teach: 5, assess: 5, manage: 5 }, photos: [], by_user: 'u1', by_name: 'ก', at: '2026-12-06T03:00:00Z' }));
    St.internEvals = five; e = I.evalSection(x); assert.ok(!e.includes('intern-eval-new') && e.includes('5 / 5') && !e.includes('ยังประเมินไม่ครบ'), 'six refused: button gone at 5');
    St.internEvals = [];
    // deduction dialog: points 1-5 radios (required), reason required, max 300
    ictx.window.Intern.ACTIONS['intern-ded-new']({ dataset: { intern: 'i1' } });
    const b = cfg.body;
    assert.equal((b.match(/name="points" value="[1-5]" required/g) || []).length, 5, 'points 1-5 required'); assert.ok(b.includes('name="reason" required maxlength="300"'));
    const calls = []; St.internDeduct = async (...a) => { calls.push(a); }; ictx.window.App = ictx.App = { render() {} };
    await assert.rejects(() => cfg.onSubmit({ points: '', reason: 'x' }), /1–5/); await assert.rejects(() => cfg.onSubmit({ points: '6', reason: 'x' }), /1–5/); await assert.rejects(() => cfg.onSubmit({ points: '2', reason: '  ' }), /เหตุผล/);
    await cfg.onSubmit({ points: '4', reason: ' สาย ' }); assert.deepEqual(calls[0], ['i1', 4, 'สาย']);
    // evaluation dialog: 5 groups of radios 1-5 required, date bounds, photos
    ictx.window.Intern.ACTIONS['intern-eval-new']({ dataset: { intern: 'i1' } });
    const eb = cfg.body;
    for (const [k, t] of I.EVAL_ITEMS) { assert.equal((eb.match(new RegExp('name="s_' + k + '" value="[1-5]" required', 'g')) || []).length, 5, k); assert.ok(eb.includes(t)); }
    assert.ok(eb.includes('min="2026-11-01" max="' + today + '"') && eb.includes('maxlength="1000"') && eb.includes('type="file"') && eb.includes('accept="image/*"') && eb.includes('multiple'));
    const all = { s_trait: '5', s_know: '4', s_teach: '3', s_assess: '2', s_manage: '1', eval_date: today, note: ' ดี ' }, sent = []; St.internEvalSave = async (p, f) => { sent.push([p, f]); };
    await assert.rejects(() => cfg.onSubmit({ ...all, s_manage: '' }, form), /ครบ 5 ด้าน/); await assert.rejects(() => cfg.onSubmit({ ...all, eval_date: '2026-10-01' }, form), /วันที่ประเมิน/); await assert.rejects(() => cfg.onSubmit({ ...all, eval_date: '2999-01-01' }, form), /วันที่ประเมิน/);
    await cfg.onSubmit(all, form); assert.deepEqual(JSON.parse(JSON.stringify(sent[0][0])), { intern_id: 'i1', eval_date: today, scores: { trait: 5, know: 4, teach: 3, assess: 2, manage: 1 }, note: 'ดี', photos: [] });
    // edit: prefilled, full photo list sent, a removed photo is left out
    St.internEvals = [{ id: 'e1', intern_id: 'i1', eval_date: '2026-12-05', scores: { trait: 4, know: 5, teach: 3, assess: 4, manage: 4 }, note: 'ดี', photos: ['i1/eval-1765790000000.jpg', 'i1/eval-1765790000001.jpg'], by_user: 'u1', by_name: 'ก', at: '2026-12-06T03:00:00Z' }];
    ictx.window.Intern.ACTIONS['intern-eval-edit']({ dataset: { id: 'e1' } });
    assert.ok(cfg.body.includes('name="s_know" value="5" required checked') && cfg.body.includes('value="2026-12-05"') && saved.kept.includes('i1/eval-1765790000001.jpg') && saved.kept.includes('data-rm="1"'));
    await cfg.onSubmit({ ...all, eval_date: '2026-12-05' }, form); assert.equal(sent[1][0].id, 'e1'); assert.deepEqual(Array.from(sent[1][0].photos), ['i1/eval-1765790000000.jpg', 'i1/eval-1765790000001.jpg'], 'the full list');
    clickCb({ target: { closest: () => ({ dataset: { rm: '0' } }) } }); await cfg.onSubmit({ ...all, eval_date: '2026-12-05' }, form); assert.deepEqual(Array.from(sent[2][0].photos), ['i1/eval-1765790000001.jpg'], 'removed one left out');
    St.profile = { id: 'u9' }; cfg = null; ictx.window.Intern.ACTIONS['intern-eval-edit']({ dataset: { id: 'e1' } }); assert.equal(cfg, null, 'not the recorder: no dialog');
    St.internEvals = []; St.internDeds = [];
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8'), store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const mig = fs.readFileSync(new URL('../db/migrations/20261216210000_hr_intern_score.sql', import.meta.url), 'utf8');
    assert.ok(store.includes("sb.rpc('hr_intern_deduct', { p_intern: intern, p_points: points, p_reason: reason })") && store.includes("sb.rpc('hr_intern_deduct_cancel', { p_id: id })") && store.includes("sb.rpc('hr_intern_eval_save', { p: { ...p, photos: kept.concat(paths) } })") && store.includes("sb.rpc('hr_intern_eval_cancel', { p_id: id })"));
    assert.ok(store.includes("`${p.intern_id}/eval-${t0 + i}.jpg`") && mig.includes("'/eval-[0-9]{10,14}\\.jpg$'") && mig.includes('revoke all on function public.hr_intern_eval_save(jsonb) from public, anon') && mig.includes('revoke all on function public.hr_intern_deduct(uuid, int, text) from public, anon'), 'path + rpc names match the database');
    assert.ok(src.includes('${evalSection(x)}') && src.includes('${dedSection(x)}'));
  });
  test('intern day status (16 Dec 2026): มา / มาสาย / ขาด / ลา, rules match the database, cancel one side', () => {
    assert.deepEqual(Object.keys(I.STATUS), ['present', 'late', 'absent', 'leave']);
    assert.ok(I.stBadge(null).includes('ยังไม่ลงเวลา') && I.stBadge({ in_at: 'x' }).includes('รอเช็ค') && I.stBadge({ status: 'late', in_at: 'x' }).includes('มาสาย') && I.stBadge({ status: 'leave' }).includes('ลา'));
    assert.ok(!I.isLive({ voided: [{}] }) && I.isLive({ status: 'absent' }) && I.isLive({ out_at: 'x' }));
    const none = I.markField(null), came = I.markField({ in_at: 'x', note: '<b>' });
    assert.ok(/value="present" disabled/.test(none) && /value="late" disabled/.test(none) && !/value="absent"[^>]*disabled/.test(none), 'no check-in: only ขาด / ลา');
    assert.ok(/value="present" checked/.test(came) && /value="absent" disabled/.test(came) && !came.includes('<b>'), 'came: มา preselected, ขาด off, note escaped');
    const mig = fs.readFileSync(new URL('../db/migrations/20261216180000_hr_intern_status.sql', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    assert.ok(mig.includes("check (status in ('present', 'late', 'absent', 'leave'))") && mig.includes('drop function public.hr_intern_day_ok(uuid, boolean)'));
    assert.ok(mig.includes('revoke all on function public.hr_intern_mark(uuid, date, jsonb) from public, anon') && mig.includes('revoke all on function public.hr_intern_void(uuid, text, text) from public, anon'));
    assert.ok(store.includes("sb.rpc('hr_intern_mark', { p_intern: intern, p_day: day, p: { status: status || '', note: note || '' } })") && store.includes("sb.rpc('hr_intern_void', { p_day: id, p_kind: kind, p_note: note || '' })"));
    assert.ok(store.includes('ok_at,status,note,voided,') && !store.includes('hr_intern_day_ok'));
  });
  test('intern profile picture: avatar escapes, page / store / database agree, bottom bar spreads its items', () => {
    const a = I.avatar({ first_name: '<b>', photo: 'i1/profile-1"x.jpg' }, 'sm');
    assert.ok(!a.includes('<b>') && a.includes('data-pic="hr-intern:i1/profile-1&#34;x.jpg"'));
    assert.ok(!I.avatar({ first_name: 'ก' }).includes('<img'));
    const mig = fs.readFileSync(new URL('../db/migrations/20261216150000_hr_intern_photo.sql', import.meta.url), 'utf8');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    assert.ok(store.includes("`${this.intern.id}/profile-${Date.now()}.jpg`") && mig.includes("'/(in|out|profile)-[0-9]{10,14}\\.jpg$'") && mig.includes("'/profile-[0-9]{10,14}\\.jpg$'"));
    assert.ok(store.includes("sb.rpc('hr_intern_photo', { p_photo: path })") && store.includes('active,photo,updated_at'));
    assert.ok(mig.includes('revoke all on function public.hr_intern_photo(text) from public, anon') && mig.includes('is distinct from (select i.photo'));
    const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
    assert.ok(css.includes('.tabbar{grid-template-columns:none!important;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}'));
    for (const t of ['href="#/intern?v=checkin"', 'href="#/intern?v=work"', 'href="#/intern?v=cal"']) assert.ok(html.includes(t), t);
    assert.ok(!html.includes('data-action="intern-photo"'), 'picture moved off the bar (tap it on home)');
    assert.equal((html.match(/class="[^"]*tb-intern/g) || []).length, 5);  // home, ปฏิทิน, ลงเวลา, ภาระงานเพิ่มเติม, นิเทศ
  });
  // ---- bell, announcements, help messages (Task 4, 16 Dec 2026)
  const t4Store = (St, over = {}) => Object.assign(St, { isIntern: () => false, intern: null, job: () => false, me: { id: 'm1' }, profile: { id: 'u1' }, people: [], internHolidays: [], internDays: [], internLeaves: [], internDeds: [], internEvals: [],
    internScores: new Map(), internNews: [], internHelp: [], interns: [], internSite: null, internReader: () => false,
    loadInterns: async () => St.interns, loadPeople: async () => [], loadInternSite: async () => null }, over);
  test('intern bell (16 Dec 2026): announcements + replies, seen per device, no storage', () => {
    const St = ictx.Store, U = ictx.UI; U.empty = (t) => '<div class="empty">' + t + '</div>';
    const mem = {}; ictx.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
    const x = { id: 'i1', first_name: 'ก', active: true };
    t4Store(St, { isIntern: () => true, intern: x, interns: [x],
      internNews: [{ id: 'n1', title: 'ประกาศ <script>alert(1)</script>', body: 'เนื้อหา "q" <img src=x onerror=alert(1)>', image: 'news/1765800000001.jpg', link: 'https://example.com/a', by_name: 'ครู<b>', at: '2026-12-15T02:00:00Z', updated_at: '2026-12-15T02:00:00Z', hidden_at: null },
        { id: 'n2', title: 'สอง', body: '', image: 'https://example.com/p.jpg', link: null, by_name: 'ครู', at: '2026-12-14T02:00:00Z', updated_at: '2026-12-14T02:00:00Z', hidden_at: null },
        { id: 'n3', title: 'ซ่อน', body: '', image: null, link: null, by_name: 'ครู', at: '2026-12-16T02:00:00Z', updated_at: '2026-12-16T02:00:00Z', hidden_at: '2026-12-16T03:00:00Z' }],
      internHelp: [{ id: 'h1', intern_id: 'i1', kind: 'help', message: 'ช่วย <i>หน่อย</i>', status: 'new', reply: 'ได้ <script>x</script>', reply_by_name: 'พี่<u>', reply_at: '2026-12-16T04:00:00Z', at: '2026-12-16T01:00:00Z' },
        { id: 'h2', intern_id: 'i1', kind: 'suggest', message: 'ยังไม่ตอบ', status: 'new', reply: null, reply_by_name: null, reply_at: null, at: '2026-12-16T01:30:00Z' }] });
    assert.equal(I.bellItems().length, 3, 'two visible announcements + one reply; the hidden one and the unanswered message are left out');
    assert.equal(I.bellItems()[0].key, 'h:h1', 'newest first');
    assert.equal(I.bellCount(), 3);
    I.markSeen();
    assert.equal(I.bellCount(), 0);
    assert.ok(mem['hr-bell-seen:u1'] && JSON.parse(mem['hr-bell-seen:u1'])['n:n1'] === '2026-12-15T02:00:00Z', 'stored per account');
    St.internNews[0] = { ...St.internNews[0], updated_at: '2026-12-16T05:00:00Z' };
    assert.equal(I.bellCount(), 1, 'an edited announcement counts again');
    St.profile = { id: 'u2' }; assert.equal(I.bellCount(), 3, 'another account on the same device starts unseen'); St.profile = { id: 'u1' };
    // storage that throws (private mode / blocked): no error, everything unseen
    ictx.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    assert.equal(I.bellCount(), 3); assert.doesNotThrow(() => I.markSeen());
    delete ictx.localStorage; assert.equal(I.bellCount(), 3); assert.doesNotThrow(() => I.markSeen());
    // the dialog's HTML escapes everything and shows the picture by kind
    const h = I.bellHtml(I.bellItems(), {});
    for (const bad of ['<script', '<img src=x', 'ครู<b>', 'พี่<u>', '<i>หน่อย']) assert.ok(!h.includes(bad), 'raw ' + bad);
    assert.ok(h.includes('ประกาศ &#60;script&#62;') && h.includes('data-pic="hr-intern:news/1765800000001.jpg"') && h.includes('src="https://example.com/p.jpg"') && h.includes('referrerpolicy="no-referrer"'));
    assert.ok(h.includes('ข้อความของคุณ') && h.includes('คำตอบจาก พี่&#60;u&#62;') && h.includes('class="ib-card new'));
    assert.ok(I.bellHtml([], {}).includes('ยังไม่มีการแจ้งเตือน'));
    const full = I.newsFull(St.internNews[0]);
    assert.ok(!full.includes('<script') && full.includes('href="https://example.com/a"') && full.includes('target="_blank"') && full.includes('rel="noopener"') && full.includes('เปิดลิงก์'));
    assert.ok(!I.newsFull({ ...St.internNews[0], link: 'javascript:alert(1)', image: 'javascript:alert(2)' }).includes('javascript:'), 'non-https never becomes a link or picture');
    // a brand-new student teacher: no news, no messages
    t4Store(St, { isIntern: () => true, intern: { id: 'n0' } });
    assert.equal(I.bellCount(), 0); assert.ok(!/undefined|NaN|\bnull\b/.test(I.bellHtml(I.bellItems(), {})));
    const hc = I.helpCard({ id: 'n0', active: true }); assert.ok(!/undefined|NaN|\bnull\b/.test(hc) && hc.includes('data-action="intern-help"'));
    t4Store(St);
  });
  test('intern help card: own 5 newest messages with status and reply, escaped', () => {
    const St = ictx.Store;
    const rows = Array.from({ length: 7 }, (_, i) => ({ id: 'h' + i, intern_id: 'i1', kind: i % 2 ? 'suggest' : 'help', message: 'ข้อ<' + i + '>', status: i === 0 ? 'done' : 'new', reply: i === 3 ? 'ตอบ<b>' : null, reply_by_name: i === 3 ? 'ครู' : null, reply_at: i === 3 ? '2026-12-16T05:00:00Z' : null, at: '2026-12-1' + i + 'T01:00:00Z' }));
    t4Store(St, { isIntern: () => true, intern: { id: 'i1' }, internHelp: rows.concat([{ id: 'zz', intern_id: 'other', kind: 'help', message: 'ของคนอื่น', status: 'new', at: '2026-12-19T01:00:00Z' }]) });
    const h = I.helpCard({ id: 'i1', active: true });
    assert.equal((h.match(/class="ih-msg"/g) || []).length, 5, '5 newest own');
    assert.ok(!h.includes('ของคนอื่น') && !h.includes('ข้อ<') && h.includes('ข้อ&#60;6&#62;') && !h.includes('ข้อ&#60;0&#62;'));
    assert.ok(h.includes('ตอบแล้ว') && h.includes('รอคำตอบ') && h.includes('ตอบ&#60;b&#62;') && h.includes('ข้อเสนอแนะ') && h.includes('ขอความช่วยเหลือ'));
    t4Store(St, { isIntern: () => true, intern: { id: 'i1' }, internHelp: [rows[0]] });
    assert.ok(I.helpCard({ id: 'i1', active: true }).includes('ปิดเรื่องแล้ว'));
    t4Store(St);
  });
  test('intern announcements + help: page, store and database agree', async () => {
    const mig = fs.readFileSync(new URL('../db/migrations/20261216230000_hr_intern_news_help.sql', import.meta.url), 'utf8');
    const src = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    for (const n of ['hr_intern_news_save', 'hr_intern_news_hide', 'hr_intern_help_send', 'hr_intern_help_reply']) {
      assert.ok(store.includes("sb.rpc('" + n + "'"), 'store calls ' + n); assert.ok(mig.includes('function public.' + n + '('), 'migration has ' + n);
    }
    assert.ok(store.includes("`news/${Date.now()}.jpg`") && mig.includes("'^news/[0-9]{10,14}\\.jpg$'"), 'upload path matches the storage rule');
    assert.ok(store.includes("sb.storage.from('hr-intern').upload(path, blob, { contentType: 'image/jpeg' })"));
    // review fixes (17 Dec 2026): failed save drops its own upload; waiting count; closed message; chosen tab in view; patch order note
    assert.ok(store.includes("await sb.storage.from('hr-intern').remove([q.image])"), 'a failed save removes the picture it uploaded');
    assert.ok(src.includes("h.status === 'new' && !h.reply_at") && src.includes("'amber', 'รอคำตอบ'"), 'staff count = messages still waiting for an answer');
    assert.ok(src.includes("done = closed || v.done === 'on'") && src.includes('if (!reply && closed) { d.close(); return false; }') && !src.includes(' checked disabled'), 'closed message: no disabled tick, empty reply sends nothing');
    assert.ok(src.includes("document.querySelector('.tabs .on')") && src.includes("inline: 'nearest'"), 'chosen staff tab scrolled into view');
    assert.ok(/Not idempotent: must run after 20261216200000_hr_intern_leave\.sql/.test(mig), 'leave_act patch documents its order');
    // final review (17 Dec 2026): ended intern, own unused news file may be deleted, 600-char links
    assert.ok(src.includes("x.active === false ? `<div class=\"notice ih-ended\">") && src.includes("Store.intern.active === false) { toast('สิ้นสุดการฝึกแล้ว · ส่งข้อความไม่ได้')"), 'ended intern: no send button, dialog refused');
    assert.ok(mig.includes('"hr intern news photo delete" on storage.objects for delete to authenticated') && mig.includes('n.image = objects.name')
      && mig.indexOf('"hr intern news photo delete"') > mig.indexOf('create table public.hr_intern_news'), 'owner deletes an unused news file (policy after the table)');
    assert.ok(mig.includes("char_length(v_image) > 600") && mig.includes("char_length(v_link) > 600") && mig.includes("'สิ้นสุดการฝึกแล้ว · ส่งข้อความไม่ได้'"), 'database: 600-char links, ended intern message');
    assert.ok(mig.includes('between 1 and 120') && mig.includes('<= 3000') && mig.includes('> 1000') && mig.includes('>= 5'));
    assert.ok(src.includes('maxlength="120"') && src.includes('maxlength="3000"') && (src.match(/maxlength="1000"/g) || []).length >= 2, 'form limits mirror the database');
    assert.ok(mig.includes("'''#/intern?v=cal&go=in-leave'', ''hr-intern-leave'''") && mig.includes("'leave push url patch did not apply'"), 'leave push opens the ปฏิทิน view');
    // staff tabs: help for any staff reader of the page (mentor too), news only for the intern job
    const St = ictx.Store, U = ictx.UI; U.empty = (t) => '<div class="empty">' + t + '</div>';
    const xs = [{ id: 'i1', first_name: 'นศ<b>', last_name: 'ก', active: true, mentor_id: 'm1' }, { id: 'i2', first_name: 'นศสอง', active: true, mentor_id: 'other' }];
    const help = [{ id: 'h1', intern_id: 'i1', kind: 'help', message: 'ช่วย<x>', status: 'new', reply: null, at: '2026-12-16T01:00:00Z' },
      { id: 'h2', intern_id: 'i2', kind: 'suggest', message: 'เสนอ', status: 'done', reply: 'ตอบ<y>', reply_by_name: 'ครู', reply_at: '2026-12-16T02:00:00Z', at: '2026-12-15T01:00:00Z' }];
    const news = [{ id: 'n1', title: 'หัว<z>', body: 'ข', image: null, link: null, by_name: 'ผู้<p>', at: '2026-12-15T02:00:00Z', updated_at: '2026-12-15T02:00:00Z', hidden_at: null },
      { id: 'n2', title: 'ที่ซ่อน', body: '', image: null, link: null, by_name: 'x', at: '2026-12-15T02:00:00Z', updated_at: '2026-12-15T02:00:00Z', hidden_at: '2026-12-16T02:00:00Z' }];
    ictx.URLSearchParams = URLSearchParams; ictx.document = { getElementById: () => null };
    const page = ictx.window.Intern.page;
    t4Store(St, { interns: xs, internHelp: help, internNews: news });  // a mentor of i1 (no job, no reader)
    let p = await page({ tab: 'help' });
    assert.ok(p.html.includes('data-href="#/intern?tab=help"') && !p.html.includes('data-href="#/intern?tab=news"'), 'mentor: help tab, no news tab');
    assert.ok(p.html.includes('ข้อความจากนักศึกษา (1)') && p.html.includes('ช่วย&#60;x&#62;') && !p.html.includes('ช่วย<x>') && p.html.includes('นศ&#60;b&#62;') && p.html.includes('ตอบ&#60;y&#62;'));
    assert.equal((p.html.match(/data-action="intern-help-reply"/g) || []).length, 1, 'reply only on the own mentee row');
    p = await page({ tab: 'news' });
    assert.ok(!p.html.includes('intern-news-new'), 'a mentor never gets the news tab');
    t4Store(St, { interns: xs, internHelp: help, internNews: news, job: (k) => k === 'intern', internReader: () => true });
    p = await page({ tab: 'help' });
    assert.equal((p.html.match(/data-action="intern-help-reply"/g) || []).length, 2, 'the intern job replies to everyone');
    p = await page({ tab: 'news' });
    assert.ok(p.html.includes('data-href="#/intern?tab=news"') && p.html.includes('data-action="intern-news-new"') && p.html.includes('หัว&#60;z&#62;') && !p.html.includes('หัว<z>') && !p.html.includes('ที่ซ่อน'), 'job: news tab, hidden ones left out');
    assert.ok(p.html.includes('data-action="intern-news-edit"') && p.html.includes('data-action="intern-news-hide"'));
    t4Store(St, { interns: xs, job: (k) => k === 'intern' });
    p = await page({ tab: 'news' }); assert.ok(p.html.includes('ยังไม่มีประกาศ'));
    p = await page({ tab: 'help' }); assert.ok(p.html.includes('ยังไม่มีข้อความจากนักศึกษา') && p.html.includes('ข้อความจากนักศึกษา (0)'));
    // the staff card counts the new messages
    t4Store(St, { interns: xs, internHelp: help });
    p = await page({});
    assert.ok(/ข้อความจากนักศึกษา<\/div><div class="val">1</.test(p.html), 'staff card = new messages');
    // a student teacher never gets a staff tab
    t4Store(St, { isIntern: () => true, intern: xs[0], interns: xs, internHelp: help, internNews: news, job: () => true });
    p = await page({ tab: 'help' });
    assert.ok(!p.html.includes('intern-help-reply') && !p.html.includes('intern-news-new') && !p.html.includes('data-href="#/intern?tab='), 'students: own app only');
    t4Store(St);
  });
  test('intern store: news and help each read once; missing tables = empty lists, the load still works', async () => {
    const calls = {};
    const builder = (k, res) => { const b = { select: () => b, order: () => b, limit: () => b, then: (ok, no) => { calls[k] = (calls[k] || 0) + 1; return Promise.resolve(res).then(ok, no); } }; return b; };
    const missing = { data: null, error: { message: 'relation does not exist', code: '42P01' } };
    let tables = { hr_intern_news: missing, hr_intern_help: missing };
    const sbx = { auth: { onAuthStateChange() {} }, from: (t) => builder(t, tables[t] || { data: t === 'hr_interns' ? [{ id: 'i1' }] : [], error: null }), rpc: (n) => builder('rpc:' + n, { data: [], error: null }) };
    const sctx = { console, Intl, window: { supabase: { createClient: () => sbx } }, SA_CONFIG: { supabaseUrl: 'u', supabaseKey: 'k' }, location: { hash: '', search: '' },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout, clearTimeout };
    vm.createContext(sctx); vm.runInContext(store, sctx);
    const St = sctx.window.Store;
    await St.loadInterns(true);
    assert.equal(calls.hr_intern_news, 1); assert.equal(calls.hr_intern_help, 1);
    assert.equal(St.internNews.length, 0); assert.equal(St.internHelp.length, 0); assert.equal(St.interns.length, 1);
    tables = { hr_intern_news: { data: [{ id: 'n1' }], error: null }, hr_intern_help: { data: [{ id: 'h1' }, { id: 'h2' }], error: null } };
    await St.loadInterns(true);
    assert.equal(calls.hr_intern_news, 2); assert.equal(St.internNews.length, 1); assert.equal(St.internHelp.length, 2);
    // a thrown request (network) is caught too
    sbx.from = (t) => (t === 'hr_intern_news' || t === 'hr_intern_help' ? { select: () => { throw new Error('offline'); } } : builder(t, { data: t === 'hr_interns' ? [{ id: 'i1' }] : [], error: null }));
    await St.loadInterns(true);
    assert.equal(St.internNews.length, 0); assert.equal(St.internHelp.length, 0);
  });
  test('intern: script loaded before main.js, menu and student-teacher sign-in wired', () => {
    assert.ok(html.indexOf('js/intern.js') > 0 && html.indexOf('js/intern.js') < html.indexOf('js/main.js'));
    assert.ok(main.includes('Intern.page(q)') && main.includes('Intern.ACTIONS') && main.includes("['pending', 'intern'].includes(p.role) && await Store.internMe()"));
  });
}

// ---- ช่วยงานฝ่าย / เวร / เตือน / ใบสรุปผลการฝึก (js/internwork.js, 17 Dec 2026)
{
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const wctx = { console, Intl, UI: { esc, icon: () => '', fmtDate: (d) => d, toast() {}, picImg: (b, v) => '<img data-pic="' + b + ':' + v + '">', staffInitial: (n) => String(n || '?').slice(0, 1) }, window: {},
    Store: { isIntern: () => false, job: () => false, profile: { id: 'me' }, internDays: [], internHolidays: [], internLeaves: [], internEvals: [], internScores: new Map(), internDuties: [], internAssists: [], internConf: null } };
  vm.createContext(wctx);
  vm.runInContext('var window = this.window;', wctx);
  for (const f of ['hrlib.js', 'intern.js', 'internwork.js']) vm.runInContext(fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8'), wctx);
  const W = wctx.window.InternWork._test, IWk = wctx.window.InternWork;
  const src = fs.readFileSync(new URL('../js/internwork.js', import.meta.url), 'utf8');
  const mig = fs.readFileSync(new URL('../db/migrations/20261217150000_hr_intern_work.sql', import.meta.url), 'utf8');
  test('intern work: departments, Monday, reminder windows, duty states, grade words', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(W.DEPTS.map((d) => d[0]))), ['academic', 'budget', 'personnel', 'general', 'student']);
    assert.ok(mig.includes("array['academic', 'budget', 'personnel', 'general', 'student']"), 'same 5 keys as the database');
    assert.equal(W.monOf('2026-12-16'), '2026-12-14'); assert.equal(W.monOf('2026-12-14'), '2026-12-14'); assert.equal(W.monOf('2026-12-20'), '2026-12-14');
    const x = { id: 'z', active: true, start_date: '2026-12-01', end_date: '2026-12-31' };
    assert.deepEqual(JSON.parse(JSON.stringify(W.reminderOf(x, null, '07:45', '2026-12-16'))), { kind: 'in', left: 15 });
    assert.equal(W.reminderOf(x, null, '07:29', '2026-12-16'), null);
    assert.equal(W.reminderOf(x, null, '08:01', '2026-12-16'), null);
    assert.equal(W.reminderOf(x, { in_at: 't' }, '07:45', '2026-12-16'), null, 'arrived = no reminder');
    assert.equal(W.reminderOf(x, { in_at: 't' }, '18:40', '2026-12-16').left, 20);
    assert.equal(W.reminderOf(x, null, '18:40', '2026-12-16'), null, 'no arrival = the back-dated request, not a reminder');
    assert.equal(W.reminderOf(x, null, '07:45', '2026-12-19'), null, 'Saturday');
    assert.equal(W.reminderOf({ ...x, end_date: '2026-12-10' }, null, '07:45', '2026-12-16'), null, 'outside the period');
    wctx.Store.internLeaves = [{ intern_id: 'z', status: 'approved', start_date: '2026-12-16', end_date: '2026-12-16' }];
    assert.equal(W.reminderOf(x, null, '07:45', '2026-12-16'), null, 'approved leave');
    wctx.Store.internLeaves = [];
    assert.equal(W.dutyState({ day: '2026-12-10', photo: 'p' }, '2026-12-16'), 'done');
    assert.equal(W.dutyState({ day: '2026-12-17', photo: null }, '2026-12-16'), 'soon');
    assert.equal(W.dutyState({ day: '2026-12-15', photo: null, start_time: '07:00:00', end_time: '08:00:00' }, '2026-12-16'), 'missed', 'yesterday = too late (22 Dec 2026: only during the duty)');
    // only on the duty day, between its start and end (minute precision, the end minute counts)
    const dt = { day: '2026-12-16', photo: null, start_time: '07:00:00', end_time: '08:00:00' };
    assert.deepEqual(['06:59', '07:00', '07:30', '08:00', '08:01'].map((t) => W.dutyState(dt, '2026-12-16', t)), ['soon', 'open', 'open', 'open', 'missed']);
    assert.deepEqual(['06:59', '07:00', '08:00', '08:01'].map((t) => W.dutyOpen({ ...dt, photo: 'p' }, '2026-12-16', t)), [false, true, true, false], 'change the picture only inside the time too');
    assert.equal(W.periodsOk([{ status: 'approved', periods: 2 }, { status: 'pending', periods: 5 }, { status: 'approved', periods: '3' }]), 5);
    assert.deepEqual([80, 79.9, 70, 60, 59.9, null].map(W.gradeWord), ['ดีมาก', 'ดี', 'ดี', 'พอใช้', 'ควรปรับปรุง', '—']);
    assert.equal(W.fbOpen({ end_date: '2026-12-30' }, '2026-12-16'), true); assert.equal(W.fbOpen({ end_date: '2026-12-31' }, '2026-12-16'), false);
  });
  test('intern work: watch list reasons, official summary escapes and signers', () => {
    wctx.Store.internDuties = [{ id: 'd', intern_id: 'w', day: '2026-12-01', start_time: '07:00:00', end_time: '08:00:00', place: 'x', photo: null }];
    const r = IWk.watchReasons({ id: 'w', active: true }, '2026-12-16');
    assert.ok(r.some((t) => t.includes('ขาดเวร 1')), 'missed duty');
    assert.equal(IWk.watchReasons({ id: 'w', active: false }, '2026-12-16').length, 0, 'ended = not watched');
    wctx.Store.internConf = { director_name: 'ผอ.<b>', director_position: null, head_name: null };
    const c = W.certOne({ id: 'w', prefix: 'นาย', first_name: '<img src=x>', last_name: 'ข', university: 'ม.<x>', start_date: '2026-11-01', end_date: '2027-02-28' });
    assert.ok(!c.includes('<img src=x>') && c.includes('&#60;img src=x&#62;') && c.includes('ผอ.&#60;b&#62;'));
    assert.ok(c.includes('ผู้อำนวยการโรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม') && c.includes('ครูพี่เลี้ยง') && c.includes('ใบสรุปผลการฝึกประสบการณ์วิชาชีพครู'));
    const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
    assert.ok(/\.rp-official\{[^}]*"TH SarabunPSK"[^}]*Sarabun[^}]*16pt/.test(css), 'TH SarabunPSK then Sarabun, 16 pt');
    assert.ok(/\.rp-official\+\.rp-official\{break-before:page\}/.test(css), 'one sheet per page');
  });
  test('ภาระงานเพิ่มเติม (19 Dec 2026): short lists + history window; the teacher signs inside the help form; final at once, no notice', () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    const add = (k, n) => { const d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const x = { id: 'w1', active: true, start_date: add(today, -40), end_date: add(today, 40) };
    wctx.Store.intern = x;
    wctx.Store.internAssists = [1, 2, 3, 4, 5].map((i) => ({ id: 'h' + i, intern_id: 'w1', dept: 'budget', task: 'งาน<' + i + '>', periods: 1, teacher_name: 'ครู', status: 'approved', sign: 'w1/helpsign-176610000000' + i + '.jpg', at: today + 'T0' + i + ':00:00Z' }));
    wctx.Store.internDuties = [-20, -10, -1, 2, 5, 9].map((n, i) => ({ id: 'du' + i, intern_id: 'w1', day: add(today, n), start_time: '07:00', end_time: '07:30', place: 'ประตู', photo: n === -10 ? 'w1/duty-1766100000001.jpg' : null }));
    const h = IWk.selfWork(x);
    assert.equal((h.match(/บันทึกเมื่อ/g) || []).length, 1, 'only the newest help record on the card');
    assert.ok(/class="card iw-tap" id="iw-work" data-action="iw-assist-all"/.test(h) && /class="card iw-tap" id="iw-duty" data-action="iw-duty-all"/.test(h), 'tap the card = the whole list');
    assert.equal((h.match(/data-action="iw-duty-done"/g) || []).length, 0, 'the nearest duty is a coming one: no picture button yet');
    assert.ok(h.includes('แนบรูปได้เมื่อถึงเวลาเวร'), 'coming duty says when');
    assert.equal(W.dayOfRow('help', { at: '2026-12-18T18:30:00Z' }), '2026-12-19', 'help record day = Bangkok date');
    assert.equal(W.dayOfRow('duty', { day: '2026-12-05' }), '2026-12-05');
    assert.ok(W.inRange('2026-12-05', '2026-12-01', '2026-12-05') && !W.inRange('2026-12-06', '', '2026-12-05') && W.inRange('2026-01-01', '', ''), 'date range');
    assert.ok(/name="from"/.test(src) && /name="to"/.test(src) && /data-q=/.test(src), 'history window has a date filter');
    assert.ok(h.includes('data-action="iw-assist-all"') && h.includes('(5)'), 'history button for help records');
    assert.ok(h.includes('data-action="iw-duty-all"') && h.includes('(6)'), 'history button for duties');
    assert.ok(h.includes('งาน&#60;5&#62;') && !h.includes('งาน<5>'), 'escaped');
    assert.deepEqual(JSON.parse(JSON.stringify(W.dutyNow(wctx.Store.internDuties, today).map((d) => d.id))), ['du3', 'du4', 'du5'], 'coming duties, nearest first (yesterday without a picture = missed, left for the history)');
    const iwsrc = fs.readFileSync(new URL('../js/internwork.js', import.meta.url), 'utf8');
    assert.ok(/if \(!dutyOpen\(d, bkk\(\)\)\) \{ late\(\); return; \}/.test(iwsrc) && /if \(!dutyOpen\(d, bkk\(\)\)\) throw new Error/.test(iwsrc), 'the picture dialog checks the time when it opens and before sending');
    const mig = fs.readFileSync(new URL('../db/migrations/20261222090000_hr_intern_duty_window.sql', import.meta.url), 'utf8');
    assert.ok(/v_d\.day > v_today or \(v_d\.day = v_today and v_m < v_s\)/.test(mig) && /v_d\.day < v_today or v_m > v_e/.test(mig), 'the database refuses outside the duty time');
    assert.ok(!/ส่งให้ครูลงนาม/.test(src) && /signField\('ผู้ยืนยัน/.test(src) && /pad\.empty\(\)\) throw new Error\('ให้ครูผู้มอบหมายงานเซ็นยืนยันก่อน'\)/.test(src), 'signature in the help form');
    const store = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const s1 = store.indexOf('async internAssistSave(p, signBlob)'), s2 = store.indexOf("upload(sign, signBlob", s1), s3 = store.indexOf("'hr_intern_help_save'", s1);
    assert.ok(s1 > 0 && s2 > s1 && s3 > s2, 'upload the signature first, then save');
    const m2 = fs.readFileSync(new URL('../db/migrations/20261219090000_hr_intern_help_signed.sql', import.meta.url), 'utf8');
    const fn = m2.slice(m2.indexOf('create or replace function public.hr_intern_help_save'));
    assert.ok(fn.includes("'approved', v_sign, now()") && !fn.includes('push_notify') && fn.includes("o.owner_id = auth.uid()::text") && m2.includes('|helpsign-[0-9]{10,14}\\.jpg)$'), 'database: signed = final, no notice, own upload only');
    wctx.Store.intern = null; wctx.Store.internAssists = []; wctx.Store.internDuties = [];
  });
  test('intern work: every database value goes through esc(); page, store and database agree', () => {
    const raw = src.match(/\$\{(?:h|d|x|f|t|w)\.(?:task|place|teacher_name|intern_name|comment|decide_note|name|periods|university|major|dept)\}/g);
    assert.equal(raw, null, 'unescaped: ' + raw);
    for (const fn of ['hr_intern_teachers', 'hr_intern_help_save', 'hr_intern_help_act', 'hr_intern_duty_set', 'hr_intern_duty_delete', 'hr_intern_duty_done', 'hr_intern_dept_set', 'hr_intern_feedback_save', 'hr_intern_conf_set']) {
      assert.ok(store.includes("'" + fn + "'"), 'store calls ' + fn); assert.ok(mig.includes('function public.' + fn + '('), 'migration has ' + fn);
    }
    assert.ok(store.includes('/helpsign-') && mig.includes('/helpsign-%'), 'signature path'); assert.ok(store.includes('/duty-') && mig.includes('duty-[0-9]{10,14}'), 'duty path');
    const i1 = html.indexOf('js/intern.js'), i2 = html.indexOf('js/internwork.js'), i3 = html.indexOf('js/main.js');
    assert.ok(i1 > 0 && i2 > i1 && i3 > i2, 'internwork.js loads after intern.js, before main.js');
    const isrc = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
    assert.ok(/IW\(\)\.reminder\(x\) \+ [^\n]*heroHtml\(x\)/.test(isrc) && isrc.includes('IW().reminder(x) + todayCard(x)') && isrc.includes('IW().staffWork(x)'), 'wired into the pages');
    for (const a of Object.keys(IWk.ACTIONS)) assert.ok(a.startsWith('iw-') && wctx.window.Intern.ACTIONS[a], a + ' registered');
    assert.ok(!src.includes('confirm(') || !/[^.]confirm\(/.test(src.replace(/UI\.confirm\(/g, '')), 'no browser pop-ups');
  });
}
// ---- the 5 modules menu (js/modules.js)
{
  const mctx = { console, window: {}, Store: { readsAll: () => true, peopleReader: () => true, internReader: () => true, leaveReader: () => true, job: () => true, interns: [] } };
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
  test('leave: online-leave UI is hidden; tabs = view-only (att / att-all / leave-cal / leave-sum)', () => {
    const src = fs.readFileSync(new URL('../js/leave.js', import.meta.url), 'utf8');
    assert.ok(src.includes("q.tab || 'att'"), 'default tab = att');
    assert.ok(!src.includes("q.tab || 'mine'"), 'old default mine removed');
    for (const k of ["'att', 'มา-ลา-สาย ของฉัน'", "'att-all', 'มา-ลา-สาย ทั้งหมด'", "'leave-cal', 'ปฏิทินการลา'", "'leave-sum', 'สรุปการลา'"]) assert.ok(src.includes(k), k);
    // the tab bar (page-head) no longer offers a ยื่นใบลา button or a รอดำเนินการ tab
    const tabs = src.slice(src.indexOf('const tabs ='), src.indexOf('const tabs =') + 400);
    assert.ok(!tabs.includes('ยื่นใบลา') && !tabs.includes('รอดำเนินการ'), 'no online-leave tab/button');
  });
}
// ---- งานบุคคลอื่น ๆ (js/records.js)
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rctx = { console, Intl, UI: { esc, icon: () => '', fmtDate: (d) => d, toast() {}, empty: (t) => t }, window: {},
    Store: { profile: { id: 'me' }, has: () => false, isAdmin: () => false, job: () => false, jobs: new Set(), readsAll: () => false, records: {} } };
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
    for (const k of ['meeting', 'guest', 'docs', 'ethics', 'transfer', 'requisition']) assert.equal(T.readRule(k), 'readers', k + ' only for the job (23 Dec 2026)');
    assert.equal(T.writeRule('transfer'), 'officer'); assert.equal(T.writeRule('requisition'), 'officer');
    assert.equal(T.jobOf('trip'), 'develop'); assert.equal(T.jobOf('frame'), 'manpower');
  });
  test('records: a teacher sees no discipline register and no reader-only job', () => {
    // user, 23 Dec 2026: these six menus are for the job only
    for (const j of ['discipline', 'docs', 'meeting', 'guest', 'supplies', 'manpower']) assert.equal(R.visible(j), false, j);
    for (const j of ['news', 'honor', 'license', 'rank', 'decoration']) assert.equal(R.visible(j), true, j);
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
  test('licence review (1 Jan 2027): people job decides ถูกต้อง / ส่งกลับแก้ไข, file required, 4 cards per newest licence', () => {
    const mig = fs.readFileSync(new URL('../db/migrations/20270101170000_hr_license_review.sql', import.meta.url), 'utf8');
    assert.equal(T.APPROVAL.license, 'officer'); assert.ok(/'requisition', 'license'\) then 'officer'/.test(mig), 'page and private.hr_rec_approval agree');
    assert.equal(T.decWord('license', 'approve'), 'ถูกต้อง'); assert.equal(T.decWord('license', 'reject'), 'ส่งกลับแก้ไข'); assert.equal(T.decWord('trip', 'approve'), 'อนุมัติ');
    const K = R.KINDS.license; assert.ok(K.fileReq && K.files); assert.equal(K.st.pending, 'รอตรวจทาน'); assert.equal(K.st.rejected, 'ส่งกลับแก้ไข');
    const day = (n) => new Date(Date.now() + n * 864e5 + 7 * 36e5).toISOString().slice(0, 10);
    const rows = [
      { id: 'a1', kind: 'license', person_id: 'pA', status: 'approved', d2: day(-30), data: {}, files: [] },   // old licence of A …
      { id: 'a2', kind: 'license', person_id: 'pA', status: 'pending', d2: day(3000), data: {}, files: [] },   // … renewed: A is fine
      { id: 'b1', kind: 'license', person_id: 'pB', status: 'approved', d2: day(90), data: {}, files: [] },    // soon
      { id: 'c1', kind: 'license', person_id: 'pC', status: 'rejected', d2: day(-5), data: {}, files: [] },    // gone
      { id: 'd1', kind: 'license', person_id: 'pD', status: 'cancelled', d2: day(-5), data: {}, files: [] },   // cancelled: ignored
    ];
    const L = T.latestLic(rows);
    assert.equal(JSON.stringify(L.map((x) => x.id).sort()), '["a2","b1","c1"]');
    assert.equal(L.map((x) => T.licState(x)).sort().join(), 'gone,ok,soon');
    T.setDir([{ id: 'pA', staff_type: 'teacher_gov', first_name: 'ก' }, { id: 'pD', staff_type: 'contract_teacher', first_name: '<b>ข' }, { id: 'pE', staff_type: 'temp_employee', first_name: 'ค' }]);
    assert.equal(T.missingLic(rows).map((p) => p.id).join(), 'pD', 'teacher with only a cancelled row = missing; non-teachers never');
    let h = T.cardsFor('license', rows, '#/r?k=license&tab=license');
    assert.ok(h.includes('รอตรวจทาน') && h.includes('หมดอายุใน 6 เดือน') && h.includes('หมดอายุแล้ว') && !h.includes('ครูที่ยังไม่บันทึก'), 'a teacher gets 3 cards');
    rctx.Store.job = () => true;
    h = T.cardsFor('license', rows, '#/r?k=license&tab=license');
    rctx.Store.job = () => false;
    assert.ok(h.includes('ครูที่ยังไม่บันทึกใบอนุญาต') && h.includes('&amp;miss=1'), 'the people job gets the 4th card');
    const rec = fs.readFileSync(new URL('../js/records.js', import.meta.url), 'utf8');
    assert.ok(/x\.kind === 'license' && x\.status === 'rejected'/.test(rec), 'the owner edits a sent-back licence');
    assert.ok(rec.includes("throw new Error('แนบไฟล์' + K.name + 'ก่อนบันทึก')"), 'no file, no save');
  });
  test('ข้อมูลของฉัน (1 Jan 2027): the owner edits every work field, the people job confirms', () => {
    const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
    const st = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    const mig = fs.readFileSync(new URL('../db/migrations/20270101180000_hr_person_self_edit.sql', import.meta.url), 'utf8');
    const dlg = main.slice(main.indexOf('function personDialog'), main.indexOf('const contact = `'));
    for (const n of ['prefix', 'first_name', 'last_name', 'staff_type', 'position', 'academic_rank', 'dept', 'duty', 'start_date', 'birth_date']) assert.ok(dlg.includes(`name="${n}"`), n);
    assert.ok(!/const own = full \?/.test(dlg) && /\$\{full \? `<div class="field full"><label>บัญชีผู้ใช้ที่ผูก/.test(dlg), 'only the account link stays with the people job');
    assert.ok(main.includes("'person-confirm'") && main.includes('hr_person_confirm') === false && st.includes("sb.rpc('hr_person_confirm'"));
    assert.ok(/PEOPLE_COLS = '[^']*checked_at,checked_by'/.test(st));
    assert.ok(main.includes('ตรวจสอบและอัปเดตแล้วเมื่อ') && /function chkState/.test(main));
    assert.ok(/'prefix', 'first_name', 'last_name', 'position', 'academic_rank', 'dept', 'duty'/.test(mig) && mig.includes("if not private.hr_job('people') then"));
  });
  test('records: wired into the menu, the router and index.html', () => {
    const mods = fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8');
    Object.keys(R.JOBS).filter((j) => j !== 'develop').forEach((j) => assert.ok(mods.includes("route: 'r?k=" + j + "'"), j));  // develop = js/develop.js (#/dev); its old registers stay a hidden route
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
    Store: { readsAll: () => false, peopleReader: () => false, internReader: () => false, leaveReader: () => false, interns: [], isAdmin: () => officer || admin, job: () => officer || admin, loadDirectory: async () => dirRows, loadRecords: async () => teamRows,
      loadTeamPhotos: async () => new Map([['p1', 'https://example.com/a.jpg?x="><b>']]) } };
  vm.createContext(tctx);
  vm.runInContext(fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8'), tctx);
  tctx.HRMods = tctx.window.HRMods; tctx.Records = { visible: () => true };
  vm.runInContext(fs.readFileSync(new URL('../js/team.js', import.meta.url), 'utf8'), tctx);
  const Tm = tctx.window.Team;
  test('team photos: crop before upload (2 Jan 2027) — square cut from pan / zoom, clamped inside the picture', () => {
    const c = Tm._test.cropRect;
    let r = c(1600, 800, 400, 1, -200, 0);           // landscape, zoom 1: height fills, centred
    assert.equal(r.s, 0.5); assert.equal(r.sx, 400); assert.equal(r.sy, 0); assert.equal(r.size, 800);
    r = c(1600, 800, 400, 1, 50, 30);                  // dragged too far right / down → clamped to the edge
    assert.equal(r.x, 0); assert.equal(r.y, 0);
    r = c(1600, 800, 400, 1, -5000, 0); assert.equal(r.sx + r.size, 1600, 'never past the right edge');
    r = c(800, 800, 400, 2, -200, -200); assert.equal(r.size, 400); assert.equal(r.sx, 200);
    const src = fs.readFileSync(new URL('../js/team.js', import.meta.url), 'utf8');
    const take = src.slice(src.indexOf('async function take'), src.indexOf('function bindDrop'));
    assert.ok(take.includes('cropDialog(pid, file)') && !take.includes('upload('), 'a drop opens the crop window; the upload waits for อัปโหลด');
  });
  test('team photos by drag (1 Jan 2027): admin-only Apps Script settings, JPEG to Drive, only the own folder is trashed', async () => {
    const T = Tm._test;
    assert.equal(T.driveId('https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMn=w800'), '1AbCdEfGhIjKlMn');
    assert.equal(T.driveId('https://example.com/x.jpg'), '');
    assert.ok(T.GAS_OK.test('https://script.google.com/macros/s/AKfycbx1234567890abcdefghij/exec') && !T.GAS_OK.test('https://evil.example/macros/s/AKfycbx1234567890abcdefghij/exec'));
    const gs = fs.readFileSync(new URL('../docs/gas/team-photos.gs', import.meta.url), 'utf8');
    assert.ok(gs.includes("if (d.secret !== SECRET)") && gs.includes("indexOf('/9j/') !== 0") && gs.includes('getParents().next().getId() === folder.getId()'), 'secret, JPEG only, old picture trashed only inside its own folder');
    const mig = fs.readFileSync(new URL('../db/migrations/20270101190000_hr_team_drive.sql', import.meta.url), 'utf8');
    assert.ok((mig.match(/private\.hr_has\('hr_admin'\)/g) || []).length === 2 && mig.includes('revoke all on private.hr_team_drive from public, anon, authenticated'), 'get + set: hr_admin only; table closed');
    const h = (await Tm.page({})).html;
    assert.ok(!h.includes('data-person=') && !h.includes('team-drive'), 'a teacher gets no drop target and no settings button');
    admin = true; const pg = await Tm.page({}); admin = false;
    assert.ok(pg.actions.includes('data-action="team-drive"') && pg.html.includes('data-person="p1"'));
  });
  test('team: every job of the original brief (20 — office removed, recruit and evaluate back, pa added 1 Jan 2027) has a card, the leaders come first; who holds evaluate / recruit is hidden from teachers', async () => {
    const keys = Tm._test.jobs().flatMap((m) => m.items.map((i) => i.k));
    assert.equal(keys.length, 20); assert.ok(keys.includes('pa') && !keys.includes('me') && !keys.includes('team') && !keys.includes('license') && !keys.includes('office') && keys.includes('recruit') && keys.includes('evaluate'));
    const mods = fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8');
    assert.ok(mods.includes("k: 'recruit'") && mods.includes("k: 'evaluate'") && !mods.includes("k: 'office'"), 'menu: recruit + evaluate back, office gone');
    assert.deepEqual([...Tm._test.HIDDEN].sort(), ['evaluate', 'recruit']);
    officer = true;
    const h = (await Tm.page({})).html;
    officer = false;
    assert.ok(h.indexOf('tm-sec lead') > 0 && h.indexOf('tm-sec lead') < h.indexOf('บุคลากรงานการลา'));
    assert.ok(!h.includes('บุคลากรงานทะเบียนประวัติบุคลากร') && h.includes('บุคลากรงานฝึกประสบการณ์วิชาชีพ'), 'people job: no section on the page, even for the admin (1 Jan 2027)');
    const t = (await Tm.page({})).html;  // a teacher sees only jobs that have people
    assert.ok(!t.includes('บุคลากรงานทะเบียนประวัติบุคลากร') && t.includes('บุคลากรงานการลา'));
    assert.ok(!t.includes('บุคลากรงานประเมินผล') && !t.includes('บุคลากรงานสรรหา'), 'teacher: hidden jobs never shown');
    officer = true; const a = (await Tm.page({})).html; officer = false;
    assert.ok(a.includes('บุคลากรงานประเมินผล') && a.includes('บุคลากรงานสรรหา') && a.includes('ไม่แสดงต่อบุคลากรทั่วไป'), 'admin: hidden jobs with a note');
  });
  test('team: names escaped, removed / unknown people hidden, buttons only for the TK HR admin', async () => {
    officer = false;
    let h = (await Tm.page({})).html;
    assert.ok(!h.includes('<img src=x>') && h.includes('&lt;img src=x&gt;'));
    assert.equal((h.match(/สมศรี/g) || []).length, 1);  // the cancelled news row is not shown
    assert.ok(!h.includes('data-id="t4"') && !h.includes('team-add') && !h.includes('team-del'));
    officer = true;
    h = (await Tm.page({})).html;
    assert.ok(h.includes('data-action="team-add" data-job="lead"') && h.includes('data-action="team-del" data-id="t2"'));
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
  test('team: jobs of one person in ตั้งสิทธิ์ (19 Dec 2026) — same team rows, tick + role, save = add / change / remove', async () => {
    await Tm.load();
    assert.equal(Tm._test.personOf('u1').id, 'p1');
    assert.equal(Tm.jobCount('u1'), 0, 'the lead row is not a job');
    const none = Tm.personJobsHtml('nobody', false);
    assert.ok(none.includes('ยังไม่ผูกกับทะเบียนบุคลากร') && !none.includes('data-pj='), 'unlinked account: notice, no ticks');
    const h = Tm.personJobsHtml('u1', true);
    assert.ok(h.includes('tm-pj is-admin') && h.includes('ทำได้ทุกงานอยู่แล้ว'), 'admin: dimmed + note');
    assert.ok(/name="pj_lead" data-pj="lead" checked/.test(h) && /<option value="head" selected>/.test(h), 'existing lead row ticked with its role');
    assert.ok(/name="pjr_leave" aria-label="[^"]*" disabled/.test(h), 'unticked job: role select off');
    assert.equal((h.match(/data-pj="/g) || []).length, 21, 'lead + 20 jobs (office removed, recruit and evaluate back, pa added 1 Jan 2027)');
    // save: lead role changed, leave added, nothing else
    const calls = []; const st = tctx.Store;
    st.recordAction = async (id, act) => { calls.push(['cancel', id, act]); }; st.recordSave = async (p) => { calls.push(['save', p.data.job, p.data.role, p.title, p.person_id]); return 'n'; };
    const inputs = [{ dataset: { pj: 'lead' }, checked: true }, { dataset: { pj: 'leave' }, checked: true }, { dataset: { pj: 'news' }, checked: false }];
    const sel = { pjr_lead: 'secretary', pjr_leave: 'staff', pjr_news: 'head' };
    const form = { querySelector: (q) => (q === '.tm-pj' ? {} : (m => m ? { value: sel[m[1]] } : null)(q.match(/name="(pjr_\w+)"/))), querySelectorAll: () => inputs };
    const n = await Tm.savePersonJobs('u1', form);
    assert.deepEqual(calls, [['cancel', 't1', 'cancel'], ['save', 'lead', 'secretary', 'เลขานุการกลุ่มบริหารงานบุคคล', 'p1'], ['save', 'leave', 'staff', 'เจ้าหน้าที่', 'p1']]);
    assert.equal(n, 3);
    assert.ok(main.includes('Team.personJobsHtml(a.id') && main.includes('await Team.savePersonJobs(a.id, form)') && main.includes('Team.bindPersonJobs(d.form)'), 'wired into the ตั้งสิทธิ์ dialog');
  });
  test('team: search keeps matching jobs and names only', async () => {
    const h = (await Tm.page({ q: 'สมศรี' })).html;
    assert.ok(h.includes('งานการลา') && !h.includes('ประกาศ / ประชาสัมพันธ์'));
    assert.ok(main.includes('Team.page(q)') && main.includes('Team.ACTIONS'));
    assert.ok(html.indexOf('js/team.js') > html.indexOf('js/records.js') && html.indexOf('js/team.js') < html.indexOf('js/main.js'));
  });
}
// ---- งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา (js/develop.js)
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let job = false;
  const bad = '<img src=x onerror=1>';
  const dev = { trainings: [{ id: 'a"1', name: bad, category: bad, location: bad, instructor: 'x', format: 'online', deadline: '2026-12-20T23:59:59+07:00', tags: [bad], doc_urls: [{ title: bad, url: 'javascript:alert(1)' }], date_time_groups: [{ date: '2026-12-18', timeStart: '09:00' }], is_pinned: false },
    { id: 'b', name: 'ปิดแล้ว', format: 'onsite', deadline: '2026-12-01T23:59:59+07:00', tags: [], doc_urls: [], date_time_groups: [{ date: '2026-12-03' }], is_pinned: true }],
    news: [{ id: 'n1', title: bad, news_date: '2026-12-10', is_pinned: false, created_at: '1' }, { id: 'n2', title: 'ปัก', news_date: '2026-11-01', is_pinned: true, created_at: '2' }], docs: [{ id: 'd1', title: bad, url: 'javascript:alert(1)', doc_date: '2026-12-01' }], settings: {} };
  const dctx = { console, Intl, URLSearchParams, window: {}, App: { bindFilter() {}, render() {} }, document: { getElementById: () => null, querySelectorAll: () => [] },
    UI: { esc, icon: () => '', toast() {}, empty: (t) => t },
    Store: { dev, devMissing: false, profile: { id: 'me', name: 'ครู' }, me: null, job: () => job, loadDev: async () => dev, loadDevFeedback: async () => [], loadTrash: async () => [] } };
  vm.createContext(dctx);
  vm.runInContext(fs.readFileSync(new URL('../js/develop.js', import.meta.url), 'utf8'), dctx);
  const Dv = dctx.window.Develop, X = Dv._test;
  test('develop: open until the end of the deadline; month grid starts on Sunday; countdown parts', () => {
    const t = dev.trainings[0];
    assert.equal(X.isOpen(t, new Date('2026-12-20T16:00:00Z')), true);   // 23:00 Bangkok
    assert.equal(X.isOpen(t, new Date('2026-12-20T17:00:01Z')), false);
    assert.equal(X.isOpen({ date_time_groups: [{ date: '2026-12-18' }] }, new Date('2026-12-18T05:00:00Z')), true);
    const g = X.monthGrid('2026-12');  // 1 Dec 2026 = Tuesday
    assert.equal(g.length % 7, 0); assert.equal(g[0], null); assert.equal(g[2], '2026-12-01'); assert.ok(g.includes('2026-12-31'));
    assert.deepEqual({ ...X.left(90061000) }, { d: 1, h: 1, m: 1, s: 1 }); assert.equal(X.left(-1), null);
    assert.ok(X.inMonth(t, '2026-12') && !X.inMonth(t, '2027-01'));
  });
  test('develop: search covers name, category, instructor, place and #tags; pinned first', () => {
    assert.ok(X.matches({ name: 'อบรม', tags: ['AI'] }, '#ai') && X.matches({ location: 'ห้อง ประชุม' }, 'ห้องประชุม') && !X.matches({ name: 'x' }, 'y'));
    assert.equal(X.newsSort(dev.news)[0].id, 'n2');
    assert.equal(X.trainSort(dev.trainings, new Date('2026-12-15T00:00:00Z'))[0].id, 'b');
    assert.ok(!X.okUrl('javascript:alert(1)') && !X.okUrl('http://a.com/x') && X.okUrl('https://a.com/x'));
  });
  test('develop: database text escaped, javascript: links never used, admin parts only for the develop job', async () => {
    for (const tab of ['home', 'train', 'docs', 'feedback']) {
      const h = (await Dv.page({ tab, m: '2026-12' })).html;
      assert.ok(!h.includes('<img src=x'), tab);
      assert.ok(!h.includes('javascript:'), tab);
      assert.ok(!h.includes('"dev-new"') && !h.includes('"dev-del"') && !h.includes('"dev-pin"') && !h.includes('tab=admin'), tab + ': admin parts shown');
    }
    const fbh = (await Dv.page({ tab: 'feedback' })).html;  // user, 15 Dec 2026: only the wanted-topic form
    assert.ok(fbh.includes('name="topic_title"') && !fbh.includes('name="rating"') && !fbh.includes('ข้อเสนอแนะต่อเว็บไซต์'));
    job = true;
    const a = (await Dv.page({ tab: 'admin' })).html;
    assert.ok(a.includes('data-action="dev-new"') && a.includes('data-action="dev-del"') && a.includes('tab=admin'));
    assert.ok(!a.includes('data-id="a"1"'));
    job = false;
    assert.ok(!(await Dv.page({ tab: 'admin' })).html.includes('"dev-new"'), 'admin tab for someone without the job');
  });
  test('develop: wired into the menu, the router and index.html; the database file has every RPC the page calls', () => {
    const mods = fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8');
    assert.ok(mods.includes("{ k: 'develop', route: 'dev'") && mods.includes('งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา'));
    assert.ok(main.includes('Develop.page(q)') && main.includes('Develop.ACTIONS'));
    assert.ok(html.indexOf('js/develop.js') > html.indexOf('js/team.js') && html.indexOf('js/develop.js') < html.indexOf('js/main.js'));
    const sql = fs.readFileSync(new URL('../db/migrations/20261215130000_hr_develop.sql', import.meta.url), 'utf8');
    (store.match(/rpc\('hr_(dev_\w+|feedback_send|setting_set)'/g) || []).forEach((r) => assert.ok(sql.includes('public.' + r.slice(5, -1) + '('), r));
    assert.ok(/'feedback_send'|hr_feedback_send/.test(store));
  });
}
// ---- รายงานผลการอบรม (js/devreport.js, 1 Jan 2027): one register row (kind develop) per training, memo / Word / PA year summary
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bad = '<img src=x onerror=1>';
  let job = false;
  const rec = (o) => ({ kind: 'develop', status: 'open', files: [], created_at: '2026-11-01T00:00:00Z', ...o });
  const rows = [
    rec({ id: 'r1', user_id: 'me', title: bad, d1: '2026-11-10', d2: '2026-11-11', num: 12, files: ['r1/cert-1.pdf', 'r1/pic-1-0.jpg'],
      data: { r: 1, type: 'plc', organizer: bad, place: bad, learn: [bad, 'ข้อสอง'], use: 'student', subject: bad, classes: 'ม.2/1', n_students: 35, what: bad, result: bad, share: true, share_note: bad, problem: bad, pa: ['3.1', '3.2', '9.9'], rdate: '2026-11-20' } }),
    rec({ id: 'r2', user_id: 'me', title: 'งานวัดผล', d1: '2026-09-30', num: 6, data: { r: 1, type: 'training', use: 'work', work: 'measure', what: 'ทำข้อสอบ', result: 'ดีขึ้น', pa: ['2.3', '3.1'] } }),
    rec({ id: 'r3', user_id: 'me', title: 'ทะเบียนเดิม', d1: '2026-12-01', num: 3, data: { type: 'online' } }),
    rec({ id: 'r4', user_id: 'other', title: 'ของคนอื่น', d1: '2026-12-02', num: 4, data: { r: 1, use: 'work', work: 'office' } }),
  ];
  const dir = [{ id: 'p1', user_id: 'me', prefix: 'นาย', first_name: 'ทดสอบ', last_name: bad, position: 'ครู', dept: bad }, { id: 'p2', user_id: 'other', prefix: 'นาง', first_name: 'อื่น', last_name: 'คน' }, { id: 'p3', user_id: 'none', first_name: 'ยังไม่', last_name: 'รายงาน' }];
  const rctx = { console, Intl, URLSearchParams, TextEncoder, location: { href: 'http://x/' }, window: {},
    UI: { esc, icon: () => '', toast() {}, empty: (t) => t },
    Store: { profile: { id: 'me' }, me: null, records: { develop: rows }, dev: { trainings: [] }, job: () => job, readsAll: () => false,
      loadRecords: async () => rows, loadDirectory: async () => dir } };
  vm.createContext(rctx);
  vm.runInContext(fs.readFileSync(new URL('../js/devreport.js', import.meta.url), 'utf8'), rctx);
  const DR = rctx.window.DevReport, T = DR._test;
  test('dev report: PA defaults, fiscal year = PA round, which PA groups apply', () => {
    assert.deepEqual(Array.from(T.paDefault({})), ['3.1', '3.3']);
    assert.deepEqual(Array.from(T.paDefault({ type: 'plc' })), ['3.1', '3.2', '3.3']);
    assert.deepEqual(Array.from(T.paDefault({ share: true })), ['3.1', '3.2', '3.3']);
    assert.deepEqual(Array.from(T.sidesFor('student')), [1, 3]); assert.deepEqual(Array.from(T.sidesFor('work')), [2, 3]);
    assert.equal(T.fyOf('2026-09-30'), 2026); assert.equal(T.fyOf('2026-10-01'), 2027);
    assert.equal(Object.keys(T.PA).length, 15);
    assert.equal(T.certOf(rows[0]), 'r1/cert-1.pdf'); assert.deepEqual(Array.from(T.picsOf(rows[0])), ['r1/pic-1-0.jpg']);
    assert.ok(T.isReport(rows[0]) && !T.isReport(rows[2]));
    assert.equal(T.useFilter(rows, 'none').length, 1);
  });
  test('dev report: memo and year summary escape every value; unknown PA codes dropped; appendix only with pictures', async () => {
    await DR.tab({});  // loads the directory for names
    const m = T.memoHtml(rows[0]);
    assert.ok(!m.includes('<img src=x'), 'escaped');
    assert.ok(m.includes('บันทึกข้อความ') && m.includes('ผลที่เกิดกับนักเรียน') && m.includes('3.2') && !m.includes('9.9'));
    assert.ok(m.includes('data-pic="hr-files:r1/pic-1-0.jpg"') && m.includes('<!--pb-->') && !m.includes('hr-files:r1/cert-1.pdf'), 'pictures in the appendix, a PDF is not drawn');
    const w = T.memoHtml(rows[1]);
    assert.ok(w.includes('ผลที่เกิดกับงาน') && w.includes('งานวัดและประเมินผล') && !w.includes('<!--pb-->'));
    const y = T.yearHtml(rows.filter((x) => x.user_id === 'me'), dir[0], 2027);
    assert.ok(!y.includes('<img src=x') && y.includes('พ.ศ. 2570') && y.includes('ยังไม่ได้รายงานผล'));
    const xl = T.xlRow(rows[0], 0);
    assert.equal(xl[7], 12); assert.equal(xl[9], 'ใช้กับนักเรียน'); assert.equal(xl[17], '3.1, 3.2');
  });
  test('dev report: own list per fiscal year; overview only for the develop job', async () => {
    job = false;
    const h = await DR.tab({ fy: '2027' });
    assert.ok(!h.includes('<img src=x'));
    assert.ok(h.includes('data-action="dr-new"') && h.includes('data-action="dr-year"'));
    assert.ok(h.includes('data-id="r1"') && h.includes('data-id="r3"') && !h.includes('data-id="r2"') && !h.includes('data-id="r4"'), 'FY 2570 = 1 Oct 2026 on, own rows only');
    assert.ok(h.includes('เขียนรายงาน') && !h.includes('rv=all'));
    assert.ok((await DR.tab({ fy: '2026' })).includes('data-id="r2"'));
    assert.ok(!(await DR.tab({ rv: 'all', fy: '2027' })).includes('บุคลากรที่รายงานแล้ว'), 'no overview without the job');
    job = true;
    const a = await DR.tab({ rv: 'all', fy: '2027' });
    assert.ok(a.includes('บุคลากรที่รายงานแล้ว') && a.includes('2 / 3') && a.includes('who=other') && !a.includes('<img src=x'));
    const one = await DR.tab({ rv: 'all', fy: '2027', who: 'other' });
    assert.ok(one.includes('data-id="r4"') && !one.includes('data-id="r1"'));
    job = false;
  });
  test('dev report: wired into งานพัฒนา, main actions and index.html; no database change needed', () => {
    const dv = fs.readFileSync(new URL('../js/develop.js', import.meta.url), 'utf8');
    assert.ok(dv.includes("DevReport.tab(q)") && !dv.includes("'dev-report'") && !dv.includes('dv-set'));
    assert.ok(main.includes('DevReport.ACTIONS'));
    assert.ok(html.indexOf('js/devreport.js') > html.indexOf('js/develop.js') && html.indexOf('js/devreport.js') < html.indexOf('js/main.js'));
    assert.ok(/devReportSave[\s\S]*hr_record_save[\s\S]*cert-[\s\S]*pic-/.test(store));
  });
}
// ---- intern app shell (16 Dec 2026): emblem header + bell, bottom bar views, show-password eye
test('intern app shell (16 Dec 2026): header emblem, bottom bar views, password eye', () => {
  const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
  assert.ok(fs.existsSync(new URL('../img/school-logo.png', import.meta.url)), 'emblem file');
  { const png = fs.readFileSync(new URL('../img/school-logo.png', import.meta.url)); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [128, 128], 'emblem 128 px'); }
  assert.ok(/<div class="hr-ibrand">[\s\S]*img\/school-logo\.png\?v=\d+[a-z]*[\s\S]*TK HR[\s\S]*งานฝึกประสบการณ์วิชาชีพ/.test(html), 'header brand');
  assert.ok(/data-action="intern-bell"[^>]*aria-label="การแจ้งเตือน"[\s\S]*class="bell-n"/.test(html), 'bell');
  for (const h of ['#/intern?v=checkin', '#/intern?v=cal', '#/intern?v=eval']) assert.ok(html.includes('href="' + h + '"'), h);
  assert.ok(html.includes('href="#/intern"') && html.includes('<span>นิเทศ</span>'));
  for (const v of ['home', 'cal', 'checkin', 'eval', 'work']) assert.ok(html.includes('data-tv="' + v + '"'), 'data-tv ' + v);
  assert.ok(!html.includes('data-action="intern-checkin"'), 'checkin is a link now');
  assert.ok(html.includes('data-lucide="briefcase-business"') && html.includes('<span>ภาระงานเพิ่มเติม</span>'));
  assert.ok(/body:not\(\.intern-mode\) \.hr-ibrand/.test(css) && /body:not\(\.intern-mode\) \.hr-ibell/.test(css), 'header parts hidden for staff');
  assert.ok(/body\.intern-mode \.tabbar \[data-action="logout"\]/.test(css), 'bar logout hidden in intern mode');
  assert.ok(main.includes('function pwEye') && /pwEye\(f\)/.test(main) && main.split('pwEye(').length >= 4, 'eye wired in sign-in and recovery');
  assert.ok(main.includes("'aria-pressed'") && main.includes("'aria-label', 'แสดงรหัสผ่าน'") && !main.includes('ซ่อนรหัสผ่าน'), 'eye: one constant label, aria-pressed carries the state');
  assert.ok(/e\.detail === 0/.test(main) && /'mousedown'[^\n]*preventDefault/.test(main), 'eye: keyboard keeps focus on the eye, mouse keeps the caret in the field');
  assert.ok(/body\.intern-mode \.topbar \.hr-ibell,body\.intern-mode \.topbar \.hr-logout\{width:44px;height:44px\}/.test(css), 'header buttons 44 px on phones');
  assert.ok(/\.pw-eye\{[^}]*width:44px[^}]*height:44px/.test(css) || /\.pw-eye\{[^}]*height:44px[^}]*width:44px/.test(css), 'eye hit area 44px');
  assert.ok(main.includes('data-tv') && !main.includes("q.v || 'home'") && main.includes('const iv = Store.isIntern() ? Intern.viewOf(q) : null;') && !/'checkin', 'cal', 'eval'/.test(main), 'bar and sidebar mark the view by the one rule (Intern.viewOf)');
  for (const [href, label] of [['#/intern', 'หน้าแรก'], ['#/intern?v=checkin', 'ลงเวลา'], ['#/intern?v=cal', 'ปฏิทิน'], ['#/intern?v=eval', 'นิเทศ']]) assert.ok(main.includes(href) && main.includes(label), 'sidebar ' + label);
});
test('PWA + push + staff bell + dark mode (17 Dec 2026)', () => {
  const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
  const man = JSON.parse(fs.readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(man.start_url, './'); assert.equal(man.scope, './'); assert.equal(man.display, 'standalone');
  for (const [i, n] of [[0, 192], [1, 512]]) {
    const png = fs.readFileSync(new URL('../' + man.icons[i].src.split('?')[0], import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [n, n], 'icon ' + n);
  }
  const stamp = (html.match(/\?v=(\d+[a-z]*)/) || [])[1];
  assert.ok(man.icons.every((x) => x.src.endsWith('?v=' + stamp)), 'manifest icons carry the page stamp');
  assert.ok(html.includes('<link rel="manifest" href="manifest.webmanifest?v=' + stamp + '">'), 'manifest linked with the stamp');
  assert.ok(html.indexOf('hr-theme') < html.indexOf('css/styles.css'), 'theme set before the styles load (no flash)');
  assert.ok(/<script src="js\/push\.js\?v=/.test(html) && html.indexOf('js/push.js') < html.indexOf('js/main.js'), 'push.js before main.js');
  assert.ok(/data-action="theme"/.test(html) && /data-action="hr-bell"[^>]*aria-label="การแจ้งเตือน"[\s\S]*?class="bell-n"/.test(html), 'theme + staff bell buttons');
  // the head script: saved choice wins, else the device
  const theme = (html.match(/<script>\n\/\* dark mode[\s\S]*?<\/script>/) || [''])[0].replace(/<\/?script>/g, '');
  const run = (saved, devDark) => { const attrs = {}; const meta = { setAttribute: (k, v) => { attrs.meta = v; } };
    vm.runInNewContext(theme, { localStorage: { getItem: () => saved }, window: { matchMedia: true }, matchMedia: () => ({ matches: devDark }),
      document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } }, querySelector: () => meta } }); return attrs; };
  assert.equal(run(null, true)['data-theme'], 'dark'); assert.equal(run(null, false)['data-theme'], 'light');
  assert.equal(run('light', true)['data-theme'], 'light'); assert.equal(run('dark', false)['data-theme'], 'dark'); assert.equal(run('dark', false).meta, '#14111A');
  // push: registers as app 'hr', the student-teacher text, TK HR link; the worker caches only stamped files in its own cache
  const push = fs.readFileSync(new URL('../js/push.js', import.meta.url), 'utf8'), sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(push.includes("const MAIN = 'https://student69-debug.github.io/TK-HR/'") && push.includes('Store.isIntern()') && !push.includes('Store.user'), 'push.js adapted');
  assert.ok(/push_subscribe', \{[^}]*p_app: 'hr'/.test(store) && /push_test', \{ p_app: 'hr' \}/.test(store), 'devices + test as app hr');
  assert.ok(sw.includes("'hr-static'") && sw.includes("'hr-badge'") && !sw.includes('sa-static'), 'own caches');
  // staff bell: escaped, only #/ links (javascript: refused), read marks + clear go to the hr_ functions
  const line = main.split('\n').find((l) => l.includes('const bellUrl'));
  const bellUrl = vm.runInNewContext(line.replace('const bellUrl =', '(').replace(/;\s*$/, ')'));
  assert.equal(bellUrl('#/leave?tab=wait'), '#/leave?tab=wait'); assert.equal(bellUrl('javascript:alert(1)'), '#/'); assert.equal(bellUrl('https://x.y/'), '#/');
  assert.ok(main.includes('esc(x.title') && main.includes('esc(x.body)') && main.includes('esc(bellUrl(x.url))'), 'bell texts escaped');
  assert.ok(/hr_notices_seen/.test(store) && /hr_bell_clear/.test(store) && /from\('hr_notices'\)\.select\('id,title,body,url,tag,at,read_at'\)/.test(store), 'store calls');
  assert.ok(/setInterval\(pollBell, 60000\)/.test(main) && /document\.hidden/.test(main), 'bell read once a minute while visible');
  // dark css: inside @media screen (print stays light), --white untouched, paper reset to light, red accent kept
  const dark = css.slice(css.indexOf('/* ---- โหมดกลางคืน'));
  assert.ok(dark.includes('@media screen{') && !/--white:/.test(dark), 'screen only, --white kept');
  assert.ok(/:is\(\.rp,\.rp-a4,\.rp-official,\.rp-preview,#print-sheet,\.pk22,\.pk03\)\{color-scheme:light;/.test(dark), 'paper stays light');
  assert.ok(/\.btn\.primary\{--c:#FF4D55\}/.test(dark), 'red accent');
});
test('top-bar user chip like Student Life: picture + name + TK HR role, escaped, staff only (20 Dec 2026)', () => {
  assert.ok(/<button type="button" class="user-chip hr-uchip" id="hr-uchip" data-action="account"[^>]*hidden><\/button>\s*<button class="icon-btn hr-logout"/.test(html), 'chip (button: บัญชีของฉัน) before sign-out, hidden until filled');
  const src = main.slice(main.indexOf('function drawUser()'), main.indexOf('async function render()'));
  const el = { hidden: true, dataset: {}, innerHTML: '', title: '' };
  let hyd = 0;
  const ctx = { document: { getElementById: () => el }, ROLE_TH: { hr_admin: 'ผู้ดูแลเว็บ TK HR', hr_approver: 'ผู้อนุมัติ (ผอ. / รองฯ)' },
    STAFF_TYPES: { teacher_gov: 'ข้าราชการครู' }, fullName: (p) => (p.prefix || '') + p.first_name + ' ' + p.last_name,
    esc: (x) => String(x).replace(/</g, '&lt;'), UI: { staffAvatar: (id, n) => '<span class="avatar">' + id + '</span>', hydratePhotos: () => { hyd++; } }, Store: null };
  const draw = vm.runInNewContext(src + '; drawUser', ctx);
  const st = (o) => Object.assign({ profile: { id: 'u1', name: 'บัญชี <x>' }, me: null, roles: [], isStaff: () => true, isIntern: () => false, isAdmin: () => false }, o);
  ctx.Store = st({}); draw();
  assert.equal(el.hidden, false); assert.ok(el.innerHTML.includes('บัญชี &lt;x>') && el.innerHTML.includes('<span>บุคลากร</span>'), 'account name escaped, default role');
  ctx.Store = st({ me: { prefix: 'นาย', first_name: 'ก', last_name: 'ข', position: 'ครู' }, roles: ['hr_admin'], isAdmin: () => true }); draw();
  assert.ok(el.innerHTML.includes('<b>นายก ข</b>') && el.innerHTML.includes('ผู้ดูแลเว็บ TK HR'), 'registry name + TK HR role');
  const n = hyd; draw(); assert.equal(hyd, n, 'not redrawn when nothing changed');
  ctx.Store = st({ me: { first_name: 'ก', last_name: 'ข', staff_type: 'teacher_gov' } }); draw();
  assert.ok(el.innerHTML.includes('ข้าราชการครู'), 'staff type when no position');
  ctx.Store = st({ isIntern: () => true, isStaff: () => false }); draw(); assert.equal(el.hidden, true, 'student teachers: hidden');
});

test('cancelled back-dated request: delete button + password dialog, not for pending / executives (20 Dec 2026)', () => {
  const intern = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
  const line = intern.split('\n').find((l) => l.includes('data-action="intern-fix-delete"'));
  assert.ok(line && /f\.status === 'cancelled'/.test(line) && /role === 'executive'/.test(line), 'only cancelled rows, never for executives');
  assert.ok(/'intern-fix-delete': \(b\) => \{[\s\S]{0,400}UI\.deleteDialog\([\s\S]{0,400}Store\.internFixDelete\(f\.id, pw\)/.test(intern), 'password dialog');
  assert.ok(/rpc\('hr_intern_fix_delete', \{ p_id: id, p_password: password \}\)/.test(store), 'store calls the RPC with the password');
  const mig = fs.readFileSync(new URL('../db/migrations/20261220093000_hr_intern_fix_delete_null_fix.sql', import.meta.url), 'utf8');
  assert.ok(mig.includes('coalesce(private.hr_intern_sees(v_x.intern_id), false)'), 'NULL from hr_intern_sees is a refusal');
});
test('passwords: Thai auth messages, 60 s wait on ลืมรหัสผ่าน, change password checks the old one (20 Dec 2026)', () => {
  const src = main.slice(main.indexOf('function authText(e)'), main.indexOf('  // "ลืมรหัสผ่าน?" waits'));
  const authText = vm.runInNewContext('const errText = (e) => (e && e.message) || String(e);' + src + '; authText');
  assert.ok(/อีก 37 วินาที/.test(authText({ message: 'For security purposes, you can only request this after 37 seconds.' })), 'wait seconds');
  assert.ok(/ขอบ่อยเกินไป/.test(authText({ message: 'email rate limit exceeded' })));
  assert.ok(/ไม่ซ้ำรหัสเดิม/.test(authText({ message: 'New password should be different from the old password.' })));
  assert.ok(/หลุดในอินเทอร์เน็ต/.test(authText({ message: 'Password is known to be weak and easy to guess (pwned)' })));
  assert.equal(authText({ message: 'other' }), 'other');
  assert.ok(/fgBusy/.test(main) && /resetHold\(RESET_WAIT\)/.test(main) && /RESET_WAIT = 60/.test(main), 'one request at a time + 60 s wait');
  assert.ok(/signInWithPassword\(\{ email, password: current \}\)[\s\S]{0,300}updateUser\(\{ password: next \}\)/.test(store), 'old password checked before the change');
  assert.ok(/'change-password': \(\) => passwordDialog\(\)/.test(main) && /account: \(\) => accountDialog\(\)/.test(main), 'actions');
  const intern = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
  assert.ok(/helpCard\(x\) \+ accountCard\(\)/.test(intern) && /data-action="change-password"/.test(intern), 'student teachers have the button on their home');
});
test('temporary password: intern job only, shown once, own password first at the next sign-in (20 Dec 2026)', () => {
  const intern = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
  assert.ok(/off && x\.user_id \? `<button class="btn amber" data-action="intern-temp-pw"/.test(intern), 'button only for the intern job and a linked account');
  assert.ok(/'intern-temp-pw': \(b\) => tempPwDialog/.test(intern) && /internTempPassword\(x\.id, v\.password\)/.test(intern), 'action + rpc');
  assert.ok(/<div class="temp-pw" id="in-temp-pw">\$\{esc\(r\.password\)\}<\/div>/.test(intern), 'password escaped');
  assert.ok(/hr_intern_temp_password/.test(store) && /hr_temp_pw_until/.test(store) && /hr_temp_pw_done/.test(store), 'store calls');
  assert.ok(/tempPwUntil\(\)\.catch\(\(\) => null\)\) return recoveryScreen\(true\)/.test(main), 'boot asks for an own password');
  assert.ok(/if \(temp\) await Store\.tempPwDone\(\)/.test(main), 'mark cleared after the change');
  const mig = fs.readFileSync(new URL('../db/migrations/20261220120000_hr_intern_temp_password.sql', import.meta.url), 'utf8');
  assert.ok(/hr_job\('intern'\)/.test(mig) && /not in \('intern', 'pending'\)/.test(mig) && /hr_check_password/.test(mig) && /from public, anon;/.test(mig), 'database rules');
});
test('duties with a picture and help records: deleted by the intern job with a password, into the bin (21 Dec 2026)', () => {
  const w = fs.readFileSync(new URL('../js/internwork.js', import.meta.url), 'utf8');
  assert.ok(/data-action="iw-work-del" data-kind="duty"/.test(w) && /data-action="iw-work-del" data-kind="help"/.test(w), 'both tables have the button');
  assert.ok(/\$\{job \? \`<td><button type="button" class="icon-btn" data-action="iw-work-del" data-kind="help"/.test(w), 'help delete only for the intern job');
  assert.ok(/UI\.deleteDialog\(\{ title: duty \? 'ลบเวร'/.test(w) && /Store\.internWorkDelete\(kind, id, pw\)/.test(w), 'password dialog');
  assert.ok(/hr_intern_work_delete/.test(store), 'store call');
  const mig = fs.readFileSync(new URL('../db/migrations/20261221090000_hr_intern_work_delete.sql', import.meta.url), 'utf8');
  assert.ok(/hr_job\('intern'\)/.test(mig) && /hr_check_password/.test(mig) && /'intern_work'/.test(mig) && /from public, anon;/.test(mig), 'database rules');
});
test('check-in hours per student teacher (23 Dec 2026): own window, default otherwise, reminder in the last 30 minutes', () => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const c = { console, Intl, UI: { esc, icon: () => '', fmtDate: (d) => d, toast() {}, picImg: () => '', staffInitial: () => '?' }, window: {},
    Store: { isIntern: () => false, job: () => true, profile: { id: 'me' }, internDays: [], internHolidays: [], internLeaves: [], internEvals: [], internScores: new Map(), internDuties: [], internAssists: [], internConf: null } };
  vm.createContext(c); vm.runInContext('var window = this.window;', c);
  for (const f of ['hrlib.js', 'intern.js', 'internwork.js']) vm.runInContext(fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8'), c);
  const I = c.window.Intern._test, W = c.window.InternWork._test;
  const own = { id: 'a', win: { in_from: '06:30', in_to: '07:30', out_to: '17:00' } }, def = { id: 'b' };
  assert.equal(I.winOf(own).in.join(), '06:30,07:30'); assert.equal(I.winOf(own).out.join(), '15:20,17:00', 'missing key = default');
  assert.equal(I.winOf(def).in.join(), '05:00,08:00');
  assert.deepEqual(['06:29', '06:30', '07:30', '07:31'].map((h) => I.inWin('in', h, own)), [false, true, true, false]);
  assert.equal(I.inWin('in', '07:50', def), true, 'default window when the student has none');
  assert.equal(W.remindOf(own, 'in').slice(0, 2).join(), '07:00,07:30'); assert.equal(W.remindOf(def, 'out').slice(0, 2).join(), '18:30,19:00');
  const card = I.winCard({ id: 'a<x', win: own.win });
  assert.ok(card.includes('06:30–07:30 น.') && card.includes('กำหนดเฉพาะคนนี้') && card.includes('data-action="intern-win"') && !card.includes('a<x'), 'card + escaped id');
  const intern = fs.readFileSync(new URL('../js/intern.js', import.meta.url), 'utf8');
  assert.ok(intern.includes("inWin('in', now, x)") && intern.includes("winText('in', x)"), 'today card uses the student window');
  assert.ok(/hr_intern_win_set/.test(store) && /join_code_id,win'/.test(store), 'store');
  const mig = fs.readFileSync(new URL('../db/migrations/20261223090000_hr_intern_win.sql', import.meta.url), 'utf8');
  assert.ok(/hr_job\('intern'\)/.test(mig) && /from public, anon;/.test(mig) && /v_hm not between v_a and v_b/.test(mig) && /'05:00' and '21:00'/.test(mig), 'database rules');
});
test('งานสารบรรณ (27 Dec 2026): shared saraban.js is a byte copy of the master, menu item hidden without it, not a team job', () => {
  const mine = fs.readFileSync(new URL('../js/saraban.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const master = new URL('../../THK-Repair/js/saraban.js', import.meta.url);
  if (fs.existsSync(master)) assert.equal(mine, fs.readFileSync(master, 'utf8').replace(/\r\n/g, '\n'), 'js/saraban.js differs from THK-Repair (copy the master)');
  const box = vm.createContext({ window: {} }); box.window.window = box.window;
  vm.runInContext(fs.readFileSync(new URL('../js/modules.js', import.meta.url), 'utf8').replace(/^\(function/m, '(function'), box);
  const it = box.window.HRMods.find('sb').it;
  assert.equal(it.route, 'sb'); assert.equal(it.show(), false, 'no Sb loaded = no menu item');
  box.window.Sb = { on: () => true, me: { waiting: 2 } }; box.Sb = box.window.Sb;
  assert.equal(it.show(), true); assert.ok(/\(2\)/.test(box.window.HRMods.label(it)));
  assert.ok(/SKIP = \[[^\]]*'sb'/.test(fs.readFileSync(new URL('../js/team.js', import.meta.url), 'utf8')), 'team page skips sb');
  assert.ok(/sb: async \(q\) =>/.test(main) && /site: 'hr', dept: 'hr'/.test(main), 'page + init');
});
test('งานสารบรรณ (1 Jan 2027): an ordinary teacher gets only ขอเลขหนังสือ + คำขอของฉัน; department sites list only their own department, TK ONE lists all', () => {
  const box = vm.createContext({ window: {}, UI: { esc: (x) => String(x), icon: () => '' } }); box.window.window = box.window;
  vm.runInContext(fs.readFileSync(new URL('../js/saraban.js', import.meta.url), 'utf8'), box);
  const Sb = box.window.Sb;
  Sb.init({ site: 'hr', dept: 'hr', base: '#/sb' });
  Sb.me = { on: true, depts: [] };
  assert.equal(JSON.stringify(Sb.menu().map((m) => m[0])), '["sb/new","sb/mine"]', 'ordinary teacher: two items only');
  Sb.me = { on: true, depts: [{ dept: 'hr', role: 'dept_clerk' }] };
  assert.ok(Sb.menu().map((m) => m[0]).includes('sb'), 'department clerk: overview');
  Sb.me = { on: true, clerk: true, depts: [] };
  assert.ok(Sb.menu().map((m) => m[0]).includes('sb/queue'), 'central clerk: queue');
  const src = fs.readFileSync(new URL('../js/saraban.js', import.meta.url), 'utf8');
  assert.ok(/const allDepts = \(\) => H\(\)\.site === 'onestop'/.test(src) && (src.match(/here\(S\.list\)/g) || []).length >= 2 && /const lock = full && !allDepts\(\)/.test(src), 'lists narrowed to the site department');
  assert.ok(/!desk\(\) && !q\.get\('id'\)/.test(src), 'ordinary teacher opening the overview lands on คำขอของฉัน');
});
// ---- home: แจ้งเตือนของฉัน + ปฏิทินกลาง + ข่าวและประกาศ (js/home.js, 27 Dec 2026)
test('home: retirement day = 30 Sep of the fiscal year; time left in years / months / days', () => {
  assert.equal(HR.retireDate('1966-10-01'), '2026-09-30');
  assert.equal(HR.retireDate('1966-10-02'), '2027-09-30');
  assert.equal(HR.retireDate(''), null);
  assert.deepEqual({ ...HR.timeLeft('2027-09-30', '2026-12-27') }, { y: 0, m: 9, d: 3, days: 277 });
  assert.deepEqual({ ...HR.timeLeft('2030-01-05', '2026-12-27') }, { y: 3, m: 0, d: 9, days: 1105 });
  assert.equal(HR.timeLeft('2026-12-01', '2026-12-27').days, -26);
  assert.equal(HR.timeLeft('bad', '2026-12-27'), null);
});
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bad = '<img src=x onerror=1>';
  const hctx = { console, Intl, window: {}, HR, Records: { coverOf: (x) => (x.files || []).find((f) => /\.(jpe?g|png)$/i.test(f)) || '' },
    UI: { esc, icon: () => '', empty: (t) => t }, Store: { profile: { id: 'me' } } };
  hctx.window.Leave = { KINDS: { sick: 'ลาป่วย' } };
  vm.createContext(hctx);
  vm.runInContext(fs.readFileSync(new URL('../js/home.js', import.meta.url), 'utf8'), hctx);
  const H = hctx.window.HomeDash._test;
  const now = new Date('2026-12-27T05:00:00Z');
  const me = { id: 'p1', staff_type: 'teacher_gov', birth_date: '1967-03-15' };
  const lic = (d2, extra = {}) => ({ kind: 'license', user_id: 'me', status: 'open', title: bad, d2, data: {}, ...extra });
  test('home alerts: retirement countdown, licence days left / expired / missing, escaped', () => {
    let h = H.alertsHtml(me, [lic('2027-03-01')], now);
    assert.ok(h.includes('เกษียณอายุราชการ') && h.includes('อีก 9 เดือน') && h.includes('2570'), 'retire FY 2027 = พ.ศ. 2570');
    assert.ok(/hm-tile amber[^]*ใบอนุญาต[^]*อีก 64 วัน/.test(h), 'licence within 180 days = amber');
    assert.ok(!h.includes(bad) && h.includes('&lt;img'), 'licence number escaped');
    h = H.alertsHtml(me, [lic('2026-12-01')], now);
    assert.ok(/hm-tile red[^]*หมดอายุแล้ว/.test(h));
    h = H.alertsHtml(me, [lic('2031-01-01', { user_id: 'other' })], now);
    assert.ok(h.includes('ยังไม่ได้บันทึก') && h.includes('data-kind="license"'), 'someone else\'s licence is not mine');
    assert.equal(H.alertsHtml({ id: 'p2', staff_type: 'temp_employee' }, [], now), '', 'no tile for temporary staff without a licence');
    assert.ok(H.alertsHtml({ id: 'p3', staff_type: 'teacher_gov' }, [], now).includes('ยังไม่มีวันเกิด'));
    assert.equal(H.alertsHtml(null, [], now), '');
  });
  const d = { dev: { trainings: [{ name: bad, date_time_groups: [{ date: '2026-12-28', timeStart: '09:00' }] }], news: [{ id: 'n1', title: 'ข่าวพัฒนา', news_date: '2026-12-20', is_pinned: false, image_url: 'javascript:alert(1)' }] },
    holidays: [{ day: '2026-12-31', name: 'สิ้นปี' }], leaves: [{ kind: 'sick', start_date: '2026-12-21', end_date: '2026-12-23', status: 'approved' }],
    recs: [{ kind: 'trip', user_id: 'me', status: 'pending', title: 'ไปอบรม', d1: '2026-12-10', d2: '2026-12-11', data: {} },
      { kind: 'trip', user_id: 'x', person_id: 'y', status: 'approved', title: 'ของคนอื่น', d1: '2026-12-12', data: {} },
      { kind: 'meeting', status: 'open', title: 'ประชุมครู', d1: '2026-12-15', data: { time: '15:30' } },
      { id: 'r1', kind: 'news', status: 'open', title: bad, d1: '2026-12-01', data: { pin: true }, files: ['r1/f-1.png'] },
      { id: 'r2', kind: 'news', status: 'open', title: 'หมดเวลา', d1: '2026-11-01', d2: '2026-11-30', data: {} }] };
  test('home calendar: trainings, holidays, own leaves (each day), own trips only, meetings; escaped', () => {
    const ev = H.events(d, me);
    const by = (s) => Array.from(ev.filter((e) => e.src === s), (e) => e.date);
    assert.deepEqual(by('leave'), ['2026-12-21', '2026-12-22', '2026-12-23']);
    assert.deepEqual(by('trip'), ['2026-12-10', '2026-12-11'], 'only my own trips');
    assert.deepEqual(by('meet'), ['2026-12-15']); assert.deepEqual(by('hol'), ['2026-12-31']); assert.deepEqual(by('train'), ['2026-12-28']);
    const c = H.calHtml(ev, { m: '2026-12', d: '2026-12-28' }, now);
    assert.ok(!c.day.includes(bad) && c.day.includes('&lt;img'));
    assert.ok(c.cal.includes('dv-cell hm-cell today') && /hol" href/.test(c.cal), 'today + holiday cell');
    assert.equal(H.eachDay('2026-12-01', '2027-12-01').length, 62, 'a wrong end date cannot flood the calendar');
  });
  test('home calendar (1 Jan 2027): ประชาสัมพันธ์ + ยกย่องเชิดชูเกียรติ on their dates, filter chips keep the choice in links', () => {
    const d2 = { ...d, dir: [{ id: 'pp', prefix: 'ครู', first_name: 'เก่ง', last_name: bad }],
      recs: [...d.recs, { id: 'h1', kind: 'honor', status: 'open', title: bad, d1: '2026-12-05', person_id: 'pp', data: {} }, { id: 'h2', kind: 'honor', status: 'cancelled', title: 'ยกเลิก', d1: '2026-12-06', data: {} }] };
    const ev = H.events(d2, me);
    const by = (s) => Array.from(ev.filter((e) => e.src === s), (e) => e.date);
    assert.deepEqual(by('news').sort(), ['2026-11-01', '2026-12-01', '2026-12-20'], 'board news (also past ones) + งานพัฒนา news');
    assert.deepEqual(by('honor'), ['2026-12-05'], 'cancelled honor left out');
    const d1 = H.calHtml(ev, { m: '2026-12', d: '2026-12-01', f: 'all' }, now), d20 = H.calHtml(ev, { m: '2026-12', d: '2026-12-20', f: 'all' }, now);
    assert.ok(d1.day.includes('data-action="rec-news"') && d20.day.includes('data-action="dev-news"') && !d1.day.includes('<img src=x'), 'news rows open the news dialog; escaped');
    const only = H.calHtml(ev, { m: '2026-12', f: 'honor' }, now);
    assert.ok(only.cal.includes('hm-f s-honor on') && /f=honor/.test(only.cal) && !only.day.includes('ประชุมครู') && !only.day.includes('dev-news'), 'only ยกย่อง shown, links keep f');
    const two = H.calHtml(ev, { m: '2026-12', d: '2026-12-15', f: 'honor,meet' }, now);
    assert.ok(two.day.includes('ประชุมครู') && !two.day.includes('dev-news'));
    assert.deepEqual(Array.from(H.filterOf({ f: 'nope' })), Object.keys(H.SRC), 'unknown = every source');
    assert.ok(H.calHtml(ev, { m: '2026-12', d: '2026-12-05', f: 'all' }, now).day.includes('ยกย่องเชิดชูเกียรติ'));
  });
  test('home news: both sources, pinned first, expired hidden, unsafe picture link dropped, escaped', () => {
    const items = H.newsItems(d, now);
    assert.deepEqual(Array.from(items, (x) => x.id), ['r1', 'n1']);
    assert.equal(items[1].img, '', 'javascript: picture dropped');
    const h = H.newsHtml(items);
    assert.ok(!h.includes(bad) && h.includes('data-action="rec-news"') && h.includes('data-action="dev-news"') && h.includes('hr-files:r1/f-1.png'));
  });
  test('home: wired into the staff home, loaded before main.js, board has pin + cover', () => {
    assert.ok(main.includes('HomeDash.html(me, q || {})') && main.includes("async ''(q)"));
    assert.ok(html.indexOf('js/home.js') > html.indexOf('js/develop.js') && html.indexOf('js/home.js') < html.indexOf('js/main.js'));
    const rec = fs.readFileSync(new URL('../js/records.js', import.meta.url), 'utf8');
    assert.ok(rec.includes("f('pin', 'ปักหมุดไว้บนสุด") && rec.includes("'rec-news'") && rec.includes('hr-files:'));
    assert.ok(store.includes(".eq('user_id', this.profile.id)") && store.includes('this.myLeaves = null'), 'own leaves only, reset after a leave write');
  });
}
// ---- School Connex parser (js/scx.js, 1 Jan 2027): the two SCX exports → rows; made-up data only
{
  const sctx = { console, window: {} };
  vm.createContext(sctx);
  try { vm.runInContext(fs.readFileSync(new URL('../js/scx.js', import.meta.url), 'utf8'), sctx); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const S = sctx.window.SCX;
  const plain = (v) => JSON.parse(JSON.stringify(v));  // objects from the vm have another prototype
  const row = (cells, n = 13) => Array.from({ length: n }, (_, k) => cells[k] ?? '');
  const day = (label, i = '-', lm = '-', o = '-') => row({ 0: label, 4: i, 5: lm, 7: i === '-' ? '' : 'ประตู 1', 10: o, 11: '-', 12: o === '-' ? '' : 'ประตู 2' });
  const timeFile = (days) => [
    row({ 0: 'รายงานสรุปการบันทึกเวลาเข้า-ออกโรงเรียน รายบุคคล ย้อนหลัง' }),
    row({ 0: 'รหัสประจำตัว', 1: 'ชื่อ-นามสกุล', 4: 'เวลาเข้า', 7: 'เครื่องสแกน', 10: 'เวลาออก', 12: 'เครื่องสแกน' }),
    row({ 0: 'แผนก ทดสอบ' }),
    row({ 0: 'หัวกลุ่ม', 4: 'เวลาเข้า-ออกงาน : 08:00 - 15:20 น.' }),
    ...days,
  ];
  test('SCX parser: time file', () => {
    const rows = timeFile([
      row({ 0: '69001', 1: 'นายสมมติ ทดสอบ' }),
      day('30 พฤศจิกายน 2569', '07:41 น.', '-', '15:32 น.'),
      day('1 ธันวาคม 2569', '08:12 น.', '12', '-'),
      day('2 ธันวาคม 2569'),
      row({ 0: '69002', 1: 'นางสาวตัวอย่าง ระบบ' }),
      day('1 ธันวาคม 2569 (วันหยุดทดสอบ)', '-', '-', '16:00 น.'),
    ]);
    assert.equal(S.detect(rows), 'time');
    const t = plain(S.parseTime(rows));
    assert.equal(t.d1, '2026-11-30'); assert.equal(t.d2, '2026-12-02');
    assert.equal(t.rows.length, 3, 'blank day dropped');
    assert.deepEqual(t.rows[0], { c: '69001', d: '2026-11-30', i: '07:41', lm: null, o: '15:32', di: 'ประตู 1', do: 'ประตู 2' });
    assert.deepEqual(t.rows[1], { c: '69001', d: '2026-12-01', i: '08:12', lm: 12, o: null, di: 'ประตู 1', do: null });
    assert.deepEqual(t.rows[2], { c: '69002', d: '2026-12-01', i: null, lm: null, o: '16:00', di: null, do: 'ประตู 2' });
    assert.deepEqual(t.codes[0], { c: '69001', n: 'นายสมมติ ทดสอบ', dp: 'แผนก ทดสอบ', f: '2026-11-30', l: '2026-12-02' });
    assert.deepEqual(t.codes[1], { c: '69002', n: 'นางสาวตัวอย่าง ระบบ', dp: 'แผนก ทดสอบ', f: '2026-12-01', l: '2026-12-01' });
    assert.deepEqual(t.skipped, []);
    assert.deepEqual(plain(S.parseTime(rows)), t, 'the same file gives the same rows');
  });
  const leaveRow = (no, form, d1, d2, amt, kind, detail, proof) => row({ 0: no, 1: form, 4: d1, 5: d2, 6: amt, 7: kind, 8: detail, 9: proof, 12: '1/11/2026', 14: 'ผู้ยื่น', 15: '2/11/2026', 16: 'ผู้อนุมัติ สมมติ' }, 17);
  test('SCX parser: leave file', () => {
    const rows = [
      row({ 0: 'ประเภทการลา :' }, 17),
      row({ 11: 'ข้อมูล ณ วันที่ ', 13: '01 พฤศจิกายน 2569 ถึง 30 พฤศจิกายน 2569' }, 17),
      row({ 0: 'ลำดับ', 1: 'รูปแบบการลา', 4: 'ตั้งแต่วันที่', 5: 'ถึงวันที่', 6: 'จำนวน', 7: 'ประเภทการลา', 8: 'รายละเอียดเพิ่มเติม', 9: 'หลักฐานประกอบ', 12: 'วันที่ยื่นคำร้อง', 16: 'ผุ้อนุมัติ' }, 17),
      row({ 0: 'แผนก ทดสอบ' }, 17),
      row({ 0: '69001  สมมติ ทดสอบ' }, 17),
      leaveRow('1', 'เต็มวัน', '19/10/2026', '27/02/2027', '90.00 วัน', 'ลาคลอด', '', 'มี'),
      leaveRow('2', 'ครึ่งวันบ่าย', '5/11/2026', '5/11/2026', '2.33 ชั่วโมง', 'ลาป่วย', 'ไปหาหมอ <b>', 'ไม่มี'),
    ];
    assert.equal(S.detect(rows), 'leave');
    const l = plain(S.parseLeave(rows));
    assert.equal(l.d1, '2026-11-01', 'range from the title, not the rows'); assert.equal(l.d2, '2026-11-30');
    assert.deepEqual(l.rows[0], { c: '69001', form: 'เต็มวัน', d1: '2026-10-19', d2: '2027-02-27', amt: 90, unit: 'day', kind: 'ลาคลอด', proof: true, filed: '2026-11-01', appr: '2026-11-02', by: 'ผู้อนุมัติ สมมติ' });
    assert.equal(l.rows[1].amt, 2.33); assert.equal(l.rows[1].unit, 'hour'); assert.equal(l.rows[1].proof, false);
    assert.equal(l.rows.length, 2); assert.deepEqual(l.skipped, []);
    assert.ok(!JSON.stringify(l).includes('ไปหาหมอ'), 'detail column never read');
  });
  test('SCX parser: bad rows are skipped with a reason', () => {
    const t = S.parseTime(timeFile([
      row({ 0: '69001', 1: 'นายสมมติ ทดสอบ' }),
      day('31 กุมภาพันธ์ 2569', '07:00 น.'),
      day('1 ธันวาคม 2569', '25:99 น.'),
      day('2 ธันวาคม 2569', '07:00 น.'),
    ]));
    assert.equal(t.skipped.length, 2);
    assert.ok(t.skipped.every((x) => x.row > 0 && x.why));
    assert.equal(t.rows.length, 1);
    assert.equal(S.thaiDate('31 กุมภาพันธ์ 2569'), ''); assert.equal(S.dmy('31/02/2026'), ''); assert.equal(S.dmy('26/10/2026'), '2026-10-26');
    assert.equal(S.detect([['อย่างอื่น']]), null);
  });
  test('SCX parser: a leave file that mentions เวลาเข้า is still a leave file', () => {
    assert.equal(S.detect([['ประเภทการลา :'], ['ลืมสแกนเวลาเข้า']]), 'leave');
  });
  test('SCX parser: a broken person row never passes its rows to the person above', () => {
    const t = plain(S.parseTime(timeFile([
      row({ 0: '69001', 1: 'นายสมมติ ทดสอบ' }),
      day('1 ธันวาคม 2569', '07:00 น.'),
      row({ 0: '6900', 1: 'นายรหัส ผิด' }),
      day('2 ธันวาคม 2569', '07:00 น.'),
    ])));
    assert.deepEqual(t.rows.map((x) => [x.c, x.d]), [['69001', '2026-12-01']]);
    assert.equal(t.codes[0].l, '2026-12-01');
    assert.equal(t.skipped.length, 2, 'the broken row and its day');
    const l = plain(S.parseLeave([
      row({ 0: '69001  สมมติ ทดสอบ' }, 17),
      leaveRow('1', 'เต็มวัน', '2/11/2026', '2/11/2026', '1.00 วัน', 'ลาป่วย', '', 'ไม่มี'),
      row({ 0: '690022  รหัส ผิด' }, 17),
      leaveRow('1', 'เต็มวัน', '3/11/2026', '3/11/2026', '1.00 วัน', 'ลาป่วย', '', 'ไม่มี'),
      row({ 0: '69003  อีก คน' }, 17),
      row({ 0: '69004' }, 17),
      leaveRow('1', 'เต็มวัน', '4/11/2026', '4/11/2026', '1.00 วัน', 'ลาป่วย', '', 'ไม่มี'),
    ]));
    assert.deepEqual(l.rows.map((x) => [x.c, x.d1]), [['69001', '2026-11-02']]);
    assert.equal(l.skipped.length, 4);
  });
  test('SCX parsePattern: date first, late from 08:00, header skipped, bad rows reported', () => {
    const lines = [
      'วันที่\tเลข\tเวลามา\tเครื่อง\tเวลากลับ\tเครื่อง\tการลา\tรายละเอียด', // header, row 1, skipped silently
      '2/12/2569\t69001\t08:15\tเครื่อง1\t16:00\tเครื่อง2\t\t', // พ.ศ. date, late 15
      '2026-12-03\t69002\t07:30\t-\t15:30\t-\tลาป่วย\tหมายเหตุ', // ค.ศ. date, not late, dashes = no device
      '2026-12-04\t69003\t\t\t\t\tลากิจ', // leave only, no times
      'bad\t69004\t08:00\t\t\t\t', // bad date
      '2026-12-05\t6900\t08:00\t\t\t\t', // bad id
      '2026-12-06\t69005\t25:99\t\t\t\t', // bad time
      '2026-12-07\t69006\t\t\t\t\t', // neither time nor leave
      '2/12/2569\t69001\t09:00\t\t\t\t', // duplicate code+date
    ].join('\n');
    const r = plain(S.parsePattern(lines));
    assert.deepEqual(r.rows, [
      { c: '69001', d: '2026-12-02', i: '08:15', lm: 15, o: '16:00', di: 'เครื่อง1', do: 'เครื่อง2' },
      { c: '69002', d: '2026-12-03', i: '07:30', lm: 0, o: '15:30', lk: 'ลาป่วย' },
      { c: '69003', d: '2026-12-04', lk: 'ลากิจ' },
    ]);
    assert.deepEqual(r.skipped.map((x) => x.row), [5, 6, 7, 8, 9]);
    assert.deepEqual(r.codes.map((x) => x.c), ['69001', '69002', '69003']);
  });
  test('SCX parsePattern: | and - separators, late capped at 600', () => {
    const pipe = plain(S.parsePattern('2026-12-02|69001|09:00|ก|16:30|ข|'));
    assert.deepEqual(pipe.rows, [{ c: '69001', d: '2026-12-02', i: '09:00', lm: 60, o: '16:30', di: 'ก', do: 'ข' }]);
    const dash = plain(S.parsePattern('15/1/2569-69001-08:30--16:00--'));
    assert.deepEqual(dash.rows, [{ c: '69001', d: '2026-01-15', i: '08:30', lm: 30, o: '16:00' }]);
    const dashMore = plain(S.parsePattern('2026-12-02-69001-07:55-ประตู1-16:20-ประตู2\n10/11/2569-69003-----ลาป่วย-ไข้หวัด\n10/11/2569-69004-08:00-ประตู1'));
    assert.deepEqual(dashMore.rows, [
      { c: '69001', d: '2026-12-02', i: '07:55', lm: 0, o: '16:20', di: 'ประตู1', do: 'ประตู2' },
      { c: '69003', d: '2026-11-10', lk: 'ลาป่วย' },
      { c: '69004', d: '2026-11-10', i: '08:00', lm: 0, di: 'ประตู1' },
    ]);
    const late = plain(S.parsePattern('2026-12-02\t69001\t23:00\t\t\t\t'));
    assert.equal(late.rows[0].lm, 600); // (23:00 − 08:00) = 900 min, capped at 600
  });
  test('SCX parser: a date-like row in another shape is reported, not dropped', () => {
    const t = plain(S.parseTime(timeFile([
      row({ 0: '69001', 1: 'นายสมมติ ทดสอบ' }),
      day('1 ธันวาคม', '07:00 น.'),
      day('2 ธันวาคม 2569 วันหยุด', '07:00 น.'),
      day('3 ธันวาคม 2569', '07:00 น.'),
    ])));
    assert.equal(t.skipped.length, 2);
    assert.deepEqual(t.rows.map((x) => [x.c, x.d]), [['69001', '2026-12-03']], 'the person stays current');
  });
  test('SCX name matching: only the registry prefix column is stripped', () => {
    const got = plain(S.suggest(
      [{ c: '69001', n: 'นางสาวนางนวล สมใจ' }, { c: '69002', n: 'นายนายิกา ทดสอบ' }, { c: '69003', n: 'Mr. John Smith' }],
      [{ id: 'a', prefix: 'นางสาว', first_name: 'นางนวล', last_name: 'สมใจ' }, { id: 'b', prefix: '', first_name: 'นายิกา', last_name: 'ทดสอบ' }, { id: 'c', prefix: 'Mr', first_name: 'John', last_name: 'Smith' }]));
    assert.deepEqual(got.map((x) => [x.how, x.id]), [['exact', 'a'], ['exact', 'b'], ['exact', 'c']]);
  });
  test('SCX name matching', () => {
    assert.equal(S.norm('นางสาวสมหญิง  ใจดี'), S.norm('สมหญิง ใจดี'));
    assert.equal(S.norm('Mr. John  Smith'), 'john smith');
    assert.equal(S.norm('ว่าที่ร้อยตรีหญิงก ข'), 'ก ข');
    assert.equal(S.norm('ว่าที่ ร.ต.หญิง ก ข'), 'ก ข');
    assert.equal(S.norm('ครู เเก้ว นํ้าใจ'), S.norm('แก้ว น้ำใจ'));
    assert.equal(S.norm('Mrinal Das'), 'mrinal das');
    const p = (id, first_name, last_name, scx_code = null) => ({ id, prefix: 'นาย', first_name, last_name, scx_code });
    const got = plain(S.suggest(
      [{ c: '69001', n: 'นายเอก ใจดี' }, { c: '69002', n: 'นางซ้ำ ชื่อเดิม' }, { c: '69003', n: 'นางสาวดวง สกุลใหม่' }, { c: '69004', n: 'Mr. Nobody Here' }],
      [p('a', 'เอก', 'ใจดี'), p('b', 'ซ้ำ', 'ชื่อเดิม'), p('c', 'ซ้ำ', 'ชื่อเดิม'), p('d', 'ดวง', 'สกุลเก่า'), p('e', 'อื่น', 'คน')]));
    assert.deepEqual(got, [
      { c: '69001', id: 'a', how: 'exact', ids: [] }, { c: '69002', id: null, how: 'dup', ids: ['b', 'c'] },
      { c: '69003', id: 'd', how: 'first', ids: [] }, { c: '69004', id: null, how: 'none', ids: [] }]);
    const more = plain(S.suggest(
      [{ c: '69005', n: 'หนึ่ง กลาง ท้าย' }, { c: '69006', n: 'ชื่อใหม่ สกุลคง' }, { c: '69007', n: 'เอก ใจดี' }],
      [p('f', 'หนึ่ง', 'ท้าย'), p('g', 'ชื่อเก่า', 'สกุลคง'), p('h', 'เอก', 'ใจดี', '69007')]));
    assert.deepEqual(more.map((x) => [x.how, x.id]), [['parts', 'f'], ['last', 'g'], ['linked', 'h']]);
  });
}
// ---- attendance store (1 Jan 2027): Store.scx* methods and the fake database of the layout tests; made-up data only
{
  const dir = new URL('../db/migrations/', import.meta.url);
  const sql = fs.readdirSync(dir).filter((f) => /hr_scx.*\.sql$/.test(f)).map((f) => fs.readFileSync(new URL(f, dir), 'utf8')).join('\n');
  test('attendance store: every rpc name exists in the migration files', () => {
    const calls = [...store.matchAll(/rpc\('(hr_scx_\w+)'(?:,\s*\{([^}]*)\})?/g)];
    assert.deepEqual([...new Set(calls.map((m) => m[1]))].sort(), ['hr_scx_days', 'hr_scx_exempt', 'hr_scx_import_leaves', 'hr_scx_import_pattern', 'hr_scx_import_scans', 'hr_scx_leaves_of', 'hr_scx_link', 'hr_scx_offday_delete', 'hr_scx_offday_save', 'hr_scx_summary']);
    for (const [, name, args] of calls) {
      const def = sql.match(new RegExp('function public\\.' + name + '\\(([^)]*(?:\\([^)]*\\))?[^)]*)\\)'));
      assert.ok(def, name + ' is not in any hr_scx migration');
      for (const a of (args || '').match(/\bp(?:_\w+)?\b(?=\s*[:,]|\s*$)/g) || []) assert.ok(new RegExp('\\b' + a + '\\b').test(def[1]), name + ' has no parameter ' + a);
    }
  });

  // the real store.js on the fake database of tests/layout.mjs
  const fake = (as) => {
    const box = { get: () => null, set() {} };
    const c = { console, URLSearchParams, Intl, location: { search: '?as=' + as, hash: '' }, SA_CONFIG: { supabaseUrl: '', supabaseKey: '' },
      localStorage: { getItem: box.get, setItem: box.set, removeItem: box.set }, sessionStorage: { getItem: box.get, setItem: box.set, removeItem: box.set } };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(fs.readFileSync(new URL('./fake-supabase.js', import.meta.url), 'utf8'), c);
    vm.runInContext(store, c);
    return c.Store;
  };
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const ago = (n) => { const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const d1 = ago(45), d2 = ago(-10);

  test('attendance store: reads on the fake database, shapes of the read RPCs', async () => {
    const S = fake('admin');
    await S.loadProfile();
    const people = plain(await S.loadPeople());
    assert.deepEqual(people.filter((p) => p.scx_code).map((p) => p.scx_code + ' ' + p.id), Array.from({ length: 12 }, (_, i) => (69001 + i) + ' p' + i));
    assert.ok(people.every((p) => typeof p.scan_exempt === 'boolean' && 'prefix' in p));
    const sum = plain(await S.scxSummary(d1, d2));
    assert.equal(sum.people.length, 12);
    assert.deepEqual(Object.keys(sum.people[0]).sort(), ['came', 'code', 'counted', 'dept', 'exempt', 'exempt_days', 'half', 'late', 'late_min', 'leave', 'leave_hours', 'linked', 'name', 'no_in', 'no_out', 'none', 'on_time', 'online', 'open', 'person_id', 'tkhr', 'wait']);
    assert.ok(sum.people.every((p) => p.on_time === p.came - p.late) && sum.last_day);
    const days = plain(await S.scxDays(d1, d2, '69001'));
    assert.ok(days.length > 10 && days.every((x) => x.code === '69001' && Array.isArray(x.flags)));
    assert.deepEqual(Object.keys(days[0]).sort(), ['code', 'counted', 'day', 'flags', 'in_dev', 'in_time', 'late_min', 'lv_amt', 'lv_form', 'lv_kind', 'lv_unit', 'out_dev', 'out_time', 'st']);
    assert.deepEqual(plain(await S.scxDays(d1, d2)), [], 'a reader without a code gets nothing');
    const lv = plain(await S.scxLeavesOf('69001', d1, d2));
    assert.ok(lv.length && lv.every((x) => x.id && x.form && x.d1 <= x.d2 && ['day', 'hour'].includes(x.unit)));
    assert.equal((await S.scxCodes()).length, 13);
    assert.ok(people.some((p) => p.first_name === 'ทดลอง' && !p.scx_code) && !people.some((p) => p.scx_code === '69013'), 'one code waits for the link page');
    assert.equal((await S.scxImports()).length, 2);
    assert.equal((await S.scxOffdays()).length, 1);
    assert.ok((await S.scxLeavesInRange(d1, d2)).length >= lv.length);
    assert.deepEqual(plain(await S.scxLeavesInRange('2000-01-01', '2000-01-31')), []);
    assert.ok(!S.scxMissing);
  });
  test('attendance store: linking my own code reads Store.me again (มา-ลา-สาย ของฉัน)', async () => {
    const S = fake('admin');
    await S.loadProfile();
    S.me = { id: 'me-row', scx_code: null };
    let reads = 0;
    S.loadMe = async () => { reads++; S.me = { id: 'me-row', scx_code: '69001' }; return S.me; };
    await S.scxLink([{ person: 'someone-else', code: '69002' }]);
    assert.equal(reads, 0, 'another person: no read');
    await S.scxLink([{ person: 'me-row', code: '69001' }]);
    assert.equal(reads, 1);
    assert.equal(S.me.scx_code, '69001');
  });
  test('attendance store: a teacher reads only their own code', async () => {
    const S = fake('teacher');
    await S.loadProfile();
    assert.deepEqual(plain(await S.scxSummary(d1, d2)).people.map((p) => p.code), ['69001']);
    assert.ok((await S.scxDays(d1, d2, '69005')).every((x) => x.code === '69001'));
    assert.deepEqual(plain(await S.scxCodes()), []);
  });
  test('attendance store: before the SQL reads are empty, writes still throw', async () => {
    const S = fake('admin');
    const gone = (code) => () => { const r = Promise.resolve({ data: null, error: { code, message: 'gone' } }); const q = new Proxy(r, { get: (t, k) => (k === 'then' ? t.then.bind(t) : () => q) }); return q; };
    S.sb.rpc = gone('PGRST202'); S.sb.from = gone('PGRST205');
    assert.deepEqual(plain(await S.scxSummary(d1, d2)), { last_day: null, people: [] });
    assert.equal(S.scxMissing, true);
    for (const m of [() => S.scxDays(d1, d2), () => S.scxLeavesOf('69001', d1, d2), () => S.scxCodes(), () => S.scxImports(), () => S.scxOffdays(), () => S.scxLeavesInRange(d1, d2)]) assert.deepEqual(plain(await m()), []);
    await assert.rejects(S.scxImportScans(d1, d2, [], []), /gone/);
    await assert.rejects(S.scxLink([]), /gone/);
    S.sb.rpc = gone('42501');
    await assert.rejects(S.scxSummary(d1, d2), /gone/, 'any other error is not swallowed');
  });
}
// ---- attendance import page (js/attend.js, 1 Jan 2027): the guard before data is replaced, escaping, day chunks; made-up data only
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const imports = [], toasts = [];
  const actx = { console, URLSearchParams, UI: { esc, icon: () => '', fmtDate: (d) => String(d).slice(0, 10), toast: (t) => toasts.push(t), empty: (t) => t },
    Store: { job: (j) => j === 'leave', scxImports: async () => imports } };
  actx.window = actx; vm.createContext(actx);
  try { vm.runInContext(fs.readFileSync(new URL('../js/attend.js', import.meta.url), 'utf8'), actx); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const A = actx.Attend;
  const codes = (n) => Array.from({ length: n }, (_, i) => ({ c: String(10000 + i), n: 'คนทดสอบ ' + i, dp: 'กลุ่มสาระทดสอบ', f: '2026-12-01', l: '2026-12-31' }));
  const time = (n, d2 = '2026-12-31') => ({ d1: '2026-12-01', d2, codes: codes(n), rows: [{ c: '10000', d: '2026-12-01', i: '07:30', lm: null, o: '16:30' }], skipped: [] });
  const existing = { codesInRange: codes(289).map((x) => x.c), lastDay: '2026-12-31', leavesInRange: [] };
  const leaveRow = (k) => ({ c: '10000', form: 'เต็มวัน', d1: '2026-12-0' + k, d2: '2026-12-0' + k, amt: 1, unit: 'day', kind: 'ลาป่วย', proof: false, filed: '2026-12-01', appr: null, by: '' });
  const stored = (r) => ({ id: 'x', code: r.c, form: r.form, d1: r.d1, d2: r.d2, amt: r.amt.toFixed(2), kind: r.kind, filed_on: r.filed });
  const leave = (rows) => ({ d1: '2026-12-01', d2: '2026-12-31', rows, skipped: [] });

  test('attendance import guard', () => {
    const few = A._test.guard({ time: time(30) }, existing);
    assert.equal(few.warn.length, 1); assert.equal(few.needTyped, true);
    const full = A._test.guard({ time: time(289) }, existing);
    assert.equal(full.warn.length, 0); assert.equal(full.needTyped, false);
    const old = A._test.guard({ time: time(289, '2026-12-15') }, existing);
    assert.equal(old.warn.length, 1); assert.equal(old.needTyped, true);
    assert.equal(A._test.guard({ time: { ...time(289), skipped: [{ row: 5, why: 'เวลาไม่ถูกต้อง' }] } }, existing).needTyped, true, 'skipped rows need the typed word');
    // leave removal: same key rule as hr_scx_import_leaves (identical rows are counted), start or end inside the file range
    const rows = [1, 2, 3, 4, 5, 6].map(leaveRow);
    const ex = { ...existing, leavesInRange: rows.map(stored) };
    assert.equal(A._test.removals(leave(rows), ex.leavesInRange), 0);
    assert.equal(A._test.removals(leave([]), ex.leavesInRange), 6);
    assert.equal(A._test.guard({ leave: leave([]) }, ex).needTyped, true);
    assert.equal(A._test.guard({ leave: leave([rows[0]]) }, ex).needTyped, false, '5 removed is not a warning');
    assert.equal(A._test.removals(leave([rows[0]]), [stored(rows[0]), stored(rows[0])]), 1, 'one of two identical leaves gone');
    assert.equal(A._test.removals(leave([]), [{ ...stored(rows[0]), d1: '2026-11-01', d2: '2027-01-31' }]), 0, 'only overlapping: never removed');
    assert.equal(A._test.removals(leave([]), [{ ...stored(rows[0]), d1: '2026-11-01' }]), 1, 'end inside');
  });

  test('attendance import page escapes file text', () => {
    const t = time(2);
    t.codes[0].n = '<img src=x onerror=1>'; t.codes[0].dp = '<b>dp</b>';
    t.skipped = [{ row: 9, why: '<i>why</i>' }];
    const html = A._test.checkHtml({ time: t, leave: leave([{ ...leaveRow(1), kind: '<u>kind</u>' }]) }, existing);
    for (const bad of ['<img', '<b>dp', '<i>why', '<u>kind']) assert.ok(!html.includes(bad), bad + ' is not escaped');
    assert.ok(html.includes('&lt;img src=x onerror=1&gt;') && html.includes('tab=scx-link'));
    assert.ok(html.includes('data-action="scx-confirm"') && html.includes('name="scx-typed"'));
  });

  test('attendance import: scans go in day ranges of at most 3000 rows and 63 days that cover the file', () => {
    const add = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const rows = [], cs = codes(700);
    for (let k = 0; k < 10; k++) cs.forEach((c) => rows.push({ c: c.c, d: add('2026-06-01', k), i: '07:30', lm: null, o: null }));
    cs[1].f = '2026-08-20'; cs[1].l = '2026-08-25'; cs[2].f = cs[2].l = '';
    const parts = A._test.chunks({ d1: '2026-06-01', d2: '2026-08-31', codes: cs, rows });
    assert.equal(parts[0].d1, '2026-06-01'); assert.equal(parts.at(-1).d2, '2026-08-31');
    parts.forEach((p, i) => {
      if (i) assert.equal(p.d1, add(parts[i - 1].d2, 1), 'no day left out');
      assert.ok(p.rows.length <= 3000 && (Date.parse(p.d2) - Date.parse(p.d1)) / 864e5 <= 62);
      assert.ok(p.rows.every((r) => r.d >= p.d1 && r.d <= p.d2));
      assert.ok(p.codes.every((c) => !c.f || (c.f >= p.d1 && c.l <= p.d2)), 'first / last day stay inside the part');
      assert.ok(p.codes.some((c) => c.c === cs[2].c), 'a person without days goes with every part');
    });
    assert.equal(parts.reduce((n, p) => n + p.rows.length, 0), rows.length);
    assert.equal(parts.filter((p) => p.codes.some((c) => c.c === cs[1].c && c.f)).length, 1);
    assert.throws(() => A._test.chunks({ d1: '2026-06-01', d2: '2026-06-01', codes: [], rows: Array.from({ length: 3001 }, () => ({ c: '10000', d: '2026-06-01' })) }), /3,000/);
  });

  test('attendance import: scans part by part, then the leaves in one call', async () => {
    const calls = [];
    actx.Store.scxImportScans = async (d1, d2, rows) => { calls.push(['scan', d1, d2]); return { rows: rows.length }; };
    actx.Store.scxImportLeaves = async (d1, d2, rows) => { calls.push(['leave', d1, d2]); return { added: rows.length, kept: 0, removed: 0 }; };
    const out = await A._test.send({ time: { ...time(1), d2: '2027-03-15' }, leave: leave([leaveRow(1)]) }, () => {});
    assert.deepEqual(calls, [['scan', '2026-12-01', '2027-02-01'], ['scan', '2027-02-02', '2027-03-15'], ['leave', '2026-12-01', '2026-12-31']]);
    assert.equal(out.rows, 1); assert.equal(out.leaves.added, 1);
    assert.throws(() => A._test.validate({ leave: { ...leave([]), d2: '2028-01-31' } }), /400/);
    assert.throws(() => A._test.validate({ leave: { ...leave([]), d1: '' } }), /ช่วงวันที่/);
  });

  test('attendance import tab renders with no data yet; tabs are wired', async () => {
    const out = await A.tab({ tab: 'scx-import' });
    assert.ok(out.html.includes('type="file"') && out.html.includes('นำเข้าซ้ำได้') && typeof out.after === 'function');
    Object.assign(actx.Store, { me: null, leaveReader: () => false });
    assert.ok((await A.tab({ tab: 'att' })).html.includes('ยังไม่ได้เชื่อมรหัส School Connex'));
    assert.ok((await A.tab({ tab: 'att-all' })).html.includes('ไม่มีสิทธิ์'));
    const lv = fs.readFileSync(new URL('../js/leave.js', import.meta.url), 'utf8');
    for (const k of ["'att'", "'att-all'", "'scx-import'", "'scx-link'", 'Attend.tab(q)']) assert.ok(lv.includes(k), k);
    assert.ok(main.includes('Attend.ACTIONS'));
    const at = (f) => html.indexOf('js/' + f + '.js');
    assert.ok(at('leave') < at('scx') && at('scx') < at('attend') && at('attend') < at('main'));
  });
  // ---- จับคู่รหัส (#/leave?tab=scx-link) and the Task 5 review items
  vm.runInContext(fs.readFileSync(new URL('../js/scx.js', import.meta.url), 'utf8'), actx);
  const person = (id, first_name, extra = {}) => ({ id, prefix: 'นาย', first_name, last_name: 'ทดสอบ', user_id: null, scx_code: null, scan_exempt: false, active: true, ...extra });
  const linkPeople = [person('a', 'หนึ่ง'), person('b', 'สอง', { user_id: 'u1' }), person('c', 'สอง'), person('d', 'สาม', { scx_code: '69009', scan_exempt: true }), person('e', '<i>สี่</i>')];
  const linkCodes = [{ code: '69001', name: 'นายหนึ่ง ทดสอบ', dept: 'กลุ่ม <u>x</u>' }, { code: '69002', name: 'นายสอง ทดสอบ', dept: '' },
    { code: '69003', name: 'นายห้า <img src=x>', dept: '' }, { code: '69004', name: 'นาย<i>สี่</i> อื่น', dept: '' }, { code: '69009', name: 'นายสาม ทดสอบ', dept: '' }];
  const linkStore = () => Object.assign(actx.Store, { peopleReader: () => true, scxCodes: async () => linkCodes, loadPeople: async () => linkPeople,
    scxOffdays: async () => [{ id: 'o1', d1: '2026-10-01', d2: '2026-10-31', kind: 'break', note: '<s>n</s>', by_name: 'ผู้ <b>บันทึก</b>' }] });

  test('attendance link page: exact suggestions ticked, dup listed, exempt tick', async () => {
    linkStore();
    const { html, after } = await A.tab({ tab: 'scx-link' });
    assert.equal(typeof after, 'function');
    const rows = [...html.matchAll(/<tr data-code="(\d{5})">([\s\S]*?)<\/tr>/g)];
    assert.deepEqual(rows.map((m) => m[1]).sort(), ['69001', '69002', '69003', '69004'], 'linked codes are not suggested again');
    assert.deepEqual(rows.filter((m) => /data-scx-tick checked/.test(m[2])).map((m) => m[1]), ['69001'], 'only the exact match is ticked');
    const row = (c) => rows.find((m) => m[1] === c)[2];
    assert.ok(/<option value="a" selected>/.test(row('69001')));
    assert.ok(/<option value="e" selected>/.test(row('69004')), 'a close match is chosen but left unticked');
    assert.ok(!row('69002').includes('selected'), 'a duplicate is never chosen for the person');
    for (const bad of ['<i>สี่', '<img src', '<u>x', '<s>n', '<b>บันทึก']) assert.ok(!html.includes(bad), bad + ' is not escaped');
    const dup = html.slice(html.indexOf('ชื่อซ้ำในทะเบียน'));
    assert.equal((dup.slice(0, dup.indexOf('วันไม่ต้องสแกน')).match(/href="#\/people\?q=/g) || []).length, 2);
    assert.ok(dup.includes('มีบัญชี Student Life') && !dup.includes('ให้ผู้ดูแลเลือก'), 'one of the two has an account: keep that one');
    assert.ok(/data-scx-exempt data-id="d" checked/.test(html) && html.includes('data-action="scx-unlink" data-id="d"'));
    assert.ok(html.includes('data-action="scx-link-confirm"') && html.includes('data-action="scx-off-add"') && html.includes('data-action="scx-off-del" data-id="o1"') && html.includes('ปิดภาคเรียน'));
    assert.ok(A._test.dupHtml([{ c: '69002', ids: ['a', 'c'] }], linkCodes, linkPeople).includes('ให้ผู้ดูแลเลือก'), 'neither has an account');
    for (const k of ['scx-link-confirm', 'scx-unlink', 'scx-off-add', 'scx-off-del']) assert.equal(typeof A.ACTIONS[k], 'function', k);
  });

  test('attendance link page: one person one code, unlinks first, clear message on a taken code', () => {
    const plain = (x) => JSON.parse(JSON.stringify(x));
    assert.deepEqual(plain(A._test.pairsOf([{ code: '69001', person: 'a' }, { code: '69002', person: '' }, { code: null, person: 'd' }])), [{ person: 'd', code: null }, { person: 'a', code: '69001' }]);
    assert.throws(() => A._test.pairsOf([{ code: '69001', person: 'a' }, { code: '69002', person: 'a' }]), /69001.*69002/);
    assert.ok(A._test.linkError({ code: '23505', message: 'x' }).includes('จับคู่กับคนอื่นอยู่'));
    assert.equal(A._test.linkError(new Error('อื่น')), 'อื่น');
  });

  test('attendance link page: the leave job without registry rights suggests from the directory, links from the summary', async () => {
    linkStore();
    const calls = [];
    // hr_directory: active people only, no scx_code; d (linked) is inactive here, so only the summary knows them
    const dir = linkPeople.filter((p) => p.id !== 'd').map(({ scx_code, scan_exempt, active, ...p }) => p);
    Object.assign(actx.Store, { peopleReader: () => false, loadPeople: async () => { throw new Error('RLS: own row only'); }, loadDirectory: async () => dir,
      scxSummary: async (d1, d2) => { calls.push([d1, d2]); return { last_day: null, people: [
        { code: '69009', person_id: 'd', name: 'นายสาม ทดสอบ', linked: true, exempt: true }, { code: '69001', person_id: null, name: 'x', linked: false, exempt: false }] }; } });
    const { html } = await A.tab({ tab: 'scx-link' });
    const rows = [...html.matchAll(/<tr data-code="(\d{5})">([\s\S]*?)<\/tr>/g)];
    assert.deepEqual(rows.map((m) => m[1]).sort(), ['69001', '69002', '69003', '69004'], '69009 is linked already');
    assert.ok(/data-scx-tick checked/.test(rows.find((m) => m[1] === '69001')[2]) && rows.find((m) => m[1] === '69001')[2].includes('<option value="a" selected>'));
    assert.ok(/data-scx-exempt data-id="d" checked/.test(html) && html.includes('นายสาม ทดสอบ') && html.includes('data-action="scx-unlink" data-id="d"'));
    assert.ok(!html.includes('สิทธิ์อ่านทะเบียน') && !html.includes('<i>สี่'));
    assert.equal(calls.length, 1); assert.equal(calls[0][0], calls[0][1], 'one day: the summary lists every code whatever the range');
    actx.Store.peopleReader = () => true;
  });

  test('attendance import: a failed Excel library load, a failed import and the read-back label', async () => {
    const boxes = {};
    toasts.length = 0;
    actx.document = { getElementById: (id) => (boxes[id] = boxes[id] || { innerHTML: '', querySelector: () => null }) };
    actx.UI.readSheet = async () => [];
    actx.SCX = { ...actx.SCX, detect: () => 'time', parseTime: () => time(1) };
    actx.UI.loadXlsx = async () => { throw new Error('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ'); };
    await A._test.choose([{ name: 'a.xlsx' }]);
    assert.ok(boxes['scx-check'].innerHTML.includes('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ'));
    assert.ok(!toasts.includes('ไฟล์นี้ไม่ใช่รายงานของ School Connex'));

    actx.UI.loadXlsx = async () => {};
    actx.Store.scxSummary = async () => ({ last_day: null, people: [{ code: '10000', counted: 1, linked: true }] });
    actx.Store.scxImportScans = async () => { throw new Error('เน็ตหลุด'); };
    delete boxes['scx-typed'];
    await A._test.choose([{ name: 'a.xlsx' }]);
    await A.ACTIONS['scx-confirm']();
    assert.ok(boxes['scx-result'].innerHTML.includes('เน็ตหลุด'));
    assert.ok(toasts.some((t) => t.includes('นำเข้าไม่สำเร็จ') && t.includes('เน็ตหลุด')), 'also a toast: the person may have left the tab');

    actx.Store.scxImportScans = async () => ({ rows: 1 });
    await A._test.choose([{ name: 'a.xlsx' }]);
    await A.ACTIONS['scx-confirm']();
    assert.ok(boxes['scx-result'].innerHTML.includes('ในระบบช่วงนี้มี <b>1</b> คน'));
  });
  // ---- มา-ลา-สาย ของฉัน / ทั้งหมด (Task 7): statuses, fiscal year, overview, wording; made-up data only
  test('attendance status labels cover every database status', () => {
    // the newest hr_scx migration that carries the "-- statuses:" / "-- flags:" lines (a later re-creation of hr_scx_grid repeats them)
    const dir = new URL('../db/migrations/', import.meta.url);
    const mig = fs.readdirSync(dir).filter((n) => /_hr_scx_.*\.sql$/.test(n)).sort().reverse().map((n) => fs.readFileSync(new URL(n, dir), 'utf8'))
      .find((t) => /^\s*-- statuses:/m.test(t) && /^\s*-- flags:/m.test(t));
    const line = (k) => mig.match(new RegExp('^\\s*-- ' + k + ': (.+)$', 'm'))[1].trim().split(/\s+/);
    assert.ok(line('flags').includes('partial'), 'the newest grid has the partial flag');
    const want = [...line('statuses'), ...line('flags')].sort();
    assert.deepEqual(Object.keys(A._test.STATUS).sort(), want);
    for (const [k, v] of Object.entries(A._test.STATUS)) assert.ok(Array.isArray(v) && v.length === 2 && v[0] && v[1], k);
  });
  test('attendance open day (hr_scx_open_day): advice to start from the last imported day, partial = never ลืม / ไม่พบ, hourly leave without a scan', () => {
    const T = A._test, today = '2027-01-02';
    const codes = Array.from({ length: 3 }, (_, i) => ({ c: String(69001 + i), n: 'คน ' + i, dp: '', f: '2026-12-28', l: '2027-01-02' }));
    const t = (d1, d2) => ({ d1, d2, codes, rows: [], skipped: [] });
    const ex = { codesInRange: codes.map((c) => c.c), lastDay: '2026-12-30', leavesInRange: [] };
    const end = T.guard({ time: { ...t('2026-12-30', today), rows: [{ c: '69001', d: today, i: '07:30', lm: null, o: null }] } }, ex, today);
    assert.equal(end.needTyped, false, 'advice never needs the typed word');
    assert.ok(end.info.some((x) => x.includes('ยังไม่ครบ') && x.includes('เริ่มจากวันนี้')), 'a file ending on the import day is flagged');
    const gap = T.guard({ time: { ...t('2026-12-31', '2027-01-01'), rows: [{ c: '69001', d: '2027-01-01', i: '07:30', lm: null, o: null }] } }, ex, today);
    assert.ok(gap.info.some((x) => x.includes('ทับ 1 วัน')), 'a file starting after the last imported day is told to overlap it');
    const ok = T.guard({ time: { ...t('2026-12-30', '2027-01-01'), rows: [{ c: '69001', d: '2027-01-01', i: '07:30', lm: null, o: null }] } }, ex, today);
    assert.deepEqual(ok.info.length, 0, 'overlapping the last day and ending before today: no advice');
    const html = T.checkHtml({ time: { ...t('2026-12-30', today), rows: [{ c: '69001', d: today, i: '07:30', lm: null, o: null }] } }, ex, today);
    assert.ok(html.includes('ยังไม่ครบ'), 'the check card shows the advice');
    const base = { code: '69001', day: '2026-12-30', counted: true, late_min: null, in_time: null, out_time: null, in_dev: null, out_dev: null, lv_kind: null, lv_form: null, lv_amt: null, lv_unit: null };
    const open = [{ ...base, st: 'wait', flags: ['partial'] }, { ...base, st: 'came', in_time: '07:30', flags: ['out_wait', 'partial'] }];
    for (const r of open) {
      const txt = T.dayLabel(r, today) + T.dayHtml(r, [], today) + T.cellSub(r, today);
      assert.ok(!txt.includes('ลืม') && !txt.includes('ไม่พบ'), r.st + ': ' + txt);
      assert.ok(txt.includes('ข้อมูลวันนี้ยังไม่ครบ · นำเข้าใหม่'), r.st);
    }
    assert.equal(T.cellSub(open[0], today), 'ยังไม่ครบ');
    assert.equal(T.cellCls(open[1]), 'wait');
    const hrs = T.dayLabel({ ...base, st: 'none', lv_form: 'รายชั่วโมง', lv_amt: 2, lv_unit: 'hour', flags: ['hours'] }, today);
    assert.ok(hrs.includes('มีใบลาเป็นชั่วโมง') && hrs.includes('2 ชม.') && !hrs.includes('ไม่มีใบลา'), hrs);
  });
  test('attendance overview and A4 print carry ไม่พบสแกนเข้า and ลาครึ่งวัน ไม่พบสแกน, and the other days, so the columns add up', () => {
    const T = A._test;
    const p = { code: '69001', name: 'ครูหนึ่ง', dept: '', linked: true, exempt: false, counted: 20, came: 12, on_time: 11, late: 1, late_min: 5, no_out: 1,
      no_in: 3, none: 1, half: 1, online: 1, exempt_days: 0, wait: 1, open: 1, leave: { 'ลาป่วย': 1.5 }, leave_hours: 0, tkhr: 0 };
    // 12 came + 1 full leave + 3 no_in + 1 half + 1 none + 1 online + 1 wait = 20; the half leave (0.5) sits on the half day
    assert.equal(p.came + 1 + p.no_in + p.half + p.none + p.online + p.wait, p.counted);
    assert.ok(T.HEADS.includes('ไม่พบสแกนเข้า') && T.HEADS.includes('ลาครึ่งวัน ไม่พบสแกน') && T.HEADS.includes('อื่น ๆ'));
    const cells = [...T.personRow({}, p, null).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
    assert.equal(cells.length, T.HEADS.length, 'one cell per heading');
    assert.equal(cells[T.HEADS.indexOf('ไม่พบสแกนเข้า')], '3');
    assert.equal(cells[T.HEADS.indexOf('ลาครึ่งวัน ไม่พบสแกน')], '1');
    assert.ok(cells[T.HEADS.indexOf('อื่น ๆ')].includes('สอนออนไลน์ 1') && cells[T.HEADS.indexOf('อื่น ๆ')].includes('ข้อมูลยังไม่ครบ 1'));
    const pr = T.printHtml([p], { d1: '2026-12-01', d2: '2026-12-31', key: 'month' }, '2026-12-31');
    const heads = [...pr.matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1]);
    assert.ok(heads.includes('ไม่พบสแกนเข้า') && heads.includes('ลาครึ่งวัน ไม่พบสแกน'));
    const row = [...pr.matchAll(/<tr><td>1<\/td>([\s\S]*?)<\/tr>/g)][0][1];
    const vals = [...('<td>1</td>' + row).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    assert.equal(vals.length, heads.length, 'one print cell per heading');
    assert.equal(vals[heads.indexOf('ไม่พบสแกนเข้า')], '3');
    assert.equal(vals[heads.indexOf('ลาครึ่งวัน ไม่พบสแกน')], '1');
    assert.ok(vals[heads.length - 1].includes('ข้อมูลยังไม่ครบ 1'));
    assert.ok(T.printHtml([], { d1: '2026-12-01', d2: '2026-12-31', key: 'month' }, '2026-12-31').includes(`colspan="${heads.length}"`), 'the empty row spans every column');
    const aoa = T.summaryAoa([p]);
    assert.ok(aoa[0].includes('ข้อมูลยังไม่ครบ (วัน)') && aoa[1][aoa[0].indexOf('ข้อมูลยังไม่ครบ (วัน)')] === 1);
  });
  test('fiscal year range', () => {
    const plain = (x) => JSON.parse(JSON.stringify(x));
    assert.deepEqual(plain(A._test.fyRange(2027, '2027-01-01')), ['2026-10-01', '2027-01-01'], 'this year ends today');
    assert.deepEqual(plain(A._test.fyRange(2026, '2027-01-01')), ['2025-10-01', '2026-09-30']);
    assert.deepEqual(plain(A._test.fyRange(2027, '2027-09-30')), ['2026-10-01', '2027-09-30']);
    assert.equal(A._test.fyOf('2026-09-30'), 2026); assert.equal(A._test.fyOf('2026-10-01'), 2027);
  });
  test('attendance wording: two half-day leaves = a full day, hours say ชม., today never ลืม / ไม่พบ', () => {
    const T = A._test, today = '2027-01-01';
    const two = { code: '69001', day: '2026-12-02', counted: true, st: 'leave', late_min: null, in_time: null, out_time: null, in_dev: null, out_dev: null,
      lv_kind: 'ลากิจส่วนตัว', lv_form: 'ครึ่งวันเช้า', lv_amt: 0.5, lv_unit: 'day', flags: ['half_am', 'half_pm'] };
    const l2 = T.dayLabel(two, today);
    assert.ok(l2.includes('ครึ่งวันเช้า') && l2.includes('ครึ่งวันบ่าย') && l2.includes('เต็มวัน'), l2);
    const leaves = [{ id: 'a', form: 'ครึ่งวันเช้า', d1: '2026-12-02', d2: '2026-12-02', amt: 0.5, unit: 'day', kind: 'ลากิจส่วนตัว', proof: false },
      { id: 'b', form: 'ครึ่งวันบ่าย', d1: '2026-12-02', d2: '2026-12-02', amt: 0.5, unit: 'day', kind: 'ลาป่วย <b>x</b>', proof: true }];
    const dh = T.dayHtml(two, leaves, today);
    assert.ok(dh.includes('ครึ่งวันเช้า') && dh.includes('ครึ่งวันบ่าย') && dh.includes('ลาป่วย &lt;b&gt;x') && !dh.includes('<b>x'), 'both leaves of the day are listed, escaped');
    assert.ok(dh.includes('ลาเต็มวัน'), 'the dialog says the whole day is covered');
    assert.equal(T.lvAmount(2.33, 'hour', 'ชั่วโมง'), '2.33 ชม.');
    assert.equal(T.lvAmount(2, 'day', 'ลาเป็นชั่วโมง'), '2 ชม.', 'a form with ชั่วโมง is hours whatever the unit');
    assert.equal(T.lvAmount(1, 'day', 'เต็มวัน'), '1 วัน');
    assert.equal(T.lvAmount(0.5, 'day', 'ครึ่งวันบ่าย'), '0.5 วัน');
    const hr = T.dayLabel({ ...two, st: 'came', in_time: '07:30', out_time: '16:30', lv_form: 'รายชั่วโมง', lv_amt: 2, lv_unit: 'hour', flags: ['hours'] }, today);
    assert.ok(hr.includes('2 ชม.') && !hr.includes('วัน'), hr);
    assert.ok(T.dayLabel({ ...two, st: 'came', lv_form: 'ครึ่งวันบ่าย', flags: ['half_pm'] }, today).includes('ลาครึ่งวันบ่าย'));
    const now = { ...two, day: today, st: 'came', in_time: '07:30', lv_kind: null, lv_form: null, lv_amt: null, lv_unit: null, flags: ['out_wait'] };
    for (const r of [now, { ...now, st: 'wait', in_time: null, flags: [] }, { ...now, flags: ['no_out'] }, { ...now, st: 'none', in_time: null, flags: [] }]) {
      const t = T.dayLabel(r, today) + T.dayHtml(r, [], today);
      assert.ok(!t.includes('ลืม') && !t.includes('ไม่พบ'), r.st + ': ' + t);
      assert.ok(t.includes('ยังไม่สแกน'), r.st);
    }
    assert.ok(T.dayLabel({ ...now, day: '2026-12-01', flags: ['no_out'] }, today).includes('ลืมสแกนออก'), 'a past day may say ลืม');
    assert.ok(T.dayLabel({ ...now, day: '2026-12-01', st: 'late', late_min: 12, flags: [] }, today).includes('สาย 12 นาที'));
  });
  test('attendance overview escapes names and lists unlinked codes as ยังไม่จับคู่', async () => {
    const row = (code, name, extra = {}) => ({ code, person_id: 'p' + code, name, dept: 'กลุ่ม <u>ทดสอบ</u>', linked: true, exempt: false, counted: 20, came: 18, on_time: 15,
      late: 3, late_min: 40, no_out: 1, no_in: 0, none: 1, half: 0, online: 0, leave: { 'ลาป่วย <i>x</i>': 1 }, leave_hours: 2, tkhr: 0, ...extra });
    const sum = { last_day: '2026-12-31', people: [row('69001', '<img src=x onerror=1>ครูหนึ่ง'), row('69002', 'ครูสอง', { late: 0, late_min: 0, none: 0, no_out: 0, on_time: 18 }),
      row('69099', 'นาย<script>ไม่จับคู่</script>', { linked: false, person_id: null })] };
    const calls = [];
    Object.assign(actx.Store, { leaveReader: () => true, job: () => true, me: null, scxSummary: async (d1, d2) => { calls.push([d1, d2]); return sum; } });
    const { html, after } = await A.tab({ tab: 'att-all' });
    assert.equal(calls.length, 1, 'one summary per range');
    for (const bad of ['<img', '<script', '<u>ทดสอบ', '<i>x']) assert.ok(!html.includes(bad), bad + ' is not escaped');
    assert.ok(html.includes('&lt;img src=x onerror=1&gt;ครูหนึ่ง'));
    const un = html.slice(html.indexOf('ยังไม่จับคู่'));
    assert.ok(html.includes('ยังไม่จับคู่') && un.includes('69099'), 'the unlinked code is listed under ยังไม่จับคู่');
    assert.ok(html.includes('who=69001') && html.includes('f=late') && html.includes('f=full'));
    assert.ok(html.includes('data-action="att-xlsx"') && html.includes('data-action="att-print"'));
    assert.equal(typeof after, 'function');
    const late = await A.tab({ tab: 'att-all', f: 'late' });
    assert.ok(late.html.includes('who=69001') && !late.html.includes('who=69002'), 'สายบ่อย = 3 times or more');
    const print = A._test.printHtml(sum.people, { d1: '2026-12-01', d2: '2026-12-31', key: 'month' });
    assert.ok(print.includes('rp-official') && print.includes('รายงานการมาปฏิบัติราชการ ประจำเดือน') && print.includes('หัวหน้ากลุ่มบริหารงานบุคคล') && print.includes('ผู้อำนวยการ'));
    assert.ok(!print.includes('<img src=x') && !print.includes('<script') && print.includes('ยังไม่จับคู่'));
    Object.assign(actx.Store, { leaveReader: () => false });
    assert.ok((await A.tab({ tab: 'att-all' })).html.includes('ไม่มีสิทธิ์'), 'readers only');
  });
  test('attendance review fixes: print states the imported data, person link keeps the range, date inputs wait for a full year, phone buttons 44 px', async () => {
    const T = A._test, p = [{ code: '69001', name: 'ครูหนึ่ง', linked: true, counted: 20, came: 20, late: 0, none: 0, no_out: 0, leave: {}, tkhr: 0 }];
    const past = T.printHtml(p, { d1: '2026-11-01', d2: '2026-11-30', key: 'prev' }, '2026-11-20');
    assert.ok(past.includes('ข้อมูลถึงวันที่'), 'a past month imported only partly says where the data ends');
    const pastFull = T.printHtml(p, { d1: '2026-11-01', d2: '2026-11-30', key: 'prev' }, '2026-12-05');
    assert.ok(!pastFull.includes('ข้อมูลถึงวันที่'), 'a fully imported past month has no note');
    const custom = T.printHtml(p, { d1: '2026-10-05', d2: '2026-11-10', key: 'custom' }, '2026-10-20');
    assert.ok(custom.includes('ข้อมูลถึงวันที่'), 'custom ranges get the note too');
    const a = T.printHtml(p, { d1: '2026-12-01', d2: '2026-12-15', key: 'month' }, '2026-12-10'), b = T.printHtml(p, { d1: '2026-12-01', d2: '2026-12-15', key: 'month' }, '2026-12-15');
    assert.notEqual(a, b, 'the running month prints the last imported day, not the end of the range');
    assert.ok(T.printHtml(p, { d1: '2026-11-01', d2: '2026-11-30', key: 'prev' }, null).includes('ยังไม่มีการนำเข้าข้อมูล'));
    assert.equal(T.dateReady('0002-11-01'), false);
    assert.equal(T.dateReady('2026-11-01'), true);
    assert.equal(T.dateReady(''), false);
    Object.assign(actx.Store, { leaveReader: () => true, job: () => true, me: null, scxSummary: async () => ({ last_day: '2026-11-30', people: p }) });
    const prev = await A.tab({ tab: 'att-all', from: '2026-10-05', to: '2026-11-10' });
    const link = (prev.html.match(/href="([^"]*who=69001[^"]*)"/) || [])[1] || '';
    assert.ok(link.includes('m=2026-11') && link.includes('fy=2027'), 'person link carries the month and fiscal year of the range end: ' + link);
    const css = fs.readFileSync(new URL('../css/hr.css', import.meta.url), 'utf8');
    assert.ok(/@media \(max-width:640px\)\{[^}]*\.at-sm/.test(css), 'small buttons of มา-ลา-สาย are 44 px on phones');
    const src = fs.readFileSync(new URL('../js/attend.js', import.meta.url), 'utf8');
    assert.equal((src.match(/class="btn sm ghost at-sm"/g) || []).length, 3);
  });
  test('attendance my view: no code = notice; with a code = calendar, fiscal-year totals, leaves with SCX amounts', async () => {
    Object.assign(actx.Store, { leaveReader: () => false, me: { id: 'p1', scx_code: null } });
    assert.ok((await A.tab({ tab: 'att' })).html.includes('ยังไม่ได้เชื่อมรหัส School Connex'));
    const days = [{ code: '69001', day: '2026-12-01', counted: true, st: 'late', late_min: 7, in_time: '08:07', out_time: '16:30', in_dev: 'ประตู <1>', out_dev: 'ประตู 1', lv_kind: null, lv_form: null, lv_amt: null, lv_unit: null, flags: [] }];
    const got = [];
    Object.assign(actx.Store, { me: { id: 'p1', scx_code: '69001' },
      scxDays: async (d1, d2, code) => { got.push(['days', d1, d2, code]); return days; },
      scxLeavesOf: async (code, d1, d2) => { got.push(['leaves', code, d1, d2]); return [{ id: 'l', form: 'รายชั่วโมง', d1: '2026-12-03', d2: '2026-12-03', amt: 2.5, unit: 'hour', kind: 'ลากิจ <s>', proof: false, filed: null, appr: null }]; },
      scxSummary: async () => ({ last_day: '2026-12-31', people: [{ code: '69001', name: 'ครูหนึ่ง', counted: 20, came: 18, on_time: 17, late: 1, late_min: 7, no_out: 0, no_in: 0, none: 0, half: 0, online: 0, leave: {}, leave_hours: 2.5, tkhr: 0 }] }) });
    const { html } = await A.tab({ tab: 'att', m: '2026-12', fy: '2027' });
    assert.ok(got.some((g) => g[0] === 'days' && g[1] === '2026-12-01' && g[2] === '2026-12-31' && g[3] === '69001'));
    assert.ok(html.includes('ic-grid') && html.includes('data-action="att-day"') && html.includes('ตามใบลา 2.5 ชม.') && !html.includes('<s>'));
    assert.ok(html.includes('ข้อมูลล่าสุดถึง') && html.includes('ตรงเวลา'));
  });
  test('attendance link page (ruling 14): inactive marked in the linked list, offered for no new match, confirm lists code → name', async () => {
    const ppl = [person('a', 'หนึ่ง'), person('g', 'หก', { active: false }), person('h', 'เจ็ด', { active: false, scx_code: '69007' }), person('e', '<i>สี่</i>')];
    const cds = [{ code: '69001', name: 'นายหนึ่ง ทดสอบ', dept: '' }, { code: '69006', name: 'นายหก ทดสอบ', dept: '' }, { code: '69007', name: 'นายเจ็ด ทดสอบ', dept: '' }, { code: '69004', name: 'นาย<i>สี่</i> ทดสอบ', dept: '' }];
    Object.assign(actx.Store, { peopleReader: () => true, scxCodes: async () => cds, loadPeople: async () => ppl, scxOffdays: async () => [] });
    const { html } = await A.tab({ tab: 'scx-link' });
    const rows = [...html.matchAll(/<tr data-code="(\d{5})">([\s\S]*?)<\/tr>/g)];
    const r6 = rows.find((m) => m[1] === '69006')[2];
    assert.ok(!/<option value="g"/.test(r6) && !/data-scx-tick checked/.test(r6), 'an inactive person is never suggested for a new code');
    assert.ok(!A._test.view().free.some((p) => p.id === 'g'), 'nor listed to choose');
    const linked = html.slice(html.indexOf('id="scx-linked"'));
    assert.ok(/เจ็ด[\s\S]{0,200}ไม่ได้ปฏิบัติงาน/.test(linked), 'the linked inactive person is marked');
    let asked = null;
    actx.UI.confirm = async (text, o) => { asked = { text, o }; return false; };
    const tr = (code, person) => ({ dataset: { code }, querySelector: (s) => (s.includes('tick') ? { checked: true } : { value: person }) });
    const doc = actx.document;
    actx.document = { querySelectorAll: () => [tr('69001', 'a'), tr('69004', 'e')], getElementById: () => null };
    await A.ACTIONS['scx-link-confirm'](null);
    actx.document = doc;
    assert.ok(asked && asked.o.html === true, 'the confirmation is html');
    assert.ok(asked.text.includes('69001') && asked.text.includes('นายหนึ่ง ทดสอบ') && asked.text.includes('69004') && asked.text.includes('&lt;i&gt;สี่'), asked.text);
    assert.ok(!asked.text.includes('<i>สี่'), 'names are escaped');
  });
}
// ---- งานส่งเสริม PA (js/pa.js, 1 Jan 2027)
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let onJob = false;
  const pctx = { console, Intl, window: {}, App: { bindFilter() {}, render() {} },
    UI: { esc, icon: () => '', toast() {}, empty: (t) => t },
    Store: { job: () => onJob, me: null, pa: [], paRounds: [] } };
  vm.createContext(pctx);
  vm.runInContext(fs.readFileSync(new URL('../js/pa.js', import.meta.url), 'utf8'), pctx);
  const P = pctx.window.PA._test;
  const bad = '<img src=x onerror=alert(1)>';
  test('PA (1 Jan 2027): who fills, due = rank + 4 years (job override), tenure, rounds in order, escaped; page, store and database agree', () => {
    assert.ok(P.eligible({ staff_type: 'teacher_gov', academic_rank: 'ครูชำนาญการ' }) && P.eligible({ staff_type: 'teacher_gov', position: 'ครู' }));
    assert.ok(!P.eligible({ staff_type: 'teacher_gov', position: 'ครูผู้ช่วย' }) && !P.eligible({ staff_type: 'contract_teacher', position: 'ครู' }));
    assert.equal(P.addYears('2022-05-16', 4), '2026-05-16'); assert.equal(P.addYears('2024-02-29', 4), '2028-02-29'); assert.equal(P.addYears('2023-02-28', 1), '2024-02-28');
    assert.equal(P.dueOf({ rank_date: '2022-05-16' }), '2026-05-16'); assert.equal(P.dueOf({ rank_date: '2022-05-16', due_override: '2027-01-31' }), '2027-01-31');
    assert.equal(P.tenure('2025-08-20', '2027-01-01'), '1 ปี 4 เดือน'); assert.equal(P.tenure('2026-12-20', '2027-01-01'), 'ไม่ถึง 1 เดือน'); assert.equal(P.tenure('2027-05-01', '2027-01-01'), '');
    assert.equal(P.fyOfIso('2026-10-01'), 2027); assert.equal(P.fyOfIso('2026-09-30'), 2026);
    const s = P.slotsOf([{ id: 'r2', day: '2027-03-01', people: ['a', 'b'] }, { id: 'r1', day: '2027-02-01', people: ['b'] }], 'b');
    assert.deepEqual(Array.from(s, (x) => x.r.id + ':' + x.n), ['r1:1', 'r2:2']);
    pctx.Store.me = { id: 'p1', staff_type: 'teacher_gov', position: 'ครู', first_name: bad, dept: bad };
    pctx.Store.pa = [{ person_id: 'p1', rank_date: '2022-05-16', topic: bad, note: bad, waiting: 'announce' }];
    const h = P.meTab(pctx.Store.me);
    assert.ok(!h.includes(bad) && h.includes('id="pa-me"') && h.includes('value="announce" checked'));
    assert.ok(P.meTab({ staff_type: 'teacher_gov', position: 'ครูผู้ช่วย' }).includes('ตั้งแต่ คศ.1'));
    onJob = true;
    const l = P.listTab({}, [{ id: 'p1', staff_type: 'teacher_gov', position: 'ครู', first_name: bad, dept: bad }, { id: 'p2', staff_type: 'teacher_gov', position: 'ครูผู้ช่วย', first_name: 'x' }]);
    assert.ok(!l.includes(bad) && l.includes('data-action="pa-edit" data-id="p1"') && !l.includes('data-id="p2"'), 'ครูผู้ช่วย not listed');
    pctx.Store.paRounds = [{ id: 'r1', day: '2027-02-01', title: bad, place: bad, people: ['p1'] }];
    const r = P.roundsTab([{ id: 'p1', first_name: bad }]);
    assert.ok(!r.includes(bad) && r.includes('data-action="pa-round-edit" data-id="r1"'));
    onJob = false;
    const mig = fs.readFileSync(new URL('../db/migrations/20270101200000_hr_pa.sql', import.meta.url), 'utf8');
    assert.ok(mig.includes("'%ครูผู้ช่วย%'") && mig.includes("h.staff_type = 'teacher_gov'"), 'database eligibility = page eligibility');
    assert.ok(/waiting in \('', 'announce', 'order'\)/.test(mig) && /cond in \('', 'english', 'degree'\)/.test(mig));
    assert.deepEqual(Object.keys(P.WAITING), ['', 'announce', 'order']); assert.deepEqual(Object.keys(P.COND), ['', 'english', 'degree']);
    const st = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    assert.ok(["sb.rpc('hr_pa_save'", "sb.rpc('hr_pa_round_save'", "sb.rpc('hr_pa_round_delete'"].every((x) => st.includes(x)));
    assert.ok(main.includes('PA.page(q)') && main.includes('PA.ACTIONS') && html.indexOf('js/pa.js') > 0 && html.indexOf('js/pa.js') < html.indexOf('js/main.js'));
  });
}
// ---- โปรแกรมคิดคะแนนพัฒนาอย่างเข้ม (js/coach.js, 2 Jan 2027)
{
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bad = '<img src=x onerror=alert(1)>';
  const cctx = { console, Intl, window: {}, document: {}, App: { render() {}, go() {} },
    UI: { esc, icon: () => '', toast() {}, empty: (t) => t },
    Records: { names: { who: () => bad, load: async () => {} } },
    Store: { records: {}, loadCoach: async () => [] } };
  vm.createContext(cctx);
  vm.runInContext(fs.readFileSync(new URL('../js/coach.js', import.meta.url), 'utf8'), cctx);
  const C = cctx.window.Coach._test;
  const mig = fs.readFileSync(new URL('../db/migrations/20270102090000_hr_coach_eval.sql', import.meta.url), 'utf8');
  const def = JSON.parse(mig.match(/as \$\$ select '(\{.*?\})'::jsonb \$\$;/)[1]);
  test('พัฒนาอย่างเข้ม (2 Jan 2027): page criteria = database criteria; new / old scoring, round result, summary sheet escaped', () => {
    const keysOf = (r) => Array.from(C.newItems(r), ([k]) => k);
    assert.deepEqual(keysOf(1).sort(), [...def.new.p, ...def.new.k].sort(), 'rounds 1–2 = p + k');
    assert.deepEqual(keysOf(3).sort(), [...def.new.p, ...def.new.c, ...def.new.k, ...def.new.d].sort(), 'rounds 3–4 = all');
    const domOf = new Map(C.newItems(3));
    assert.ok(def.new.p.every((k) => domOf.get(k) === 'pro') && def.new.c.every((k) => domOf.get(k) === 'soc') && [...def.new.k, ...def.new.d].every((k) => domOf.get(k) === 'per'));
    const oldDef = ['a', 'b'].flatMap((s) => Object.entries(def.old[s]).map(([k, [n, full]]) => `${s}:${k}:${n}:${full}`));
    const oldPage = ["a", "b"].flatMap((s) => Array.from(C.OLD[s], (t) => `${s}:${t.k}:${t.items.length}:${t.full}`));
    assert.deepEqual(oldPage.sort(), oldDef.sort(), 'old topics, item counts and full points agree');
    assert.equal(C.oldKeys().length, 55);
    const r1 = ['p1a', 'p1b', 'p1c', 'p2a', 'p2b', 'p2c', 'p3a', 'p3b', 'p4', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7'];
    assert.ok(C.calcNew(1, r1).pass && C.calcNew(1, r1).pro.n === 9);
    assert.ok(!C.calcNew(1, r1.filter((k) => k !== 'p4')).pass);
    assert.equal(C.calcNew(1, [...r1, 'c1']).soc, undefined, 'no social domain in round 1');
    const all3 = keysOf(3);
    assert.ok(C.calcNew(3, all3).pass && !C.calcNew(3, all3.filter((k) => k !== 'c3')).pass, 'round 3 needs social 3 of 3');
    const lv = (v) => Object.fromEntries(C.oldKeys().map((k) => [k, v]));
    const o3 = C.calcOld(3, lv(3)), o4 = C.calcOld(1, lv(4));
    assert.ok(o3.a === 30 && o3.b === 45 && o3.pass && o3.complete);
    assert.ok(o4.a === 40 && o4.b === 60 && o4.total === 100);
    assert.ok(!C.calcOld(3, lv(2)).pass && C.calcOld(1, lv(5)).done === 0, 'level 2 = 20 + 30 fails round 3; level 5 is not counted');
    const ok = { pass: true, pro: { pass: true }, per: { pass: true } };
    assert.equal(C.roundOf('new', 1, [{ result: ok }, { result: ok }]).pass, null);
    assert.equal(C.roundOf('new', 1, [{ result: ok }, { result: ok }, { result: { ...ok, pass: false, per: { pass: false } } }]).pass, false);
    assert.equal(C.roundOf('new', 1, [{ result: ok }, { result: ok }, { result: ok }]).pass, true);
    const avg = C.roundOf('old', 1, [{ result: { a: 24, b: 36 } }, { result: { a: 30, b: 40 } }, { result: { a: 18, b: 35 } }]);
    assert.ok(avg.a === 24 && avg.b === 37 && avg.pass === true, 'members are averaged per side');
    C.setEvals([1, 2, 3].map((m) => ({ id: 'e' + m, record_id: 'x1', round: 1, member: m, member_name: bad, member_pos: bad, eval_date: '2026-12-01', notes: { suggest: bad }, result: ok })));
    const h = C.sheet({ id: 'x1', data: { crit: 'new' } }, 1);
    assert.ok(!h.includes(bad) && h.includes('☑ ผ่าน'));
    const rec = fs.readFileSync(new URL('../js/records.js', import.meta.url), 'utf8');
    assert.ok(rec.includes("f('mentor_id', 'ครูพี่เลี้ยง', 'staff', { legacy: 'mentor' })") && rec.includes("keep: ['mentor', 'q1', 'q2', 'q3', 'q4']") && rec.includes('Coach.has(x.id)'));
    assert.ok(mig.includes('hr_coach_crit_lock'));
    const st = fs.readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
    assert.ok(["sb.rpc('hr_coach_eval_save'", "sb.rpc('hr_coach_eval_delete'"].every((x) => st.includes(x)));
    assert.ok(main.includes('Coach.ACTIONS') && html.indexOf('js/coach.js') > 0 && html.indexOf('js/coach.js') < html.indexOf('js/main.js'));
  });
}
test('Buddhist-era date helpers (bedate.js, 2 Jan 2027)', () => {
  const bctx = { console };
  vm.createContext(bctx);
  vm.runInContext(fs.readFileSync(new URL('../js/bedate.js', import.meta.url), 'utf8'), bctx);
  const B = bctx.BEDate;
  assert.equal(B.be(2027), 2570); assert.equal(B.ce(2570), 2027);
  { const p = B.fromISO('2027-01-05'); assert.deepEqual([p.y, p.m, p.d, p.by], [2027, 1, 5, 2570]); }
  assert.equal(B.fromISO(''), null); assert.equal(B.fromISO('2027-13-01'), null); assert.equal(B.fromISO('2025-02-30'), null);
  assert.equal(B.toISO(2025, 2, 30), ''); assert.equal(B.toISO(2027, 1, 5), '2027-01-05'); assert.equal(B.toISO(2027, 12, 31), '2027-12-31');
  assert.equal(B.fmtThai('2027-01-05'), '05/01/2570'); assert.equal(B.fmtThai(''), ''); assert.equal(B.fmtThai('bad'), '');
  assert.equal(B.parse('5/1/2570'), '2027-01-05');
  assert.equal(B.parse('05/01/2570'), '2027-01-05');
  assert.equal(B.parse('05-01-2570'), '2027-01-05');
  assert.equal(B.parse('5.1.2570'), '2027-01-05');
  assert.equal(B.parse('5 ม.ค. 2570'), '2027-01-05');
  assert.equal(B.parse('5 ม.ค 2570'), '2027-01-05');
  assert.equal(B.parse('2027-01-05'), '2027-01-05'); // pasted ISO (ค.ศ.)
  assert.equal(B.parse('  5/1/2570  '), '2027-01-05'); // trimmed
  assert.equal(B.parse('31/2/2570'), ''); // 30 Feb
  assert.equal(B.parse('x'), ''); assert.equal(B.parse(''), '');
  assert.equal(B.parse('5/1/1999'), ''); // a slashed year must be พ.ศ. (>= 2400)
  assert.ok(B.inRange('2027-01-05', '2027-01-01', '2027-01-31'));
  assert.ok(!B.inRange('2027-02-05', '2027-01-01', '2027-01-31'));
  assert.ok(!B.inRange('2026-12-31', '2027-01-01', ''));
  assert.ok(B.inRange('2027-06-01', '', '')); // no bounds = always in range
  { const s = B.dtSplit('2027-01-05T09:30'); assert.deepEqual([s.iso, s.time], ['2027-01-05', '09:30']); } // datetime-local → date + time
  { const s = B.dtSplit('2027-01-05T09:30:00'); assert.deepEqual([s.iso, s.time], ['2027-01-05', '09:30']); } // seconds ignored
  { const s = B.dtSplit(''); assert.deepEqual([s.iso, s.time], ['', '']); }
  { const s = B.dtSplit('2027-01-05'); assert.deepEqual([s.iso, s.time], ['', '']); } // date only = not a datetime-local value
  assert.equal(B.MONTHS.length, 13);
});
test('ตั้งค่าเมนู (menu visibility, 2 Jan 2027): admin-only screen, tier filter on the sidebar, display-only', () => {
  assert.ok(/menuTier\s*\(\)/.test(store) && /menuAllowed\s*\(key\)/.test(store) && /saveMenuPrefs/.test(store), 'store: tier helpers');
  assert.ok(/hr_menu_prefs/.test(store), 'store loads hr_menu_prefs');
  // the sidebar hides an item when the viewer tier is not allowed, on top of the natural visibility
  assert.ok(/HRMods\.visible\(it\)\s*&&\s*Store\.menuAllowed\(it\.k\)/.test(main), 'sidebar filters by tier');
  assert.ok(/navLink\('#\/menus'/.test(main), 'ตั้งค่าเมนู nav link (admin)');
  assert.ok(/async menus\(q\)/.test(main) && /'menu-save'/.test(main), 'menus route + save action');
  // never a tier that is not one of the three
  const mig = fs.readFileSync(new URL('../db/migrations/20270102120000_hr_menu_prefs.sql', import.meta.url), 'utf8');
  assert.ok(/not in \('teacher', 'job', 'admin'\)/.test(mig) && /hr_has\('hr_admin'\)/.test(mig) && /search_path = ''/.test(mig), 'migration: tiers, admin-only, search_path');
});

test('ยกย่องเชิดชูเกียรติ (honor, 2 Jan 2027): add-many, card photo via the job\'s Drive, per-job Drive setup (honor job only)', () => {
  const honor = fs.readFileSync(new URL('../js/honor.js', import.meta.url), 'utf8');
  const records = fs.readFileSync(new URL('../js/records.js', import.meta.url), 'utf8');
  const mig = fs.readFileSync(new URL('../db/migrations/20270102130000_hr_honor.sql', import.meta.url), 'utf8');
  const fix = fs.readFileSync(new URL('../db/migrations/20270102131000_hr_honor_date_fix.sql', import.meta.url), 'utf8');
  const regexFix = fs.readFileSync(new URL('../db/migrations/20270102132000_hr_honor_photo_regex_fix.sql', import.meta.url), 'utf8');
  const gas = fs.readFileSync(new URL('../docs/gas/honor-photos.gs', import.meta.url), 'utf8');
  // honor.js: the four actions, afterPage, the honor job gate, its own Drive store + the honor GAS file
  assert.ok(/'honor-add-many'/.test(honor) && /'honor-drive'/.test(honor) && /'honor-photo'/.test(honor) && /'honor-photo-clear'/.test(honor) && /'honor-photo-view'/.test(honor), 'honor.js: five actions');
  assert.ok(/afterPage/.test(honor) && /Store\.job\(JOB\)/.test(honor) && /JOB = 'honor'/.test(honor) && /Store\.honorAddMany/.test(honor) && /Store\.honorPhoto/.test(honor) && /Store\.jobDriveGet\(JOB\)/.test(honor), 'honor.js: job gate + store methods');
  assert.ok(/docs\/gas\/honor-photos\.gs/.test(honor) && /lh3\.googleusercontent\.com\/d\//.test(honor), 'honor.js: honor GAS + lh3 link');
  // banner keeps its aspect (no square crop) and is shown full on click
  assert.ok(/UI\.shrinkImage\(file, 1600/.test(honor) && !/cropRect|cropDialog|squareImage/.test(honor), 'honor.js: keep-aspect resize, no square crop');
  assert.ok(/function viewPhoto/.test(honor) && /photo-full hr-banner-full/.test(honor), 'honor.js: full banner viewer');
  // records.js: the fame card shows data.photo (clickable to view) + is a drop target, honor page offers add-many + Drive; detail view shows the banner
  assert.ok(/x\.data && x\.data\.photo/.test(records) && /data-rec="/.test(records) && /data-action="honor-photo"/.test(records) && /data-action="honor-photo-view"/.test(records), 'records hallCards: photo view + drop + photo button');
  assert.ok(/x\.kind === 'honor' && x\.data && x\.data\.photo/.test(records) && /hr-banner-full/.test(records), 'records viewDialog: honor banner shown');
  assert.ok(/kind === 'honor' && onJob\('honor'\)/.test(records) && /data-action="honor-add-many"/.test(records) && /data-action="honor-drive"/.test(records), 'records: add-many + Drive button (honor job)');
  assert.ok(/kind === 'honor' && window\.Honor\) Honor\.afterPage\(\)/.test(records), 'records after(): binds honor drop');
  // store + wiring
  assert.ok(/honorAddMany\(award, ids\)/.test(store) && /honorPhoto\(id, url\)/.test(store) && /jobDriveGet\(job\)/.test(store) && /jobDriveSet\(job, url, secret\)/.test(store), 'store: honor methods');
  assert.ok(/js\/honor\.js\?v=/.test(html), 'index loads honor.js');
  assert.ok(/window\.Honor \? Honor\.ACTIONS : \{\}/.test(main), 'main merges Honor.ACTIONS');
  // database: RPCs exist, rights in the honor job, search_path, no anon; photo url uses a length check (not {4,600})
  assert.ok(/function public\.hr_honor_add_many/.test(mig) && /function public\.hr_honor_photo/.test(mig) && /function public\.hr_job_drive_get/.test(mig) && /function public\.hr_job_drive_set/.test(mig), 'migration: four functions');
  assert.ok(/private\.hr_job\('honor'\)/.test(mig) && /search_path = ''/.test(mig) && /from public, anon/.test(mig), 'migration: honor job, search_path, no anon');
  assert.ok(/v_d1::date/.test(fix), 'date fix casts to date');
  assert.ok(/length\(v_url\) > 600/.test(regexFix) && /\]\+\$'/.test(regexFix), 'photo url: length check + unbounded regex (no over-255 repetition count)');
  assert.ok(/TK HR ยกย่องเชิดชูเกียรติ/.test(gas) && /ANYONE_WITH_LINK/.test(gas), 'honor GAS: own folder, shared link');
});

await chain;
console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
