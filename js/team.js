/* TK HR — แนะนำบุคลากรกลุ่มงาน (user, 15 Dec 2026: "เพิ่มการแนะนำบุคลากรของแต่ละฝ่าย … เอาไว้ตรงเมนู ยึดตามงานที่ผมส่งให้ตอนแรก").
   Who is responsible for each job of the 5 modules (HRMods.MODULES), plus the group's leaders on top.
   Data = hr_records kind 'team' (data.job = menu key or 'lead', data.role = role key, title = role label, person_id = hr_people).
   Every staff member reads it (work details only: name, position, photo); officers add / remove (remove = hr_record_action cancel).
   Every value goes through esc(). Route: #/team. */
(function () {
  const { esc, icon, toast } = UI;
  const LEAD_ROLES = { director: 'รองผู้อำนวยการกลุ่มบริหารงานบุคคล', head: 'หัวหน้ากลุ่มบริหารงานบุคคล', deputy: 'รองหัวหน้ากลุ่มบริหารงานบุคคล', secretary: 'เลขานุการกลุ่มบริหารงานบุคคล' };
  const JOB_ROLES = { head: 'หัวหน้างาน', deputy: 'รองหัวหน้างาน', staff: 'เจ้าหน้าที่', assist: 'ผู้ช่วย' };
  const ORDER = ['director', 'head', 'deputy', 'secretary', 'staff', 'assist'];
  const SKIP = ['me', 'team', 'license'];  // not jobs of the original brief (own page, this page, added later inside ทะเบียนประวัติ)
  const LABEL = { people: 'ทะเบียนประวัติบุคลากร', intern: 'ฝึกประสบการณ์วิชาชีพ' };  // fixed names (the menu labels change with the reader's rights)

  const pname = (p) => (p ? `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim() : '');
  const jobs = () => HRMods.MODULES.map((m) => ({ ...m, items: m.items.filter((it) => !SKIP.includes(it.k)) })).filter((m) => m.items.length);
  const jobLabel = (k) => { if (k === 'lead') return 'ผู้บริหารกลุ่มบริหารงานบุคคล'; const f = HRMods.find(k); return LABEL[k] || (f ? HRMods.label(f.it) : k); };
  const rolesOf = (job) => (job === 'lead' ? LEAD_ROLES : JOB_ROLES);
  const sortRows = (a, b) => (ORDER.indexOf(a.data.role) - ORDER.indexOf(b.data.role)) || (a.created_at || '').localeCompare(b.created_at || '');

  let dir = new Map(), rows = [];
  async function load() {
    const [d, r] = await Promise.all([Store.loadDirectory().catch(() => []), Store.loadRecords(['team'])]);
    dir = new Map(d.map((p) => [p.id, p]));
    rows = r.filter((x) => x.status !== 'cancelled' && x.data && x.data.job && dir.has(x.person_id));
  }
  const of = (job) => rows.filter((x) => x.data.job === job).sort(sortRows);

  function person(x, big) {
    const p = dir.get(x.person_id);
    const sub = [p.position, p.dept].filter(Boolean).join(' · ');
    return `<li class="tm-person${big ? ' big' : ''}">${UI.staffAvatar(p.user_id, pname(p), big ? 'lg' : '')}
      <div class="grow"><b>${esc(pname(p))}</b><span class="tm-role">${esc(x.title)}</span>${sub ? `<span class="muted small">${esc(sub)}</span>` : ''}</div>
      ${Store.isOfficer() ? `<button type="button" class="icon-btn" data-action="team-del" data-id="${esc(x.id)}" title="นำออก" aria-label="นำ ${esc(pname(p))} ออกจาก${esc(jobLabel(x.data.job))}">${icon('x')}</button>` : ''}</li>`;
  }
  const addBtn = (job) => (Store.isOfficer() ? `<button type="button" class="btn sm ghost" data-action="team-add" data-job="${esc(job)}">${icon('user-plus', 'i16')} จัดผู้รับผิดชอบ</button>` : '');
  const none = '<p class="muted small tm-none">ยังไม่ได้ระบุผู้รับผิดชอบ</p>';

  async function page(q) {
    await load();
    const term = (q.q || '').trim().toLowerCase().replace(/\s+/g, '');
    const hit = (job) => !term || (jobLabel(job) + of(job).map((x) => pname(dir.get(x.person_id)) + x.title).join('')).toLowerCase().replace(/\s+/g, '').includes(term);
    const leads = of('lead');
    const lead = hit('lead') ? `<section class="card tm-lead"><div class="card-head"><h3>${icon('crown', 'i16')} ผู้บริหารกลุ่มบริหารงานบุคคล</h3>${addBtn('lead')}</div>
      ${leads.length ? `<ul class="tm-leads">${leads.map((x) => person(x, true)).join('')}</ul>` : none}</section>` : '';
    const mods = jobs().map((m) => {
      const cards = m.items.filter((it) => hit(it.k)).map((it) => {
        const list = of(it.k);
        const link = HRMods.visible(it) && it.route ? `<a href="#/${esc(it.route)}" class="tm-go">${esc(jobLabel(it.k))}</a>` : `<span>${esc(jobLabel(it.k))}</span>`;
        return `<article class="card tm-job"><div class="tm-job-head"><span class="ic">${icon(it.icon)}</span><h4>${link}</h4></div>
          ${list.length ? `<ul class="tm-list">${list.map((x) => person(x)).join('')}</ul>` : none}${addBtn(it.k)}</article>`;
      });
      return cards.length ? `<section class="tm-mod"><h3 class="tm-mod-title">${icon(m.icon, 'i16')} ${esc(m.title)}</h3><div class="tm-grid">${cards.join('')}</div></section>` : '';
    }).join('');
    const search = `<form class="card tm-search no-print" data-filter role="search"><div class="field"><label for="tm-q">ค้นหาชื่อบุคลากรหรือชื่องาน</label>
      <input class="input" id="tm-q" name="q" value="${esc(q.q || '')}" placeholder="เช่น งานการลา หรือชื่อครู" autocomplete="off"></div></form>`;
    const empty = !lead && !mods ? `<div class="card">${UI.empty('ไม่พบชื่อหรืองานที่ค้นหา', 'search-x')}</div>` : '';
    return {
      title: 'แนะนำบุคลากรกลุ่มงาน', html: search + lead + mods + empty,
      after: () => App.bindFilter('#/team'),
    };
  }

  function addDialog(job) {
    const R = rolesOf(job);
    const have = new Set(of(job).map((x) => x.person_id));
    const list = [...dir.values()].filter((p) => !have.has(p.id)).sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '', 'th'));
    UI.dialog({
      title: 'จัดผู้รับผิดชอบ · ' + jobLabel(job), size: 'sm', submitLabel: 'เพิ่ม',
      body: `<div class="field"><label>ชื่อบุคลากร <span class="req">*</span></label><select class="select" name="person" required><option value="">— เลือกชื่อ —</option>
          ${list.map((p) => `<option value="${esc(p.id)}">${esc(pname(p))}${p.position ? ' · ' + esc(p.position) : ''}</option>`).join('')}</select></div>
        <div class="field"><label>หน้าที่ <span class="req">*</span></label><select class="select" name="role" required>${Object.entries(R).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></div>`,
      onSubmit: async (v) => {
        if (!R[v.role] || !dir.has(v.person)) throw new Error('เลือกชื่อและหน้าที่ให้ครบ');
        await Store.recordSave({ id: null, kind: 'team', seen: null, person_id: v.person, title: R[v.role], data: { job, role: v.role } });
        toast('เพิ่มแล้ว');
        App.render();
      },
    });
  }

  const ACTIONS = {
    'team-add': async (b) => { await load(); addDialog(b.dataset.job); },
    'team-del': async (b) => {
      const x = rows.find((r) => r.id === b.dataset.id);
      if (!x) return;
      const ok = await UI.confirm(`นำ ${pname(dir.get(x.person_id))} ออกจาก ${jobLabel(x.data.job)}?`, { title: 'นำผู้รับผิดชอบออก', ok: 'นำออก', tone: 'danger' });
      if (!ok) return;
      await Store.recordAction(x.id, 'cancel');
      toast('นำออกแล้ว');
      App.render();
    },
  };

  window.Team = { page, ACTIONS, _test: { jobs, jobLabel, LEAD_ROLES, JOB_ROLES } };
})();
