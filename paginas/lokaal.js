/* Lokale vervanger voor window.claude: dezelfde aanroepen als in een Claude-artifact (db, room, assets, user),
   maar met opslag op de computer waar kit.py draait. Alleen kit.py start voegt dit bestand aan de pagina's toe. */
(() => {
  if (window.claude && window.claude.use) return;
  const app = location.pathname.split('/')[1];
  const api = '/_api/' + app;
  const peer = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  const docs = new Map(), subs = new Set(), topics = new Map(), peerSubs = new Set();
  let seq = 0, up = false, peers = [], markReady;
  const ready = new Promise(r => markReady = r);
  const copy = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
  const meta = () => ({ fromCache: !up, hasPendingWrites: false });
  // the platform hands out data that can't be changed, so do the same here: otherwise a mistake only shows once it is published
  const frozen = o => { if (o && typeof o === 'object') { Object.values(o).forEach(frozen); Object.freeze(o); } return o; };
  const snapOf = path => { const d = docs.get(path); return { id: path.split('/').pop(), exists: !!d, data: () => d ? frozen(copy(d.v)) : undefined, metadata: meta() }; };

  function apply(path, v, n) {
    const cur = docs.get(path);
    if (cur && cur.n >= n) return;
    if (v === null) docs.delete(path); else docs.set(path, { v, n });
    for (const s of subs) if (s.match(path)) s.fire();
  }
  async function post(path, body, headers) {
    let r;
    try { r = await fetch(api + path, { method: 'POST', body: body instanceof Blob ? body : JSON.stringify(body), headers: headers || { 'Content-Type': 'application/json' } }); }
    catch { throw { code: 'unavailable', message: 'The local server isn’t responding. Is kit.py start still running?' }; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw { code: j.code || 'unavailable', message: j.message || 'error ' + r.status };
    return j;
  }
  async function write(op, path, data) {
    const r = await post('/db', { op, path, data });
    if (r.n > seq) seq = r.n;
    if (op === 'delete') { const c = docs.get(path); if (c && c.n < r.n) { docs.delete(path); for (const s of subs) if (s.match(path)) s.fire(); } }
    else apply(path, r.v, r.n);
  }
  function subscribe(match, make, next) {
    const s = { match, live: true, fire() { if (s.live && up) queueMicrotask(() => { if (s.live) next(make()); }); } };
    subs.add(s); s.fire();
    return () => { s.live = false; subs.delete(s); };
  }
  const check = (path, even) => { const n = path.split('/').length; if (!/^[\w\-.~:@+]+(\/[\w\-.~:@+]+)*$/.test(path) || (n % 2 === 0) !== even) throw new TypeError('ongeldig pad: ' + path); return path; };
  function docRef(path) {
    check(path, true);
    return {
      id: path.split('/').pop(), path,
      get: async () => { await ready; return snapOf(path); },
      set: data => write('set', path, data), update: data => write('update', path, data), delete: () => write('delete', path),
      onSnapshot: next => subscribe(p => p === path, () => snapOf(path), next),
      collection: c => colRef(path + '/' + c),
    };
  }
  const OPS = { '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
    in: (a, b) => b.includes(a), 'not-in': (a, b) => !b.includes(a), 'array-contains': (a, b) => Array.isArray(a) && a.includes(b) };
  function query(path, q) {
    const inCol = p => p.startsWith(path + '/') && !p.slice(path.length + 1).includes('/');
    const run = () => {
      let l = [...docs.keys()].filter(inCol).sort().map(snapOf);
      for (const [f, op, v] of q.where) l = l.filter(s => OPS[op](s.data()[f], v));
      if (q.order) { const [f, dir] = q.order, k = dir === 'desc' ? -1 : 1; l = l.map(s => [s.data()[f], s]).sort((a, b) => a[0] === undefined ? 1 : b[0] === undefined ? -1 : a[0] < b[0] ? -k : a[0] > b[0] ? k : 0).map(x => x[1]); }
      if (q.limit) l = l.slice(0, q.limit);
      return { docs: l, size: l.length, empty: !l.length, metadata: meta() };
    };
    return {
      where: (f, op, v) => query(path, { ...q, where: [...q.where, [f, op, v]] }),
      orderBy: (f, dir) => query(path, { ...q, order: [f, dir || 'asc'] }),
      limit: n => query(path, { ...q, limit: n }),
      get: async () => { await ready; return run(); },
      onSnapshot: next => subscribe(inCol, run, next),
    };
  }
  function colRef(path) {
    check(path, false);
    return { path, ...query(path, { where: [] }), doc: id => docRef(path + '/' + (id || newId())), add: async data => { const r = docRef(path + '/' + newId()); await r.set(data); return r; } };
  }
  const db = { doc: docRef, collection: colRef };
  const room = {
    emit: (topic, data) => post('/room', { op: 'emit', peer, topic, data }),
    presence: patch => post('/room', { op: 'presence', peer, patch: { ...patch, _by: me } }),   // in een artifact vult het platform zelf in wie dit is
    on(topic, fn) { if (!topics.has(topic)) topics.set(topic, new Set()); topics.get(topic).add(fn); return () => topics.get(topic).delete(fn); },
    onPeers(fn) { peerSubs.add(fn); queueMicrotask(() => fn({ peers, joined: peers, left: [], updated: [] })); return () => peerSubs.delete(fn); },
    peers: () => peers, connected: () => up,
  };
  const assets = {
    async upload(blob, opt) { return post('/assets', blob, { 'Content-Type': (opt && opt.type) || blob.type }); },
    delete: id => post('/assets-weg', { id: String(id).replace('/_blob/', '') }),
  };
  // Op je eigen computer ben jij de eigenaar. Wie je bent, onthoudt de browser; niemand controleert dat hier, dus je kunt ook een bestaand account kiezen (become).
  const KEY = 'kit.speler';
  let me = null; try { me = localStorage.getItem(KEY); if (!me) localStorage.setItem(KEY, me = 'u_' + newId()); } catch {}
  const user = { isOwner: async () => true, canEdit: async () => true, can: async () => true, id: async () => me, become(id) { localStorage.setItem(KEY, id); location.reload(); } };
  const es = new EventSource(api + '/events?peer=' + peer);
  es.addEventListener('init', e => {
    const m = JSON.parse(e.data);
    docs.clear(); for (const [p, [v, n]] of Object.entries(m.docs)) docs.set(p, { v, n });
    seq = m.n; up = true; markReady(); for (const s of subs) s.fire();
  });
  es.addEventListener('doc', e => {
    const m = JSON.parse(e.data);
    if (m.v === null) { const c = docs.get(m.path); if (c && c.n < m.n) { docs.delete(m.path); for (const s of subs) if (s.match(m.path)) s.fire(); } }
    else apply(m.path, m.v, m.n);
  });
  es.addEventListener('emit', e => { const m = JSON.parse(e.data), me = m.peer === peer; for (const f of topics.get(m.topic) || []) f({ topic: m.topic, data: m.data, peer: m.peer, by: null, isMe: me, sameTab: me, kind: 'viewer', guest: false }); });
  es.addEventListener('peers', e => { peers = JSON.parse(e.data).map(p => ({ ...p, by: (p.presence || {})._by || null, isMe: p.peer === peer, sameTab: p.peer === peer, kind: 'viewer', guest: false })); for (const f of peerSubs) f({ peers, joined: [], left: [], updated: peers }); });
  addEventListener('beforeunload', () => es.close());
  window.claude = { use: async name => ({ db, room, assets, user })[name] || null };
})();
