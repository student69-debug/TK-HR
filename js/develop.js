/* TK HR — งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา (user, 15 Dec 2026: the old THK HUMAN Apps Script site brought into TK HR with
   this project's look; no separate admin password, no old data, no staff list — แนะนำบุคลากรกลุ่มงาน already shows the people).
   Tabs: หน้าหลัก (calendar with dots, month counts, news) · การอบรม (filter open / closed, search, #tags) · เอกสาร · รายงานผล (link set
   by the job) · ข้อเสนอแนะ (web rating / wanted topic) · จัดการ (TK HR admin + people assigned to job 'develop').
   Data: hr_trainings, hr_news, hr_documents, hr_settings (every staff member reads), hr_feedback (own + the develop job).
   Writes only through hr_dev_save / hr_dev_pin / hr_dev_delete / hr_feedback_send / hr_setting_set (the database checks the job).
   Every value goes through esc(); links must be https (checked here and in the database). Route: #/dev. */
(function () {
  const { esc, icon, toast } = UI;
  const FORMATS = { onsite: 'อบรม ณ สถานที่', online: 'ออนไลน์', hybrid: 'ผสม (Onsite + Online)', scholarship: 'ทุนการศึกษา' };
  const TABS = [['home', 'หน้าหลัก', 'house'], ['train', 'การอบรม', 'graduation-cap'], ['docs', 'เอกสาร', 'folder-open'], ['report', 'รายงานผล', 'chart-column'], ['feedback', 'ข้อเสนอแนะ', 'message-square-heart']];
  const ADMIN = [['train', 'การอบรม'], ['news', 'ข่าวประชาสัมพันธ์'], ['docs', 'เอกสาร'], ['feedback', 'ข้อเสนอแนะที่ได้รับ'], ['settings', 'ตั้งค่า'], ['trash', 'ที่ลบไว้ (30 วัน)']];
  const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const BKK = { timeZone: 'Asia/Bangkok' };

  const okUrl = (u) => /^https:\/\/[^\s"'<>\\]+$/.test(u) && u.length >= 12 && u.length <= 600;
  const todayIso = (now = new Date()) => new Intl.DateTimeFormat('en-CA', BKK).format(now);
  const thDate = (d) => (d ? new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')) : '');
  const thMonth = (m) => new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'));
  const dateOf = (ts) => (ts ? new Intl.DateTimeFormat('en-CA', BKK).format(new Date(ts)) : '');
  const days = (t) => (Array.isArray(t.date_time_groups) ? t.date_time_groups : []).filter((g) => g && /^\d{4}-\d{2}-\d{2}$/.test(g.date)).sort((a, b) => a.date.localeCompare(b.date));
  const docsOf = (t) => (Array.isArray(t.doc_urls) ? t.doc_urls : []).filter((d) => d && okUrl(String(d.url || '')));
  // open = before the end of the deadline; no deadline = until the last training day
  function isOpen(t, now = new Date()) {
    if (t.deadline) return now.getTime() <= new Date(t.deadline).getTime();
    const ds = days(t);
    return ds.length ? ds[ds.length - 1].date >= todayIso(now) : true;
  }
  const inMonth = (t, m) => days(t).some((g) => g.date.startsWith(m)) || (!days(t).length && dateOf(t.deadline).startsWith(m));
  const timeText = (g) => (g.timeStart ? g.timeStart + (g.timeEnd ? '–' + g.timeEnd : '') + ' น.' : '');
  const byPin = (a, b, k) => (b.is_pinned - a.is_pinned) || String(b[k] || '').localeCompare(String(a[k] || ''));
  const newsSort = (list) => [...list].sort((a, b) => byPin(a, b, 'news_date') || String(b.created_at).localeCompare(String(a.created_at)));
  function trainSort(list, now) {
    const first = (t) => (days(t)[0] || {}).date || dateOf(t.deadline) || '9999';
    return [...list].sort((a, b) => (b.is_pinned - a.is_pinned) || (isOpen(b, now) - isOpen(a, now)) || first(a).localeCompare(first(b)));
  }
  function matches(t, term) {
    if (!term) return true;
    const hay = [t.name, t.category, t.instructor, t.location, ...(t.tags || [])].join(' ').toLowerCase().replace(/\s+/g, '');
    return hay.includes(term.toLowerCase().replace(/\s+/g, '').replace(/^#/, ''));
  }
  // countdown text: วัน / ชม. / นาที / วินาที (null when passed)
  function left(ms) {
    if (!(ms > 0)) return null;
    const s = Math.floor(ms / 1000);
    return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
  }
  // Sunday-first month grid (null = blank cell)
  function monthGrid(m) {
    const [y, mo] = m.split('-').map(Number);
    const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay(), last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const cells = Array(first).fill(null);
    for (let d = 1; d <= last; d++) cells.push(`${m}-${String(d).padStart(2, '0')}`);
    while (cells.length % 7) cells.push(null);
    return cells;
  }
  const shift = (m, n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };

  const D = () => Store.dev || { trainings: [], news: [], docs: [], settings: {} };
  const canEdit = () => Store.job('develop') && !Store.devMissing;
  const href = (o) => '#/dev?' + new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();

  /* ---------------------------------------------------------------- pieces */
  const statusBadge = (t, now) => (isOpen(t, now) ? '<span class="badge b-success">กำลังเปิดรับ</span>' : '<span class="badge dv-closed">ปิดรับแล้ว</span>');
  const tagLinks = (t) => (t.tags || []).map((g) => `<a class="dv-tag" href="${esc(href({ tab: 'train', tag: g }))}">#${esc(g)}</a>`).join('');
  function trainCard(t, now) {
    const ds = days(t);
    const when = ds.length ? thDate(ds[0].date) + (ds.length > 1 ? ` – ${thDate(ds[ds.length - 1].date)} (${ds.length} วัน)` : '') : '';
    const adm = canEdit() ? `<div class="dv-adm no-print">
        <button type="button" class="icon-btn" data-action="dev-pin" data-kind="training" data-id="${esc(t.id)}" data-on="${t.is_pinned ? '0' : '1'}" title="${t.is_pinned ? 'เลิกปักหมุด' : 'ปักหมุด'}" aria-label="${t.is_pinned ? 'เลิกปักหมุด' : 'ปักหมุด'} ${esc(t.name)}">${icon(t.is_pinned ? 'pin-off' : 'pin')}</button>
        <button type="button" class="icon-btn" data-action="dev-edit" data-kind="training" data-id="${esc(t.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(t.name)}">${icon('pencil')}</button>
        <button type="button" class="icon-btn" data-action="dev-del" data-kind="training" data-id="${esc(t.id)}" title="ลบ" aria-label="ลบ ${esc(t.name)}">${icon('trash-2')}</button></div>` : '';
    return `<li class="card dv-train${t.is_pinned ? ' pinned' : ''}">
      ${t.cover_url && okUrl(t.cover_url) ? `<div class="dv-cover"><img src="${esc(t.cover_url)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>` : ''}
      <div class="dv-body">
        <div class="dv-badges">${t.is_pinned ? `<span class="badge b-warning">${icon('pin', 'i12')} ปักหมุด</span>` : ''}${statusBadge(t, now)}<span class="badge b-info">${esc(FORMATS[t.format] || t.format)}</span>${t.category ? `<span class="badge">${esc(t.category)}</span>` : ''}</div>
        <h3><button type="button" class="dv-open" data-action="dev-view" data-id="${esc(t.id)}">${esc(t.name)}</button></h3>
        <ul class="dv-meta">${when ? `<li>${icon('calendar', 'i16')}<span>${esc(when)}</span></li>` : ''}
          ${t.location ? `<li>${icon('map-pin', 'i16')}<span>${esc(t.location)}</span></li>` : ''}
          ${t.instructor ? `<li>${icon('user-round', 'i16')}<span>${esc(t.instructor)}</span></li>` : ''}
          ${t.deadline ? `<li>${icon('alarm-clock', 'i16')}<span>ปิดรับ ${esc(thDate(dateOf(t.deadline)))}</span></li>` : ''}
          ${t.pd_hours != null ? `<li>${icon('clock', 'i16')}<span>${esc(t.pd_hours)} ชั่วโมง</span></li>` : ''}</ul>
        ${(t.tags || []).length ? `<div class="dv-tags">${tagLinks(t)}</div>` : ''}
      </div>${adm}</li>`;
  }
  function newsItem(n) {
    const adm = canEdit() ? `<div class="dv-adm no-print">
        <button type="button" class="icon-btn" data-action="dev-pin" data-kind="news" data-id="${esc(n.id)}" data-on="${n.is_pinned ? '0' : '1'}" title="${n.is_pinned ? 'เลิกปักหมุด' : 'ปักหมุด'}" aria-label="${n.is_pinned ? 'เลิกปักหมุด' : 'ปักหมุด'} ${esc(n.title)}">${icon(n.is_pinned ? 'pin-off' : 'pin')}</button>
        <button type="button" class="icon-btn" data-action="dev-edit" data-kind="news" data-id="${esc(n.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(n.title)}">${icon('pencil')}</button>
        <button type="button" class="icon-btn" data-action="dev-del" data-kind="news" data-id="${esc(n.id)}" title="ลบ" aria-label="ลบ ${esc(n.title)}">${icon('trash-2')}</button></div>` : '';
    return `<li class="dv-news${n.is_pinned ? ' pinned' : ''}">
      <button type="button" class="dv-news-btn" data-action="dev-news" data-id="${esc(n.id)}">
        ${n.image_url && okUrl(n.image_url) ? `<img src="${esc(n.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="dv-news-ic">${icon('megaphone', 'i20')}</span>`}
        <span class="dv-news-txt"><b>${n.is_pinned ? icon('pin', 'i12') + ' ' : ''}${esc(n.title)}</b><span class="muted small">${esc(thDate(n.news_date))}</span></span></button>${adm}</li>`;
  }
  const tabBar = (cur) => `<div class="tabs no-print">${TABS.map(([k, l]) => (k === 'report'
    ? `<button type="button" data-action="dev-report">${esc(l)}</button>`
    : `<button type="button" data-href="#/dev?tab=${k}" class="${k === cur ? 'on' : ''}">${esc(l)}</button>`)).join('')}
    ${Store.job('develop') ? `<button type="button" data-href="#/dev?tab=admin" class="${cur === 'admin' ? 'on' : ''}">จัดการ</button>` : ''}</div>`;
  function stat(ic, label, val, unit, tone, link, on) {
    return `<a class="card stat link${on ? ' on' : ''}" href="${esc(link)}"><div class="lbl"><span class="ic ${tone}">${icon(ic)}</span>${esc(label)}</div><div class="val">${esc(val)}<small> ${esc(unit)}</small></div></a>`;
  }

  /* ---------------------------------------------------------------- tabs */
  function home(q, now) {
    const d = D(), today = todayIso(now);
    const m = /^\d{4}-\d{2}$/.test(q.m || '') ? q.m : today.slice(0, 7);
    const sel = /^\d{4}-\d{2}-\d{2}$/.test(q.d || '') && q.d.startsWith(m) ? q.d : '';
    const month = d.trainings.filter((t) => inMonth(t, m));
    const open = month.filter((t) => isOpen(t, now)).length;
    const byDay = new Map();
    d.trainings.forEach((t) => days(t).forEach((g) => { if (g.date.startsWith(m)) byDay.set(g.date, (byDay.get(g.date) || 0) + 1); }));
    const cells = monthGrid(m).map((k) => {
      if (!k) return '<span class="dv-cell blank" aria-hidden="true"></span>';
      const n = byDay.get(k) || 0;
      const cls = `dv-cell${k === today ? ' today' : ''}${k === sel ? ' sel' : ''}${n ? ' has' : ''}`;
      return `<a class="${cls}" href="${esc(href({ tab: 'home', m, d: k === sel ? '' : k, go: 'dv-day' }))}" aria-label="${esc(thDate(k))}${n ? ` มีการอบรม ${n} รายการ` : ''}"><span>${Number(k.slice(8))}</span>${n ? `<i class="dv-dots">${'<b></b>'.repeat(Math.min(n, 3))}</i>` : ''}</a>`;
    }).join('');
    const dayList = sel ? d.trainings.filter((t) => days(t).some((g) => g.date === sel)) : month;
    const news = newsSort(d.news).slice(0, 8);
    return `<div class="grid g4">
        ${stat('calendar-days', 'การอบรมในเดือนนี้', month.length, 'รายการ', 'red', href({ tab: 'home', m, go: 'dv-day' }), !sel)}
        ${stat('door-open', 'กำลังเปิดรับ', open, 'รายการ', 'green', href({ tab: 'train', st: 'open' }))}
        ${stat('lock', 'ปิดรับแล้ว', month.length - open, 'รายการ', 'amber', href({ tab: 'train', st: 'closed' }))}
        ${stat('folder-open', 'เอกสาร', d.docs.length, 'ไฟล์', 'blue', href({ tab: 'docs' }))}</div>
      <div class="dv-home">
        <section class="card dv-cal" aria-label="ปฏิทินการอบรม">
          <div class="dv-cal-head"><a class="icon-btn" href="${esc(href({ tab: 'home', m: shift(m, -1) }))}" aria-label="เดือนก่อน">${icon('chevron-left')}</a>
            <h3>${esc(thMonth(m))}</h3><a class="icon-btn" href="${esc(href({ tab: 'home', m: shift(m, 1) }))}" aria-label="เดือนถัดไป">${icon('chevron-right')}</a></div>
          <div class="dv-grid">${WD.map((w) => `<span class="dv-wd">${w}</span>`).join('')}${cells}</div>
          ${m !== today.slice(0, 7) ? `<a class="btn sm ghost dv-today" href="#/dev?tab=home">${icon('calendar-check', 'i16')} เดือนปัจจุบัน</a>` : ''}
        </section>
        <section class="card dv-newsbox" aria-label="ข่าวประชาสัมพันธ์"><div class="card-head"><h3>${icon('megaphone', 'i16')} ข่าวประชาสัมพันธ์</h3></div>
          ${news.length ? `<ul class="dv-news-list">${news.map(newsItem).join('')}</ul>` : UI.empty('ยังไม่มีข่าว', 'megaphone')}</section>
      </div>
      <section class="card" id="dv-day"><div class="card-head"><h3>${icon('list', 'i16')} ${sel ? 'การอบรมวันที่ ' + esc(thDate(sel)) : 'การอบรมเดือน' + esc(thMonth(m))}</h3>
        ${sel ? `<a class="btn sm ghost" href="${esc(href({ tab: 'home', m }))}">ดูทั้งเดือน</a>` : ''}</div>
        ${dayList.length ? `<ul class="dv-trains">${trainSort(dayList, now).map((t) => trainCard(t, now)).join('')}</ul>` : UI.empty(sel ? 'ไม่มีการอบรมในวันนี้' : 'ไม่มีการอบรมในเดือนนี้', 'calendar-x')}</section>`;
  }

  function train(q, now) {
    const st = ['open', 'closed'].includes(q.st) ? q.st : '';
    const term = (q.q || '').trim(), tag = (q.tag || '').trim();
    const all = D().trainings;
    const list = trainSort(all.filter((t) => (!st || (st === 'open') === isOpen(t, now)) && matches(t, term) && (!tag || (t.tags || []).includes(tag))), now);
    const tags = [...new Set(all.flatMap((t) => t.tags || []))].sort((a, b) => a.localeCompare(b, 'th'));
    const chip = (v, l) => `<a class="chip${st === v ? ' on' : ''}" href="${esc(href({ tab: 'train', st: v, q: term, tag }))}">${esc(l)}</a>`;
    return `<form class="card dv-filter no-print" data-filter role="search">
        <div class="chips">${chip('', 'ทั้งหมด')}${chip('open', 'กำลังเปิดรับ')}${chip('closed', 'ปิดรับแล้ว')}</div>
        <input type="hidden" name="st" value="${esc(st)}">${tag ? `<input type="hidden" name="tag" value="${esc(tag)}">` : ''}
        <div class="field"><label for="dv-q">ค้นหา</label><input class="input" id="dv-q" name="q" value="${esc(term)}" placeholder="ชื่อการอบรม หมวดหมู่ วิทยากร สถานที่ หรือ #แท็ก" autocomplete="off"></div>
        ${tags.length ? `<div class="dv-tags">${tag ? `<a class="dv-tag on" href="${esc(href({ tab: 'train', st, q: term }))}">#${esc(tag)} ${icon('x', 'i12')}</a>` : ''}${tags.filter((g) => g !== tag).slice(0, 30).map((g) => `<a class="dv-tag" href="${esc(href({ tab: 'train', st, q: term, tag: g }))}">#${esc(g)}</a>`).join('')}</div>` : ''}
      </form>
      <p class="muted small">พบ ${list.length} รายการ</p>
      ${list.length ? `<ul class="dv-trains">${list.map((t) => trainCard(t, now)).join('')}</ul>` : `<div class="card">${UI.empty('ไม่พบการอบรม', 'search-x')}</div>`}`;
  }

  function docs(q) {
    const term = (q.q || '').trim().toLowerCase().replace(/\s+/g, '');
    const list = [...D().docs].sort((a, b) => String(b.doc_date).localeCompare(String(a.doc_date))).filter((x) => !term || String(x.title).toLowerCase().replace(/\s+/g, '').includes(term));
    return `<form class="card dv-filter no-print" data-filter role="search"><div class="field"><label for="dv-dq">ค้นหาเอกสาร</label>
        <input class="input" id="dv-dq" name="q" value="${esc(q.q || '')}" placeholder="ชื่อเอกสาร" autocomplete="off"></div></form>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อเอกสาร</th><th>วันที่</th><th><span class="sr-only">เปิด</span></th></tr></thead><tbody>
      ${list.length ? list.map((x) => `<tr><td>${esc(x.title)}</td><td class="nowrap">${esc(thDate(x.doc_date))}</td>
        <td><div class="row-acts"><a class="btn sm blue" href="${esc(okUrl(x.url) ? x.url : '#/dev?tab=docs')}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'i16')} เปิด</a>
        ${canEdit() ? `<button type="button" class="icon-btn" data-action="dev-edit" data-kind="document" data-id="${esc(x.id)}" title="แก้ไข" aria-label="แก้ไข ${esc(x.title)}">${icon('pencil')}</button>
          <button type="button" class="icon-btn" data-action="dev-del" data-kind="document" data-id="${esc(x.id)}" title="ลบ" aria-label="ลบ ${esc(x.title)}">${icon('trash-2')}</button>` : ''}</div></td></tr>`).join('')
        : `<tr><td colspan="3">${UI.empty(term ? 'ไม่พบเอกสาร' : 'ยังไม่มีเอกสาร', 'folder-open')}</td></tr>`}</tbody></table></div></div>`;
  }

  function feedback(q) {
    const f = q.f === 'topic' ? 'topic' : 'web';
    const name = (Store.me && `${Store.me.prefix || ''}${Store.me.first_name || ''} ${Store.me.last_name || ''}`.trim()) || Store.profile.name || '';
    const sub = `<div class="chips">${[['web', 'ข้อเสนอแนะต่อเว็บไซต์'], ['topic', 'เสนอหัวข้ออบรมที่อยากเรียน']].map(([k, l]) => `<a class="chip${f === k ? ' on' : ''}" href="#/dev?tab=feedback&f=${k}">${esc(l)}</a>`).join('')}</div>`;
    const who = `<p class="muted small">${icon('user-round', 'i12')} ผู้ส่ง: ${esc(name)} (จากบัญชีที่เข้าสู่ระบบ)</p>`;
    const form = f === 'web'
      ? `<form class="card dv-fb" id="dv-fb" data-type="web"><div class="card-head"><h3>${icon('star', 'i16')} ความพึงพอใจต่อเว็บไซต์</h3></div>${who}
          <fieldset class="dv-stars"><legend>ให้คะแนน <span class="req">*</span></legend>
            <div class="dv-starrow">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="dv-s${n}" name="rating" value="${n}" required><label for="dv-s${n}" title="${n} ดาว"><span class="sr-only">${n} ดาว</span>${icon('star')}</label>`).join('')}</div></fieldset>
          <div class="field"><label for="dv-msg">ข้อเสนอแนะ <span class="req">*</span></label><textarea class="input" id="dv-msg" name="message" rows="4" maxlength="3000" required></textarea></div>
          <button type="submit" class="btn primary">${icon('send', 'i16')} ส่งข้อเสนอแนะ</button></form>`
      : `<form class="card dv-fb" id="dv-fb" data-type="topic"><div class="card-head"><h3>${icon('lightbulb', 'i16')} หัวข้ออบรมที่อยากเรียน</h3></div>${who}
          <div class="field"><label for="dv-tt">ชื่อหัวข้อ <span class="req">*</span></label><input class="input" id="dv-tt" name="topic_title" maxlength="300" required></div>
          <div class="field"><label for="dv-tl">ลิงก์ที่เกี่ยวข้อง (ถ้ามี)</label><input class="input" id="dv-tl" name="topic_link" type="url" maxlength="600" placeholder="https://"></div>
          <div class="field"><label for="dv-td">รายละเอียด</label><textarea class="input" id="dv-td" name="message" rows="4" maxlength="3000"></textarea></div>
          <button type="submit" class="btn primary">${icon('send', 'i16')} ส่งหัวข้อ</button></form>`;
    return sub + form;
  }

  async function admin(q, now) {
    const a = ADMIN.some(([k]) => k === q.a) ? q.a : 'train';
    const d = D();
    const sub = `<div class="chips no-print">${ADMIN.map(([k, l]) => `<a class="chip${a === k ? ' on' : ''}" href="#/dev?tab=admin&a=${k}">${esc(l)}</a>`).join('')}</div>`;
    const add = (kind, label) => `<button type="button" class="btn primary" data-action="dev-new" data-kind="${kind}">${icon('plus', 'i16')} ${esc(label)}</button>`;
    if (a === 'news') {
      return sub + `<div class="card"><div class="card-head"><h3>${icon('megaphone', 'i16')} ข่าวประชาสัมพันธ์ (${d.news.length})</h3>${add('news', 'เพิ่มข่าว')}</div>
        ${d.news.length ? `<ul class="dv-news-list">${newsSort(d.news).map(newsItem).join('')}</ul>` : UI.empty('ยังไม่มีข่าว', 'megaphone')}</div>`;
    }
    if (a === 'docs') return sub + `<div class="dv-addrow">${add('document', 'เพิ่มเอกสาร')}</div>` + docs(q);
    if (a === 'feedback') {
      const fb = await Store.loadDevFeedback();
      const avg = fb.filter((x) => x.rating).reduce((s, x, _, l) => s + x.rating / l.length, 0);
      return sub + `<div class="grid g3">${stat('star', 'คะแนนเฉลี่ยเว็บไซต์', avg ? avg.toFixed(1) : '—', 'จาก 5', 'amber', '#/dev?tab=admin&a=feedback')}
          ${stat('message-square', 'ข้อเสนอแนะต่อเว็บไซต์', fb.filter((x) => x.type === 'web').length, 'รายการ', 'blue', '#/dev?tab=admin&a=feedback')}
          ${stat('lightbulb', 'หัวข้อที่อยากเรียน', fb.filter((x) => x.type === 'topic').length, 'รายการ', 'green', '#/dev?tab=admin&a=feedback')}</div>
        <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>วันที่</th><th>ประเภท</th><th>ผู้ส่ง</th><th>รายละเอียด</th><th><span class="sr-only">ลบ</span></th></tr></thead><tbody>
        ${fb.length ? fb.map((x) => `<tr><td class="nowrap">${esc(thDate(dateOf(x.created_at)))}</td>
          <td>${x.type === 'web' ? `<span class="dv-rate" aria-label="${esc(x.rating)} ดาว">${'★'.repeat(x.rating || 0)}<span class="muted">${'★'.repeat(5 - (x.rating || 0))}</span></span>` : '<span class="badge b-info">หัวข้ออบรม</span>'}</td>
          <td>${esc(x.user_name || '')}</td>
          <td><span class="hr-cellw">${x.topic_title ? `<b>${esc(x.topic_title)}</b><br>` : ''}${esc(x.message || '')}${x.topic_link && okUrl(x.topic_link) ? `<br><a href="${esc(x.topic_link)}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'i12')} ลิงก์</a>` : ''}</span></td>
          <td><button type="button" class="icon-btn" data-action="dev-del" data-kind="feedback" data-id="${esc(x.id)}" title="ลบ" aria-label="ลบข้อเสนอแนะ">${icon('trash-2')}</button></td></tr>`).join('')
          : `<tr><td colspan="5">${UI.empty('ยังไม่มีข้อเสนอแนะ', 'message-square')}</td></tr>`}</tbody></table></div></div>`;
    }
    if (a === 'trash') {
      const tr = (await Store.loadTrash(true)).filter((x) => x.kind === 'dev');
      return sub + `<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>รายการ</th><th>ลบเมื่อ</th><th>ลบโดย</th><th><span class="sr-only">กู้คืน</span></th></tr></thead><tbody>
        ${tr.length ? tr.map((x) => `<tr><td>${esc(x.name)}</td><td class="nowrap">${esc(thDate(dateOf(x.deleted_at)))}</td><td>${esc(x.deleted_by_name || '')}</td>
          <td><button type="button" class="btn sm green" data-action="dev-restore" data-id="${esc(x.id)}">${icon('undo-2', 'i16')} กู้คืน</button></td></tr>`).join('')
          : `<tr><td colspan="4">${UI.empty('ถังขยะว่าง', 'trash-2')}</td></tr>`}</tbody></table></div></div>`;
    }
    if (a === 'settings') {
      const cur = d.settings.dev_report_url || '';
      return sub + `<form class="card" id="dv-set"><div class="card-head"><h3>${icon('settings', 'i16')} ลิงก์หน้ารายงานผล</h3></div>
          <div class="field"><label for="dv-rep">ลิงก์ (https://)</label><input class="input" id="dv-rep" name="url" type="url" maxlength="600" value="${esc(cur)}" placeholder="https://lookerstudio.google.com/…" autocomplete="off">
          <span class="help">แท็บ "รายงานผล" จะเปิดลิงก์นี้ · เว้นว่างแล้วบันทึก = ขึ้นข้อความกำลังปรับปรุงระบบ</span></div>
          <button type="submit" class="btn primary">${icon('save', 'i16')} บันทึก</button></form>`;
    }
    const list = trainSort(d.trainings, now);
    return sub + `<div class="dv-addrow">${add('training', 'เพิ่มการอบรม')}</div>`
      + (list.length ? `<ul class="dv-trains">${list.map((t) => trainCard(t, now)).join('')}</ul>` : `<div class="card">${UI.empty('ยังไม่มีการอบรม', 'graduation-cap')}</div>`);
  }

  async function page(q) {
    await Store.loadDev();
    const now = new Date();
    let tab = TABS.some(([k]) => k === q.tab) && q.tab !== 'report' ? q.tab : q.tab === 'admin' && Store.job('develop') ? 'admin' : 'home';
    const missing = Store.devMissing ? `<div class="notice">${icon('info', 'i16')}<span>ระบบงานพัฒนาบุคลากรกำลังติดตั้งฐานข้อมูล · เปิดใช้งานได้เร็ว ๆ นี้</span></div>` : '';
    const body = tab === 'train' ? train(q, now) : tab === 'docs' ? docs(q) : tab === 'feedback' ? feedback(q) : tab === 'admin' ? await admin(q, now) : home(q, now);
    return {
      title: 'งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา',
      html: missing + tabBar(tab) + body,
      after: () => {
        if (tab === 'train' || tab === 'docs' || (tab === 'admin' && q.a === 'docs')) App.bindFilter('#/dev');
        document.querySelectorAll('.dv-cover img, .dv-news-btn img').forEach((img) => img.addEventListener('error', () => img.remove(), { once: true }));
        const fb = document.getElementById('dv-fb');
        if (fb) bindFeedback(fb);
        const set = document.getElementById('dv-set');
        if (set) set.addEventListener('submit', async (e) => {
          e.preventDefault();
          const u = set.url.value.trim();
          if (u && !okUrl(u)) { toast('ลิงก์ต้องขึ้นต้นด้วย https://'); return; }
          await Store.devSetting('dev_report_url', u).then(() => { toast('บันทึกแล้ว', 'ok'); App.render(); }, (err) => toast('บันทึกไม่สำเร็จ: ' + err.message));
        });
      },
    };
  }

  function bindFeedback(form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const v = Object.fromEntries(new FormData(form).entries());
      if (v.topic_link && !okUrl(v.topic_link.trim())) { toast('ลิงก์ต้องขึ้นต้นด้วย https://'); return; }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await Store.devFeedback({ type: form.dataset.type, rating: v.rating || null, topic_title: v.topic_title || null, topic_link: (v.topic_link || '').trim() || null, message: v.message || null });
        form.reset();
        toast('ส่งแล้ว ขอบคุณสำหรับข้อเสนอแนะ', 'ok');
      } catch (err) { toast('ส่งไม่สำเร็จ: ' + err.message); }
      btn.disabled = false;
    });
  }

  /* ---------------------------------------------------------------- dialogs */
  function viewTraining(t) {
    const ds = days(t), dl = docsOf(t), now = new Date();
    const dayBtns = ds.length > 1 ? `<div class="chips dv-dsw" role="tablist">${ds.map((g, i) => `<button type="button" class="chip${i ? '' : ' on'}" data-i="${i}" role="tab" aria-selected="${i ? 'false' : 'true'}">วันที่ ${i + 1}</button>`).join('')}</div>` : '';
    const dayBox = (g) => (g ? `<p class="dv-dayline">${icon('calendar', 'i16')} ${esc(thDate(g.date))}${timeText(g) ? ` · ${icon('clock', 'i16')} ${esc(timeText(g))}` : ''}</p>` : '');
    const open = isOpen(t, now);
    const d = UI.dialog({
      title: t.name, size: 'lg', cancelLabel: 'ปิด',
      body: `${t.cover_url && okUrl(t.cover_url) ? `<div class="dv-cover big"><img src="${esc(t.cover_url)}" alt="" referrerpolicy="no-referrer"></div>` : ''}
        <div class="dv-badges">${statusBadge(t, now)}<span class="badge b-info">${esc(FORMATS[t.format] || t.format)}</span>${t.category ? `<span class="badge">${esc(t.category)}</span>` : ''}</div>
        ${dayBtns}<div class="dv-dayshow">${dayBox(ds[0])}</div>
        ${t.deadline ? `<div class="dv-count${open ? '' : ' over'}" aria-live="off"><span class="muted small">${open ? 'เหลือเวลารับสมัคร' : 'ปิดรับสมัครแล้ว'}</span>${open ? '<div class="dv-count-box"></div>' : ''}<span class="muted small">ปิดรับ ${esc(thDate(dateOf(t.deadline)))}</span></div>` : ''}
        <ul class="dv-meta">${t.location ? `<li>${icon('map-pin', 'i16')}<span>${esc(t.location)}</span></li>` : ''}${t.instructor ? `<li>${icon('user-round', 'i16')}<span>วิทยากร: ${esc(t.instructor)}</span></li>` : ''}
          ${t.pd_hours != null ? `<li>${icon('clock', 'i16')}<span>${esc(t.pd_hours)} ชั่วโมง</span></li>` : ''}</ul>
        ${t.description ? `<div class="dv-desc">${esc(t.description)}</div>` : ''}
        ${(t.tags || []).length ? `<div class="dv-tags">${tagLinks(t)}</div>` : ''}
        ${dl.length ? `<h4>${icon('paperclip', 'i16')} เอกสารประกอบ</h4><ul class="dv-docs">${dl.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${icon('file-text', 'i16')} ${esc(x.title || 'เอกสาร')}</a></li>`).join('')}</ul>` : ''}`,
      footer: `<button type="button" class="btn ghost" data-close>ปิด</button>${t.register_url && okUrl(t.register_url) && open ? `<a class="btn primary" href="${esc(t.register_url)}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'i16')} ลงทะเบียน</a>` : ''}`,
    });
    const root = d.form;
    root.querySelectorAll('.dv-dsw button').forEach((b) => b.addEventListener('click', () => {
      root.querySelectorAll('.dv-dsw button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
      root.querySelector('.dv-dayshow').innerHTML = dayBox(ds[Number(b.dataset.i)]);
      UI.refreshIcons();
    }));
    root.querySelectorAll('.dv-tag').forEach((a) => a.addEventListener('click', () => d.close()));
    const box = root.querySelector('.dv-count-box');
    if (box) {
      const end = new Date(t.deadline).getTime();
      const tick = () => {
        if (!box.isConnected) { clearInterval(timer); return; }  // dialog closed
        const l = left(end - Date.now());
        if (!l) { clearInterval(timer); box.innerHTML = '<b>ปิดรับสมัครแล้ว</b>'; return; }
        box.innerHTML = [[l.d, 'วัน'], [l.h, 'ชม.'], [l.m, 'นาที'], [l.s, 'วิ']].map(([n, u]) => `<span><b>${n}</b><small>${u}</small></span>`).join('');
      };
      const timer = setInterval(tick, 1000);
      tick();
    }
  }

  function viewNews(n) {
    UI.dialog({
      title: n.title, cancelLabel: 'ปิด',
      body: `<p class="muted small">${icon('calendar', 'i12')} ${esc(thDate(n.news_date))}</p>
        ${n.image_url && okUrl(n.image_url) ? `<div class="dv-cover big"><img src="${esc(n.image_url)}" alt="" referrerpolicy="no-referrer"></div>` : ''}
        ${n.content ? `<div class="dv-desc">${esc(n.content)}</div>` : ''}`,
    });
  }

  const dayRow = (g = {}) => `<div class="dv-row"><input class="input" type="date" name="g_date" value="${esc(g.date || '')}" aria-label="วันที่อบรม">
      <input class="input" type="time" name="g_start" value="${esc(g.timeStart || '')}" aria-label="เวลาเริ่ม"><input class="input" type="time" name="g_end" value="${esc(g.timeEnd || '')}" aria-label="เวลาสิ้นสุด">
      <button type="button" class="icon-btn" data-row-del aria-label="ลบแถว">${icon('x')}</button></div>`;
  const docRow = (x = {}) => `<div class="dv-row doc"><input class="input" name="doc_title" value="${esc(x.title || '')}" maxlength="200" placeholder="ชื่อเอกสาร" aria-label="ชื่อเอกสาร">
      <input class="input" name="doc_url" type="url" value="${esc(x.url || '')}" maxlength="600" placeholder="https://" aria-label="ลิงก์เอกสาร">
      <button type="button" class="icon-btn" data-row-del aria-label="ลบแถว">${icon('x')}</button></div>`;
  function bindRows(form) {
    form.addEventListener('click', (e) => {
      const del = e.target.closest('[data-row-del]');
      if (del) { del.closest('.dv-row').remove(); return; }
      const add = e.target.closest('[data-row-add]');
      if (!add) return;
      const box = form.querySelector(add.dataset.rowAdd);
      box.insertAdjacentHTML('beforeend', add.dataset.rowAdd === '#dv-days' ? dayRow() : docRow());
      UI.refreshIcons();
    });
  }

  function trainingDialog(t) {
    t = t || { format: 'onsite', date_time_groups: [{}], doc_urls: [], tags: [] };
    const d = UI.dialog({
      title: t.id ? 'แก้ไขการอบรม' : 'เพิ่มการอบรม', size: 'lg',
      body: `<div class="form-grid">
        <div class="field full"><label>ชื่อการอบรม <span class="req">*</span></label><input class="input" name="name" maxlength="300" required value="${esc(t.name || '')}"></div>
        <div class="field"><label>หมวดหมู่</label><input class="input" name="category" maxlength="100" value="${esc(t.category || '')}" placeholder="เช่น ดิจิทัล, การวัดผล"></div>
        <div class="field"><label>รูปแบบ</label><select class="select" name="format">${Object.entries(FORMATS).map(([k, l]) => `<option value="${k}"${t.format === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="field"><label>วิทยากร / หน่วยงานจัด</label><input class="input" name="instructor" maxlength="200" value="${esc(t.instructor || '')}"></div>
        <div class="field"><label>สถานที่</label><input class="input" name="location" maxlength="300" value="${esc(t.location || '')}"></div>
        <div class="field"><label>ปิดรับสมัคร</label><input class="input" type="date" name="deadline" value="${esc(dateOf(t.deadline))}"><span class="help">นับถึง 23:59 น. ของวันนั้น</span></div>
        <div class="field"><label>จำนวนชั่วโมง</label><input class="input" type="number" name="pd_hours" min="0" max="1000" inputmode="numeric" value="${esc(t.pd_hours ?? '')}"></div>
        <div class="field full"><label>วัน-เวลาอบรม</label><div id="dv-days">${(days(t).length ? days(t) : [{}]).map(dayRow).join('')}</div>
          <button type="button" class="btn sm ghost" data-row-add="#dv-days">${icon('plus', 'i16')} เพิ่มวัน</button></div>
        <div class="field full"><label>รายละเอียด</label><textarea class="input" name="description" rows="4" maxlength="10000">${esc(t.description || '')}</textarea></div>
        <div class="field full"><label>ลิงก์ลงทะเบียน</label><input class="input" type="url" name="register_url" maxlength="600" placeholder="https://" value="${esc(t.register_url || '')}"></div>
        <div class="field full"><label>ลิงก์รูปปก</label><input class="input" type="url" name="cover_url" maxlength="600" placeholder="https://" value="${esc(t.cover_url || '')}"></div>
        <div class="field full"><label>เอกสารประกอบ</label><div id="dv-docs">${docsOf(t).map(docRow).join('')}</div>
          <button type="button" class="btn sm ghost" data-row-add="#dv-docs">${icon('plus', 'i16')} เพิ่มเอกสาร</button></div>
        <div class="field full"><label>แท็ก</label><input class="input" name="tags" maxlength="600" value="${esc((t.tags || []).join(', '))}" placeholder="คั่นด้วยจุลภาค เช่น วPA, AI"></div>
        <label class="check full"><input type="checkbox" name="is_pinned"${t.is_pinned ? ' checked' : ''}> ปักหมุดไว้บนสุด</label></div>`,
      onSubmit: async (v, form) => {
        const groups = [...form.querySelectorAll('#dv-days .dv-row')].map((r) => ({ date: r.querySelector('[name=g_date]').value, timeStart: r.querySelector('[name=g_start]').value, timeEnd: r.querySelector('[name=g_end]').value })).filter((g) => g.date);
        const docUrls = [...form.querySelectorAll('#dv-docs .dv-row')].map((r) => ({ title: r.querySelector('[name=doc_title]').value.trim(), url: r.querySelector('[name=doc_url]').value.trim() })).filter((x) => x.url || x.title);
        if (docUrls.some((x) => !okUrl(x.url))) throw new Error('ลิงก์เอกสารต้องขึ้นต้นด้วย https://');
        ['register_url', 'cover_url'].forEach((k) => { if (v[k].trim() && !okUrl(v[k].trim())) throw new Error('ลิงก์ต้องขึ้นต้นด้วย https://'); });
        const tags = [...new Set(v.tags.split(/[,，]/).map((x) => x.trim().replace(/^#/, '')).filter(Boolean))].slice(0, 20);
        await Store.devSave('training', { id: t.id || null, seen: t.updated_at || null, name: v.name, category: v.category, format: v.format, instructor: v.instructor, location: v.location,
          deadline: v.deadline ? v.deadline + 'T23:59:59+07:00' : null, pd_hours: v.pd_hours === '' ? null : Number(v.pd_hours), date_time_groups: groups, description: v.description,
          register_url: v.register_url.trim(), cover_url: v.cover_url.trim(), doc_urls: docUrls, tags, is_pinned: !!v.is_pinned });
        App.render();
      },
    });
    bindRows(d.form);
  }

  function newsDialog(n) {
    n = n || {};
    UI.dialog({
      title: n.id ? 'แก้ไขข่าว' : 'เพิ่มข่าวประชาสัมพันธ์',
      body: `<div class="field"><label>หัวข้อ <span class="req">*</span></label><input class="input" name="title" maxlength="300" required value="${esc(n.title || '')}"></div>
        <div class="field"><label>วันที่</label><input class="input" type="date" name="news_date" value="${esc(n.news_date || todayIso())}"></div>
        <div class="field"><label>รายละเอียด</label><textarea class="input" name="content" rows="6" maxlength="20000">${esc(n.content || '')}</textarea></div>
        <div class="field"><label>ลิงก์รูปภาพ</label><input class="input" type="url" name="image_url" maxlength="600" placeholder="https://" value="${esc(n.image_url || '')}"></div>
        <label class="check"><input type="checkbox" name="is_pinned"${n.is_pinned ? ' checked' : ''}> ปักหมุดไว้บนสุด</label>`,
      onSubmit: async (v) => {
        if (v.image_url.trim() && !okUrl(v.image_url.trim())) throw new Error('ลิงก์รูปต้องขึ้นต้นด้วย https://');
        await Store.devSave('news', { id: n.id || null, seen: n.updated_at || null, title: v.title, news_date: v.news_date, content: v.content, image_url: v.image_url.trim(), is_pinned: !!v.is_pinned });
        App.render();
      },
    });
  }

  function docDialog(x) {
    x = x || {};
    UI.dialog({
      title: x.id ? 'แก้ไขเอกสาร' : 'เพิ่มเอกสาร', size: 'sm',
      body: `<div class="field"><label>ชื่อเอกสาร <span class="req">*</span></label><input class="input" name="title" maxlength="300" required value="${esc(x.title || '')}"></div>
        <div class="field"><label>ลิงก์ <span class="req">*</span></label><input class="input" type="url" name="url" maxlength="600" required placeholder="https://" value="${esc(x.url || '')}"></div>
        <div class="field"><label>วันที่</label><input class="input" type="date" name="doc_date" value="${esc(x.doc_date || todayIso())}"></div>`,
      onSubmit: async (v) => {
        if (!okUrl(v.url.trim())) throw new Error('ลิงก์ต้องขึ้นต้นด้วย https://');
        await Store.devSave('document', { id: x.id || null, seen: x.updated_at || null, title: v.title, url: v.url.trim(), doc_date: v.doc_date });
        App.render();
      },
    });
  }

  const find = (kind, id) => {
    const d = D();
    const list = kind === 'training' ? d.trainings : kind === 'news' ? d.news : kind === 'document' ? d.docs : Store.devFeedbackRows || [];
    return list.find((x) => x.id === id);
  };
  const ACTIONS = {
    'dev-view': (b) => { const t = find('training', b.dataset.id); if (t) viewTraining(t); },
    'dev-news': (b) => { const n = find('news', b.dataset.id); if (n) viewNews(n); },
    'dev-report': async () => {
      await Store.loadDev();
      const u = D().settings.dev_report_url;
      if (u && okUrl(u)) window.open(u, '_blank', 'noopener');
      else toast('🔧 กำลังปรับปรุงระบบ ต้องขออภัยในความไม่สะดวก');
    },
    'dev-new': (b) => (b.dataset.kind === 'news' ? newsDialog() : b.dataset.kind === 'document' ? docDialog() : trainingDialog()),
    'dev-edit': (b) => {
      const x = find(b.dataset.kind, b.dataset.id);
      if (!x) return;
      if (b.dataset.kind === 'news') newsDialog(x); else if (b.dataset.kind === 'document') docDialog(x); else trainingDialog(x);
    },
    'dev-restore': async (b) => { await Store.restore(b.dataset.id); Store.dev = null; toast('กู้คืนแล้ว', 'ok'); App.render(); },
    'dev-pin': async (b) => { await Store.devPin(b.dataset.kind, b.dataset.id, b.dataset.on === '1'); toast(b.dataset.on === '1' ? 'ปักหมุดแล้ว' : 'เลิกปักหมุดแล้ว'); App.render(); },
    'dev-del': (b) => {
      const x = find(b.dataset.kind, b.dataset.id);
      if (!x) return;
      UI.deleteDialog({ title: 'ลบรายการ', text: `ลบ <b>${esc(x.name || x.title || x.topic_title || 'ข้อเสนอแนะนี้')}</b>? · กู้คืนได้ภายใน 30 วันที่ จัดการ → ที่ลบไว้`,
        run: (pw) => Store.devDelete(b.dataset.kind, x.id, pw), onDone: (r) => { if (r === 'ok') { toast('ลบแล้ว'); App.render(); } else toast('ลบไม่สำเร็จ: ' + r); } });
    },
  };

  window.Develop = { page, ACTIONS, _test: { isOpen, inMonth, monthGrid, left, matches, trainSort, newsSort, okUrl, days, FORMATS, TABS } };
})();
