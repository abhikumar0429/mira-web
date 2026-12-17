/* Mira on Supabase + Vercel.
   The app was written against a small document-database API (collection/doc/set/delete/onSnapshot),
   a "who is this" API and an "ask Claude" API. This file provides all three on top of Supabase
   and the /api/ask server function, so index.html runs unchanged outside claude.ai. */
(function () {
  const cfg = window.MIRA_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) {
    console.warn('Mira: Supabase is not configured; running in local demo mode.');
    return;
  }
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
  const ref = new URL(cfg.supabaseUrl).hostname.split('.')[0];
  const TABLE = 'docs';

  // Phones pause background tabs, so the hourly sign-in refresh can be missed.
  // Before each call make sure the session is fresh, and retry once if the server says it expired.
  async function fresh() {
    const { data } = await sb.auth.getSession();
    const s = data.session;
    if (s && s.expires_at && s.expires_at * 1000 < Date.now() + 60000) {
      try { await sb.auth.refreshSession(); } catch (e) {}
    }
  }
  const expired = e => !!e && (e.code === 'PGRST301' || e.code === 'PGRST303' || /jwt/i.test(e.message || ''));
  async function run(make) {
    await fresh();
    let r = await make();
    if (expired(r.error)) { try { await sb.auth.refreshSession(); } catch (e) {} r = await make(); }
    return r;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { sb.auth.startAutoRefresh(); fresh(); }
  });
  // Reports and feedback are write-only: plain insert, because "insert or update"
  // also needs read access, which these lists deliberately don't give.
  const WRITE_ONLY = new Set(['reports', 'feedback']);

  const fail = (e, code) => Object.assign(new Error(e?.message || String(e)), { code: code || e?.code || 'error' });

  /* ---------- documents ---------- */
  function docRef(coll, id) {
    return {
      id,
      async set(data) {
        const ts = typeof data?.ts === 'number' ? data.ts : Date.now();
        const row = { coll, id, data, ts };
        const { error } = await run(() => WRITE_ONLY.has(coll)
          ? sb.from(TABLE).insert(row)
          : sb.from(TABLE).upsert(row, { onConflict: 'coll,id' }));
        if (!error) return;
        if (WRITE_ONLY.has(coll) && error.code === '23505') return; // already saved
        // Only a refusal on the shared circle means posting is really off.
        const blocked = error.code === '42501' && (coll === 'posts' || coll === 'replies');
        throw fail(error, blocked ? 'invalid_argument' : 'error');
      },
      async delete() {
        const { error } = await run(() => sb.from(TABLE).delete().eq('coll', coll).eq('id', id));
        if (error) throw fail(error);
      }
    };
  }

  function query(coll, order, limit) {
    return {
      orderBy(field, dir) { return query(coll, { field, dir: dir || 'asc' }, limit); },
      limit(n) { return query(coll, order, n); },
      doc(id) { return docRef(coll, id); },
      onSnapshot(next, onErr) {
        let stopped = false, timer = null;
        async function load() {
          const { data, error } = await run(() => {
            let q = sb.from(TABLE).select('id,data,ts').eq('coll', coll);
            q = q.order('ts', { ascending: !order || order.dir !== 'desc' });
            return limit ? q.limit(limit) : q;
          });
          if (stopped) return;
          if (error) { onErr && onErr(fail(error)); return; }
          next({
            docs: data.map(r => ({ id: r.id, data: () => r.data })),
            metadata: { fromCache: false }
          });
        }
        const later = () => { clearTimeout(timer); timer = setTimeout(load, 150); };
        const ch = sb.channel('docs:' + coll + ':' + Math.random().toString(36).slice(2))
          .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: 'coll=eq.' + coll }, later)
          .subscribe();
        const poll = setInterval(load, 20000); // safety net if realtime drops
        const wake = () => { if (document.visibilityState === 'visible') later(); };
        document.addEventListener('visibilitychange', wake);
        load();
        return () => { stopped = true; clearInterval(poll); document.removeEventListener('visibilitychange', wake); clearTimeout(timer); sb.removeChannel(ch); };
      }
    };
  }

  const db = {
    collection(path) { return query(path); },
    doc(path) { const i = path.lastIndexOf('/'); return docRef(path.slice(0, i), path.slice(i + 1)); }
  };

  /* ---------- who is this ---------- */
  const user = {
    async id() { const { data } = await sb.auth.getSession(); return data.session?.user?.id || null; },
    async can() { return true; }
  };

  /* ---------- ask Claude via /api/ask ---------- */
  async function sample(prompt, opts) {
    await fresh();
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw fail('Not signed in', 'not_granted');
    let res;
    try {
      res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ prompt: String(prompt).slice(0, 60000) })
      });
    } catch (e) { throw fail(e, 'network'); }
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) throw fail('Busy', 'rate_limited');
    if (res.status === 503) throw fail('AI is not set up', 'sampling_disabled');
    if (!res.ok) throw fail(body.error || 'AI error', body.code || 'error');
    if (body.refused) throw fail('Refused', 'refused');
    const text = body.text || '';
    try { opts?.onText && opts.onText({ text }); } catch (e) {}
    return { text, sources: [] };
  }
  sample.limits = async () => ({ webSearch: false });

  /* ---------- login helpers used by index.html ---------- */
  window.MIRA = {
    phoneAuth: cfg.authMode === 'phone',
    hasSession() {
      try { return !!localStorage.getItem('sb-' + ref + '-auth-token'); } catch (e) { return false; }
    },
    async send(phone10) {
      const { error } = await sb.auth.signInWithOtp({ phone: '+91' + phone10 });
      if (error) throw error;
    },
    async verify(phone10, code) {
      const { error } = await sb.auth.verifyOtp({ phone: '+91' + phone10, token: code, type: 'sms' });
      if (error) throw error;
    },
    async anon() {
      const { data } = await sb.auth.getSession();
      if (data.session) return;
      const { error } = await sb.auth.signInAnonymously();
      if (error) throw error;
    },
    async signOut() { await sb.auth.signOut(); }
  };

  window.claude = {
    async use(name) {
      if (name === 'db') return db;
      if (name === 'user') return user;
      if (name === 'sample') return cfg.ai === false ? null : sample;
      return null;
    }
  };
})();
