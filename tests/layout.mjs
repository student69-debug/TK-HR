// Layout check: node tests/layout.mjs  (needs Chrome; made-up data from tests/fake-supabase.js, no real database)
// Opens the real index.html in a frame of 375 / 768 / 1280 px for each role, walks every page and some dialogs, and reports:
// a page wider than the screen, a button / field past the right edge (outside a scrolling box), phone page buttons under 44 px.
// shots=1 also saves screenshots to tests/shots/ (git-ignored).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const shots = process.argv.includes('shots=1') || process.argv.includes('shotsonly=1');
// shotsonly=1 = screenshots only (no layout run); only=<text> = only screenshots whose route contains the text
// dark=1 = the whole run in dark mode (screenshots get a -dark suffix)
const dark = process.argv.includes('dark=1');
const shotsOnly = process.argv.includes('shotsonly=1'), only = (process.argv.find((a) => a.startsWith('only=')) || '').slice(5);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };

const results = new Map();
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/result') {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { const j = JSON.parse(b); results.set(j.key, j); res.end('ok'); });
    return;
  }
  if (u.pathname === '/tests/app.html') {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"><\/script>/, '<script src="/tests/fake-supabase.js"></script>')
      .replace(/<script src="js\/version\.js[^"]*"><\/script>/, '')
      .replace('<head>', '<head><script>try{localStorage.setItem("hr-theme","' + (dark ? 'dark' : 'light') + '")}catch(e){}</script><script>window.__errs=[];addEventListener("error",(e)=>__errs.push("JS error: "+e.message));addEventListener("unhandledrejection",(e)=>__errs.push("JS error: "+(e.reason&&e.reason.message)));</script>');
    res.setHeader('content-type', TYPES['.html']); res.end(html.replace(/(href|src)="(css|js|img)\//g, '$1="/$2/'));
    return;
  }
  // pages draw relative img/… links (main.js); the app runs at /tests/app.html, so map /tests/img/ to /img/
  const f = path.join(root, decodeURIComponent(u.pathname.replace(/^\/tests\/img\//, '/img/')));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream'); res.end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(5191, '127.0.0.1', r));

// the probe runs in the outer page; the app runs in a same-origin frame of the wanted width
const FRAME = (w, as, key, shot) => `<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{border:0;width:${w}px;height:${shot ? 860 : 800}px;display:block}</style>
<iframe id="f" src="/tests/app.html?as=${as}${shot ? '#' + shot.split('!')[0].replace(/^#/, '') : ''}"></iframe>
<script>
const W = ${w}, key = ${JSON.stringify(key)}, as = ${JSON.stringify(as)}, shot = ${JSON.stringify(shot || '')};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const f = document.getElementById('f');
async function ready(win) { for (let i = 0; i < 80; i++) { const d = win.document; const c = d.getElementById('content'); const g = d.getElementById('gate');
  if ((c && c.textContent && !/กำลังโหลด/.test(c.textContent) && !d.querySelector('.shell[hidden]')) || (g && !g.hidden && g.textContent.trim())) return; await sleep(100); } }
function measure(win, where, out) {
  const d = win.document;
  if (d.documentElement.scrollWidth > W + 1) out.push(where + ': page ' + d.documentElement.scrollWidth + 'px wide');
  const scrollBox = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const s = win.getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth) return true; } return false; };
  d.querySelectorAll('button, a.btn, input, select, textarea').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || win.getComputedStyle(el).visibility === 'hidden') return;
    if (r.right > W + 1 && !scrollBox(el)) out.push(where + ': ' + el.tagName.toLowerCase() + ' "' + (el.textContent || el.getAttribute('aria-label') || el.name || '').trim().slice(0, 30) + '" past the edge (' + Math.round(r.right) + ')');
  });
  // a table column squeezed so narrow that words break letter by letter (user's phone screenshot, 14 Dec 2026)
  const sq = new Set();
  d.querySelectorAll('.tbl td, .tbl th').forEach((c) => {
    const r = c.getBoundingClientRect(), t = (c.textContent || '').trim(), rg = d.createRange(); rg.selectNodeContents(c); const ch = rg.getBoundingClientRect().height;
    if (!r.width || t.length < 6 || c.closest('.pin-acts')) return;
    const lh = parseFloat(win.getComputedStyle(c).lineHeight) || 22;
    if (r.width < 110 && ch / lh > 3.5) sq.add(where + ': squeezed column (' + Math.round(r.width) + 'px, ' + Math.round(ch / lh) + ' lines) "' + t.slice(0, 20) + '"');
  });
  [...sq].slice(0, 3).forEach((x) => out.push(x));
  if (W <= 640) d.querySelectorAll('.page-head .actions .btn').forEach((b) => { const h = b.getBoundingClientRect().height; if (h && h < 43.5) out.push(where + ': phone button ' + Math.round(h) + 'px "' + b.textContent.trim().slice(0, 20) + '"'); });
}
// bedate.js: a dialog's date field must be a พ.ศ. widget whose hidden native input carries ISO; typing + picking must set ISO
function beProbe(win, where, out) {
  const d = win.document, B = win.BEDate; const dlg = d.querySelector('#dialog-root .dialog'); if (!dlg || !B) return;
  const wrap = dlg.querySelector('.bedate'); if (!wrap) return;
  const nat = wrap.previousElementSibling;
  if (!nat || !nat.classList.contains('be-native')) { out.push(where + ': bedate has no native input'); return; }
  if (nat.type !== 'date') return; // datetime-local widgets are verified by dtProbe
  if (nat.getBoundingClientRect().width > 4) out.push(where + ': be-native not hidden');
  const txt = wrap.querySelector('.be-text');
  if (nat.value && txt.value !== B.fmtThai(nat.value)) out.push(where + ': be-text "' + txt.value + '" not synced to ' + nat.value);
  const min = nat.getAttribute('min') || '', max = nat.getAttribute('max') || '';
  const want = B.inRange('2027-01-15', min, max) ? '2027-01-15' : (min && B.inRange(min, min, max) ? min : (max && B.inRange(max, min, max) ? max : ''));
  if (want) {
    let fired = false; const onCh = () => { fired = true; }; nat.addEventListener('change', onCh);
    txt.value = B.fmtThai(want); txt.dispatchEvent(new win.Event('blur'));
    if (nat.value !== want) out.push(where + ': typed ' + B.fmtThai(want) + ' → native "' + nat.value + '" (want ' + want + ')');
    if (!fired) out.push(where + ': no change event after typing a date');
    nat.removeEventListener('change', onCh);
    wrap.querySelector('.be-btn').click();
    const cal = d.querySelector('.be-cal');
    if (!cal) out.push(where + ': calendar did not open');
    else { const day = cal.querySelector('.be-day[data-iso]:not(.be-off)'); if (day) { const iso = day.dataset.iso; day.click(); if (nat.value !== iso) out.push(where + ': picked ' + iso + ' → native "' + nat.value + '"'); } if (d.querySelector('.be-cal') && B.closeCal) B.closeCal(); }
  }
}
// bedate.js: <input type=datetime-local> becomes a พ.ศ. date + a time field; the hidden native carries ISO YYYY-MM-DDTHH:mm. Runs once, injects its own input.
function dtProbe(win, out) {
  const d = win.document, B = win.BEDate; if (!B || !B.enhance) { out.push('datetime-local: BEDate.enhance missing'); return; }
  const nat = d.createElement('input'); nat.type = 'datetime-local'; nat.value = '2027-01-05T09:30'; d.body.appendChild(nat);
  B.enhance(d); // idempotent upgrade
  const done = () => { const w = nat.nextElementSibling; if (w && w.classList && w.classList.contains('bedate')) w.remove(); nat.remove(); };
  if (!nat.classList.contains('be-native')) { out.push('datetime-local: native not upgraded'); done(); return; }
  if (nat.getBoundingClientRect().width > 4) out.push('datetime-local: be-native not hidden');
  const wrap = nat.nextElementSibling, txt = wrap && wrap.querySelector('.be-text'), time = wrap && wrap.querySelector('.be-time');
  if (!txt || !time) { out.push('datetime-local: missing date/time field'); done(); return; }
  if (txt.value !== '05/01/2570') out.push('datetime-local: date text "' + txt.value + '" (want 05/01/2570)');
  if (time.value !== '09:30') out.push('datetime-local: time "' + time.value + '" (want 09:30)');
  let fired = false; const onCh = () => { fired = true; }; nat.addEventListener('change', onCh);
  txt.value = '20/02/2570'; txt.dispatchEvent(new win.Event('blur')); // typing a date keeps the time
  if (nat.value !== '2027-02-20T09:30') out.push('datetime-local: typed date → native "' + nat.value + '" (want 2027-02-20T09:30)');
  if (!fired) out.push('datetime-local: no change event after typing');
  nat.removeEventListener('change', onCh);
  time.value = '14:45'; time.dispatchEvent(new win.Event('input')); // changing the time keeps the date
  if (nat.value !== '2027-02-20T14:45') out.push('datetime-local: changed time → native "' + nat.value + '"');
  wrap.querySelector('.be-btn').click(); // picking from the calendar keeps the time
  const cal = d.querySelector('.be-cal');
  if (!cal) out.push('datetime-local: calendar did not open');
  else { const day = cal.querySelector('.be-day[data-iso]:not(.be-off)'); if (day) { const iso = day.dataset.iso; day.click(); if (nat.value !== iso + 'T14:45') out.push('datetime-local: picked ' + iso + ' → native "' + nat.value + '"'); } if (d.querySelector('.be-cal') && B.closeCal) B.closeCal(); }
  done();
}
(async () => {
  await new Promise((r) => f.addEventListener('load', r, { once: true }));
  const win = f.contentWindow;
  await ready(win); await sleep(300);
  const out = [], seen = [];
  // a shot may open a dialog: '#/route!data-action'
  if (shot) { for (const act of shot.split('!').slice(1).filter(Boolean)) { const b = win.document.querySelector('[data-action="' + act.replace(/^[@+]/, '') + '"]'); if (b && act[0] === '@') b.scrollIntoView({ block: 'center' }); else if (b) { if (act[0] === '+') b.disabled = false; b.click(); } await sleep(1500); } await sleep(1200); return fetch('/result', { method: 'POST', body: JSON.stringify({ key, out, seen }) }); }
  dtProbe(win, out); // <input type=datetime-local> is upgraded to พ.ศ. (the only one is งานสารบรรณ's "รับวันที่", a shared file we do not edit)
  const routes = as === 'admin' || as === 'officer' ? ['#/', '#/sb', '#/sb/new', '#/sb/mine', '#/sb/queue', '#/sb/in', '#/sb/reg', '#/sb?id=sbe3', '#/team', '#/team?q=การลา', '#/dev', '#/dev?tab=home&d=' + new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()), '#/dev?tab=train', '#/dev?tab=train&st=closed', '#/dev?tab=docs', '#/dev?tab=feedback', '#/dev?tab=admin', '#/dev?tab=admin&a=news', '#/dev?tab=admin&a=docs', '#/dev?tab=admin&a=feedback', '#/dev?tab=report', '#/dev?tab=report&rv=all', '#/dev?tab=report&rv=all&who=u4', '#/dev?tab=report&use=none', '#/dev?tab=admin&a=trash', '#/me', '#/people', '#/people?all=1', '#/people?type=teacher_gov', '#/people?active=no', '#/people?tab=history', '#/people?tab=trash', '#/admin', '#/admin?only=all', '#/menus', '#/intern', '#/intern?tab=list', '#/intern?tab=report', '#/intern?tab=help', '#/intern?tab=news', '#/intern?tab=report&rt=all', '#/intern?tab=report&rt=uni', '#/intern?tab=report&rt=cert', '#/intern?tab=report&rt=cert&rc=*', '#/intern?tab=work', '#/intern?tab=sign', '#/intern?tab=fb', '#/intern?tab=req', '#/intern?tab=docs', '#/intern?tab=codes', '#/intern?join=1', '#/intern?id=i5', '#/intern?watch=1', '#/intern?m=2026-11', '#/intern?leave=1', '#/intern?id=i4', '#/leave', '#/leave?tab=leave-cal', '#/leave?tab=leave-sum', '#/leave?tab=holidays', '#/leave?tab=att', '#/leave?tab=att-all', '#/leave?tab=att-all&who=69001', '#/leave?tab=scx-import', '#/leave?tab=scx-link', '#/r?k=employees', '#/r?k=license', '#/r?k=license&miss=1', '#/r?k=license&exp=soon', '#/pa', '#/pa?tab=list', '#/pa?tab=list&f=due', '#/pa?tab=rounds', '#/r?k=manpower', '#/r?k=develop', '#/r?k=rank', '#/r?k=decoration', '#/r?k=honor', '#/r?k=discipline', '#/r?k=evaluate', '#/r?k=evaluate&tab=@leavestat', '#/r?k=recruit', '#/r?k=recruit&tab=coaching', '#/r?k=recruit&tab=@coach', '#/r?k=recruit&tab=@coach&id=r14-0', '#/r?k=recruit&tab=@coach&id=r14-1&r=1', '#/r?k=recruit&tab=@coach&id=r14-2', '#/r?k=docs', '#/r?k=project', '#/r?k=supplies', '#/r?k=news', '#/r?k=welfare', '#/r?k=meeting', '#/r?k=guest', '#/r?k=manpower&tab=frame', '#/r?k=manpower&tab=transfer', '#/r?k=develop&tab=trip', '#/r?k=decoration&tab=@screen', '#/r?k=discipline&tab=discipline', '#/r?k=supplies&tab=supplies', '#/r?k=trip&tab=wait']
    : as === 'teacher' ? ['#/', '#/pa', '#/sb', '#/sb/new', '#/sb/mine', '#/sb?id=sbe1', '#/team', '#/dev', '#/dev?tab=home&d=' + new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()), '#/dev?tab=train', '#/dev?tab=train&st=closed', '#/dev?tab=docs', '#/dev?tab=feedback', '#/dev?tab=feedback&f=topic', '#/dev?tab=report', '#/?f=honor', '#/me', '#/people', '#/people?q=สม', '#/intern', '#/intern?id=i0', '#/intern?tab=req', '#/intern?tab=docs', '#/intern?tab=help', '#/intern?tab=sign', '#/intern?tab=work', '#/leave', '#/leave?tab=att', '#/r?k=welfare', '#/r?k=develop', '#/r?k=news', '#/r?k=honor'] : as === 'intern' ? ['#/intern', '#/intern?v=checkin', '#/intern?v=checkin&k=out', '#/intern?v=cal', '#/intern?v=eval', '#/intern?v=work', '#/intern?v=bogus'] : [''];
  const off = as === 'admin' || as === 'officer';
  const dialogs = { '#/team': off ? ['team-add', 'team-photo'] : [], '#/pa?tab=list': off ? ['pa-edit'] : [], '#/pa?tab=rounds': off ? ['pa-round-new', 'pa-round-edit'] : [], '#/dev': ['dev-view', 'dev-news'], '#/dev?tab=report': ['dr-new', 'dr-edit', 'dr-view', 'dr-year'], '#/dev?tab=admin': off ? ['dev-new', 'dev-edit'] : [], '#/dev?tab=admin&a=news': off ? ['dev-new'] : [], '#/dev?tab=admin&a=docs': off ? ['dev-new'] : [], '#/people?all=1': off ? ['person-edit', 'person-new', 'people-import'] : [], '#/me': ['me-edit', 'account'], '#/admin': ['roles-edit'], '#/intern': off ? ['intern-new', 'intern-import', 'intern-cal-day', 'intern-ev-new', 'intern-ev-edit'] : ['intern-cal-day'], '#/intern?tab=list': off ? ['intern-edit', 'intern-site', 'intern-temp-pw'] : [], '#/intern?tab=help': ['intern-help-reply'], '#/intern?tab=docs': off ? ['intern-shared-new', 'intern-shared-edit'] : [], '#/intern?tab=news': off ? ['intern-news-new', 'intern-news-edit'] : [], '#/intern?tab=work': off ? ['iw-duty-new', 'iw-duty-pic', 'iw-work-del'] : ['iw-duty-pic'], '#/intern?tab=sign': ['iw-sign', 'iw-sign-reject'], '#/intern?tab=report&rt=cert': off ? ['iw-conf'] : [], '#/intern?tab=codes': off ? ['intern-code-new', 'intern-code-edit', 'intern-code-qr'] : [], '#/intern?id=i5': off ? ['intern-edit'] : [], '#/intern?id=i0': ['intern-day-view', 'intern-mark', 'intern-leave-reject', 'intern-fix-reject', 'intern-fix-delete', 'intern-ded-new', 'intern-eval-new', 'intern-eval-edit', ...(off ? ['intern-doc-add', 'intern-win'] : [])], '#/intern?id=i4': off ? ['intern-tt-pick', 'intern-tt-cell', 'intern-temp-pw'] : [], '#/r?k=employees': off ? ['rec-new', 'rec-edit', 'rec-view'] : [], '#/r?k=develop&tab=trip': off ? ['rec-act', 'rec-view'] : [], '#/r?k=welfare': ['rec-new'], '#/r?k=news': off ? ['rec-view'] : [], '#/leave?tab=att': ['att-day'] };
  if (as === 'intern') Object.assign(dialogs, { '#/intern': ['intern-score', 'change-password', 'intern-photo-view', 'intern-bell', 'intern-help', 'iw-fb'], '#/intern?v=work': ['iw-assist-new', 'iw-duty-done', 'iw-assist-all', 'iw-duty-all'], '#/intern?v=checkin': ['intern-in', 'intern-day-view', 'intern-fix-new'], '#/intern?v=cal': ['intern-day-view', 'intern-leave-new', 'intern-leave-edit', 'intern-ev-day'] });
  for (const r of routes) {
    if (r) { win.location.hash = r; await sleep(150); await ready(win); await sleep(250); }
    seen.push(r || 'gate'); measure(win, r || 'gate', out);
    if (!off) ['person-edit', 'person-new', 'people-import', 'people-seed', 'roles-edit', 'intern-new', 'intern-edit', 'intern-delete', 'intern-export', 'intern-site', 'intern-import', 'team-add', 'team-del', 'team-photo', 'dev-new', 'dev-edit', 'dev-del', 'dev-pin', 'intern-code-new', 'intern-confirm'].forEach((a) => { if (win.document.querySelector('[data-action="' + a + '"]')) out.push((r || 'gate') + ': a teacher sees ' + a); });
    for (const a of dialogs[r] || []) {
      const b = win.document.querySelector('[data-action="' + a + '"]');
      if (!b) { out.push(r + ': no button ' + a); continue; }
      if (b.disabled) { seen.push(r + ' › ' + a + ' (closed at this hour)'); continue; }  // check-in buttons open only 05:00–08:00 / 15:20–19:00 (17 Dec 2026)
      b.click(); await sleep(400);
      const dlg = win.document.querySelector('#dialog-root .dialog');
      if (!dlg) { out.push(r + ': dialog ' + a + ' did not open'); continue; }
      seen.push(r + ' › ' + a); measure(win, r + ' › ' + a, out); beProbe(win, r + ' › ' + a, out);
      const x = dlg.querySelector('[data-close]'); const xr = x.getBoundingClientRect();
      if (W <= 640 && (xr.top < 0 || xr.height < 43.5)) out.push(r + ' › ' + a + ': close button ' + Math.round(xr.height) + 'px at ' + Math.round(xr.top));
      x.click(); await sleep(200);
    }
  }
  const errs = win.__errs || [];
  fetch('/result', { method: 'POST', body: JSON.stringify({ key, out: out.concat(errs), seen }) });
})();
</script>`;

const runs = [];
if (!shotsOnly) for (const w of [375, 768, 1280]) for (const as of ['admin', 'teacher', 'intern', 'parent', 'out']) runs.push({ w, as });
const shotList = shots ? [['#/leave?tab=att!att-day', 'teacher'], ['#/leave?tab=leave-cal', 'admin'], ['#/leave?tab=leave-sum', 'admin'], ['#/intern?v=cal!intern-leave-new', 'intern'], ['#/people?all=1!person-new', 'admin'], ['#/r?k=recruit&tab=@coach&id=r14-0', 'admin'], ['#/r?k=recruit&tab=@coach&id=r14-0!cc-eval', 'admin'], ['#/r?k=recruit&tab=@coach&id=r14-1&r=1!cc-eval', 'admin'], ['#/r?k=recruit&tab=@coach&id=r14-0!cc-print', 'admin'], ['#/leave?tab=att', 'teacher'], ['#/leave?tab=att-all', 'admin'], ['#/leave?tab=att-all&who=69001', 'admin'], ['#/leave?tab=scx-import', 'admin'], ['#/leave?tab=scx-link', 'admin'], ['#/intern?id=i0&go=in-win', 'admin'], ['#/intern?id=i0!intern-win', 'admin'], ['#/intern?tab=work!@iw-work-del', 'admin'], ['#/intern?tab=work!iw-work-del', 'admin'], ['#/intern?tab=list', 'admin'], ['#/intern?id=i4!intern-temp-pw', 'admin'], ['#/intern?tmppw=1', 'intern'], ['#/me!account', 'teacher'], ['#/me!account!change-password', 'teacher'], ['#/intern!@change-password', 'intern'], ['#/intern?id=i0!@intern-fix-delete', 'admin'], ['#/intern?id=i0!intern-fix-delete', 'admin'], ['#/intern?v=checkin&online=1!+intern-in', 'intern'], ['#/intern?v=checkin&online=1', 'intern'], ['#/admin?only=all!roles-edit', 'admin'], ['#/admin?only=all', 'admin'], ['#/!theme', 'out'], ['#/intern?tab=docs!intern-docs-more', 'admin'], ['#/intern?tab=docs!@intern-docs-more', 'admin'], ['#/intern?v=eval!@intern-docs-more', 'intern'], ['#/intern?tab=docs&go=in-shared', 'admin'], ['#/intern?tab=docs', 'admin'], ['#/intern?tab=docs', 'teacher'], ['#/intern?tab=docs!intern-shared-new', 'admin'], ['#/intern?tab=docs!intern-shared-edit', 'admin'], ['#/intern?id=i1&go=in-tt', 'admin'], ['#/intern?v=eval&go=in-docs', 'intern'], ['', 'out'], ['#/intern?go=in-events', 'admin'], ['#/intern?v=cal&go=in-events', 'intern'], ['#/intern?v=cal', 'intern'], ['#/intern!intern-ev-new', 'admin'], ['#/intern?go=in-events!intern-ev-edit', 'admin'], ['#/intern!intern-cal-day', 'admin'], ['#/intern?v=cal!intern-ev-day', 'intern'], ['#/intern?tab=req', 'teacher'], ['#/intern?tab=req', 'admin'], ['#/intern?v=checkin!intern-fix-new', 'intern'], ['#/join?code=ABCD2345', 'out'], ['#/join', 'out'], ['#/intern?tab=codes', 'admin'], ['#/intern?tab=codes!intern-code-qr', 'admin'], ['#/intern?tab=codes!intern-code-new', 'admin'], ['#/intern?id=i5', 'admin'], ['#/intern?join=1', 'admin'], ['#/intern?id=i0&go=in-docs', 'admin'], ['#/intern?id=i0!intern-doc-add', 'admin'], ['#/intern?v=eval&go=in-docs', 'intern'], ['#/intern!intern-new', 'admin'], ['#/intern', 'intern'], ['#/intern?v=work', 'intern'], ['#/intern?v=work!iw-assist-new', 'intern'], ['#/intern?v=work!iw-assist-all', 'intern'], ['#/intern!intern-photo-view', 'intern'], ['#/intern?tab=work', 'admin'], ['#/intern?tab=sign!iw-sign', 'admin'], ['#/intern?tab=report&rt=cert', 'admin'], ['#/intern?watch=1', 'admin'], ['#/intern?tab=fb', 'admin'], ['#/intern?v=checkin', 'intern'], ['#/intern?v=checkin!intern-fix-new', 'intern'], ['#/intern?id=i0&go=in-fix', 'admin'], ['#/intern?v=eval&go=in-tt', 'intern'], ['#/intern?id=i1&go=in-tt', 'admin'], ['#/intern?id=i1!intern-tt-pick', 'admin'], ['#/dev?tab=report', 'teacher'], ['#/dev?tab=report!dr-new', 'teacher'], ['#/dev?tab=report!dr-view', 'teacher'], ['#/dev?tab=report!dr-year', 'teacher'], ['#/dev?tab=report&rv=all', 'admin'], ['#/?f=honor&go=hm-home', 'admin'], ['#/dev', 'admin'], ['#/dev', 'teacher'], ['#/dev?tab=train', 'teacher'], ['#/dev?tab=feedback', 'teacher'], ['#/dev?tab=admin', 'admin'], ['#/team', 'admin'], ['#/team!team-add', 'admin'], ['#/team', 'teacher'], ['#/', 'admin'], ['#/?go=hm-home', 'admin'], ['#/?go=hm-day', 'teacher'], ['#/!hr-bell', 'admin'], ['#/people', 'admin'], ['#/me', 'teacher'], ['#/admin', 'admin'], ['#/intern', 'admin'], ['#/intern?id=i0', 'teacher'], ['#/intern', 'intern'], ['#/intern!intern-score', 'intern'], ['#/intern?v=checkin', 'intern'], ['#/intern?v=cal', 'intern'], ['#/intern?v=eval', 'intern'], ['#/intern?v=checkin!intern-in', 'intern'], ['#/intern?id=i0!intern-day-view', 'teacher'], ['#/intern?id=i0!intern-mark', 'teacher'], ['#/intern!intern-site', 'admin'], ['#/intern!intern-import', 'admin'], ['#/intern!intern-cal-day', 'admin'], ['#/intern!intern-photo', 'intern'], ['#/intern!intern-bell', 'intern'], ['#/intern!intern-help', 'intern'], ['#/intern?tab=help', 'admin'], ['#/intern?tab=news', 'admin'], ['#/intern?tab=news!intern-news-new', 'admin'], ['#/intern?tab=help!intern-help-reply', 'admin'], ['#/intern?tab=list', 'admin'], ['#/intern?tab=report', 'admin'], ['#/intern?tab=report', 'teacher'], ['#/intern?v=cal!intern-leave-new', 'intern'], ['#/intern?v=cal!intern-leave-edit', 'intern'], ['#/intern?id=i0!intern-eval-new', 'admin'], ['#/intern?id=i0!intern-ded-new', 'admin'], ['#/intern?id=i0', 'admin'], ['#/intern?go=in-cal', 'admin'], ['#/people?q=สม', 'teacher'], ['#/r?k=news', 'admin'], ['#/r?k=manpower', 'admin'], ['#/r?k=honor', 'admin'], ['#/r?k=develop&tab=trip', 'admin'], ['#/r?k=employees', 'admin'], ['', 'out']].filter(([r]) => !only || only.split('|').some((o) => (o[0] === '=' ? (r || '#/') === o.slice(1) : (r || '').includes(o)))).flatMap(([r, as]) => [375, 1280].map((w) => ({ w, as, shot: r || '#/', name: `${as}-${(r || 'signin').replace(/[#/?=!]/g, '') || 'home'}-${w}${dark ? '-dark' : ''}` }))) : [];

// one headless browser per check; stop() kills it with its child processes (Windows keeps them otherwise)
function chrome(url, w, png) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'tkhr-layout-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${prof}`, `--window-size=${Math.max(w, 500)},${png ? 860 : 900}`];
  if (png) args.push(`--screenshot=${png}`, '--virtual-time-budget=6000');
  args.push(url);
  const p = spawn(CHROME, args, { stdio: 'ignore' });
  let ended = false;
  const exited = new Promise((resolve) => p.on('exit', () => { ended = true; resolve(); }));
  const stop = async () => {
    if (!ended) { spawn('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]); }
    await new Promise((r) => setTimeout(r, 500));
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* a file still locked: the temp folder stays, harmless */ }
  };
  return { exited, stop };
}
const pages = new Map();
server.on('request', () => {});
const origEmit = server.emit.bind(server);
server.emit = (ev, req, res) => {
  if (ev === 'request') { const u = new URL(req.url, 'http://x'); if (u.pathname === '/frame') { res.setHeader('content-type', TYPES['.html']); res.end(pages.get(u.searchParams.get('k'))); return true; } }
  return origEmit(ev, req, res);
};

let bad = 0;
for (const { w, as } of runs) {
  const key = `${w}-${as}`;
  pages.set(key, FRAME(w, as, key));
  const run = chrome(`http://127.0.0.1:5191/frame?k=${key}`, w);
  for (let i = 0; i < 1200 && !results.has(key); i++) await new Promise((r) => setTimeout(r, 100));
  const r = results.get(key);
  if (!r) { console.log(key, 'NO RESULT'); bad++; } else { console.log(`${key}: ${r.seen.length} views, ${r.out.length ? r.out.length + ' problems' : 'OK'}`); r.out.forEach((o) => console.log('   ', o)); bad += r.out.length; }
  await run.stop();
}
if (shots) {
  fs.mkdirSync(path.join(root, 'tests/shots'), { recursive: true });
  for (const s of shotList) {
    const key = 'shot-' + s.name; pages.set(key, FRAME(s.w, s.as, key, s.shot));
    const run = chrome(`http://127.0.0.1:5191/frame?k=${encodeURIComponent(key)}`, s.w, path.join(root, 'tests/shots', s.name + '.png'));
    await Promise.race([run.exited, new Promise((r) => setTimeout(r, 30000))]);
    await run.stop();
  }
  console.log('screenshots in tests/shots/');
}
server.close();
process.exit(bad ? 1 : 0);
