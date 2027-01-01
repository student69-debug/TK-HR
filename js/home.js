/* TK HR — the staff home page parts (user, 27 Dec 2026, from the TK Life brief: "ทำ 1 3 ก่อน"):
   1. แจ้งเตือนของฉัน = retirement countdown (30 September of the fiscal year the person turns 60) and the professional
      licence expiry (own hr_records kind license, newest expiry) with days left.
   3. ปฏิทินกลาง + ข่าว / ประกาศ = one month calendar of what the person may read (trainings of งานพัฒนา, holidays,
      own leaves, own official trips, meetings; since 1 Jan 2027 also ประชาสัมพันธ์ (both news sources on their date) and
      ยกย่องเชิดชูเกียรติ (hr_records kind honor), with chips that filter the calendar by source — user: "กรองเฉพาะงานได้")
      and one news list of both sources (งานพัฒนา hr_news + the board's
      ประกาศ hr_records kind news; pinned first, pictures as covers). Other departments can join later as more sources.
   Reads only what RLS already gives; no new table, no new rights. Every value goes through esc(). */
(function () {
  const { esc, icon } = UI;
  const BKK = { timeZone: 'Asia/Bangkok' };
  const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const todayIso = (now = new Date()) => new Intl.DateTimeFormat('en-CA', BKK).format(now);
  const thDate = (d) => (d ? new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')) : '');
  const thLong = (d) => (d ? new Intl.DateTimeFormat('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')) : '');
  const thMonth = (m) => new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'));
  const shift = (m, n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
  const okUrl = (u) => /^https:\/\/[^\s"'<>\\]+$/.test(u || '') && u.length >= 12 && u.length <= 600;
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  function monthGrid(m) {
    const [y, mo] = m.split('-').map(Number);
    const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay(), last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const cells = Array(first).fill(null);
    for (let d = 1; d <= last; d++) cells.push(`${m}-${String(d).padStart(2, '0')}`);
    while (cells.length % 7) cells.push(null);
    return cells;
  }
  // every day from a to b (ISO), at most 62 so a wrong end date cannot flood the calendar
  function eachDay(a, b) {
    if (!ISO.test(a || '')) return [];
    const end = ISO.test(b || '') && b >= a ? b : a, out = [];
    for (let t = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)); out.length < 62; t += 864e5) {
      const k = new Date(t).toISOString().slice(0, 10);
      if (k > end) break;
      out.push(k);
    }
    return out;
  }

  /* ---------------------------------------------------------------- 1. แจ้งเตือนของฉัน */
  // retirement applies to government / permanent staff; contract and temporary staff have no retirement age here
  const RETIRE_TYPES = ['teacher_gov', 'gov_employee', 'perm_employee', 'other', '', null, undefined];
  const LICENSE_TYPES = ['teacher_gov', 'contract_teacher'];
  const mineOf = (x, me) => x.user_id === Store.profile.id || (me && x.person_id === me.id);
  function myLicense(rows, me) {
    return rows.filter((x) => x.kind === 'license' && mineOf(x, me) && x.status !== 'cancelled' && ISO.test(x.d2 || ''))
      .sort((a, b) => b.d2.localeCompare(a.d2))[0] || null;
  }
  const ymd = (t) => [t.y ? t.y + ' ปี' : '', t.m ? t.m + ' เดือน' : '', !t.y && t.d ? t.d + ' วัน' : ''].filter(Boolean).join(' ') || 'วันนี้';
  function tile(ic, tone, label, big, lines, foot) {
    return `<div class="hm-tile ${tone}"><span class="hm-tile-ic">${icon(ic, 'i20')}</span><div class="hm-tile-txt"><span class="muted small">${esc(label)}</span>
      <b class="hm-big">${big}</b>${lines.map((l) => `<span class="small">${l}</span>`).join('')}${foot ? `<div class="hm-tile-foot">${foot}</div>` : ''}</div></div>`;
  }
  function alertsHtml(me, rows, now) {
    if (!me) return '';
    const today = todayIso(now), tiles = [];
    if (RETIRE_TYPES.includes(me.staff_type)) {
      const rd = HR.retireDate(me.birth_date);
      if (!rd) tiles.push(tile('hourglass', 'grey', 'เกษียณอายุราชการ', 'ยังไม่มีวันเกิดในทะเบียน', [esc('แจ้งเจ้าหน้าที่บุคคลเพื่อเพิ่มวันเกิด ระบบจะนับถอยหลังให้')]));
      else {
        const t = HR.timeLeft(rd, today);
        const tone = t.days < 0 ? 'grey' : t.days <= 366 ? 'amber' : 'green';
        tiles.push(tile('hourglass', tone, 'เกษียณอายุราชการ', t.days < 0 ? 'ครบเกษียณแล้ว' : esc('อีก ' + ymd(t)),
          [esc('วันที่ ' + thDate(rd) + ' · ปีงบประมาณ ' + (+rd.slice(0, 4) + 543)), t.days >= 0 ? esc('เหลือ ' + t.days.toLocaleString('th-TH') + ' วัน') : '']));
      }
    }
    const lic = myLicense(rows, me);
    if (lic || LICENSE_TYPES.includes(me.staff_type)) {
      const add = `<button type="button" class="btn sm ghost" data-action="rec-new" data-kind="license">${icon('plus', 'i16')} ${lic ? 'บันทึกใบใหม่ / ต่ออายุ' : 'บันทึกใบอนุญาต'}</button>`;
      if (!lic) tiles.push(tile('badge-check', 'grey', 'ใบอนุญาตประกอบวิชาชีพ', 'ยังไม่ได้บันทึก', [esc('บันทึกเลขที่และวันหมดอายุ ระบบจะนับถอยหลังให้')], add));
      else {
        const t = HR.timeLeft(lic.d2, today);
        const tone = t.days < 0 ? 'red' : t.days <= 180 ? 'amber' : 'green';
        tiles.push(tile('badge-check', tone, 'ใบอนุญาตประกอบวิชาชีพ', t.days < 0 ? 'หมดอายุแล้ว' : esc('อีก ' + t.days.toLocaleString('th-TH') + ' วัน'),
          [esc('หมดอายุ ' + thDate(lic.d2) + (t.days >= 0 && t.y ? ' (ประมาณ ' + ymd(t) + ')' : '')), esc('เลขที่ ' + (lic.title || '—')),
            t.days < 0 ? '<span class="hm-warn">ควรต่ออายุโดยเร็ว</span>' : t.days <= 180 ? '<span class="hm-warn">ใกล้หมดอายุ · เตรียมต่ออายุ</span>' : '',
            lic.status === 'pending' ? esc('รอเจ้าหน้าที่ตรวจทาน') : lic.status === 'approved' ? esc('ตรวจทานแล้ว · ถูกต้อง')
              : lic.status === 'rejected' ? '<span class="hm-warn">' + esc('ส่งกลับแก้ไข' + (lic.decide_note ? ': ' + lic.decide_note : '') + ' · แก้ที่เมนูใบอนุญาต') + '</span>' : ''], add));
      }
    }
    if (!tiles.length) return '';
    return `<section class="card hm-alerts" aria-label="แจ้งเตือนของฉัน"><div class="card-head"><h3>${icon('bell-ring', 'i16')} แจ้งเตือนของฉัน</h3></div>
      <div class="hm-tiles">${tiles.join('')}</div></section>`;
  }

  /* ---------------------------------------------------------------- 3. ปฏิทินกลาง */
  // colour + label per source; a new source (e.g. another department) = one more entry + one more collector in events()
  const SRC = {
    news: ['ประชาสัมพันธ์', 'megaphone'], train: ['งานพัฒนา / อบรม', 'graduation-cap'], honor: ['ยกย่องเชิดชูเกียรติ', 'trophy'],
    meet: ['ประชุม', 'users-round'], trip: ['ไปราชการ', 'plane'], leave: ['วันลาของฉัน', 'calendar-x'], hol: ['วันหยุด', 'sun'],
  };
  const KEYS = Object.keys(SRC);
  // the chosen sources: ?f=all | comma list; without ?f the last choice on this device (localStorage, no personal data)
  function filterOf(q) {
    let v = q.f;
    if (v == null) { try { v = localStorage.getItem('hm-cal-f'); } catch (e) { v = null; } }
    const list = String(v || 'all').split(',').filter((k) => KEYS.includes(k));
    return list.length && list.length < KEYS.length ? list : KEYS;
  }
  const fParam = (list) => (list.length === KEYS.length ? 'all' : list.join(','));
  function events(d, me) {
    const out = [], push = (date, src, title, href, note, act, id) => { if (ISO.test(date)) out.push({ date, src, title: String(title || ''), href: href || '', note: note || '', act: act || '', id: id || '' }); };
    (d.dev.news || []).forEach((n) => push(n.news_date, 'news', n.title, '', 'งานพัฒนาบุคลากร', 'dev-news', n.id));
    const dir = new Map((d.dir || []).map((p) => [p.id, p]));
    const pn = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
    (d.dev.trainings || []).forEach((t) => (Array.isArray(t.date_time_groups) ? t.date_time_groups : []).forEach((g) => {
      if (g && ISO.test(g.date || '')) push(g.date, 'train', t.name, `#/dev?tab=home&m=${g.date.slice(0, 7)}&d=${g.date}&go=dv-day`, g.timeStart ? g.timeStart + (g.timeEnd ? '–' + g.timeEnd : '') + ' น.' : '');
    }));
    d.holidays.forEach((h) => push(h.day, 'hol', h.name, ''));
    const LK = (window.Leave && window.Leave.KINDS) || {};
    d.leaves.forEach((l) => eachDay(l.start_date, l.end_date).forEach((k) => push(k, 'leave', LK[l.kind] || 'ลา', '#/leave', l.status === 'approved' ? 'อนุมัติแล้ว' : 'รออนุมัติ')));
    d.recs.forEach((x) => {
      if (x.kind === 'trip' && mineOf(x, me) && !['rejected', 'cancelled'].includes(x.status)) eachDay(x.d1, x.d2).forEach((k) => push(k, 'trip', x.title, '#/r?k=develop&tab=trip', x.status === 'approved' ? 'อนุมัติแล้ว' : x.status === 'pending' ? 'รออนุมัติ' : ''));
      if (x.kind === 'meeting' && x.status !== 'cancelled') push(x.d1, 'meet', x.title, '#/r?k=meeting', [x.data.time, x.data.place].filter(Boolean).join(' · '));
      if (x.kind === 'news' && x.status !== 'cancelled') push(x.d1, 'news', x.title, '', x.data.level === 'urgent' ? 'ประกาศกลุ่มบุคคล · ด่วน' : 'ประกาศกลุ่มบุคคล', 'rec-news', x.id);
      if (x.kind === 'honor' && x.status !== 'cancelled') push(x.d1, 'honor', x.title, '#/r?k=honor', pn(dir.get(x.person_id)));
    });
    return out;
  }
  const href = (o) => '#/?' + Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  function calHtml(all, q, now) {
    const today = todayIso(now);
    const fl = filterOf(q), f = fParam(fl);
    if (q.f != null) { try { localStorage.setItem('hm-cal-f', f); } catch (e) { /* private mode */ } }
    const evs = all.filter((e) => fl.includes(e.src));
    const m = /^\d{4}-\d{2}$/.test(q.m || '') ? q.m : today.slice(0, 7);
    const sel = ISO.test(q.d || '') && q.d.startsWith(m) ? q.d : '';
    const byDay = new Map();
    evs.forEach((e) => { if (e.date.startsWith(m)) (byDay.get(e.date) || byDay.set(e.date, []).get(e.date)).push(e); });
    const cells = monthGrid(m).map((k) => {
      if (!k) return '<span class="dv-cell blank" aria-hidden="true"></span>';
      const list = byDay.get(k) || [], srcs = [...new Set(list.map((e) => e.src))];
      const cls = `dv-cell hm-cell${k === today ? ' today' : ''}${k === sel ? ' sel' : ''}${list.length ? ' has' : ''}${srcs.includes('hol') ? ' hol' : ''}`;
      return `<a class="${cls}" href="${esc(href({ m, d: k === sel ? '' : k, f, go: 'hm-day' }))}" aria-label="${esc(thDate(k))}${list.length ? ' มี ' + list.length + ' รายการ' : ''}"><span>${Number(k.slice(8))}</span>${srcs.length ? `<i class="hm-dots">${srcs.slice(0, 4).map((s) => `<b class="s-${s}"></b>`).join('')}</i>` : ''}</a>`;
    }).join('');
    // no day chosen: this month = from today on (what is coming), another month = the whole month
    const upcoming = !sel && m === today.slice(0, 7);
    const dayList = (sel ? (byDay.get(sel) || []) : [...byDay.values()].flat().filter((e) => !upcoming || e.date >= today)).sort((a, b) => a.date.localeCompare(b.date) || a.src.localeCompare(b.src));
    const shown = dayList.slice(0, 60);
    const row = (e) => `<li class="hm-ev s-${e.src}"><span class="hm-ev-ic">${icon(SRC[e.src][1], 'i16')}</span><span class="hm-ev-txt">
        <b>${e.act ? `<button type="button" class="hm-ev-btn" data-action="${esc(e.act)}" data-id="${esc(e.id)}">${esc(e.title)}</button>` : e.href ? `<a href="${esc(e.href)}">${esc(e.title)}</a>` : esc(e.title)}</b>
        <span class="muted small">${sel ? '' : esc(thDate(e.date)) + ' · '}${esc(SRC[e.src][0])}${e.note ? ' · ' + esc(e.note) : ''}</span></span></li>`;
    return {
      cal: `<section class="card dv-cal hm-cal" aria-label="ปฏิทินกลาง">
          <div class="dv-cal-head"><a class="icon-btn" href="${esc(href({ m: shift(m, -1), f }))}" aria-label="เดือนก่อน">${icon('chevron-left')}</a>
            <h3>${icon('calendar-days', 'i16')} ${esc(thMonth(m))}</h3><a class="icon-btn" href="${esc(href({ m: shift(m, 1), f }))}" aria-label="เดือนถัดไป">${icon('chevron-right')}</a></div>
          <div class="dv-grid">${WD.map((w) => `<span class="dv-wd">${w}</span>`).join('')}${cells}</div>
          <div class="hm-legend hm-filter" role="group" aria-label="กรองประเภทในปฏิทิน">
            <a class="hm-f${fl.length === KEYS.length ? ' on' : ''}" href="${esc(href({ m, d: sel, f: 'all', go: 'hm-home' }))}" aria-pressed="${fl.length === KEYS.length}">ทั้งหมด</a>
            ${KEYS.map((k) => {
              const on = fl.length < KEYS.length && fl.includes(k);
              const next = fl.length === KEYS.length ? [k] : on ? fl.filter((x) => x !== k) : [...fl, k];
              return `<a class="hm-f s-${k}${on ? ' on' : ''}" href="${esc(href({ m, d: sel, f: next.length ? fParam(KEYS.filter((x) => next.includes(x))) : 'all', go: 'hm-home' }))}" aria-pressed="${on}"><b></b>${esc(SRC[k][0])}</a>`;
            }).join('')}</div>
          ${m !== today.slice(0, 7) ? `<a class="btn sm ghost dv-today" href="${esc(href({ f }))}">${icon('calendar-check', 'i16')} เดือนปัจจุบัน</a>` : ''}
        </section>`,
      day: `<section class="card" id="hm-day"><div class="card-head"><h3>${icon('list', 'i16')} ${sel ? esc(thLong(sel)) : upcoming ? 'กิจกรรมที่กำลังจะถึง · ' + esc(thMonth(m)) : 'กิจกรรมเดือน' + esc(thMonth(m))}</h3>
          ${sel ? `<a class="btn sm ghost" href="${esc(href({ m, f, go: 'hm-day' }))}">ดูทั้งเดือน</a>` : ''}</div>
          ${shown.length ? `<ul class="hm-evs">${shown.map(row).join('')}</ul>${dayList.length > shown.length ? `<p class="muted small">แสดง ${shown.length} จาก ${dayList.length} รายการ · เลือกวันในปฏิทินเพื่อดูเฉพาะวัน</p>` : ''}`
            : UI.empty(sel ? 'ไม่มีกิจกรรมในวันนี้' : upcoming ? 'ไม่มีกิจกรรมที่กำลังจะถึงในเดือนนี้' : 'ไม่มีกิจกรรมในเดือนนี้', 'calendar-x')}</section>`,
    };
  }

  /* ---------------------------------------------------------------- 3. ข่าว / ประกาศ (both sources) */
  function newsItems(d, now) {
    const today = todayIso(now), out = [];
    (d.dev.news || []).forEach((n) => out.push({ id: n.id, src: 'dev', pin: !!n.is_pinned, date: n.news_date || '', at: n.created_at || '', title: n.title, img: okUrl(n.image_url) ? n.image_url : '' }));
    d.recs.filter((x) => x.kind === 'news' && x.status !== 'cancelled' && (!x.d2 || x.d2 >= today)).forEach((x) => out.push({
      id: x.id, src: 'rec', pin: !!x.data.pin, urgent: x.data.level === 'urgent', date: x.d1 || '', at: x.created_at || '', title: x.title, pic: Records.coverOf(x) }));
    return out.sort((a, b) => (b.pin - a.pin) || b.date.localeCompare(a.date) || String(b.at).localeCompare(String(a.at)));
  }
  function newsHtml(items) {
    const shown = items.slice(0, 6);
    const pic = (n) => (n.img ? `<img src="${esc(n.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : n.pic ? `<img data-pic="${esc('hr-files:' + n.pic)}" alt="" loading="lazy">` : `<span class="dv-news-ic">${icon(n.src === 'dev' ? 'megaphone' : 'newspaper', 'i20')}</span>`);
    const li = (n) => `<li class="dv-news${n.pin ? ' pinned' : ''}"><button type="button" class="dv-news-btn" data-action="${n.src === 'dev' ? 'dev-news' : 'rec-news'}" data-id="${esc(n.id)}">${pic(n)}
        <span class="dv-news-txt"><b>${n.pin ? icon('pin', 'i12') + ' ' : ''}${esc(n.title)}</b><span class="muted small">${n.urgent ? '<span class="badge b-danger">ด่วน</span> ' : ''}${esc(thDate(n.date))} · ${n.src === 'dev' ? 'งานพัฒนาบุคลากร' : 'ประกาศกลุ่มบุคคล'}</span></span></button></li>`;
    return `<section class="card dv-newsbox hm-news" aria-label="ข่าวและประกาศ"><div class="card-head"><h3>${icon('megaphone', 'i16')} ข่าวและประกาศ</h3></div>
        ${shown.length ? `<ul class="dv-news-list">${shown.map(li).join('')}</ul>` : UI.empty('ยังไม่มีข่าวหรือประกาศ', 'megaphone')}
        <div class="hm-news-more"><a class="btn sm ghost" href="#/r?k=news">${icon('newspaper', 'i16')} กระดานประกาศ</a><a class="btn sm ghost" href="#/dev?tab=home">${icon('graduation-cap', 'i16')} ข่าวงานพัฒนาบุคลากร</a></div></section>`;
  }

  /* ---------------------------------------------------------------- the whole block */
  // one load: each source fails alone (an empty list) so the home page always draws
  async function load() {
    const safe = (p, d) => p.then((v) => v || d, () => d);
    const [dev, holidays, leaves, recs, dir] = await Promise.all([
      safe(Store.loadDev(), { trainings: [], news: [] }), safe(Store.loadHolidays(), []), safe(Store.loadMyLeaves(), []),
      safe(Store.loadRecords(['news', 'license', 'trip', 'meeting', 'honor']), []), safe(Store.loadDirectory(), []),
    ]);
    return { dev, holidays, leaves, recs, dir };
  }
  async function html(me, q, now = new Date()) {
    const d = await load();
    const c = calHtml(events(d, me), q || {}, now);
    return alertsHtml(me, d.recs, now) + `<div class="dv-home hm-home" id="hm-home">${c.cal}${newsHtml(newsItems(d, now))}</div>` + c.day;
  }

  window.HomeDash = { html, _test: { alertsHtml, events, calHtml, newsItems, newsHtml, eachDay, myLicense, filterOf, SRC } };
})();
