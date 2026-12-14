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
function test(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '\n  ', e.message); }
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

console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
