/* Recording games. Every change of a game is kept, so that it can be watched again step by step and so that numbers can be worked out later that nobody asked for yet.
   While a game runs:
     opnames/<key>              = { game, ts, st: the game as it began, and at the end fin: the game as it ended, end, w, why, keep }, <key> being the same as in uitslagen
     opnames/<key>/delen/<id>   = { tab, d }: a stretch of changes of one tab, written once a turn. What hasn't been sent yet is also in localStorage, in case the page closes.
     geheim/<uid>/potjes/<key>  = { ts, d }: which cards that player had. The database rules let only that player and the owner read this.
   Afterwards one page puts it all together in replays/<key>, checks that replaying it gives the real end, and clears up opnames. gap: 1 means something is missing.
   In a replay a card that nobody got to see has a number but no name; the names of your own are in geheim. A player without an account has no place of their own, so their names are in the replay.
   A change is [time, seat, n, seen, patch, undo]: n counts the changes of that tab (rv in the game), seen is what it had received from other tabs. So the order never depends on anyone's clock. */
const REC = { key: '', buf: [], out: [], turn: 0, busy: Promise.resolve(), named: '', over: '' }, REC_LS = 'mtgkit.rec.';
const recWait = ms => new Promise(r => setTimeout(r, ms)), recDoc = key => S.db.doc('opnames/' + key);
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);

async function recPack(o) {
  const t = JSON.stringify(o); if (!window.CompressionStream) return 'j' + t;
  const b = new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return 'z' + btoa(s);
}
async function recUnpack(x) {
  if (x[0] === 'j') return JSON.parse(x.slice(1));
  return new Response(new Blob([Uint8Array.from(atob(x.slice(1)), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
// The patch that turns a into b. Absent, null and an object without anything in it are the same thing here.
const recBare = x => x == null || (isObj(x) && Object.values(x).every(recBare));
function recDiff(a, b) {
  const o = {};
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    const x = (a || {})[k], y = (b || {})[k]; if (recBare(x) && recBare(y)) continue;
    if (isObj(x) && isObj(y)) { const d = recDiff(x, y); if (Object.keys(d).length) o[k] = d; } else if (JSON.stringify(x ?? null) !== JSON.stringify(y ?? null)) o[k] = y ?? null;
  }
  return o;
}

/* ---- during the game ---- */
async function recStart(id, g) {
  const key = resId(id, g), d = { game: id, ts: g.created, st: await recPack(g) };
  for (let i = 0; i < 4; i++) { try { await recDoc(key).set(d); return; } catch (e) { console.warn('recording', e && e.code); await recWait(2000 * (i + 1)); } }
}
const recKeep = () => { const l = [...REC.out, ...REC.buf], k = REC_LS + REC.key + '.' + S.tab; if (l.length) store.set(k, JSON.stringify(l)); else try { localStorage.removeItem(k); } catch {} };
function recOpen() {   // the first change in this game; after a reload the changes that weren't sent yet are still there
  const key = resId(); if (REC.key === key) return;
  recSend(); let l = null; try { l = JSON.parse(store.get(REC_LS + key + '.' + S.tab)); } catch {}
  REC.key = key; REC.buf = l || []; REC.out = []; REC.turn = G.turn.n;
}
// seen: the counters before this change. back: the change is an undo, so the patch puts the whole game back.
function recAdd(patch, seen, back) {
  if (!G || !G.rec || S.spect) return; recOpen();
  const { rv, ...p } = patch, { [S.tab]: own, ...rest } = seen || {};
  REC.buf.push([Date.now(), S.persp, rv[S.tab], rest, clone(p), ...(back ? [1] : [])]); recKeep();
  if (G.status === 'done' && !p.status) return;   // chat after the end: only matters if the game goes on
  if (G.turn.n !== REC.turn || REC.buf.length >= 80 || p.status) { REC.turn = G.turn.n; recSend(); }
}
const recPart = async (key, tab, l) => S.db.doc(`opnames/${key}/delen/${tab}-${l[0][2]}`).set({ tab, d: await recPack(l) });
function recSend() {   // takes the changes right away: by the time the previous stretch has been sent, REC can be about another game
  const key = REC.key, l = REC.buf; if (!l.length || !S.db) return REC.busy;
  REC.buf = []; REC.out = [...REC.out, ...l];
  return REC.busy = REC.busy.then(async () => {
    let ok = true; try { await recPart(key, S.tab, l); } catch (e) { ok = false; console.warn('recording', e && e.code); }
    if (REC.key !== key) { if (ok) try { localStorage.removeItem(REC_LS + key + '.' + S.tab); } catch {} return; }   // otherwise recSweep sends it later
    REC.out = REC.out.filter(e => !l.includes(e)); if (!ok) REC.buf = [...l, ...REC.buf]; recKeep();
  });
}
async function recSeen() {   // the game came in: keep the names of my own cards apart, and send the last changes once it has ended
  if (!G || !G.rec || S.spect) return; const key = resId();
  if (G.status === 'done') { if (REC.key === key && REC.over !== key) { REC.over = key; recSend(); } return; }
  REC.over = '';
  if (!S.uid || REC.named === key) return; REC.named = key; const me = mySeatsOrSolo().filter(s => G.solo || G.seats[s].uid === S.uid);
  try { const d = (await recDoc(key).get()).data(); if (!d) throw { code: 'not-found' }; const o = {}; for (const [i, c] of Object.entries((await recUnpack(d.st)).cards)) if (me.includes(c.o)) o[i] = c.art ? [c.k, c.art] : [c.k];
    await S.db.doc(`geheim/${S.uid}/potjes/${key}`).set({ ts: d.ts, d: await recPack(o) }); }
  catch (e) { console.warn('recording', e && e.code); setTimeout(() => { if (REC.named === key) REC.named = ''; }, 5000); }
}

/* ---- afterwards ---- */
async function recEnd(id, fin, w, why, keep) {
  if (!fin || !fin.rec) return; const key = resId(id, fin);
  try { await recDoc(key).update({ fin: await recPack(fin), end: Date.now(), w: w || '', why: why || '', keep: !!keep }); } catch (e) { console.warn('recording', e && e.code); return; }
  await recSend();
  for (let i = 0; i < 8; i++) { await recWait(i ? 1500 : 300); try { if (await recFinish(key)) return; } catch (e) { console.warn('recording', e && (e.code || e.message)); } }   // the other player's last changes may still be on their way; if they stay away, recSweep tries again
}
// Puts the changes of all tabs in an order in which each one comes after everything its writer had seen.
function recOrder(by, seen) {
  const tabs = Object.keys(by), at = Object.fromEntries(tabs.map(t => [t, 0])), out = []; seen = { ...seen };
  const ready = t => Object.entries(by[t][at[t]][3]).every(([x, n]) => !by[x] || (seen[x] || 0) >= n);
  for (;;) {
    const left = tabs.filter(t => at[t] < by[t].length); if (!left.length) return out;
    const can = left.filter(ready), t = (can.length ? can : left).sort((x, y) => by[x][at[x]][0] - by[y][at[y]][0])[0], e = by[t][at[t]++]; seen[t] = e[2]; out.push([t, e]);
  }
}
// Resolves to true when there is nothing left to do. late: don't wait for missing changes any longer.
async function recFinish(key, late) {
  const d = (await recDoc(key).get()).data(); if (!d || !d.fin || !d.st) return !d;
  const snap = await S.db.collection(`opnames/${key}/delen`).get(), start = await recUnpack(d.st), fin = await recUnpack(d.fin), old = d.old ? await recUnpack(d.old) : { e: [], tabs: [], rv: {} }, by = {};
  for (const x of snap.docs) { const { tab, d: l } = x.data(); (by[tab] = by[tab] || []).push(...await recUnpack(l)); }
  let missing = false;
  for (const [tab, n] of Object.entries(fin.rv || {})) {
    const from = old.rv[tab] || 0, l = [...new Map((by[tab] || []).map(e => [e[2], e])).values()].filter(e => e[2] > from).sort((x, y) => x[2] - y[2]);
    if (l.filter(e => e[2] <= n).length < n - from) missing = true; if (l.length) by[tab] = l; else delete by[tab];
  }
  if (missing && !late) return false;
  const tabs = [...old.tabs], e = [...old.e]; let t = e.length ? e[e.length - 1][0] : 0;
  for (const [tab, [ts, seat, , , p, back]] of recOrder(by, old.rv)) { let i = tabs.findIndex(x => x[0] === tab && x[1] === seat); if (i < 0) i = tabs.push([tab, seat]) - 1; t = Math.max(t, ts - d.ts); e.push([t, i, p, ...(back ? [1] : [])]); }
  // play it once, and note which cards were ever in the open and how each turn ended
  const g = clone(start), open = new Set(), taps = { a: 0, b: 0 }, turns = [];
  const land = c => (c.z === 'land' || c.z === 'bf') && isLand(card(c.k)), cs = () => Object.values(g.cards).filter(Boolean), num = f => ['a', 'b'].map(f).join();
  const row = () => { turns.push([g.turn.n + g.turn.active, num(s => (g.life || {})[s] ?? 20), num(s => cs().filter(c => c.c === s && land(c)).length), num(s => cs().filter(c => c.o === s && c.z === 'hand').length), num(s => taps[s])].join()); taps.a = taps.b = 0; };
  const play = p => {
    if (p.turn && p.turn.n && p.turn.n > g.turn.n) row();
    for (const [i, q] of Object.entries(p.cards || {})) { const c = g.cards[i]; if (q && q.t === true && c && !c.t && land(c)) taps[c.c]++; }
    dmerge(g, p); for (const i of Object.keys(p.cards || {})) { const c = g.cards[i]; if (c && c.z !== 'lib' && c.z !== 'hand') open.add(i); }
  };
  for (const x of e) play(x[2]); row();
  // what the changes don't explain: an end from the lobby, or something that got lost
  const plain = x => { const { log, rv, seats, ...r } = x; return r; }, rest = recDiff(plain(g), plain(fin)), log = Object.fromEntries(Object.entries(fin.log || {}).filter(([k, x]) => x && !(g.log || {})[k])), gap = missing || !!rest.cards || !!rest.life || !!(rest.turn && rest.turn.n);   // who has priority can differ when both did something at the very end
  for (const [i, c] of Object.entries(rest.cards || {})) if (c && start.cards[i] && !open.has(i)) { delete c.k; delete c.art; }
  if (Object.keys(log).length) rest.log = log; if (Object.keys(rest).length) e.push([Math.max(t, d.end - d.ts), -1, rest]);
  const names = {}, all = {}; for (const [i, c] of Object.entries(start.cards)) { const n = c.art ? [c.k, c.art] : [c.k]; all[i] = n; if (open.has(i) || !(start.seats[c.o] || {}).uid) names[i] = n; delete c.k; delete c.art; }
  const seat = s => { const q = start.seats[s] || {}; return { name: q.name || '', uid: q.uid || '', deck: q.deck || '', deckName: q.deckName || '' }; }, res = await S.db.doc('uitslagen/' + key).get().catch(() => null);
  const doc = { v: 1, game: d.game, ts: d.ts, end: d.end, n: fin.turn.n, w: d.w, why: d.why, keep: d.keep, solo: !!start.solo, ...(start.match ? { match: start.match, no: start.no } : {}), ...(start.draft ? { draft: start.draft } : {}), gap: gap ? 1 : 0, steps: e.length, turns: turns.join('/'), rv: fin.rv || {}, seats: { a: seat('a'), b: seat('b') }, d: await recPack({ s: start, k: names, e, tabs }) };
  const now = (await recDoc(key).get()).data(); if (!now || now.fin !== d.fin) return !now;   // somebody else did this in the meantime, or the game goes on after all
  await S.db.doc('replays/' + key).set(doc);
  if (res && res.exists) await S.db.doc('uitslagen/' + key).update({ turns: doc.turns }).catch(() => {});
  await recDoc(key).delete(); for (const x of snap.docs) await S.db.doc(`opnames/${key}/delen/${x.id}`).delete().catch(() => {});
  return true;
}
async function recResume(g, id) {   // the game goes on after all: the replay becomes a recording again. g: the game, for the names that aren't in the replay
  if (!g || !g.rec) return; const key = resId(id, g);
  try {
    if ((await recDoc(key).get()).exists) { await recDoc(key).update({ fin: null, end: null }); return; }
    const s = await S.db.doc('replays/' + key).get(); if (!s.exists) return; const r = s.data(), o = await recUnpack(r.d);
    for (const [i, c] of Object.entries(o.s.cards)) { const [k, art] = o.k[i] || [(g.cards[i] || {}).k, (g.cards[i] || {}).art]; c.k = k; if (art) c.art = art; }
    await recDoc(key).set({ game: r.game, ts: r.ts, st: await recPack(o.s), old: await recPack({ e: o.e, tabs: o.tabs, rv: r.rv }) }); await S.db.doc('replays/' + key).delete();
  } catch (e) { console.warn('recording', e && (e.code || e.message)); }
}
// The table of a game that ended a week ago takes more room than its replay. If that replay is complete, the table goes; the game stays in the archive, with tidy on it.
async function recTidy() {
  for (const [id, l] of Object.entries(S.lobbies || {})) {
    if (!l || l.status !== 'done' || !l.rep || l.tidy || id === S.gid || !(l.ended < Date.now() - 7 * 864e5)) continue;
    const g = (await S.db.doc('games/' + id).get()).data(), r = g && (await S.db.doc('replays/' + l.rep).get()).data();
    if (!g || g.status !== 'done' || resId(id, g) !== l.rep || !r || r.gap !== 0) continue;
    const now = (await S.db.doc('lobby/' + id).get()).data(); if (!now || now.status !== 'done' || now.rep !== l.rep) continue;   // they are playing again
    await setLobby(id, { tidy: true }); await S.db.doc('games/' + id).delete();
  }
}
// Once per visit: send what an earlier page left behind, and finish recordings nobody finished.
async function recSweep() {
  if (!S.db) return;
  try {
    for (const k of Object.keys(localStorage).filter(k => k.startsWith(REC_LS))) {
      const [key, tab] = k.slice(REC_LS.length).split('.'); if (!tab || (key === REC.key && tab === S.tab)) continue; let l = null; try { l = JSON.parse(localStorage.getItem(k)); } catch {}
      if (l && l.length && (await recDoc(key).get()).exists) await recPart(key, tab, l); localStorage.removeItem(k);
    }
    for (const x of (await S.db.collection('opnames').get()).docs) {
      const d = x.data(), old = Date.now() - 30 * 864e5;
      if (d.fin) await recFinish(x.id, Date.now() - d.end > 6e5).catch(e => console.warn('recording', x.id, e && (e.code || e.message)));
      else if (d.ts < old) { const g = (await S.db.doc('games/' + d.game).get()).data(); if (!g || g.created !== d.ts) { await recDoc(x.id).delete(); for (const y of (await S.db.collection(`opnames/${x.id}/delen`).get()).docs) await S.db.doc(`opnames/${x.id}/delen/${y.id}`).delete(); } }   // deleted without an end
    }
    await recTidy();
  } catch (e) { console.warn('recording', e && (e.code || e.message)); }
}
addEventListener('pagehide', () => { if (REC.buf.length) recSend(); });
setTimeout(recSweep, 20000);
