/* TK HR data store — same Supabase project and accounts as Student Life.
   Sign-in storage is the same as Student Life's (sa-remember), so one sign-in on student69-debug.github.io works for both sites.
   Every write goes to a database function that checks the person's rights; the page only shows what RLS already lets through. */
(function () {
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
  };
  const ss = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* */ } } };
  const remembers = () => ls.get('sa-remember') !== '0';
  const authStorage = {
    getItem(k) { try { return (remembers() ? localStorage : sessionStorage).getItem(k); } catch (e) { return null; } },
    setItem(k, v) { try { (remembers() ? localStorage : sessionStorage).setItem(k, v); } catch (e) { /* */ } },
    removeItem(k) { try { localStorage.removeItem(k); } catch (e) { /* */ } try { sessionStorage.removeItem(k); } catch (e) { /* */ } },
  };
  const REMEMBER_DAYS = 30;
  if (/type=recovery/.test(location.hash + location.search)) ss.set('sa-recovery', '1');
  const sb = window.supabase.createClient(SA_CONFIG.supabaseUrl, SA_CONFIG.supabaseKey, { auth: { storage: authStorage } });
  sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') ss.set('sa-recovery', '1'); if (ev === 'SIGNED_OUT' && Store.profile) location.reload(); });

  const STAFF = ['teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive'];
  function check({ data, error }) {
    if (error) {
      const e = new Error(error.message || 'error');
      e.code = error.code;
      throw e;
    }
    return data;
  }

  // signed links of private buckets (staff-photos): reused 50 minutes, "no file" remembered 10 minutes (same as Student Life)
  const URL_TTL = 50 * 60e3, MISS_TTL = 10 * 60e3, urlCache = new Map();
  async function signCached(bucket, paths, now = Date.now()) {
    const out = new Map(), need = [];
    [...new Set(paths)].filter(Boolean).forEach((p) => {
      const c = urlCache.get(bucket + ':' + p);
      if (c && now - c.t < (c.u ? URL_TTL : MISS_TTL)) { if (c.u) out.set(p, c.u); } else need.push(p);
    });
    if (need.length) {
      const { data, error } = await sb.storage.from(bucket).createSignedUrls(need, 3600);
      if (!error && data) {
        const got = new Map(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
        need.forEach((p) => { const u = got.get(p) || null; urlCache.set(bucket + ':' + p, { u, t: now }); if (u) out.set(p, u); });
      }
    }
    return out;
  }

  const PEOPLE_COLS = 'id,user_id,prefix,first_name,last_name,nick,staff_type,position,academic_rank,dept,duty,start_date,birth_date,education,phone,email,address,emergency_name,emergency_phone,note,active,updated_at,updated_by_name,scx_code,scan_exempt,checked_at,checked_by';

  const INTERN_COLS = 'id,user_id,prefix,first_name,last_name,nick,email,phone,university,major,year,term,start_date,end_date,mentor_id,supervisor,subjects,note,active,photo,updated_at,updated_by_name,join_pending,join_code_id,win';
  const CODE_COLS = 'id,code,label,year,term,start_date,end_date,expires_at,max_uses,used,active,by_name,created_at';   // registration codes (hr_intern_codes, intern job only by RLS)

  const LEAVE_COLS = 'id,intern_id,kind,start_date,end_date,reason,files,status,decide_name,decide_at,decide_note,by_name,created_at';
  const FIX_COLS = 'id,intern_id,day,kind,in_time,out_time,reason,files,status,decision,decide_name,decide_at,decide_note,by_name,created_at';
  const DED_COLS = 'id,intern_id,points,reason,by_name,at,cancelled_at,cancelled_name';
  const EVAL_COLS = 'id,intern_id,eval_date,scores,note,photos,by_user,by_name,at,cancelled_at,cancelled_name';
  const NEWS_COLS = 'id,title,body,image,link,by_name,at,updated_at,hidden_at';
  const SHARED_PAGE = 300;   // shared documents per request (older ones come with "ดูเพิ่มเติม")
  const DOC_COLS = 'id,intern_id,kind,title,file,by_name,at';   // documents of a student teacher (hr_intern_docs, 19 Dec 2026); removed ones are not read
  const HELP_COLS = 'id,intern_id,kind,message,status,reply,reply_by_name,reply_at,at';
  // work outside teaching (17 Dec 2026, migration hr_intern_work)
  const ASSIST_COLS = 'id,intern_id,intern_name,dept,teacher_id,teacher_name,task,periods,at,status,sign,decide_at,decide_note';
  const DUTY_COLS = 'id,intern_id,day,start_time,end_time,place,photo,done_at,by_name';

  const REC_COLS = 'id,kind,user_id,person_id,title,d1,d2,num,status,data,files,decide_name,decide_at,decide_note,by_name,created_at,updated_at';

  // a table / function that is not in the database yet (migration not applied)
  const notInstalled = (error) => !!error && /PGRST202|PGRST205|42883|42P01/.test(error.code || '');

  const Store = {
    sb,
    profile: null,
    roles: [],       // own TK HR roles
    people: null,    // full registry rows (people with read rights) — loaded on the page that needs them
    directory: null, // colleagues' work details (everyone)
    me: null,        // own registry row or null

    /* ---- sign-in (same rules as Student Life) ---- */
    async session() {
      const s = check(await sb.auth.getSession()).session;
      if (s && remembers() && !this.recovery()) {
        const at = Number(ls.get('sa-login-at')) || 0;
        if (!at) ls.set('sa-login-at', String(Date.now()));
        else if (Date.now() - at > REMEMBER_DAYS * 864e5) { await sb.auth.signOut({ scope: 'local' }); return null; }
      }
      return s;
    },
    remembers,
    setRemember(on) { ls.set('sa-remember', on ? '1' : '0'); ls.set('sa-login-at', String(Date.now())); },
    // student teacher self sign-up with a registration code (19 Dec 2026): the code is checked first (signed-out RPC: valid / reason + round label only);
    // the shared handle_new_user then creates the student teacher (role intern, waiting for the intern job). Returns the session (null = confirm e-mail first)
    async joinCheck(code) { return check(await sb.rpc('hr_intern_join_check', { p_code: code })); },
    async signUpIntern(email, password, meta) {
      this.setRemember(true);
      const r = check(await sb.auth.signUp({ email, password, options: { data: meta, emailRedirectTo: location.origin + location.pathname } }));
      return (r && r.session) || null;
    },
    async signIn(email, password, remember = true) { this.setRemember(remember); check(await sb.auth.signInWithPassword({ email, password })); },
    async authSettings() {
      if (this._authSettings) return this._authSettings;
      try { const r = await fetch(SA_CONFIG.supabaseUrl + '/auth/v1/settings', { headers: { apikey: SA_CONFIG.supabaseKey } }); this._authSettings = await r.json(); } catch (e) { return {}; }
      return this._authSettings;
    },
    // Google: the whole tab goes to Google and comes back; inside a frame a pop-up returns through google.html
    async signInWithGoogle(remember = true) {
      const framed = window.top !== window.self;
      const pop = framed ? window.open('', 'sa-google', 'width=500,height=680') : null;
      try {
        const st = await this.authSettings();
        if (!(st.external && st.external.google)) throw new Error('ยังไม่ได้เปิดการเข้าสู่ระบบด้วย Google');
        this.setRemember(remember);
        const redirectTo = pop ? new URL('google.html', location.href).href : location.origin + location.pathname;
        const { data, error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: framed, queryParams: { prompt: 'select_account' } } });
        if (error) throw new Error(error.message);
        if (!framed) return false;
        if (!pop) { try { window.top.location.href = data.url; } catch (e) { window.open(data.url, '_blank', 'noopener'); } return false; }
        pop.location.href = data.url;
        const answer = await new Promise((resolve) => {
          const end = (v) => { clearInterval(timer); removeEventListener('message', got); resolve(v); };
          const got = (e) => { if (e.origin === location.origin && e.source === pop && e.data && typeof e.data.saGoogle === 'string') end(new URLSearchParams(e.data.saGoogle)); };
          const timer = setInterval(() => { if (pop.closed) setTimeout(() => end(null), 500); }, 1000);
          addEventListener('message', got);
        });
        if (!answer) return false;
        if (!answer.get('access_token')) throw new Error(answer.get('error_description') || 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ');
        check(await sb.auth.setSession({ access_token: answer.get('access_token'), refresh_token: answer.get('refresh_token') }));
        return true;
      } catch (e) { if (pop) pop.close(); throw e; }
    },
    async resetPassword(email) { check(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
    recovery: () => ss.get('sa-recovery') === '1',
    // change own password while signed in (20 Dec 2026): the current password is checked by signing in again (also makes the session fresh,
    // which Supabase's "secure password change" wants), then updateUser. Google-only accounts have no password: use "ลืมรหัสผ่าน?".
    async changePassword(current, next) {
      const s = check(await sb.auth.getSession()).session;
      const email = s && s.user && s.user.email;
      if (!email) throw new Error('ไม่พบอีเมลของบัญชีนี้');
      const r = await sb.auth.signInWithPassword({ email, password: current });
      if (r.error) { const e = new Error(/invalid/i.test(r.error.message || '') ? 'current' : r.error.message); e.code = r.error.code || r.error.status; throw e; }
      check(await sb.auth.updateUser({ password: next }));
    },
    async updatePassword(password) { check(await sb.auth.updateUser({ password })); ss.set('sa-recovery', null); },
    async signOut() { ss.set('sa-recovery', null); this.profile = null; await sb.auth.signOut(); location.hash = '#/'; location.reload(); },

    async loadProfile() {
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      const user = data.session && data.session.user;
      if (!user) return null;
      const rows = check(await sb.from('profiles').select('id,name,email,role').eq('id', user.id));
      this.profile = rows[0] || { id: user.id, name: user.email, email: user.email, role: 'none' };
      return this.profile;
    },
    isStaff() { return !!this.profile && STAFF.includes(this.profile.role); },
    // the bits ui.js asks for
    user() { return this.profile; },
    s: {},
    photoUrls() { return Promise.resolve(new Map()); },
    signedUrls(bucket, paths) { return signCached(bucket, paths); },

    /* ---- TK HR rights ---- */
    has(r) { return this.roles.includes(r); },
    isAdmin() { return this.has('hr_admin'); },
    // สิทธิ์ตามงาน (migration hr_job_rights): admin = every job; others = the jobs they are assigned to on แนะนำบุคลากรกลุ่มงาน.
    // Mirrors private.hr_jobs / hr_reads / hr_people_reader / hr_leave_reader / hr_intern_reader (the database decides; this only hides buttons).
    jobs: new Set(),
    job(j) { return this.isAdmin() || this.jobs.has(j); },
    // ตั้งค่าเมนู (2 Jan 2027): admin picks which tier sees each menu item. prefs = { menuKey: ['teacher','job','admin'] }; a key absent = shown to everyone who can open it.
    // Tier: แอดมิน > ครูกลุ่มงาน (has a job / approver) > ครูทั่วไป. Display only — never grants data access (the route / RLS still decide).
    menuPrefs: {},
    menuTier() { return this.isAdmin() ? 'admin' : (this.jobs.size || this.has('hr_approver')) ? 'job' : 'teacher'; },
    menuAllowed(key) { const p = this.menuPrefs[key]; return !p || (Array.isArray(p) && p.includes(this.menuTier())); },
    async saveMenuPrefs(prefs) { check(await sb.rpc('hr_menu_prefs_set', { p_prefs: prefs })); this.menuPrefs = prefs; },
    readsAll() { return this.isAdmin() || this.has('hr_approver') || this.jobs.has('office'); },
    peopleReader() { return this.readsAll() || ['people', 'manpower', 'evaluate', 'decoration'].some((j) => this.jobs.has(j)); },
    leaveReader() { return this.readsAll() || ['leave', 'evaluate'].some((j) => this.jobs.has(j)); },
    internReader() { return this.jobs.has('intern'); },   // 19 Dec 2026: only the intern job (hr_admin has every job) reads every student teacher; mentors read their own (database: private.hr_intern_reader)
    async loadRoles() {
      const [rows, jobs, prefs] = await Promise.all([
        sb.from('hr_roles').select('role').eq('user_id', this.profile.id),
        sb.rpc('hr_my_jobs'),
        sb.from('hr_menu_prefs').select('prefs').maybeSingle(),   // missing table (before the migration) → {}
      ]);
      this.roles = check(rows).map((r) => r.role);
      this.jobs = new Set(jobs.error ? [] : jobs.data || []);
      this.menuPrefs = prefs.error || !prefs.data ? {} : (prefs.data.prefs || {});
    },

    /* ---- registry ---- */
    // กลุ่มสาระจาก THK-Academic (ss_people of จัดสอนแทน, staff read) when the registry has none (user, 1 Jan 2027: "รายชื่อบุคลากร ดึงกลุ่มสาระมาด้วย")
    // an empty dept is filled in memory (x.dept_acad marks it; every page that shows dept gets it; an officer who saves the form stores it). A read error = no fallback, never a broken page.
    acadDept: null,
    async withAcadDept(rows) {
      if (!this.acadDept) {
        try { const { data, error } = await sb.from('ss_people').select('user_id,dept').limit(2000); this.acadDept = new Map(error ? [] : (data || []).map((r) => [r.user_id, r.dept])); }
        catch { this.acadDept = new Map(); }
      }
      (rows || []).forEach((x) => { const d = x && !x.dept && x.user_id && this.acadDept.get(x.user_id); if (d) { x.dept = d; x.dept_acad = d; } });
      return rows;
    },
    async loadMe() {
      const rows = check(await sb.from('hr_people').select(PEOPLE_COLS).eq('user_id', this.profile.id));
      await this.withAcadDept(rows);
      this.me = rows[0] || null;
      return this.me;
    },
    async loadPeople(fresh) {
      if (this.people && !fresh) return this.people;
      this.people = await this.withAcadDept(check(await sb.from('hr_people').select(PEOPLE_COLS).order('first_name').limit(2000)));
      return this.people;
    },
    // รูปบุคลากรในหน้าแนะนำบุคลากรกลุ่มงาน (hr_team_photos): every staff member reads, only hr_admin writes (hr_team_photo)
    teamPhotos: null,
    async loadTeamPhotos(fresh) {
      if (this.teamPhotos && !fresh) return this.teamPhotos;
      this.teamPhotos = new Map(check(await sb.from('hr_team_photos').select('person_id,url')).map((r) => [r.person_id, r.url]));
      return this.teamPhotos;
    },
    // รูปบุคลากร via Google Apps Script → Drive (1 Jan 2027): settings readable by hr_admin only
    async teamDriveGet() { return check(await sb.rpc('hr_team_drive_get')); },
    async teamDriveSet(url, secret) { check(await sb.rpc('hr_team_drive_set', { p_url: url || null, p_secret: secret || null })); },
    async setTeamPhoto(person, url) { check(await sb.rpc('hr_team_photo', { p_person: person, p_url: url || null })); this.teamPhotos = null; },
    // per-job Google Drive photo store (ยกย่องเชิดชูเกียรติ ใช้คนละโฟลเดอร์กับแนะนำบุคลากร), add-many + card photo
    async jobDriveGet(job) { return check(await sb.rpc('hr_job_drive_get', { p_job: job })); },
    async jobDriveSet(job, url, secret) { check(await sb.rpc('hr_job_drive_set', { p_job: job, p_url: url || null, p_secret: secret || null })); },
    async honorAddMany(award, ids) { const n = check(await sb.rpc('hr_honor_add_many', { p_award: award, p_people: ids })); this.records = {}; return n; },
    async honorPhoto(id, url) { check(await sb.rpc('hr_honor_photo', { p_id: id, p_url: url || null })); this.records = {}; },
    async loadDirectory(fresh) {
      if (this.directory && !fresh) return this.directory;
      this.directory = await this.withAcadDept(check(await sb.rpc('hr_directory')));
      return this.directory;
    },
    async savePerson(p) {
      const id = check(await sb.rpc('hr_person_save', { p }));
      // fetch only the row that changed
      const rows = check(await sb.from('hr_people').select(PEOPLE_COLS).eq('id', id));
      const row = rows[0];
      if (row && this.people) { const i = this.people.findIndex((x) => x.id === id); if (i >= 0) this.people[i] = row; else this.people.push(row); }
      if (row && row.user_id === this.profile.id) this.me = row;
      this.directory = null;
      return id;
    },
    // งานส่งเสริม PA (1 Jan 2027): hr_pa = own row (or all for the PA job, by RLS), hr_pa_rounds = every staff member
    pa: null, paRounds: null,
    async loadPa(fresh) {
      if (this.pa && !fresh) return this.pa;
      const [rows, rounds] = await Promise.all([
        sb.from('hr_pa').select('person_id,rank_date,plan,waiting,cond,topic,due_override,note,updated_at,updated_by_name').limit(2000),
        sb.from('hr_pa_rounds').select('id,day,at_time,title,place,people,by_name,updated_at').order('day', { ascending: false }).limit(300)]);
      this.pa = check(rows); this.paRounds = check(rounds);
      return this.pa;
    },
    // โปรแกรมคิดคะแนนพัฒนาอย่างเข้ม (2 Jan 2027): hr_coach_evals = recruit job (all) or the assistant teacher (own), by RLS; the database computes result
    coach: null, coachMissing: false,
    async loadCoach(fresh) {
      if (this.coach && !fresh) return this.coach;
      const { data, error } = await sb.from('hr_coach_evals').select('id,record_id,round,member,crit,member_name,member_pos,eval_date,items,reasons,notes,result,by_name,updated_at').limit(4000);
      if (error) { if (error.code === 'PGRST205' || error.code === '42P01') { this.coachMissing = true; this.coach = []; return this.coach; } throw error; }
      this.coachMissing = false; this.coach = data || [];
      return this.coach;
    },
    async coachSave(p) { check(await sb.rpc('hr_coach_eval_save', { p })); this.coach = null; },
    async coachDelete(id) { check(await sb.rpc('hr_coach_eval_delete', { p_id: id })); this.coach = null; },
    async paSave(p) { check(await sb.rpc('hr_pa_save', { p })); this.pa = null; },
    async paRoundSave(p) { check(await sb.rpc('hr_pa_round_save', { p })); this.pa = null; },
    async paRoundDelete(id) { check(await sb.rpc('hr_pa_round_delete', { p_id: id })); this.pa = null; },
    // the people job marks a person's data as checked (1 Jan 2027); the edit stamp stays, so open forms still save
    async confirmPerson(id) {
      check(await sb.rpc('hr_person_confirm', { p_id: id }));
      const row = check(await sb.from('hr_people').select(PEOPLE_COLS).eq('id', id))[0];
      if (row && this.people) { const i = this.people.findIndex((x) => x.id === id); if (i >= 0) this.people[i] = row; }
      if (row && row.user_id === this.profile.id) this.me = row;
      return row;
    },
    async seedFromAccounts() { const n = check(await sb.rpc('hr_seed_from_accounts')); this.people = null; this.directory = null; return n; },
    async importPeople(rows) { const r = check(await sb.rpc('hr_import', { p_rows: rows })); this.people = null; this.directory = null; return r; },
    async deletePerson(id, password) {
      const r = check(await sb.rpc('hr_person_delete', { p_id: id, p_password: password }));
      if (r === 'ok') { if (this.people) this.people = this.people.filter((x) => x.id !== id); this.directory = null; this.trash = null; }
      return r;
    },
    async loadTrash(fresh) { if (this.trash && !fresh) return this.trash; this.trash = check(await sb.rpc('hr_trash_list')); return this.trash; },
    async restore(id) { check(await sb.rpc('hr_restore', { p_id: id })); this.trash = null; this.people = null; this.directory = null; this.records = {}; this.interns = null; },
    async loadHistory() { return check(await sb.from('hr_history').select('id,at,menu,by_name,action,detail').order('at', { ascending: false }).limit(300)); },

    /* ---- ฝึกประสบการณ์วิชาชีพ (round 5) ----
       RLS decides: officers / approvers get every intern, a mentor only their own, a student teacher only themself. */
    intern: null,     // the signed-in student teacher's own row (hr_intern_me) or null
    interns: null, internDays: null,
    internHolidays: [],       // [{day, name}] school holidays over the interns' periods (hr_intern_holidays)
    internLeaves: [],         // leave requests of the interns the reader may see (hr_intern_leaves, RLS decides)
    internFixes: [],          // back-dated check-in requests (hr_intern_fixes, 17 Dec 2026; RLS decides; [] while the table is missing)
    internDeds: [], internEvals: [], // deductions / evaluations of the interns the reader may see (cancelled ones included, shown struck through)
    internAssists: [], internDuties: [], internDeptWeeks: [], internFeedback: [], internConf: null, // department help records (RLS: own, mentees, readers, the named teacher) / duties / department weeks / feedback (intern job + self) / summary signers
    internEvents: [],         // calendar events of the student teachers (hr_intern_calendar: academic + the intern job's layer; hidden ones only for the intern job)
    internCodes: [],          // registration codes (hr_intern_codes; RLS: intern job only, [] for everyone else / while the table is missing)
    internShared: [], internSharedAll: true,         // shared documents (hr_intern_shared_docs, 19 Dec 2026): RLS = intern job all, student teachers / mentors what reaches them
    internDocs: [],           // documents per student teacher (เอกสารส่งตัว …; RLS: intern job / readers, mentor, self; [] while the table is missing)
    internNews: [], internHelp: [], // announcements of the intern job (staff also get hidden ones) / help messages (RLS: own, mentees, readers); [] while the tables do not exist
    internScores: new Map(),  // intern_id → {att, ded, ev, total} (hr_intern_scores, computed in the database)
    async internMe() { this.intern = check(await sb.rpc('hr_intern_me')); return this.intern; },
    isIntern() { return !!this.intern; },
    // Web Push (17 Dec 2026): devices register as app 'hr'; the database (push_notify, tags hr-…) decides who is told what
    async pushKey() { return check(await sb.rpc('push_public_key')); },
    async pushSubscribe(endpoint, p256dh, auth, ua) { check(await sb.rpc('push_subscribe', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_ua: ua || null, p_app: 'hr' })); },
    async pushUnsubscribe(endpoint) { check(await sb.rpc('push_unsubscribe', { p_endpoint: endpoint })); },
    async pushTest() { return check(await sb.rpc('push_test', { p_app: 'hr' })); },
    // staff bell = own hr_notices (RLS: own rows, staff only), 30 newest
    async loadNotices() { this.notices = check(await sb.from('hr_notices').select('id,title,body,url,tag,at,read_at').order('at', { ascending: false }).limit(30)) || []; return this.notices; },
    async noticesSeen() { const n = check(await sb.rpc('hr_notices_seen')); (this.notices || []).forEach((x) => { if (!x.read_at) x.read_at = new Date().toISOString(); }); return n; },
    async bellClear(before) { const n = check(await sb.rpc('hr_bell_clear', { p_before: before })); this.notices = (this.notices || []).filter((x) => x.at > before); return n; },
    notices: null,
    async loadInterns(fresh) {
      if (this.interns && !fresh) return this.interns;
      const bkk = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
      const addD = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
      const ia = sb.from('hr_interns').select(INTERN_COLS).order('first_name').limit(1000);
      const iaP = Promise.resolve(ia); // a supabase-js builder sends a request on EVERY .then: resolve it once and share the promise
      // holidays: ONE call per load over min(start_date)..max(end_date) of the loaded interns (fallback today ± 400 days, span ≤ 400 days = the database limit);
      // a failed call = no holidays, the page keeps working
      const rngP = iaP.then((r) => {
        const list = (r && r.data) || [], t = bkk();
        const st = list.map((x) => x.start_date).filter(Boolean).sort(), en = list.map((x) => x.end_date).filter(Boolean).sort();
        let from = st[0] || addD(t, -400), to = en[en.length - 1] || addD(t, 400);
        if (to < from) to = from;
        if ((new Date(to) - new Date(from)) / 864e5 > 399) to = addD(from, 399);
        return { from, to };
      });
      const holP = rngP.then(async ({ from, to }) => {
        try { const h = await sb.rpc('hr_intern_holidays', { p_from: from, p_to: to }); return h && !h.error && Array.isArray(h.data) ? h.data : []; } catch (e) { return []; }
      });
      // holidays / special days of the student teachers' calendar (academic events + the intern job's layer, 19 Dec 2026); same range, [] when missing
      const calP = rngP.then(async ({ from, to }) => {
        this.internCalRange = { from, to };
        try { const h = await sb.rpc('hr_intern_calendar', { p_from: from, p_to: to }); return h && !h.error && Array.isArray(h.data) ? h.data : []; } catch (e) { return []; }
      });
      const scP = Promise.resolve(sb.rpc('hr_intern_scores')).then((r) => new Map(((r && !r.error && r.data) || []).map((o) => [o.intern_id, o.score])), () => new Map());
      const leP = Promise.resolve(sb.from('hr_intern_leaves').select(LEAVE_COLS).order('start_date', { ascending: false }).limit(2000)).then((r) => ((r && !r.error && r.data) || []), () => []);
      const deP = Promise.resolve(sb.from('hr_intern_deductions').select(DED_COLS).order('at', { ascending: false }).limit(5000)).then((r) => ((r && !r.error && r.data) || []), () => []);
      const evP = Promise.resolve(sb.from('hr_intern_evals').select(EVAL_COLS).order('eval_date', { ascending: false }).limit(5000)).then((r) => ((r && !r.error && r.data) || []), () => []);
      // announcements + help messages (16 Dec 2026): a missing table (migration not applied yet) or a failed request = empty list, the page keeps working
      const soft = (mk) => { try { return Promise.resolve(mk()).then((r) => ((r && !r.error && r.data) || []), () => []); } catch (e) { return Promise.resolve([]); } };
      const nwP = soft(() => sb.from('hr_intern_news').select(NEWS_COLS).order('at', { ascending: false }).limit(200));
      const hpP = soft(() => sb.from('hr_intern_help').select(HELP_COLS).order('at', { ascending: false }).limit(2000));
      const fxP = soft(() => sb.from('hr_intern_fixes').select(FIX_COLS).order('day', { ascending: false }).limit(3000));
      const asP = soft(() => sb.from('hr_intern_helps').select(ASSIST_COLS).order('at', { ascending: false }).limit(3000));
      const duP = soft(() => sb.from('hr_intern_duties').select(DUTY_COLS).order('day', { ascending: false }).limit(3000));
      const dwP = soft(() => sb.from('hr_intern_dept_weeks').select('intern_id,week,dept').order('week', { ascending: false }).limit(3000));
      const fbP = soft(() => sb.from('hr_intern_feedback').select('intern_id,scores,comment,at,updated_at').limit(1000));
      const ccP = soft(() => sb.from('hr_intern_codes').select(CODE_COLS).order('created_at', { ascending: false }).limit(200));
      const dcP = soft(() => sb.from('hr_intern_docs').select(DOC_COLS).is('removed_at', null).order('at', { ascending: false }).limit(3000));
      // a student teacher reads only rows that reach them, so the audience lists (other people's ids) are not asked for in intern mode
      const shP = soft(() => sb.from('hr_intern_shared_docs').select(this.sharedCols()).is('removed_at', null).order('at', { ascending: false }).limit(SHARED_PAGE));
      const cfP = soft(() => sb.from('hr_intern_conf').select('director_name,director_position,head_name,head_position').limit(1));
      const [a, b, hol, sc, lv, de, ev, nw, hp, fx, as, du, dw, fb, cf, dc, cc, cal, sh] = await Promise.all([
        iaP,
        sb.from('hr_intern_days').select('id,intern_id,day,in_at,out_at,ok_name,ok_at,status,note,voided,in_photo,in_lat,in_lng,in_acc,in_dist,in_flag,out_photo,out_lat,out_lng,out_acc,out_dist,out_flag').order('day', { ascending: false }).limit(20000),
        holP, scP, leP, deP, evP, nwP, hpP, fxP, asP, duP, dwP, fbP, cfP, dcP, ccP, calP, shP,
      ]);
      this.internDocs = dc; this.internCodes = cc; this.internEvents = cal; this.internShared = sh; this.internSharedAll = sh.length < SHARED_PAGE;
      this.internAssists = as; this.internDuties = du; this.internDeptWeeks = dw; this.internFeedback = fb; this.internConf = cf[0] || null;
      this.interns = check(a); this.internDays = check(b);  // weekly logs are no longer read (16 Dec 2026: the school has none; the table stays)
      this.internHolidays = hol; this.internScores = sc; this.internLeaves = lv; this.internDeds = de; this.internEvals = ev;
      this.internNews = nw; this.internHelp = hp; this.internFixes = fx;
      return this.interns;
    },
    // many student teachers at once (hr_intern_import: intern job, ≤ 200 a call, one transaction per call)
    async importInterns(rows) {
      const out = { added: 0, skipped: [], no_mentor: 0 };
      for (let i = 0; i < rows.length; i += 200) {
        const r = check(await sb.rpc('hr_intern_import', { p_rows: rows.slice(i, i + 200) }));
        out.added += r.added; out.no_mentor += r.no_mentor; out.skipped = out.skipped.concat(r.skipped || []);
      }
      this.interns = null;
      return out;
    },
    // documents of a student teacher (intern job): each file is uploaded first (<intern>/doc-<ms>.pdf|jpg, pictures shrunk to 1600 px), then registered
    async internDocAdd(internId, kind, title, file, i = 0) {
      const pdf = file.type === 'application/pdf';
      if (!pdf && !/^image\//.test(file.type || '')) throw new Error('แนบได้เฉพาะ PDF หรือรูปภาพ');
      if (pdf && file.size > 5 * 1024 * 1024) throw new Error('ไฟล์ PDF ต้องไม่เกิน 5 MB');
      const blob = pdf ? file : await window.UI.shrinkImage(file, 1600, 0.85);
      const path = `${internId}/doc-${Date.now() + i}.${pdf ? 'pdf' : 'jpg'}`;
      check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: pdf ? 'application/pdf' : 'image/jpeg' }));
      const id = check(await sb.rpc('hr_intern_doc_add', { p_intern: internId, p_kind: kind, p_title: title, p_file: path }));
      this.interns = null; return id;
    },
    // a shared document: upload shared/doc-<ms>.pdf|jpg first (pictures shrunk to 1600 px), then register it with who sees it
    async internSharedAdd(file, p, i = 0) {
      const pdf = file.type === 'application/pdf';
      if (!pdf && !/^image\//.test(file.type || '')) throw new Error('แนบได้เฉพาะ PDF หรือรูปภาพ');
      if (pdf && file.size > 5 * 1024 * 1024) throw new Error('ไฟล์ PDF ต้องไม่เกิน 5 MB');
      const blob = pdf ? file : await window.UI.shrinkImage(file, 1600, 0.85);
      const path = `shared/doc-${Date.now() + i}.${pdf ? 'pdf' : 'jpg'}`;
      check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: pdf ? 'application/pdf' : 'image/jpeg' }));
      const id = check(await sb.rpc('hr_intern_shared_save', { p: { ...p, file: path } }));
      this.interns = null; return id;
    },
    sharedCols() { return this.isIntern() ? 'id,kind,title,file,at' : 'id,kind,title,file,audience,unis,ids,by_name,at,updated_at'; },
    // older shared documents (19 Dec 2026, "ดูเพิ่มเติม"): the next page after the oldest loaded one; lte + id check so a same-time row is not skipped
    async internSharedMore() {
      const have = this.internShared || [];
      if (this.internSharedAll || !have.length) { this.internSharedAll = true; return 0; }
      const last = have[have.length - 1], ids = new Set(have.map((d) => d.id));
      const rows = check(await sb.from('hr_intern_shared_docs').select(this.sharedCols()).is('removed_at', null).lte('at', last.at).order('at', { ascending: false }).limit(SHARED_PAGE));
      const add = (rows || []).filter((d) => !ids.has(d.id));
      this.internShared = have.concat(add);
      this.internSharedAll = (rows || []).length < SHARED_PAGE || !add.length;
      return add.length;
    },
    async internSharedSave(p) { const id = check(await sb.rpc('hr_intern_shared_save', { p })); this.interns = null; return id; },
    async internSharedRemove(id) { check(await sb.rpc('hr_intern_shared_remove', { p_id: id })); this.internShared = (this.internShared || []).filter((d) => d.id !== id); this.interns = null; },
    async internCodeSave(p) { const r = check(await sb.rpc('hr_intern_code_save', { p })); this.interns = null; return r; },
    async internEventSave(p) { const id = check(await sb.rpc('hr_intern_event_save', { p })); this.interns = null; return id; },
    async internEventDelete(id) { check(await sb.rpc('hr_intern_event_delete', { p_id: id })); this.interns = null; },
    async internConfirm(id) { check(await sb.rpc('hr_intern_confirm', { p_id: id })); this.interns = null; },
    async internDocRemove(id) { check(await sb.rpc('hr_intern_doc_remove', { p_id: id })); this.internDocs = (this.internDocs || []).filter((d) => d.id !== id); this.interns = null; },
    async saveIntern(p) { const id = check(await sb.rpc('hr_intern_save', { p })); this.interns = null; return id; },
    async deleteIntern(id, password) { const r = check(await sb.rpc('hr_intern_delete', { p_id: id, p_password: password })); if (r === 'ok') { this.interns = null; this.trash = null; } return r; },
    // check-in / out with a live selfie (uploaded into the student teacher's own folder first) + GPS; the database computes the distance
    async internCheck(kind, blob, geo) {
      const path = `${this.intern.id}/${kind}-${Date.now()}.jpg`;
      check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: 'image/jpeg' }));
      const r = check(await sb.rpc('hr_intern_check', { p_kind: kind, p: { photo: path, ...(geo || {}) } }));
      this.interns = null;
      return r;
    },
    // the school area for check-in (one row; staff read it, the intern job sets it). undefined = not loaded, null = not set
    internSite: undefined,
    async loadInternSite(fresh) {
      if (this.internSite !== undefined && !fresh) return this.internSite;
      const { data, error } = await sb.from('hr_intern_site').select('lat,lng,radius,by_name,updated_at').limit(1);
      this.internSite = !error && data && data[0] ? data[0] : null;
      return this.internSite;
    },
    async setInternSite(lat, lng, radius) { check(await sb.rpc('hr_intern_site_set', { p_lat: lat, p_lng: lng, p_radius: radius })); this.internSite = undefined; },
    // own profile picture (hr_intern_photo, 16 Dec 2026): a new file name each time (no stale cached link); the old file is removed after the switch
    async internPhoto(blob) {
      const path = blob ? `${this.intern.id}/profile-${Date.now()}.jpg` : null;
      if (path) check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: 'image/jpeg' }));
      const old = check(await sb.rpc('hr_intern_photo', { p_photo: path }));
      if (old && old !== path) sb.storage.from('hr-intern').remove([old]).then(() => {}, () => {}); // a leftover file is harmless
      this.intern.photo = path; this.interns = null;
      return path;
    },
    // a leave request (hr_intern_leave_save): every file is uploaded FIRST (image -> 1280 px jpg, pdf <= 5 MB as it is), then the request is saved with the paths;
    // a failed save may leave orphan files (accepted). p = {kind, start_date, end_date, reason, + id and files = the kept paths when editing an own pending request}; files = new File[] (kept + new <= 3)
    async internLeaveSave(p, files) {
      const list = Array.from(files || []), kept = Array.isArray(p.files) ? p.files : [];
      if (kept.length + list.length > 3) throw new Error('แนบไฟล์ได้ไม่เกิน 3 ไฟล์');
      const t0 = Date.now(), paths = [];
      for (let i = 0; i < list.length; i++) {
        const f = list[i], pdf = f.type === 'application/pdf';
        if (!pdf && !/^image\//.test(f.type || '')) throw new Error('แนบได้เฉพาะรูปภาพหรือ PDF');
        if (pdf && f.size > 5 * 1024 * 1024) throw new Error('ไฟล์ PDF ต้องไม่เกิน 5 MB');
        const blob = pdf ? f : await window.UI.shrinkImage(f, 1280, 0.82);
        const path = `${this.intern.id}/leave-${t0 + i}.${pdf ? 'pdf' : 'jpg'}`;
        check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: pdf ? 'application/pdf' : 'image/jpeg' }));
        paths.push(path);
      }
      const id = check(await sb.rpc('hr_intern_leave_save', { p: { ...p, files: kept.concat(paths) } }));
      this.interns = null;
      return id;
    },
    // back-dated check-in request (hr_intern_fix_save, 17 Dec 2026): 1-3 pictures uploaded FIRST (1280 px jpg, fix-<ms>.jpg), then the request;
    // p = {day, kind in|out|both, in_time, out_time, reason}. A failed save may leave orphan files (accepted, like leave files).
    async internFixSave(p, files) {
      const list = Array.from(files || []);
      if (!list.length) throw new Error('แนบรูปหลักฐานอย่างน้อย 1 รูป');
      if (list.length > 3) throw new Error('แนบรูปได้ไม่เกิน 3 รูป');
      if (list.some((f) => f.type && !/^image\//.test(f.type))) throw new Error('แนบได้เฉพาะรูปภาพ'); // an empty type (some iPhone pictures) is tried; shrinkImage says when it cannot read it
      const t0 = Date.now(), paths = [];
      for (let i = 0; i < list.length; i++) {
        const blob = await window.UI.shrinkImage(list[i], 1280, 0.82), path = `${this.intern.id}/fix-${t0 + i}.jpg`;
        check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: 'image/jpeg' }));
        paths.push(path);
      }
      const id = check(await sb.rpc('hr_intern_fix_save', { p: { ...p, files: paths } }));
      this.interns = null;
      return id;
    },
    /* ---- work outside teaching (17 Dec 2026) ---- */
    async internTeachers(q) { return check(await sb.rpc('hr_intern_teachers', { p_q: q })) || []; },
    // the teacher's signature is drawn on the student teacher's phone and uploaded FIRST into the own folder (19 Dec 2026); the record is final at once
    async internAssistSave(p, signBlob) {
      const sign = `${this.intern.id}/helpsign-${Date.now()}.jpg`;
      check(await sb.storage.from('hr-intern').upload(sign, signBlob, { contentType: 'image/jpeg' }));
      const id = check(await sb.rpc('hr_intern_help_save', { p: Object.assign({}, p, { sign }) })); this.interns = null; return id;
    },
    // approve = the named teacher uploads the signature FIRST into the student teacher's folder (the database checks owner + name), then decides
    async internAssistAct(id, action, note, signBlob) {
      let sign = null;
      if (action === 'approve') {
        const h = (this.internAssists || []).find((y) => y.id === id); if (!h) throw new Error('ไม่พบรายการ');
        sign = `${h.intern_id}/helpsign-${Date.now()}.jpg`;
        check(await sb.storage.from('hr-intern').upload(sign, signBlob, { contentType: 'image/jpeg' }));
      }
      check(await sb.rpc('hr_intern_help_act', { p_id: id, p_action: action, p_note: note || null, p_sign: sign }));
      await this.loadInterns(true);
    },
    async internDutySet(p) { const r = check(await sb.rpc('hr_intern_duty_set', { p })); await this.loadInterns(true); return r; },
    async internDutyDelete(id) { check(await sb.rpc('hr_intern_duty_delete', { p_id: id })); await this.loadInterns(true); },
    async internDutyDone(id, file) {
      const blob = await window.UI.shrinkImage(file, 1280, 0.82), path = `${this.intern.id}/duty-${Date.now()}.jpg`;
      check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: 'image/jpeg' }));
      check(await sb.rpc('hr_intern_duty_done', { p_id: id, p_photo: path }));
      this.interns = null;
    },
    async internDeptSet(week, rows) { const n = check(await sb.rpc('hr_intern_dept_set', { p_week: week, p_rows: rows })); await this.loadInterns(true); return n; },
    async internFeedbackSave(p) { check(await sb.rpc('hr_intern_feedback_save', { p })); this.interns = null; },
    async internConfSet(p) { check(await sb.rpc('hr_intern_conf_set', { p })); await this.loadInterns(true); },
    // present | late (approve: writes the time into the day) / reject (note required) — mentor or intern job · cancel — own pending
    // delete a CANCELLED back-dated request (password; database: hr_intern_fix_delete, to the bin 30 days) — 20 Dec 2026
    // temporary password of a student teacher (intern job): { result, password, until } — the password is shown once, never kept
    async internTempPassword(id, password) { return check(await sb.rpc('hr_intern_temp_password', { p_intern: id, p_password: password })); },
    async tempPwUntil() { return check(await sb.rpc('hr_temp_pw_until')); },
    async tempPwDone() { return check(await sb.rpc('hr_temp_pw_done')); },
    async internFixDelete(id, password) { const r = check(await sb.rpc('hr_intern_fix_delete', { p_id: id, p_password: password })); if (r === 'ok') { this.interns = null; this.trash = null; } return r; },
    // delete a duty that has its picture or a help record (password; hr_intern_work_delete, to the bin 30 days) — 21 Dec 2026
    async internWorkDelete(kind, id, password) { const r = check(await sb.rpc('hr_intern_work_delete', { p_kind: kind, p_id: id, p_password: password })); if (r === 'ok') { this.interns = null; this.trash = null; } return r; },
    // check-in hours of one or several student teachers (intern job); win = {in_from, in_to, out_from, out_to}, missing = school default
    async internWinSet(ids, win) { const n = check(await sb.rpc('hr_intern_win_set', { p_ids: ids, p_win: win })); await this.loadInterns(true); return n; },
    async internFixAct(id, action, note) { check(await sb.rpc('hr_intern_fix_act', { p_id: id, p_action: action, p_note: note || null })); this.interns = null; },
    // approve (writes ลา on the workdays: the page reloads the intern data) / reject (note required) / cancel (own pending)
    async internLeaveAct(id, action, note) { check(await sb.rpc('hr_intern_leave_act', { p_id: id, p_action: action, p_note: note || null })); this.interns = null; },
    // deductions (1-5 points + reason; mentor or intern job) and their cancel (intern job only); the score is computed in the database, the page reloads
    async internDeduct(intern, points, reason) { check(await sb.rpc('hr_intern_deduct', { p_intern: intern, p_points: points, p_reason: reason })); this.interns = null; },
    async internDeductCancel(id) { check(await sb.rpc('hr_intern_deduct_cancel', { p_id: id })); this.interns = null; },
    // teaching timetable of one student teacher (17 Dec 2026): {year, term, periods, slots} through hr_intern_tt (null = not allowed / not installed);
    // cached per intern until a save. Only the นิเทศ view and the staff detail page ask for it.
    internTts: new Map(),
    async internTt(id, fresh) {
      if (!fresh && this.internTts.has(id)) return this.internTts.get(id);
      let v = null;
      try { const r = await sb.rpc('hr_intern_tt', { p_intern: id }); v = r && !r.error ? r.data : null; } catch (e) { v = null; }
      this.internTts.set(id, v); return v;
    },
    async internSlotsSave(id, add, remove) {
      const r = check(await sb.rpc('hr_intern_slots_save', { p_intern: id, p_add: add || [], p_remove: remove || [] }));
      this.internTts.delete(id); return r;
    },
    // TK-Academic's timetable (staff read): printed teacher names of a term (+ confirmed account) and one teacher's class periods
    ttNames: null,
    async ttTeachers(year, term) {
      const k = year + '/' + term;
      if (this.ttNames && this.ttNames.k === k) return this.ttNames.list;
      const list = check(await sb.from('tt_teachers').select('name,user_id,confirmed').eq('year', year).eq('term', term).order('name').limit(2000));
      this.ttNames = { k, list }; return list;
    },
    async ttTeacherSlots(name, year, term) {
      return check(await sb.from('tt_slots').select('day,period,subject,grade,room,place').eq('year', year).eq('term', term).eq('teacher', name).eq('kind', 'class').limit(200));
    },
    // an evaluation: new photos (File[]) are uploaded FIRST (1280 px jpg, distinct ms per file); p.photos = the photos to KEEP (on edit the full list is sent, a missing key would clear them)
    async internEvalSave(p, files) {
      const list = Array.from(files || []), kept = Array.isArray(p.photos) ? p.photos : [];
      if (kept.length + list.length > 3) throw new Error('แนบรูปได้ไม่เกิน 3 รูป');
      if (list.some((f) => !/^image\//.test(f.type || ''))) throw new Error('แนบได้เฉพาะรูปภาพ');
      const t0 = Date.now(), paths = [];
      for (let i = 0; i < list.length; i++) {
        const blob = await window.UI.shrinkImage(list[i], 1280, 0.82);
        const path = `${p.intern_id}/eval-${t0 + i}.jpg`;
        check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: 'image/jpeg' }));
        paths.push(path);
      }
      const id = check(await sb.rpc('hr_intern_eval_save', { p: { ...p, photos: kept.concat(paths) } }));
      this.interns = null;
      return id;
    },
    // announcements (intern job): a new picture is shrunk to 1280 px JPEG and uploaded FIRST as news/<ms>.jpg, then the row is saved with its path; p = {id?, seen?, title, body, image, link}
    async internNewsSave(p, file) {
      const q = { ...p };
      if (file) {
        if (!/^image\//.test(file.type || '')) throw new Error('แนบได้เฉพาะรูปภาพ');
        const blob = await window.UI.shrinkImage(file, 1280, 0.82);
        const path = `news/${Date.now()}.jpg`;
        check(await sb.storage.from('hr-intern').upload(path, blob, { contentType: 'image/jpeg' }));
        q.image = path;
      }
      let id;
      try { id = check(await sb.rpc('hr_intern_news_save', { p: q })); }
      catch (e) { if (file && q.image) { try { await sb.storage.from('hr-intern').remove([q.image]); } catch (_) { /* best effort */ } } throw e; } // drop the picture this call uploaded
      await this.loadInterns(true);
      return id;
    },
    async internNewsHide(id) { check(await sb.rpc('hr_intern_news_hide', { p_id: id })); await this.loadInterns(true); },
    // help / suggestion from the student teacher (5 a Bangkok day) and the reply of the mentor / intern job (done = close it)
    async internHelpSend(kind, message) { const id = check(await sb.rpc('hr_intern_help_send', { p_kind: kind, p_message: message })); await this.loadInterns(true); return id; },
    async internHelpReply(id, reply, done) { check(await sb.rpc('hr_intern_help_reply', { p_id: id, p_reply: reply || null, p_done: !!done })); await this.loadInterns(true); },
    async internEvalCancel(id) { check(await sb.rpc('hr_intern_eval_cancel', { p_id: id })); this.interns = null; },
    // the mentor / intern job's decision for a day: present | late | absent | leave, '' = take it back (16 Dec 2026)
    async internMark(intern, day, status, note) { check(await sb.rpc('hr_intern_mark', { p_intern: intern, p_day: day, p: { status: status || '', note: note || '' } })); this.interns = null; },
    // cancel only the arrival or only the departure of a day
    async internVoid(id, kind, note) { check(await sb.rpc('hr_intern_void', { p_day: id, p_kind: kind, p_note: note || '' })); this.interns = null; },

    /* ---- งานการลา: own leaves, or every leave for TK HR readers (RLS decides) ---- */
    leaves: null, holidays: null,
    async loadLeaves(fresh) {
      if (this.leaves && !fresh) return this.leaves;
      this.leaves = check(await sb.from('hr_leaves').select('id,user_id,person_id,kind,start_date,end_date,half,days,fy,reason,contact,file,status,check_name,check_at,check_note,approve_name,approve_at,approve_note,log,by_name,created_at')
        .order('start_date', { ascending: false }).limit(5000));
      return this.leaves;
    },
    // home calendar (27 Dec 2026): only the person's own leaves (readers' loadLeaves reads everyone's), 10 min in memory
    myLeaves: null, myLeavesAt: 0,
    async loadMyLeaves(fresh) {
      if (this.myLeaves && !fresh && Date.now() - this.myLeavesAt < 6e5) return this.myLeaves;
      this.myLeaves = check(await sb.from('hr_leaves').select('id,kind,start_date,end_date,half,status').eq('user_id', this.profile.id)
        .in('status', ['pending', 'checked', 'approved']).order('start_date', { ascending: false }).limit(300));
      this.myLeavesAt = Date.now();
      return this.myLeaves;
    },
    async loadHolidays(fresh) {
      if (this.holidays && !fresh) return this.holidays;
      this.holidays = check(await sb.from('hr_holidays').select('day,name').order('day').limit(1000));
      return this.holidays;
    },
    async leaveSave(p, file) {
      const id = check(await sb.rpc('hr_leave_save', { p }));
      if (file) {
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
        const path = `${id}/file-${Date.now()}.${ext}`;
        check(await sb.storage.from('hr-leave').upload(path, file, { contentType: file.type }));
        check(await sb.rpc('hr_leave_file', { p_id: id, p_path: path }));
      }
      this.leaves = null; this.myLeaves = null;
      return id;
    },
    async leaveAction(id, action, note) { check(await sb.rpc('hr_leave_action', { p_id: id, p_action: action, p_note: note || null })); this.leaves = null; this.myLeaves = null; },
    async holidaySet(day, name) { check(await sb.rpc('hr_holiday_set', { p_day: day, p_name: name })); this.holidays = null; },

    /* ---- มา-ลา-สาย from School Connex (migrations hr_scx / hr_scx_read): the database computes each day and the totals ----
       Writes: the leave job only. Reads: leave readers see everyone, others their own code (decided in the database).
       Before the SQL is installed the reads come back empty (scxMissing); writes throw so the page can show the error. */
    scxMissing: false, scxCodeRows: null, scxOffdayRows: null,
    async scxRead(query, empty) {
      const r = await query;
      this.scxMissing = notInstalled(r.error);
      return this.scxMissing ? empty : check(r) || empty;
    },
    scxSummary(d1, d2) { return this.scxRead(sb.rpc('hr_scx_summary', { p_d1: d1, p_d2: d2 }), { last_day: null, people: [] }); },
    scxDays(d1, d2, code) { return this.scxRead(sb.rpc('hr_scx_days', { p_d1: d1, p_d2: d2, p_code: code || null }), []); },
    scxLeavesOf(code, d1, d2) { return this.scxRead(sb.rpc('hr_scx_leaves_of', { p_code: code, p_d1: d1, p_d2: d2 }), []); },
    // every stored leave overlapping d1..d2 (the import page's guard before leaves are removed); read in pages of 1000
    async scxLeavesInRange(d1, d2) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = await this.scxRead(sb.from('hr_scx_leaves').select('id,code,d1,d2,form,kind,amt,filed_on').lte('d1', d2).gte('d2', d1).order('id').range(from, from + 999), []);
        out.push(...rows);
        if (rows.length < 1000) return out;
      }
    },
    async scxCodes(fresh) {
      if (this.scxCodeRows && !fresh) return this.scxCodeRows;
      const rows = await this.scxRead(sb.from('hr_scx_codes').select('code,name,dept,first_day,last_day').order('code').limit(2000), []);
      this.scxCodeRows = this.scxMissing ? null : rows;
      return rows;
    },
    scxImports() { return this.scxRead(sb.from('hr_scx_imports').select('id,at,by_name,kind,d1,d2,rows,people,removed,note').order('at', { ascending: false }).limit(20), []); },
    async scxOffdays(fresh) {
      if (this.scxOffdayRows && !fresh) return this.scxOffdayRows;
      const rows = await this.scxRead(sb.from('hr_scx_offdays').select('id,d1,d2,kind,note,by_name,updated_at').order('d1', { ascending: false }).limit(500), []);
      this.scxOffdayRows = this.scxMissing ? null : rows;
      return rows;
    },
    // one call replaces the days d1..d2 (≤ 63 days, ≤ 3,000 rows): a longer file is split into day ranges by the caller, never by rows
    async scxImportScans(d1, d2, rows, codes) { const r = check(await sb.rpc('hr_scx_import_scans', { p_d1: d1, p_d2: d2, p_rows: rows, p_codes: codes })); this.scxCodeRows = null; return r; },
    async scxImportLeaves(d1, d2, rows) { return check(await sb.rpc('hr_scx_import_leaves', { p_d1: d1, p_d2: d2, p_rows: rows })); },
    // paste-pattern daily entry: one line per person-day (scan + optional full-day leave); the database replaces the pasted days
    async scxImportPattern(rows) { const r = check(await sb.rpc('hr_scx_import_pattern', { p_rows: rows })); this.scxCodeRows = null; return r; },
    async scxLink(pairs) {
      const n = check(await sb.rpc('hr_scx_link', { p: pairs }));
      this.people = null;
      // my own code changed: มา-ลา-สาย ของฉัน reads Store.me.scx_code
      if (this.me && pairs.some((x) => x.person === this.me.id)) { try { await this.loadMe(); } catch (e) { /* the next sign-in reads it */ } }
      return n;
    },
    async scxExempt(person, on) { check(await sb.rpc('hr_scx_exempt', { p_person: person, p_on: !!on })); this.people = null; },
    async scxOffdaySave(p) { const id = check(await sb.rpc('hr_scx_offday_save', { p })); this.scxOffdayRows = null; return id; },
    async scxOffdayDelete(id) { check(await sb.rpc('hr_scx_offday_delete', { p_id: id })); this.scxOffdayRows = null; },

    /* ---- งานบุคคลอื่น ๆ (hr_records): one table, rights per kind in the database ---- */
    records: {},
    async loadRecords(kinds, fresh) {
      const need = kinds.filter((k) => fresh || !this.records[k]);
      if (need.length) {
        const rows = check(await sb.from('hr_records').select(REC_COLS).in('kind', need).order('d1', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(5000));
        need.forEach((k) => { this.records[k] = []; });
        rows.forEach((r) => { (this.records[r.kind] = this.records[r.kind] || []).push({ ...r, data: r.data || {}, files: r.files || [] }); });
      }
      return kinds.flatMap((k) => this.records[k] || []);
    },
    async recordSave(p, files = []) {
      const id = check(await sb.rpc('hr_record_save', { p }));
      for (const f of files) {
        const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
        const path = `${id}/f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
        check(await sb.storage.from('hr-files').upload(path, f, { contentType: f.type }));
        check(await sb.rpc('hr_record_file', { p_id: id, p_path: path, p_remove: false }));
      }
      this.records = {};
      return id;
    },
    // รายงานผลการอบรม (1 Jan 2027): the same register row (kind develop); <id>/cert-* = certificate, <id>/pic-*.jpg = pictures
    async devReportSave(p, { cert = null, pics = [], remove = [] } = {}) {
      const id = check(await sb.rpc('hr_record_save', { p }));
      for (const path of remove) check(await sb.rpc('hr_record_file', { p_id: id, p_path: path, p_remove: true }));
      const up = async (blob, name, type) => {
        const path = id + '/' + name;
        check(await sb.storage.from('hr-files').upload(path, blob, { contentType: type }));
        check(await sb.rpc('hr_record_file', { p_id: id, p_path: path, p_remove: false }));
      };
      if (cert) await up(cert.blob, 'cert-' + Date.now() + '.' + cert.ext, cert.type);
      for (let i = 0; i < pics.length; i++) await up(pics[i], 'pic-' + Date.now() + '-' + i + '.jpg', 'image/jpeg');
      this.records = {};
      return id;
    },
    async recordFile(id, path, remove) { check(await sb.rpc('hr_record_file', { p_id: id, p_path: path, p_remove: !!remove })); this.records = {}; },
    async recordAction(id, action, note) { check(await sb.rpc('hr_record_action', { p_id: id, p_action: action, p_note: note || null })); this.records = {}; },
    async recordDelete(id, password) { const r = check(await sb.rpc('hr_record_delete', { p_id: id, p_password: password })); if (r === 'ok') { this.records = {}; this.trash = null; } return r; },

    /* ---- งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา (migration hr_develop): every staff member reads; the develop job writes ----
       Before the migration is installed the tables are missing: the page shows a notice instead of failing (devMissing). */
    dev: null, devMissing: false, devFeedbackRows: null,
    async loadDev(fresh) {
      if (this.dev && !fresh) return this.dev;
      const res = await Promise.all([
        sb.from('hr_trainings').select('id,name,instructor,location,category,format,deadline,pd_hours,description,register_url,cover_url,doc_urls,is_pinned,date_time_groups,tags,updated_at,created_at').limit(2000),
        sb.from('hr_news').select('id,title,content,image_url,news_date,is_pinned,updated_at,created_at').order('news_date', { ascending: false }).limit(500),
        sb.from('hr_documents').select('id,title,url,doc_date,updated_at').order('doc_date', { ascending: false }).limit(1000),
        sb.from('hr_settings').select('key,value'),
      ]);
      const gone = (r) => r.error && /PGRST205|42P01/.test(r.error.code || '');
      this.devMissing = res.some(gone);
      const rows = (r) => (gone(r) ? [] : check(r) || []);
      const [t, n, d, s] = res.map(rows);
      this.dev = { trainings: t, news: n, docs: d, settings: Object.fromEntries(s.map((x) => [x.key, x.value])) };
      return this.dev;
    },
    async loadDevFeedback() {
      this.devFeedbackRows = check(await sb.from('hr_feedback').select('id,type,user_name,rating,topic_title,topic_link,message,created_at').order('created_at', { ascending: false }).limit(1000));
      return this.devFeedbackRows;
    },
    async devSave(kind, p) { const id = check(await sb.rpc('hr_dev_save', { p_kind: kind, p })); this.dev = null; return id; },
    async devPin(kind, id, on) { check(await sb.rpc('hr_dev_pin', { p_kind: kind, p_id: id, p_pinned: !!on })); this.dev = null; },
    async devDelete(kind, id, password) {
      const r = check(await sb.rpc('hr_dev_delete', { p_kind: kind, p_id: id, p_password: password }));
      if (r === 'ok') { this.dev = null; this.devFeedbackRows = null; this.trash = null; }
      return r;
    },
    async devFeedback(p) { return check(await sb.rpc('hr_feedback_send', { p })); },
    async devSetting(key, value) { check(await sb.rpc('hr_setting_set', { p_key: key, p_value: value || null })); this.dev = null; },
    /* ---- admin ---- */
    async loadAccounts() { return check(await sb.rpc('hr_accounts')); },
    async setRoles(user, roles) { check(await sb.rpc('hr_set_roles', { p_user: user, p_roles: roles })); },
  };
  window.Store = Store;
})();
