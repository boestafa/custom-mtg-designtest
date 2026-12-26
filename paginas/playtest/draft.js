'use strict';
/* ================= DRAFT =================
   The tab Draft. A draft is a seed, the boosters that came from it, who sits where, and the picks. The bots (bots.js) follow from those, so a page only has to
   remember picks: it can always work out the rest again. In the database a draft is drafts/<id>: seats, packs (a string per round) and p, the picks per seat.
   A booster goes on as soon as someone picked, so nobody waits for the whole table. Every page works out all seats and writes the picks that the document
   doesn't have yet; where the two differ, the document wins. */
const BTYPES = {
  signaallezer: ['Signal reader', 'Watches which colors keep coming and moves in easily'], forcer: ['Forcer', 'Settles early on a favorite color pair'],
  'rare-drafter': ['Rare drafter', 'Likes to take rares and mythics'], synergiebouwer: ['Synergy builder', 'Looks for cards that work well together'],
  beginner: ['Beginner', 'Picks erratically and thinks of the curve late']
};
const PARTNAME = { colors: 'fits its colors', archetype: 'archetype', synergy: 'synergy', need: 'needs playables', curve: 'curve', removal: 'removal', fixing: 'fixing', rarity: 'rarity', bomb: 'bomb', noise: 'whim' };
const drMe = () => S.uid || (S.name ? 'n:' + normName(S.name) : 'me'), drName = s => s.n.split(',')[0], drSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
const drPrefs = () => ({ n: 8, wn: 2, piles: 0, known: false, even: false, kind: '', rounds: 3, mix: true, bots: {}, clock: '', ...(S.prefs.draft || {}) });
function drPref(p) { S.prefs.draft = { ...drPrefs(), ...p }; store.set('mtgkit.prefs', JSON.stringify(S.prefs)); renderDraft(); }
const drBots = o => (o.mix ? [] : Object.keys(BTYPES).flatMap(t => Array(o.bots[t] || 0).fill(t)));

// ---- making a draft. o: { seed, n, rounds, bots: the types that were chosen, players: [{ p, n, look }] }
function makeDraft(o) {
  const rnd = rngFrom(o.seed), P = boosterPools(), basic = k => isBasicCard(card(k)), packs = [];
  for (let r = 0; r < o.rounds; r++) { packs.push([]); for (let s = 0; s < o.n; s++) { const b = makeBooster(rnd, P); if (!b) return null; packs[r].push(b.filter(k => !basic(k))); } }
  const rs = rngFrom(o.seed ^ 0x5bd1e995), mix = l => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rs() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; }, free = o.n - o.players.length;
  const types = [...o.bots, ...BOTS.types(rs, o.n, SET.tafel)].slice(0, free), taken = new Set(o.players.map(p => (avOf(p.look) || {}).id)), heads = mix(avatars().filter(q => !taken.has(q.id)));
  const bots = types.map((t, i) => ({ bot: t, av: (heads[i] || {}).id || '', n: heads[i] ? heads[i].n : 'Bot ' + (i + 1) }));
  const win = o.kind === 'winston', stack = win ? packs.flat(2) : null; if (win) mix(stack);   // Winston: all boosters on one stack
  return { v: 1, ...(win ? { kind: 'winston', piles: o.piles || wiPiles(o.n), known: !!o.known, even: !!o.even } : {}), seed: o.seed, n: o.n, rounds: o.rounds, seats: mix([...o.players, ...bots]), packs: win ? [stack.join(' ')] : packs.map(r => r.map(b => b.join(' ')).join('/')), by: S.name || '', created: Date.now(), status: 'run', p: {}, clock: o.clock || '', bo: o.bo || 1 };
}
// The draft as it stands: the boosters are dealt again and every pick that is known is made again. Known picks of bots are kept too, so a draft goes on as it was after an update of the bots.
function openDraft(id, doc) {
  const win = drWin(doc), packs = doc.packs.map(r => r.split('/').map(b => b.split(' '))), all = [...new Set(packs.flat(2))].map(card), W = BOTS.world(all, SYN_PAIRS, { size: win ? drSize() : packs[0][0].length, rounds: win ? doc.rounds : packs.length });
  const prof = doc.seats.map((s, i) => { const r = rngFrom(doc.seed * 31 + i + 1); return [{ ...BOTS.profile(r, s.bot || 'signaallezer'), bot: !!s.bot || !!(doc.auto || {})[i] }, r]; }), known = drKnown(doc);
  const dr = { id, doc, g: win ? new WINSTON.Draft(W, packs[0][0], prof.map(q => q[0]), prof.map(q => q[1]), { piles: doc.piles, even: doc.even, size: drSize(), rounds: doc.rounds }) : new BOTS.Draft(W, packs, prof.map(q => q[0]), prof.map(q => q[1])), me: doc.seats.findIndex(s => s.p && s.p === drMe()), sel: null, place: {}, at: 0, seat: 0, tab: 'table', since: [], had: [] };
  if (win) dr.g.run(known, dr.me < 0 ? Infinity : 0); else dr.g.run((s, i) => known[s][i] || null); drSince(dr); return dr;
}
const drWin = d => !!d && d.kind === 'winston';
const drKnown = doc => doc.seats.map((_, i) => ((doc.p || {})[i] || '').split(' ').filter(Boolean)), drPackSize = dr => dr.doc.packs[0].split('/')[0].split(' ').length;
const drPicks = (dr, s) => dr.g.bots[s].pool.map(k => k.k), drCount = l => { const o = {}; for (const k of l) o[k] = (o[k] || 0) + 1; return o; };

const drKind = o => (o.kind === 'winston' ? { kind: o.kind, piles: o.piles || wiPiles(o.n), known: !!o.known, even: !!o.even } : {});   // what goes along from the settings
function startDraft(o) {
  const watch = o.role === 'watch'; if (!watch && S.db && S.uid === undefined) { toast('Still connecting, one moment.'); return; } if (!watch && !S.name && S.db && S.uid === null) { needName(); return; }
  const doc = makeDraft({ ...drKind(o), seed: o.seed || drSeed(), n: o.n, rounds: o.rounds, clock: watch ? '' : o.clock, bots: drBots(o), players: watch ? [] : [{ p: drMe(), n: S.name || 'You', look: { av: (avOf(myLook()) || {}).id || '' } }] });
  if (!doc) { toast('Couldn’t make legal boosters.'); return; }
  S.drHost = ''; S.dr = openDraft(watch || !canKeep() ? '' : S.db.collection('drafts').doc().id, doc); if (!watch) S.dr.deal = {}; if (S.dr.id) saveDraft(S.dr, true); renderDraft();
}
// Only the last state counts, so while one write is on its way the next ones wait and go together.
async function saveDraft(dr, first) {
  if (!dr.id || !S.db) return; if (dr.busy) { dr.again = true; return; } dr.busy = true;
  const have = drKnown(dr.doc), before = dr.doc.p, p = {}; have.forEach((l, s) => { const m = drSaid(dr, s); if (first || drAhead(dr, m, l)) p[s] = m.join(' '); });
  const now = { p, at: Date.now(), ...(dr.g.over && dr.doc.status !== 'done' ? { status: 'done', done: Date.now() } : {}), ...((dr.doc.vote || {})[dr.me] ? { vote: { [dr.me]: null } } : {}) }; dr.doc = { ...dr.doc, ...now, p: { ...dr.doc.p, ...p }, vote: { ...dr.doc.vote, ...now.vote } };
  try { const ref = S.db.doc('drafts/' + dr.id); if (first) await ref.set(clone(dr.doc)); else { await ref.update(now); if (drMulti(dr)) tellDraft(dr.id); } dr.bad = false; } catch (e) { dr.bad = true; dr.fresh = first; dr.doc = { ...dr.doc, p: before }; toast('Saving the draft failed: ' + (e && (e.message || e.code) || e)); }
  dr.busy = false; if (dr.again) { dr.again = false; saveDraft(dr, dr.bad && dr.fresh); }
}
const tellDraft = id => { if (S.room) S.room.emit('sync', { d: id }).catch(() => {}); }, drMulti = dr => dr.doc.seats.filter(s => !s.bot).length > 1;
const setDraft = (id, patch) => S.db.doc('drafts/' + id).update(patch).then(() => tellDraft(id)).catch(e => toast('That didn’t work: ' + (e && (e.message || e.code) || e)));
async function pullDraft(id) {   // a player just changed something; the subscription follows
  let s; try { s = await S.db.doc('drafts/' + id).get(); } catch { return; } const all = { ...S.drafts }; if (s.exists) all[id] = s.data(); else delete all[id]; takeDrafts(Object.entries(all));
}
// What a page knows of a seat: its picks, or for Winston its decisions. And whether that is further than what the document says.
const drSaid = (dr, s) => (drWin(dr.doc) ? dr.g.said(s) : drPicks(dr, s)), drAhead = (dr, mine, doc) => (drWin(dr.doc) ? WINSTON.far(mine, dr.doc.piles) > WINSTON.far(doc, dr.doc.piles) : mine.length > doc.length);
function takeDrafts(docs) {
  const old = (S.drafts || {})[S.tafel]; S.drafts = Object.fromEntries(docs); S.drWait = S.drWait || new Set(); let to = '';
  for (const [id, d] of Object.entries(S.drafts)) {   // tables that you sit at: follow when the draft starts
    if (d.status === 'lobby') { if (drIn(d)) S.drWait.add(id); else if (S.drWait.delete(id) && S.tafel === id) { S.tafel = ''; S.drLeft = id; toast(`${d.by} took you off the table.`); } } else if (S.drWait.delete(id) && d.seats) { if (d.seats.some(s => s.p === drMe())) to = id; else toast('The draft started without you: the table was full.'); }
  }
  if (S.tafel && (S.drafts[S.tafel] || {}).status !== 'lobby') { if (!S.drafts[S.tafel]) toast('This table was closed.'); S.tafel = ''; }
  const T = S.drafts[S.tafel]; if (T && old && T.host === drMe() && S.view !== 'draft') for (const [k, q] of drWho(T)) if (q.p !== drMe() && !(old.who || {})[k]) toast(`${q.n} joined your draft table.`);
  if (to && !(S.dr && !S.dr.g.over && S.dr.me >= 0)) { S.dr = openDraft(to, S.drafts[to]); S.dr.deal = {}; if (S.view !== 'game' && S.view !== 'draft') return go('draft'); if (S.view === 'draft') return renderDraft(); toast('Your draft has started. You’ll find it under Draft.'); }
  if (S.dr && S.dr.id && S.drafts[S.dr.id]) syncDraft(S.drafts[S.dr.id]);
  drLists(); drCheck();
}
function drLists() {
  drBar();
  // Draw the lists again only when something in them changed, not at every pick that others make: otherwise buttons and what you type disappear under your hands.
  const all = Object.entries(S.drafts), tables = JSON.stringify([S.tafel && S.drafts[S.tafel], ...drOthers()].map(q => (Array.isArray(q) ? [q[0], { ...q[1], seen: 0 }] : q && { ...q, seen: 0 }))), mine = JSON.stringify(all.filter(([, d]) => d.seats && d.seats.some(s => s.p === drMe())).map(([id, d]) => [id, d.status, ((d.p || {})[d.seats.findIndex(s => s.p === drMe())] || '').length]));
  if (S.view === 'draft' && !S.dr && S.drSeen !== tables + mine) refreshView(); if (S.view === 'play' && S.drTabs !== tables) renderPlay(); S.drSeen = tables + mine; S.drTabs = tables;
}
// The document of the open draft changed: make the picks of the others, and show what is new.
function syncDraft(doc) {
  const dr = S.dr; if (!doc.packs) return; const known = drKnown(doc), g = dr.g, was = drState(dr);
  if (drWin(doc)) { if (wiSync(dr, doc, known)) return; }
  else if (known.some((l, s) => { const m = g.bots[s].log; return l.some((k, i) => m[i] && m[i].got !== k); })) {   // for one of the seats someone else’s pick came first
    const { g: G2, me } = openDraft(dr.id, doc); Object.assign(dr, { doc, g: G2, me, decks: null });
  } else { dr.doc = doc; doc.seats.forEach((s, i) => { g.seats[i].bot = !!s.bot || !!(doc.auto || {})[i]; }); g.run((s, i) => known[s][i] || null); }
  drSince(dr); if (dr.g.bots.some((b, s) => b.log.length > known[s].length) || dr.g.over && doc.status !== 'done') saveDraft(dr);
  const now = drState(dr); if (S.view !== 'draft') return drDot(); if (now.main !== was.main) renderDraft(); else if (now.strip !== was.strip && $('.dstrip')) $('.dstrip').replaceWith(drStrip(dr));
}
const drState = dr => (drWin(dr.doc) ? wiState(dr) : { strip: dr.g.q.map(l => l.length).join(), main: JSON.stringify([dr.g.over, dr.g.r, dr.me < 0 ? 0 : dr.g.bots[dr.me].log.length, dr.me >= 0 && dr.g.pack(dr.me) ? 1 : dr.g.q.map(l => l.length), dr.doc.vote || {}, dr.doc.auto || {}, dr.doc.skip || {}]) });
function drSince(dr) { const t = Date.now(); dr.doc.seats.forEach((_, s) => { const n = drWin(dr.doc) ? dr.g.at(s) : dr.g.pack(s) ? dr.g.bots[s].log.length + 1 : 0; if (n !== dr.had[s]) { dr.had[s] = n; dr.since[s] = t; } }); }   // since when the booster in front of each seat lies there
const drSlow = dr => { if (drWin(dr.doc)) return dr.g.wait(dr.me); const { n, r } = dr.g; let s = dr.me; for (let i = 0; i < n; i++) { s = r % 2 ? (s + 1) % n : (s + n - 1) % n; if (dr.g.pack(s)) return s; } return -1; };   // who holds the booster that comes to you first
const drIn = d => Object.values(d.who || {}).some(q => q && q.p === drMe()), drKey = p => p.replace(/[^A-Za-z0-9_-]/g, c => '_' + c.charCodeAt(0));
function drDot() { const b = $('header nav [data-view=draft]'), dr = S.dr; if (b) b.classList.toggle('wacht', !!(dr && dr.id && dr.me >= 0 && drMulti(dr) && dr.g.pack(dr.me)) || Object.values(S.lobbies || {}).some(l => { const s = l && l.duo && l.status === 'lobby' && ['a', 'b'].find(x => l.duo[x] === drMe()); return s && !l.seats[s].ready && l.seats[s === 'a' ? 'b' : 'a'].ready; })); }

// ---- time per pick. Everyone keeps their own time; if a page is gone, the others make that one pick after a little extra time.
const CLOCKS = { '': 'No limit', rustig: 'Relaxed', snel: 'Fast' }, drSecs = (clock, cards) => Math.round(clock === 'snel' ? 25 + 1.2 * (cards - 1) : 45 + 3 * (cards - 1)), drLimit = (dr, s) => drSecs(dr.doc.clock, dr.g.pack(s).length);
let DR_IDLE = 60000;   // without a clock: after this time the table can vote about someone who stays away
function drTick() {
  const dr = S.dr; if (!dr || dr.g.over || dr.me < 0) return; const g = dr.g, t = Date.now(), multi = drMulti(dr);
  if (!multi && S.view !== 'draft') { dr.since[dr.me] = t; return; }   // alone with bots the clock waits for you
  if (dr.doc.clock) {
    if (g.pack(dr.me) && !g.seats[dr.me].bot && t - dr.since[dr.me] >= drLimit(dr, dr.me) * 1000) return drTake(dr.sel);
    let late = false; g.seats.forEach((q, s) => { if (s !== dr.me && !g.over && !q.bot && g.pack(s) && t - dr.since[s] >= drLimit(dr, s) * 1000 + 12000) { g.take(s); late = true; } });
    if (late) { g.run(...(drWin(dr.doc) ? [[], 0] : [])); drSince(dr); saveDraft(dr); renderDraft(); } drClock();
  } else if (multi && !g.pack(dr.me) && $('#v-draft.on .dwt') && !$('.dwt button')) { const s = drSlow(dr); if (s >= 0 && t - dr.since[s] > DR_IDLE && !(dr.doc.vote || {})[s]) renderDraft(); }
}
setInterval(drTick, 1000);
function drClock() {
  const e = $('#v-draft .dclk'), dr = S.dr; if (!e || !dr || !dr.g.pack(dr.me)) return; const max = drLimit(dr, dr.me), left = Math.max(0, max - (Date.now() - dr.since[dr.me]) / 1000), n = Math.ceil(left);
  e.firstChild.textContent = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; e.style.setProperty('--t', left / max); e.classList.toggle('kort', left < 8);
}
// ---- a bot takes over the seat of someone who stays away, if more than half of the other players agree. vote[seat] = { [who votes]: 1 or 0 }, auto[seat] = true
const drVoters = (dr, s) => dr.doc.seats.map((_, i) => i).filter(i => i !== s && !dr.g.seats[i].bot);
function drVote(s, yes) {
  const dr = S.dr, all = drVoters(dr, s), v = { ...((dr.doc.vote || {})[s] || {}), [dr.me]: yes ? 1 : 0 }, count = x => all.filter(i => v[i] === x).length, off = { [s]: null };
  if (count(0) * 2 >= all.length) dr.since[s] = Date.now();   // it can't pass any more: ask again later
  setDraft(dr.id, count(1) * 2 > all.length ? { auto: { [s]: true }, vote: off } : count(0) * 2 >= all.length ? { vote: off } : { vote: { [s]: { [dr.me]: yes ? 1 : 0 } } });
}
const drBack = dr => setDraft(dr.id, { auto: { [dr.me]: null }, vote: { [dr.me]: null } });
function drAsk(dr) {   // what the table has to decide
  if (!dr.id || !drMulti(dr) || dr.g.over) return null; const sp = () => h('span', { class: 'sp' });
  if (dr.g.seats[dr.me].bot) return h('div', { class: 'dask' }, h('span', { text: 'A bot is picking for you.' }), sp(), h('button', { class: 'pri', onclick: () => drBack(dr) }, 'Take my seat back'));
  const q = Object.entries(dr.doc.vote || {}).find(([s, v]) => v && Object.keys(v).length && !dr.g.seats[s].bot); if (!q) return null; const s = +q[0], v = q[1], n = drVoters(dr, s).length;
  if (s === dr.me) return h('div', { class: 'dask' }, h('span', { text: 'The others are voting to give your seat to a bot. Make a choice and you keep it.' }));
  return h('div', { class: 'dask' }, h('span', { text: `Let a bot take over from ${drName(dr.doc.seats[s])}? ${Object.values(v).filter(x => x === 1).length} in favor, ${Math.floor(n / 2) + 1} needed.` }), sp(), v[dr.me] == null ? [h('button', { onclick: () => drVote(s, false) }, 'No, wait'), h('button', { class: 'pri', onclick: () => drVote(s, true) }, 'Yes')] : h('span', { class: 'mut', text: 'You voted.' }));
}

// ---- the table you sit at before the draft: { status: 'lobby', host, seen, o: the settings, who: { key: { p, n, look, t } } }
// The tab Draft begins with an overview: the tables where you can take a seat, and "Host a draft" (S.drHost = 'host', or 'watch' for a draft with only bots). Only then
// a table of your own opens. Others see it and can take a seat until you start; a bot takes each seat that is still open then. A table with only its host is there for
// others as long as that host has the page open (seen, every DR_BEAT).
const drSelf = () => ({ p: drMe(), n: S.name || 'You', look: { av: (avOf(myLook()) || {}).id || '' }, t: Date.now() }), drWho = d => Object.entries(d.who || {}).filter(q => q[1]).sort((a, b) => a[1].t - b[1].t);
const DR_BEAT = 45000, drAge = d => Date.now() - (d.seen || d.created || 0), drAlive = d => d.status === 'lobby' && !!d.o && drAge(d) < (drWho(d).length > 1 ? 36e5 : DR_BEAT * 3 + 15000);
const drOptions = o => ({ n: o.n, rounds: o.rounds, mix: o.mix, bots: o.bots, clock: o.clock, bo: o.bo || 1, kind: o.kind || '', piles: o.piles || 0, known: !!o.known, even: !!o.even });
const drHome1 = () => { const o = drPrefs(); return drWin(o) ? { ...o, n: o.wn } : o; }, drMayHost = () => canKeep() && !S.drNo && !!S.drafts && (S.uid ? !!S.acc : !!S.name);
const drForget = id => { if (S.tafel === id) S.tafel = ''; if (S.drWait) S.drWait.delete(id); const all = { ...S.drafts }; delete all[id]; S.drafts = all; };
async function drSit() {   // to the table where you already sit, or to a new one if you host
  if (S.tafel || S.dr || S.view !== 'draft' || S.drOpens || !drMayHost()) return;
  const l = Object.entries(S.drafts).filter(([id, d]) => d.status === 'lobby' && id !== S.drLeft).sort((a, b) => b[1].created - a[1].created), at = l.find(([, d]) => d.host !== drMe() && drIn(d) && drAlive(d)), own = l.find(([, d]) => d.host === drMe() && d.o);
  if (at || own && drAge(own[1]) < 18e5) { S.tafel = (at || own)[0]; drBeat(); return refreshView(); }
  if (S.drHost !== 'host') return;
  S.drOpens = true; const id = S.db.collection('drafts').doc().id, p = drMe(), t = Date.now(), d = { v: 1, status: 'lobby', by: S.name || '', host: p, created: t, seen: t, o: drOptions(drHome1()), who: { [drKey(p)]: drSelf() } };
  try { if (own) { drForget(own[0]); await S.db.doc('drafts/' + own[0]).delete(); } await S.db.doc('drafts/' + id).set(d); } catch (e) { S.drNo = true; S.drOpens = false; return; }   // you may look here but not write: then you draft with bots
  S.drOpens = false; tellDraft(id); if (S.dr || S.drHost !== 'host' || S.tafel || !drMayHost()) return S.db.doc('drafts/' + id).delete().catch(() => {});
  const o = drOptions(drHome1()); if (JSON.stringify(o) !== JSON.stringify(d.o)) { d.o = o; setDraft(id, { o }); }   // you already changed a setting while the table was being opened
  S.tafel = id; S.drHost = ''; takeDrafts(Object.entries({ ...S.drafts, [id]: d })); if (!S.dr && S.view === 'draft') refreshView();
}
function drBeat() { const d = (S.drafts || {})[S.tafel]; if (!d || d.status !== 'lobby' || d.host !== drMe() || drAge(d) < DR_BEAT) return; const seen = Date.now(); S.drafts[S.tafel] = { ...d, seen }; S.db.doc('drafts/' + S.tafel).update({ seen }).catch(() => {}); }
setInterval(() => { drBeat(); drSit(); if (S.drafts) drLists(); }, 5000);   // a table that was left alone disappears by itself
document.addEventListener('visibilitychange', drBeat);
// Away from a table. Your own table goes to the next player, or is closed when nobody else sits there.
async function drStand(id = S.tafel) {
  S.drHost = '';
  const d = (S.drafts || {})[id], me = drKey(drMe()); if (!d || d.status !== 'lobby') { S.tafel = ''; return; } const next = drWho(d).find(([, q]) => q.p !== drMe()); drForget(id);
  if (d.host === drMe() && !next) return S.db.doc('drafts/' + id).delete().then(() => tellDraft(id)).catch(() => {});
  S.drLeft = id; return setDraft(id, { who: { [me]: null }, ...(d.host === drMe() ? { host: next[1].p, by: next[1].n, seen: Date.now(), call: null } : {}) });
}
function drSet(p) {   // a setting: for your table, and for the next time
  const id = S.tafel, T = id && S.drafts[id]; if (T) { S.drafts[id] = { ...T, o: { ...T.o, ...p } }; setDraft(id, { o: p }); }
  const { n, ...q } = p, kind = p.kind ?? (T ? T.o.kind : drPrefs().kind); drPref({ ...q, ...(n ? { [kind === 'winston' ? 'wn' : 'n']: n } : {}) });
}
function toTable(id) { S.tafel = id; if (S.dr && (S.dr.g.over || S.dr.me < 0)) S.dr = null; if (S.view !== 'draft') go('draft'); else renderDraft(); }
async function joinTable(id) {
  if (needName()) return; const d = (S.drafts || {})[id]; if (!d || d.status !== 'lobby') return; if (S.tafel !== id) drStand();
  S.drLeft = ''; S.tafel = id; const me = drSelf(); S.drafts = { ...S.drafts, [id]: { ...d, who: { ...d.who, [drKey(me.p)]: me } } }; await setDraft(id, { who: { [drKey(me.p)]: me } }); if ((S.drafts[id] || {}).status === 'lobby') toTable(id);
}
// Start: everyone who sits at the table is asked first (call: when, and the code of the boosters). Whoever is ready stands in ok with that same moment, so an answer to
// an earlier start doesn't count. The page of the host begins the draft once nobody is missing.
const DR_CALL = 6e5, drCalled = d => (d && d.status === 'lobby' && d.o && d.call && Date.now() - d.call.t < DR_CALL ? d.call.t : 0), drOk = (d, key) => (d.ok || {})[key] === d.call.t;
const drPlays = d => drWho(d).slice(0, d.o.n), drWaits = d => (drCalled(d) ? drPlays(d).filter(([key]) => !drOk(d, key)) : []), drNames = l => { const n = l.map(([, q]) => q.n); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || ''; };
const drPatch = (id, p, local = {}) => { S.drafts = { ...S.drafts, [id]: { ...S.drafts[id], ...p, ...local } }; drLists(); return setDraft(id, p); };
function startTable(id) {
  const d = S.drafts[id], t = Date.now(), me = drKey(drMe()); if (drPlays(d).length < 2) { drStand(id); return startDraft({ ...d.o, seed: d.o.seed }); }   // nobody took a seat: just you and bots, without waiting for the database
  drPatch(id, { call: { t, seed: d.o.seed || 0 }, ok: { [me]: t } });
}
function drSayReady(id) { const d = S.drafts[id], me = drKey(drMe()); if (drCalled(d)) drPatch(id, { ok: { [me]: d.call.t } }, { ok: { ...d.ok, [me]: d.call.t } }); }
function drCheck() {   // the host's page, at every change: is everyone ready?
  const q = Object.entries(S.drafts).find(([, d]) => d.host === drMe() && drCalled(d) && !drWaits(d).length); if (!q || S.drBusy) return;
  if (drPlays(q[1]).length < 2) { drPatch(q[0], { call: null }); toast('Nobody else is at the table anymore.'); } else drDeal(q[0]);
}
async function drDeal(id) {   // begin with everyone who is ready
  const d = S.drafts[id], o = d.o, l = drPlays(d).filter(([key]) => drOk(d, key)), out = drWaits(d); if (S.drBusy) return; S.drBusy = id;
  try {
    if (l.length < 2) { await setDraft(id, { who: Object.fromEntries(out.map(([key]) => [key, null])) }); drForget(id); S.db.doc('drafts/' + id).delete().then(() => tellDraft(id)).catch(() => {}); return startDraft({ ...o, seed: d.call.seed }); }
    const players = l.map(([, q]) => ({ p: q.p, n: q.n, look: q.look || {} })), doc = makeDraft({ ...drKind(o), seed: d.call.seed || drSeed(), n: o.n, rounds: o.rounds, clock: o.clock, bo: o.bo, bots: drBots(o), players });
    if (!doc) { toast('Couldn’t make legal boosters.'); drPatch(id, { call: null }); return; } await setDraft(id, { ...doc, at: Date.now(), o: null, who: null, call: null, ok: null });
  } finally { S.drBusy = ''; }
}
function drPrompt() {   // the question itself, on every page and also during a game: it lies on top and holds nothing up
  const me = drKey(drMe()), q = Object.entries(S.drafts || {}).find(([, d]) => drWaits(d).some(([key]) => key === me)), old = $('#drklaar'), sig = q ? q[0] + q[1].call.t + q[1].by : ''; if ((old ? old.sig : '') === sig) return;
  if (old) old.remove(); document.title = (q ? 'Ready? · ' : '') + (SET.app || 'Playtest'); if (!q) return; const [id, d] = q;
  const e = h('div', { id: 'drklaar', role: 'alert' }, h('b', { text: `${d.by} is starting the draft` }), h('span', { text: `${drKindName(d)}. It begins when everyone is ready.` }), h('div', { class: 'row' }, h('button', { class: 'tkk', onclick: () => drSayReady(id) }, 'I’m ready'), h('button', { class: 'ghost', onclick: () => { drStand(id); drLists(); refreshIf('draft'); } }, 'Leave table')));
  e.sig = sig; document.body.append(e);
}
async function closeTable(id) { if (!await confirmBox('Close the table', 'Close this table? The draft hasn’t started yet.')) return; drForget(id); await S.db.doc('drafts/' + id).delete().catch(e => toast('Closing failed: ' + (e.message || e.code))); tellDraft(id); renderView(); }
function leaveTable(id) { drStand(id); renderDraft(); }
function drHosting(how) { S.drHost = how; renderDraft(); }
const drOthers = () => Object.entries(S.drafts || {}).filter(([, d]) => drAlive(d)).sort((a, b) => drIn(b[1]) - drIn(a[1]) || b[1].created - a[1].created);   // your own seat first
const drKindName = d => (drWin(d.o) ? 'Winston draft' : 'Booster draft'), drTitle = d => (d.host === drMe() ? 'Your table' : `${d.by}’s table`), drToSeat = id => (drIn(S.drafts[id]) ? toTable(id) : joinTable(id));
const drReadyTables = () => drOthers().filter(([, d]) => drIn(d) || drWho(d).length < d.o.n);   // where you sit or can still sit
const drChair = () => svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: 'M6 2h2.6v9.5H18V22h-2.6v-6.5H8.6V22H6z', fill: 'currentColor' }));
function drCard([id, d]) {   // a table that is ready, at the top of the tab Play and in the overview of Draft: the one thing to do now, so it doesn't look like any other button
  const w = drWho(d).slice(0, d.o.n), me = drIn(d), free = d.o.n - w.length;
  return h('div', { class: 'tkaart', style: `--n:${d.o.n}` }, h('div', { class: 'tkt' }, h('b', { text: drTitle(d) }), h('span', { text: drKindName(d) }), S.owner === true && !me ? h('button', { class: 'ghost sm', onclick: () => closeTable(id) }, 'Close') : null),
    h('div', { class: 'tks', role: 'img', 'aria-label': `${w.map(q => q[1].n).join(', ')}; ${many(free, 'open seat')}` }, w.map(([, q]) => h('span', { title: q.n }, avThumb(q.p === drMe() ? myLook() : q.look))), Array.from({ length: free }, () => h('i'))),
    h('button', { class: 'tkk', disabled: !me && !free, onclick: () => drToSeat(id) }, me || free ? drChair() : null, me ? 'Back to your seat' : free ? 'Take a seat' : 'Full'));
}
// On the other pages the same table is a bar at the bottom (on a phone right above the tabs). Not on the page Draft itself, and not during a game or a draft.
function drBar() {
  drPrompt();
  const old = $('#tafelbalk'), off = S.view === 'game' || S.view === 'draft' || S.dr && !S.dr.g.over && S.dr.me >= 0 && !S.dr.log, q = off || !S.drafts ? null : drReadyTables().find(([id, d]) => drIn(d) || id !== S.drHush);
  const [id, d] = q || [], w = d ? drWho(d) : [], me = d && drIn(d), who = d && (w.find(([, x]) => x.p === d.host) || w[0])[1], free = d ? d.o.n - w.length : 0, waits = me ? drNames(drWaits(d)) : '', sig = d ? JSON.stringify([id, d.host, d.by, d.o, w, waits]) : '';
  document.body.classList.toggle('metbalk', !!d); if ((old ? old.sig : '') === sig) return; if (old) old.remove(); if (!d) return;
  const e = h('div', { id: 'tafelbalk', role: 'status' }, h('div', { class: 'tbb' }, avThumb(who.p === drMe() ? myLook() : who.look), h('div', { class: 'tbt' }, h('b', { text: me ? (d.host === drMe() ? (free ? 'Your table is open' : 'Your table is full') : `You’re at ${d.by}’s table`) : `${d.by}’s table is open` }), h('small', { text: waits ? `Waiting for ${waits}` : `${drKindName(d)} · ${free ? many(free, 'open seat') : 'every seat is taken'}` })),
    h('button', { class: 'tbk', onclick: () => drToSeat(id) }, me ? 'Go back' : 'Join'), me ? null : h('button', { class: 'tbx', 'aria-label': 'Hide this table', title: 'Hide this table', onclick: () => { S.drHush = id; drBar(); } }, '✕')));
  e.sig = sig; $('main').after(e);
}
function drTables() {   // at the top of the tab Play
  const l = drReadyTables(); return l.length ? h('div', { class: 'tkn' }, l.map(drCard)) : null;
}

function drTake(k) {
  const dr = S.dr, g = dr.g; if (drWin(dr.doc)) return wiAct(dr, null); if (g.over || g.seats[dr.me].bot || !g.take(dr.me, k)) return; hidePeek(); g.run(); drSince(dr); dr.sel = null; dr.moved = true; if (g.over) dr.lade = false;
  saveDraft(dr, dr.bad && dr.fresh); renderDraft();
}
// ---- the deck of a seat: what a bot plays, or the newest deck that you built from this draft
function drDeck(dr, s) {
  const c = dr.decks = dr.decks || {}; if (!dr.doc.seats[s].bot) { const l = s === dr.me ? drMine(dr) : []; return l.length ? { cards: l[0][1].cards, id: l[0][0] } : null; } if (c[s]) return c[s];
  const d = dr.g.bots[s].deck(), P = [...d.base + d.splash], val = new Map(), l = d.spells.map(card), pairs = P.length > 1 ? P.flatMap((a, i) => P.slice(i + 1).map(b => a + b)) : [P[0] + P[0]];
  for (const x of l) val.set(x.k, Math.max(...pairs.map(p => cardValue(x, p)))); const cards = drCount([...d.spells, ...d.lands]);
  basicsFor(l, P, 40 - l.length - d.lands.length).forEach(([x, n]) => { cards['basic_' + x] = n; });
  return c[s] = { cards, cols: canonCols(P), splash: d.splash, score: score10(deckScore(l, val).total + CURVE_BONUS - 3 * d.short) };
}
const canonCols = P => [...'WUBRG'].filter(c => P.includes(c)).join('');
function basicsFor(spells, P, n) {   // basic lands by the colored mana symbols, every color at least two
  const w = Object.fromEntries(P.map(c => [c, .01])); for (const c of spells) for (const s of costSyms(c.c)) { const cs = s.split('/').filter(x => x in w); for (const x of cs) w[x] += 1 / cs.length; }
  const tot = P.reduce((a, c) => a + w[c], 0), l = P.map(c => [c, Math.max(Math.min(2, Math.floor(n / P.length)), Math.round(n * w[c] / tot))]).sort((a, b) => b[1] - a[1]); l[0][1] += n - l.reduce((a, q) => a + q[1], 0); return l;
}
const drMine = dr => Object.entries(S.decks || {}).filter(([, d]) => d.pool && d.seed === dr.doc.seed && d.draft && (!dr.id || d.draft === dr.id)).sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0));
async function buildMine() {   // the builder of Sealed, with the picks as the pool
  const dr = S.dr, have = drMine(dr)[0]; if (S.view === 'sealed') return; if (S.bufs && S.bufs.sealed && S.bufs.sealed.deck && S.bufs.sealed.deck.wait) await flushSealed(S.bufs.sealed.deck);
  const D = have ? deckFromDoc(...have) : { id: null, name: poolBase({ draft: 1, start: dr.doc.created }), start: dr.doc.created, cards: {}, pool: drCount(drPicks(dr, dr.me)), packs: [], seed: dr.doc.seed, draft: dr.id || 'los', place: { ...dr.place } };
  S.bufs = { ...S.bufs, sealed: { deck: D, dirty: !have } }; S.slv = S.cmp = S.open = null; go('sealed');
}
async function openLog(D) {   // from the builder back to the draft that this pool comes from
  if (S.dr && S.dr.doc.seed === D.seed && (S.dr.id || 'los') === D.draft) return go('draft');
  let d = (S.drafts || {})[D.draft]; if (!d && S.db) try { const s = await S.db.doc('drafts/' + D.draft).get(); if (s.exists) d = s.data(); } catch {}
  if (!d) { toast('This draft wasn’t kept.'); return; } S.dr = openDraft(D.draft, d); go('draft');
}
async function keepBot(s) {
  const dr = S.dr, q = dr.doc.seats[s]; if (!canKeep()) { if (!needName()) toast('Decks can be saved once the database is connected.'); return; }
  try { await deckRef(S.db.collection('decks').doc().id).set({ name: `${drName(q)} (draft bot)`, by: S.name || '', cards: { ...drDeck(dr, s).cards }, updated: Date.now(), made: Date.now() }); toast('Saved with your decks. You can play it from the tab Play.'); } catch (e) { toast('Saving failed: ' + (e.message || e.code)); }
}

// ================= the screens =================
function renderDraft() {
  const v = $('#v-draft'), dr = S.dr; drDot(); if (!v || !BUNDLE.length) return; clearInterval(S.drPlay); S.drPlay = 0;
  if (dr && dr.me < 0 && !dr.doc.seats.every(s => s.bot)) { dr.me = dr.doc.seats.findIndex(s => s.p === drMe()); }
  if (dr && dr.deal && drSpread(v, dr)) return;
  const mode = !dr ? 'home' : dr.log || dr.me < 0 ? 'log' : dr.g.over ? 'end' : 'pick'; v.className = v.className.replace(/ ?\bdr-\w+/g, '') + ' dr-' + mode;
  const win = dr && drWin(dr.doc); ({ home: S.tafel || S.drHost ? drHome : drOver, log: win ? wiLog : drLog, end: drEnd, pick: win ? wiPick : drPick })[mode](v, dr); if (mode === 'home') drSit();
}
const drSeg = (l, now, fn, label) => h('div', { class: 'dseg', role: 'group', 'aria-label': label }, l.map(([id, t, tip]) => h('button', { class: id === now ? 'on' : '', 'aria-pressed': String(id === now), title: tip, onclick: () => fn(id) }, t)));
const drField = (t, ...k) => h('div', { class: 'dfld' }, h('span', { text: t }), ...k), drFace = (s, look) => avThumb(s.bot ? { av: s.av } : look || s.look);
// seats around the table; the first one sits at the bottom, the others follow clockwise
function drTable(seats, mid) {
  return h('div', { class: 'dtw' }, h('div', { class: 'dtafel' }, h('div', { class: 'dmid' }, mid), seats.map((s, i) => { const t = Math.PI / 2 + i * 2 * Math.PI / seats.length; return h(s.fn ? 'button' : 'div', { class: 'dst' + (s.on ? ' on' : s.open ? ' vrij' : '') + (s.ok ? ' klaar' : ''), style: `--x:${(50 + 50 * Math.cos(t)).toFixed(1)}%;--y:${(50 + 50 * Math.sin(t)).toFixed(1)}%`, onclick: s.fn, 'aria-pressed': s.fn ? String(!!s.on) : null }, s.face, h('b', { text: s.name }), s.tag ? h('span', { class: 'dtag' }, s.tag) : null); })));
}
// The draft starts: the heap on the table is dealt over the seats, for Winston onto one stack. dr.deal = { seat: how many it has }, only on a page that sees the draft begin
function drSpread(v, dr) {
  const win = drWin(dr.doc), n = dr.g.n, me = dr.me, each = dr.doc.rounds, all = n * each, at = i => (me + i) % n, q = s => $('#v-draft ' + s), end = () => { if (!dr.deal) return; dr.deal = null; dr.since = dr.since.map(() => Date.now()); if (S.dr === dr) renderDraft(); };   // the time for the first pick starts after this
  if (me < 0 || dr.g.over || dr.g.seats[me].bot || drPicks(dr, me).length) { dr.deal = null; return false; }
  const tag = k => (k ? many(k, 'booster') : '\u00a0'), land = (i, k) => { if (!dr.deal) return; if (win) { if (i < 0) { dr.deal.all = true; const e = q('.dstap'); if (e) e.classList.add('af'); } return; } dr.deal[i] = k; const e = q(`[data-deal="${i}"]`); if (e) { e.textContent = tag(k); e.parentElement.classList.add('vol'); } };
  const spots = () => { if (!q('.dhoop')) return null; const R = PK.cv.getBoundingClientRect(), box = e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2 - R.left, y: r.top + r.height / 2 - R.top, w: Math.max(40, r.width), h: Math.max(40, r.height) }; }, mid = box(q('.dhoop'));
    if (win) { const b = box(q('.dstap .ds')); return { mid, seats: [{ x: b.x, y: b.y, w: b.w * .9 }] }; }
    return { mid, seats: [...v.querySelectorAll('.dst')].map(e => { if (PHONE.matches) { const a = box(e.firstChild); return { x: a.x + a.w * .5, y: a.y + a.h * .16, w: 17 }; }
      const w = Math.max(24, Math.min(38, R.width * .04)), b = box(e), dx = R.width / 2 - b.x, dy = R.height / 2 - b.y, l = Math.hypot(dx, dy) || 1, k = Math.min((b.w * .36 + w) / Math.abs(dx / l || 1e-6), (b.h / 2 + w * 1.1) / Math.abs(dy / l || 1e-6)); return { x: b.x + dx / l * k, y: b.y + dy / l * k, w }; }) }; };
  const stage = foilDeal('deal' + dr.doc.seed + dr.doc.created, all, win ? 'The boosters go onto one stack' : 'The boosters are dealt', { seats: win ? 1 : n, each: win ? all : each, stack: win, want: (s, k) => (win || s ? null : packOf(dr.doc.seed + k + me)), spots, land }, end);
  if (!stage) { dr.deal = null; return false; }
  const seats = dr.doc.seats.map((_, i) => { const s = at(i), k = dr.deal[i]; return { face: drFace(dr.doc.seats[s], i ? null : myLook()), name: i ? drName(dr.doc.seats[s]) : 'You', tag: win ? null : h('span', { 'data-deal': i, text: tag(k) }) }; });
  const table = drTable(seats, [h('div', { class: 'dhoop' }), win ? h('div', { class: 'dstap' + (dr.deal.all ? ' af' : '') }, h('div', { class: 'ds' }, Array.from({ length: 4 }, () => rugEl(rugOf(myLook())))), h('span', { text: many(dr.doc.packs[0].split(' ').length, 'card') })) : null]); table.firstChild.append(stage);
  v.className = v.className.replace(/ ?\bdr-\w+/g, '') + ' dr-deal';
  v.put(h('div', { class: 'dhd' }, h('h2', { text: win ? 'One stack for everyone' : 'Dealing the boosters' }), h('span', { class: 'mut', text: win ? `All ${all} boosters are shuffled together.` : `${many(each, 'booster')} for every seat.` }), h('span', { class: 'sp' }), h('button', { onclick: end }, 'Skip')), table); return true;
}
// A draft of yours that isn't finished: you're still picking, or you still have a deck to build or a match to play. The last two only count for a week, so that a deck you
// never built doesn't stay in the way.
const DR_WEEK = 6048e5, drBuilt = id => Object.values(S.decks || {}).some(q => q.pool && q.draft === id && deckSize(q.cards) >= 40), drLive = ([id, d]) => d.status !== 'done' || Date.now() - (d.done || d.at || d.created) < DR_WEEK && (!drBuilt(id) || !!drNext(id, d));
function drMini(d, me, last) {   // that draft as a small table: everyone in the order they sit, you at the bottom, and in the middle your last picks or the boosters
  const n = d.seats.length, packs = Math.min(n, 5), mid = last.length ? h('div', { class: 'dfan', style: `--m:${(last.length - 1) / 2}` }, last.map((k, i) => h('span', { style: `--i:${i}` }, faceEl(k)))) : packArt().length ? packHeap(packs) : h('div', { class: 'drugs' }, Array.from({ length: 3 }, () => rugEl(null)));
  return h('div', { class: 'dmini', role: 'img', 'aria-label': 'The table: ' + d.seats.map((q, i) => (i === me ? 'you' : drName(q))).join(', ') }, mid, d.seats.map((_, j) => { const i = (me + j) % n, q = d.seats[i], t = Math.PI / 2 + j * 2 * Math.PI / n; return h('i', { class: i === me ? 'on' : '', title: i === me ? 'You' : drName(q), style: `left:${(50 + 50 * Math.cos(t)).toFixed(1)}%;top:${(50 + 50 * Math.sin(t)).toFixed(1)}%` }, drFace(q, i === me ? myLook() : null)); }));
}
function drOver(v) {   // where the tab begins: a draft you're still in, the open tables, your earlier drafts, and hosting one yourself
  S.pairSig = drOpenSig();
  const mine = Object.entries(S.drafts || {}).filter(([, d]) => d.packs && d.seats && d.seats.some(s => s.p === drMe())).sort((a, b) => (b[1].at || b[1].created) - (a[1].at || a[1].created));
  const line = q => { const d = q[1]; const i = d.seats.findIndex(s => s.p === drMe()), n = ((d.p || {})[i] || '').split(' ').filter(Boolean).length, size = d.packs[0].split('/')[0].split(' ').length; if (d.status === 'done') { const m = drNext(q[0], d); return m ? (m.st === 'play' ? 'your match is on' : `next match: ${drName(d.seats[m.foe])}`) : 'finished'; } if (drWin(d)) return `turn ${((d.p || {})[i] || '').split(' ').filter(x => +x >= 0 && x).length + 1}`; return `pack ${Math.floor(n / size) + 1}, pick ${n % size + 1}`; };
  const open = drOthers(), live = mine.filter(drLive), old = mine.filter(q => !live.includes(q)), view = ([id, d]) => { S.dr = openDraft(id, d); if (!S.dr.g.over && (d.auto || {})[S.dr.me]) drBack(S.dr); renderDraft(); };
  const drop = id => h('button', { class: 'ghost', onclick: async () => { if (await confirmBox('Delete draft', `Delete this draft? Decks you built from it stay.`)) await S.db.doc('drafts/' + id).delete().catch(e => toast('Deleting failed: ' + (e.message || e.code))); } }, 'Delete');
  const going = q => { const [id, d] = q, me = drSeat(d), foes = d.seats.filter((x, i) => i !== me && !x.bot).map(x => [0, { n: drName(x) }]), bots = d.seats.filter(x => x.bot).length, last = drWin(d) ? [] : ((d.p || {})[me] || '').split(' ').filter(k => LIB.has(k)).slice(live.length > 1 ? -3 : -5), t = line(q);
    return h('div', { class: 'dlv' }, drMini(d, me, last), h('div', { class: 'dlt' },
      h('b', { text: d.status !== 'done' ? 'You’re in a draft' : drBuilt(id) ? 'You still have a match to play' : 'Your deck isn’t finished yet' }), h('span', { text: [d.status === 'done' && !drBuilt(id) ? 'All picks are made' : t[0].toUpperCase() + t.slice(1), (drWin(d) ? 'Winston' : 'Booster draft') + ' with ' + drNames([...foes, ...(bots ? [[0, { n: many(bots, 'bot') }]] : [])])].join(' · ') }), h('small', { text: 'Started ' + day(d.at || d.created) }),
      h('div', { class: 'row' }, h('button', { class: 'pri', onclick: () => view(q) }, 'Continue'), drop(id)))); };
  const heap = foilTable(drPrefs().rounds * 2) || h('div', { class: 'drugs' }, Array.from({ length: 3 }, () => rugEl(rugOf(myLook())))), host = h('button', { class: 'pri', onclick: () => drHosting('host') }, 'Host a draft');
  v.put(h('div', { class: 'dhd' }, h('h2', { text: 'Draft' }), h('span', { class: 'mut', text: live.length > 1 ? `You have ${live.length} drafts that aren’t finished.` : live.length ? 'Pick up where you left off.' : 'Take a seat at an open draft, or host one yourself.' })),
    h('div', { class: 'dhome' + (live.length ? ' loopt' : open.length ? ' vol' : '') }, h('div', { class: 'dlk' },
      h('div', { class: 'dopn' }, h('h3', { text: 'Join an open draft' }), open.length ? h('div', { class: 'tkn' }, open.map(drCard)) : h('p', { class: 'mut', text: 'Nobody has a draft open right now. When someone hosts one, it shows up here.' })),
      old.length ? h('div', { class: 'mdks dmy' }, h('h3', { text: live.length ? 'Earlier drafts' : 'Your drafts' }), old.slice(0, 12).map(q => h('div', { class: 'mdk' }, h('div', { class: 'mdn' }, h('b', { text: (drWin(q[1]) ? 'Winston draft ' : 'Draft ') + day(q[1].created) }), h('div', { class: 'small mut', text: `${many(q[1].n, 'seat')} · ${line(q)}` })), h('div', { class: 'row' }, h('button', { onclick: () => view(q) }, 'View'), drop(q[0]))))) : null),
    h('div', { class: 'dtw kaal' }, h('div', { class: 'dtafel' }, h('div', { class: 'dmid' }, live.length ? [h('div', { class: 'dlvs' }, live.map(going))] : [
      heap, host,
      h('span', { class: 'mut', text: 'You choose the kind of draft and the seats. Others can join until you start, and bots take the seats that are still open. ' },
        h('button', { class: 'sm ghost inl', onclick: () => drHosting('watch') }, 'Watch bots draft'))]))),
      live.length ? h('div', { class: 'dkl2' }, heap, h('div', {}, host, h('button', { class: 'sm ghost', onclick: () => drHosting('watch') }, 'Watch bots draft'))) : null));
}
function drHome(v) {   // the table: your own settings, or those of the table (T) where you sit
  const id = S.tafel, T = id ? (S.drafts || {})[id] : null, who = T ? drWho(T) : [], host = !T || T.host === drMe(), put = drSet, taken = T ? who.length : 1;
  const o = { ...drHome1(), ...(T ? { kind: '', ...T.o } : {}), role: !T && S.drHost === 'watch' ? 'watch' : 'draft' }, win = drWin(o), watch = o.role === 'watch', free = Math.max(0, o.n - (watch ? 0 : taken)), chosen = drBots(o).slice(0, free), step = (now, min, max, fn, name) => h('div', { class: 'dstp' }, h('button', { 'aria-label': 'Fewer: ' + name, disabled: now <= min, onclick: () => fn(now - 1) }, '−'), h('b', { text: now }), h('button', { 'aria-label': 'More: ' + name, disabled: now >= max, onclick: () => fn(now + 1) }, '+'));
  const code = h('input', { type: 'number', id: 'drcode', placeholder: 'empty = random', value: S.drCode || '', oninput: () => { S.drCode = code.value; } }), num = () => (code.value ? parseInt(code.value, 10) >>> 0 : 0), start = () => { const seed = num(); S.drCode = ''; S.codeOpen = false; if (T) { S.drafts[id] = { ...T, o: { ...o, seed } }; startTable(id); } else startDraft({ ...o, seed }); }, asks = drCalled(T), waits = drWaits(T);
  const seatField = drField('Seats at the table', step(o.n, Math.max(2, taken), win ? 4 : 8, n => put({ n }), 'seats'));
  const set = h('fieldset', { class: 'dpn dset', disabled: !host || !!asks }, h('h3', { text: 'Settings' }), !host ? h('p', { class: 'mut', text: `${T.by} chooses these.` }) : null,
    drField('Kind of draft', drSeg([['', 'Booster draft'], ['winston', 'Winston']], o.kind || '', kind => (kind && taken > 4 ? toast('Winston is for at most four players.') : put({ kind, n: Math.max(taken, kind ? Math.min(4, drPrefs().wn) : drPrefs().n) })), 'Kind of draft'), win ? h('p', { class: 'mut', text: 'All boosters on one stack, with a few closed piles next to it. Take a pile, or leave it and look at the next one. A pile that you leave gets a card you don’t see.' }) : null),
    win ? wiFields(o, put, step, seatField) : seatField, drField('Boosters per player', drSeg([[2, '2'], [3, '3'], [4, '4']], o.rounds, rounds => put({ rounds }), 'Boosters per player')),
    drField(watch ? 'Bots' : 'Bots for open seats', drSeg([[true, 'Mixed table'], [false, 'Choose']], o.mix, mix => put({ mix }), 'Bots'), o.mix ? h('p', { class: 'mut', text: 'A mix of signal readers, forcers, a rare drafter, a synergy builder and a beginner.' + (watch ? '' : ' Who is who stays secret until the end.') })
      : [Object.entries(BTYPES).map(([t, [n, tip]]) => h('div', { class: 'dbt' }, h('span', {}, h('b', { text: n }), h('small', { text: tip })), step(o.bots[t] || 0, 0, (o.bots[t] || 0) + Math.max(0, free - drBots(o).length), x => put({ bots: { ...o.bots, [t]: x } }), n))), h('p', { class: 'mut', text: chosen.length < free ? `The other ${many(free - chosen.length, 'bot')} will be drawn.` : 'All bots are chosen.' })]),
    watch ? null : drField(win ? 'Time per pile' : 'Time per pick', drSeg(Object.entries(CLOCKS), o.clock, clock => put({ clock }), 'Time per pick'), o.clock && win ? h('p', { class: 'mut', text: `${drSecs(o.clock, 1)} seconds for a pile of one card, more for a larger pile. When time is up, a bot decides for you.` }) : o.clock ? h('p', { class: 'mut', text: `${drSecs(o.clock, drSize())} seconds for the first pick, less as the booster gets smaller. When time is up, the card you selected is taken, or else a bot picks for you.` }) : null),
    !watch ? drField('Matches after the draft', drSeg([[1, 'Best of one'], [3, 'Best of three']], +o.bo || 1, bo => put({ bo }), 'Matches after the draft'), h('p', { class: 'mut', text: 'Players are paired at random, bots don’t play. With more than two players everyone plays everyone.' })) : null,
    T && !host ? null : codeBox(code, win ? 'With the same code you get the same boosters on the stack.' : 'With the same code you draft exactly the same boosters.'));
  const seats = [...(T ? who.slice(0, o.n).map(([key, q]) => { const me = q.p === drMe(); return { face: avThumb(me ? myLook() : q.look), name: q.n, tag: asks ? (drOk(T, key) ? 'Ready' : 'Not ready yet') : me ? 'You' : 'Player', ok: asks && drOk(T, key), on: me, fn: host && !me ? async () => { if (await confirmBox('Remove from the table', `Remove ${q.n} from this table?`)) setDraft(id, { who: { [key]: null } }); } : null }; }) : watch ? [] : [{ face: avThumb(myLook()), name: S.name || 'You', tag: 'You', on: true }]), ...Array.from({ length: free }, (_, i) => (watch ? { face: h('span', { class: 'dbot', 'aria-hidden': 'true' }, rugEl(null)), name: chosen[i] ? BTYPES[chosen[i]][0] : 'Bot', tag: chosen[i] ? 'Bot' : 'Drawn' }
    : { face: h('span', { class: 'dopen', 'aria-hidden': 'true' }), name: 'Open', open: true, tag: chosen[i] ? 'or ' + BTYPES[chosen[i]][0].toLowerCase() : '' }))];
  v.put(h('div', { class: 'dhd' }, h('h2', { text: watch ? 'Watch bots draft' : host ? 'Host a draft' : `Table of ${T.by}` }), h('span', { class: 'mut', text: win ? `${o.rounds} boosters${ofSet()} each, together a stack of ${many(o.n * o.rounds * drSize(), 'card')}. Who begins is drawn at the start.` : `${o.rounds} boosters${ofSet()} each, ${drSize()} cards per booster. Where everyone sits is drawn at the start.` }), h('span', { class: 'sp' }), h('button', { class: 'ghost', onclick: () => leaveTable(id) }, taken > 1 ? 'Leave table' : 'Back')),
    h('div', { class: 'dhome' }, h('div', { class: 'dlk' }, set), drTable(seats, [
      foilTable(o.n * o.rounds) || h('div', { class: 'drugs' }, Array.from({ length: o.rounds }, () => rugEl(rugOf(myLook())))),
      ...(asks ? [h('b', { text: `Waiting for ${drNames(waits.map(([k, q]) => [k, q.p === drMe() ? { n: 'you' } : q])) || 'the boosters'}` }), h('span', { class: 'mut', text: 'The draft begins by itself when everyone is ready.' }),
        host ? h('div', { class: 'row' }, h('button', { onclick: () => drDeal(id) }, waits.length > 1 ? 'Start without them' : `Start without ${drNames(waits)}`), h('button', { class: 'ghost', onclick: () => drPatch(id, { call: null }) }, 'Cancel')) : null] : [
      h('b', { text: watch ? `${o.n} bots` : free ? many(free, 'open seat') : 'Every seat is taken' }),
      host ? h('button', { class: 'pri', onclick: start }, watch ? 'Run the draft' : 'Start the draft') : null,
      watch ? null : h('span', { class: 'mut', text: !host ? `${T.by} starts the draft.` : free ? (T ? 'Others can join now. ' : '') + 'A seat that is still open when you start gets a bot.' : '' }),
      !T && !watch && S.db && !S.drNo && (S.uid ? S.accReady && !S.acc : S.uid === null && !S.name) ? h('button', { onclick: needName }, 'Let others join…') : null])])));
}
const drSize = () => BOOSTER.reduce((a, s) => a + (s.from.every(([f]) => f === 'basic') ? 0 : s.n), 0);
const drLeave = () => { S.dr = null; renderDraft(); };

// ---- picking
function drCols(dr, l) {   // your picks in columns by mana value; you can put a card in another one
  const D = { place: dr.place }, by = {}; for (const [k, n] of Object.entries(drCount(l))) { const g = colOf(k, D); (by[g] = by[g] || []).push([k, n]); }
  return h('div', { class: 'dcols own', style: '--kol:7' }, [['1', '0–1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6+'], ['L', 'Lands']].map(([g, t]) => { const c = (by[g] || []).sort((a, b) => isCreature(card(b[0])) - isCreature(card(a[0])) || byCost(card(a[0]), card(b[0])));
    return colZone(h('div', {}, h('div', { class: 'ch', text: `${t} (${c.reduce((a, q) => a + q[1], 0)})` }), h('div', { class: 'stk' }, c.map(([k, n]) => { const e = h('div', { class: 'sc', 'data-peek': k, draggable: 'true' }, faceEl(k), n > 1 ? h('span', { class: 'xn', text: '×' + n }) : null); e.ondragstart = ev => { ev.dataTransfer.setData('text/plain', 'deck:' + k); ev.dataTransfer.effectAllowed = 'move'; }; return e; }))), g); }));
}
function drPlace(k, g) { const dr = S.dr; if (!dr) return; dr.place = { ...dr.place }; if (g === homeCol(card(k))) delete dr.place[k]; else dr.place[k] = g; renderDraft(); }
function drStrip(dr) {   // who sits next to you, which way the boosters go, and where they pile up
  const g = dr.g, n = g.n, me = dr.me, ids = Array.from({ length: n }, (_, i) => (me - Math.floor((n - 1) / 2) + i + 2 * n) % n), wait = s => (drMulti(dr) && !g.over ? g.q[s].length : 0);
  return h('div', { class: 'dstrip' }, ids.flatMap((s, i) => [i ? h('i', { 'aria-hidden': 'true', text: g.r % 2 ? '←' : '→' }) : null, h('div', { class: s === me ? 'on' : '' }, drFace(dr.doc.seats[s], s === me ? myLook() : null), wait(s) ? h('b', { class: 'dbdg', title: many(wait(s), 'booster') + ' waiting', text: wait(s) }) : null, h('span', { text: s === me ? 'You' : drName(dr.doc.seats[s]) }))]));
}
function drWaiting(dr) {   // no booster in front of you
  const s = drSlow(dr), g = dr.g, ready = drPicks(dr, dr.me).length === dr.doc.packs.length * drPackSize(dr), q = s < 0 ? null : dr.doc.seats[s], n = q ? g.q[s].length : 0, idle = q && !dr.doc.clock && !g.seats[dr.me].bot && !(dr.doc.vote || {})[s] && Date.now() - dr.since[s] > DR_IDLE;
  return h('div', { class: 'dwt' }, q ? drFace(q) : null, h('b', { text: ready ? 'That was your last pick' : q ? `Waiting for ${drName(q)}` : 'Waiting for a booster' }), h('span', { class: 'mut', text: ready ? drMulti(dr) ? 'The others are still drafting. You can already build your deck; the pairings are drawn when everyone is done.' : '' : q && n > 1 ? `${drName(q)} has ${n} boosters waiting.` : 'The next booster comes to you as soon as there is a pick.' }),
    ready ? h('button', { class: 'pri', onclick: buildMine }, drMine(dr).length ? 'Open my deck' : 'Build my deck') : null, idle ? h('button', { onclick: () => drVote(s, true) }, drVoters(dr, s).length > 1 ? `Vote to give the seat of ${drName(q)} to a bot` : `Give the seat of ${drName(q)} to a bot`) : null);
}
function drPick(v, dr) {
  const g = dr.g, me = dr.me, pack = packSort((g.pack(me) || []).map(k => k.k)), n = g.n, right = g.r % 2, mine = drPicks(dr, me), phone = PHONE.matches; if (!pack.includes(dr.sel)) dr.sel = null;
  const strip = drStrip(dr);
  const take = h('button', { class: 'pri dtake', disabled: !dr.sel, onclick: () => dr.sel && drTake(dr.sel) }, dr.sel ? 'Take ' + card(dr.sel).n : 'Choose a card'), old = v.querySelector('.dpick'), top = old && !dr.moved ? old.scrollTop : 0;
  const sel = k => { dr.sel = k; for (const e of grid.children) { e.classList.toggle('sel', e.dataset.peek === k); e.setAttribute('aria-pressed', String(e.dataset.peek === k)); } take.disabled = false; take.textContent = 'Take ' + card(k).n; };
  const grid = h('div', { class: 'dpack' + (dr.moved ? ' new' : '') }, pack.map((k, i) => h('div', { role: 'button', tabindex: '0', class: 'dk' + (k === dr.sel ? ' sel' : ''), style: `--i:${i}`, 'data-peek': k, 'aria-pressed': String(k === dr.sel), 'aria-label': card(k).n, onclick: () => sel(k), onkeydown: e => { if (e.key === ' ' || e.key === 'Enter' && dr.sel !== k) { e.preventDefault(); e.stopPropagation(); sel(k); } }, ondblclick: () => drTake(k) }, faceEl(k)))); dr.moved = false;
  const head = h('div', { class: 'dhd' }, h('div', {}, h('h2', { text: `Pack ${g.r + 1} · pick ${Math.min(drPackSize(dr), g.pi(me))}` }), h('span', { class: 'mut', text: n > 2 ? `Passing to the ${right ? 'right' : 'left'}` : `${many(pack.length, 'card')} left in this booster` })), phone ? h('span', { class: 'sp' }) : strip, dr.doc.clock && pack.length ? h('div', { class: 'dclk', role: 'timer' }, h('span'), h('i')) : null, h('button', { class: 'ghost', title: S.dr.id ? 'The draft stays with your drafts' : null, onclick: async () => { if (dr.id || await confirmBox('Leave the draft', 'This draft isn’t saved. Leave anyway?')) drLeave(); } }, 'Leave'));
  // a new round: your booster tears open first (dr.torn = the rounds where that is done)
  const torn = dr.torn = dr.torn || {}, tear = pack.length && !g.seats[me].bot && g.pi(me) === 1 && !torn[g.r] ? foilOpen(`draft${dr.doc.seed}-${g.r}`, 0, packOf(dr.doc.seed + g.r + me), pack.length, () => { torn[g.r] = 1; if (S.dr === dr) { dr.moved = true; renderDraft(); } }) : null; if (pack.length && !tear) torn[g.r] = 1;
  const ask = drAsk(dr), cloth = h('div', { class: 'dpick' }, tear || (pack.length && !g.seats[me].bot ? grid : drWaiting(dr))), title = [h('b', { text: 'Your picks' }), h('span', { class: 'mut', text: many(mine.length, 'card') })];
  if (phone) { const bar = h('button', { class: 'dbar', 'aria-expanded': String(!!dr.lade), onclick: () => { dr.lade = !dr.lade; renderDraft(); } }, title); v.put(head, ask, cloth, h('div', { class: 'dlade' + (dr.lade ? ' open' : '') }, dr.lade || !pack.length ? null : take, bar, dr.lade ? [drCols(dr, mine), h('p', { class: 'mut', text: 'Slide a card sideways to put it in another column. Hold it to see it large.' })] : null)); }
  else v.put(head, ask, cloth, h('div', { class: 'dhd' }, title, h('span', { class: 'mut', text: mine.length ? 'Drag them to other columns if you like.' : '' }), h('span', { class: 'sp' }), pack.length ? [h('span', { class: 'mut', text: 'Double-click also takes a card' }), take] : null), h('div', { class: 'dpn dmine' }, drCols(dr, mine)));
  cloth.scrollTop = top; drFit(cloth, grid, pack.length); drClock();
}
function drFit(box, grid, n) {   // as large as the cards can be without scrolling; on a phone three next to each other
  if (PHONE.matches) return; const w = box.clientWidth - 28, H = box.clientHeight - 28, gap = 12; let best = 0; n = Math.max(n, 5);
  for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c); best = Math.max(best, Math.min((w - gap * (c - 1)) / c, (H - gap * (r - 1)) / r / 1.4)); } grid.style.setProperty('--dw', Math.floor(Math.min(230, best)) + 'px');
}
addEventListener('resize', () => { if (S.view === 'draft' && S.dr && $('#v-draft .wi')) wiFit(); const g = S.view === 'draft' && $('#v-draft .dpack'); if (g) drFit(g.parentElement, g, g.children.length); });
addEventListener('keydown', e => {
  const dr = S.dr; if (S.view !== 'draft' || !dr || modalClose || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if ($('#v-draft.dr-log') && dr.tab === 'table' && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); (drWin(dr.doc) ? wiKeys : drStep)(e.key === 'ArrowLeft' ? -1 : 1); } else if (e.key === 'Enter' && dr.sel && !drWin(dr.doc) && $('#v-draft.dr-pick')) { e.preventDefault(); drTake(dr.sel); }
});

// ---- the end: who the bots were and what everyone drafted
// The picks of another player stay hidden until you have played each other after this draft.
function drShown(dr, s) {
  const q = dr.doc.seats[s]; if (q.bot || s === dr.me || dr.me < 0) return true;
  return Object.values(S.results || {}).some(r => r.ts > (dr.doc.done || 0) && r.seats && [['a', 'b'], ['b', 'a']].some(([a, b]) => drIs(r.seats[a] || {}, drMe()) && drIs(r.seats[b] || {}, q.p)));
}
const drStacks = all => h('div', { class: 'dcols', style: '--kol:7' }, [['1', '0–1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6+'], ['L', 'Lands']].map(([g, t]) => { const c = all.filter(x => homeCol(x[0]) === g).sort((a, b) => byCost(a[0], b[0])); return h('div', {}, h('div', { class: 'ch', text: `${t} (${amount(c)})` }), h('div', { class: 'stk' }, c.map(([, n, k]) => h('div', { class: 'sc', 'data-peek': k }, faceEl(k), n > 1 ? h('span', { class: 'xn', text: '×' + n }) : null)))); }));
function drPool(dr, s) { const l = drPicks(dr, s); openModal(`Picks of ${drName(dr.doc.seats[s])}`, h('div', { class: 'dshow' }, h('span', { class: 'mut', text: many(l.length, 'card') }), drStacks(Object.entries(drCount(l)).map(([k, n]) => [card(k), n, k]))), { wide: true }); }

// ---- who plays whom after the draft: drawn from the seed, only between people. With more than two players everyone meets everyone, a round at a time. A match has
// a fixed id, the one of its lobby and game, so both players end up at the same table by themselves; duo says who belongs on which seat.
const drIs = (x, p) => (x.uid ? x.uid === p : 'n:' + normName(x.name) === p);
function drPairs(id, d) {
  if (!id || !d || d.status !== 'done' || !d.seats) return []; const l = d.seats.map((s, i) => i).filter(i => d.seats[i].p && !(d.auto || {})[i]); if (l.length < 2) return [];
  const rnd = rngFrom(d.seed ^ 0x2f6e2b1), out = []; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } if (l.length % 2) l.push(-1);
  for (let r = 0; r < l.length - 1; r++) { for (let i = 0; i < l.length / 2; i++) { const a = l[i], b = l[l.length - 1 - i]; if (a >= 0 && b >= 0) out.push({ r, a, b, id: `${id}_r${r + 1}m${i + 1}` }); } l.splice(1, 0, l.pop()); }
  return out;
}
function drMatch(d, m) {   // how a match stands: open, play or done; w is the seat of the draft that won, s the score of a best of three
  if ((d.skip || {})[m.id]) return { st: 'done', skip: true, w: -1, s: '' }; const l = S.lobbies[m.id], seat = x => (x === 'a' ? m.a : x === 'b' ? m.b : -1);
  if (l && l.status !== 'done') return { st: l.status === 'play' || pastOf(l).length ? 'play' : 'open', w: -1, s: pastOf(l).length ? scoreOf(l) : '', ready: { [m.a]: !!l.seats.a.ready, [m.b]: !!l.seats.b.ready } };
  if (l) return { st: 'done', w: seat(l.w), s: isMatch(l) ? scoreOf(l) : '' };
  const n = { a: 0, b: 0 }, r = Object.entries(S.results || {}).filter(([k]) => k.startsWith(m.id + '-')); for (const [, x] of r) if (x.w) n[x.w]++;   // the game was deleted from the archive, its results stay
  return r.length ? { st: 'done', w: seat(n.a > n.b ? 'a' : n.b > n.a ? 'b' : ''), s: r.length > 1 ? `${n.a}–${n.b}` : '' } : { st: 'open', w: -1, s: '' };
}
const drSeat = d => (d.seats || []).findIndex(s => s.p && s.p === drMe()), drFoe = (m, me) => (m.a === me ? m.b : m.a);
function drTo(id) { const d = (S.drafts || {})[id]; if (d) { S.dr = openDraft(id, d); S.dr.log = false; } go('draft'); }
function drNext(id, d) { const me = drSeat(d), m = me < 0 ? null : drPairs(id, d).find(q => (q.a === me || q.b === me) && drMatch(d, q).st !== 'done'); return m ? { ...m, me, foe: drFoe(m, me), ...drMatch(d, m) } : null; }   // your next match
// Taking your seat with a deck, and saying that you're ready. Whoever does this last is the host, whose page starts the game (autoStart).
async function drReady(id, d, m, deck) {
  const D = S.decks[deck]; if (!D) return; const s = m.a === m.me ? 'a' : 'b', o = s === 'a' ? 'b' : 'a', mine = { tab: S.tab, uid: S.uid || '', name: S.name, deck, deckName: D.name || '', ready: true, look: { ...myLook(), av: (avOf(myLook()) || {}).id || '' } }, foe = d.seats[m.foe];
  const base = { title: `Draft match, round ${m.r + 1}`, created: Date.now(), status: 'lobby', bo: +d.bo || 1, solo: false, draft: id, duo: { a: d.seats[m.a].p, b: d.seats[m.b].p } }, put = { host: S.tab, hostUid: S.uid || '', seats: { [s]: mine } };
  S.klaar = S.klaar || {}; S.klaar[m.id] = put; S.wait.add(m.id);
  try { const have = await S.db.doc('lobby/' + m.id).get(); if (have.exists) await setLobby(m.id, put); else { await S.db.doc('lobby/' + m.id).set({ ...base, ...put, seats: { [s]: mine, [o]: { tab: '', uid: '', name: drName(foe), deck: '', deckName: '', ready: false } } }); tellLobby(m.id); } await pullLobby(m.id); }
  catch (e) { delete S.klaar[m.id]; toast('That didn’t work: ' + (e && (e.message || e.code) || e)); }
}
function drUnready(m) { delete (S.klaar || {})[m.id]; setLobby(m.id, { seats: { [m.a === m.me ? 'a' : 'b']: { ready: false } } }); }
function drLobbies(all) {   // called for every change of the games
  S.told = S.told || new Set();
  for (const [id, l] of Object.entries(all)) {
    if (!l || !l.duo || l.status !== 'lobby' || pastOf(l).length) continue; const s = ['a', 'b'].find(x => l.duo[x] === drMe()); if (!s) continue; const q = l.seats[s], foe = l.seats[s === 'a' ? 'b' : 'a'], put = (S.klaar || {})[id];
    if (put && !q.tab) setLobby(id, put);   // both players took their seat at the same moment and the other one came last
    else if (q.ready && q.tab !== S.tab && !S.told.has('tab' + id)) { S.told.add('tab' + id); S.wait.add(id); setLobby(id, { ...(l.host === q.tab ? { host: S.tab } : {}), seats: { [s]: { tab: S.tab } } }); }   // you reopened the page while you were waiting
    else if (foe.ready && !q.ready && !S.told.has(id)) { S.told.add(id); toast(`${foe.name} is ready to play your draft match. You’ll find it under Draft.`); }
  }
  drDot(); drPairsDraw();
}
const drPairSig = dr => JSON.stringify(drPairs(dr.id, dr.doc).map(m => drMatch(dr.doc, m)));
function drPairsDraw() { const dr = S.dr; if (S.view === 'draft' && dr && dr.g.over && $('#v-draft.dr-end') && dr.sig !== drPairSig(dr)) renderDraft(); else if (S.view === 'draft' && !dr && S.pairSig !== drOpenSig()) refreshView(); }
const drOpenSig = () => Object.entries(S.drafts || {}).map(([id, d]) => { const m = d.status === 'done' && drNext(id, d); return m ? m.id + m.st : ''; }).join();
// What you can do for your next match: build, finish, say that you're ready, or go back to the table.
function drGo(id, d, m, cls = 'pri') {
  const foe = drName(d.seats[m.foe]), have = Object.entries(S.decks || {}).filter(([, q]) => q.pool && q.draft === id).sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0)), full = have.find(([, q]) => deckSize(q.cards) >= 40), l = S.lobbies[m.id], s = m.a === m.me ? 'a' : 'b';
  if (m.st === 'play') return h('button', { class: cls, onclick: () => (l.status === 'play' && l.seats[s].tab !== S.tab ? takeSeat(m.id, s) : l.status === 'play' ? openGame(m.id) : go('play')) }, 'To the table');
  if (m.ready && m.ready[m.me]) return h('button', { onclick: () => drUnready(m) }, 'Not ready yet');
  if (!full) return S.view === 'draft' && S.dr ? h('button', { class: cls, onclick: buildMine }, have.length ? 'Finish my deck' : 'Build my deck') : null;
  return h('button', { class: cls, onclick: () => drReady(id, d, m, full[0]) }, `Ready to play ${foe}`);
}
const drSays = (d, m) => { const foe = drName(d.seats[m.foe]), r = m.ready || {}; return m.st === 'play' ? `Your match is on${m.s ? ' (' + m.s + ')' : ''}.` : r[m.me] ? `Waiting for ${foe}. The game starts by itself when you’re both ready.` : r[m.foe] ? `${foe} is ready.` : 'The game starts by itself when you’re both ready.'; };
function drPairBox(dr) {
  const id = dr.id, d = dr.doc, all = drPairs(id, d), me = dr.me; if (!all.length) return null; dr.sig = drPairSig(dr); const m = drNext(id, d), many2 = all.length > 1, face = s => drFace(d.seats[s], s === me ? myLook() : null), nm2 = s => (s === me ? 'You' : drName(d.seats[s]));
  const busy = m && m.st === 'open' && all.find(q => q.r < m.r && (q.a === m.foe || q.b === m.foe) && drMatch(d, q).st !== 'done'), wins = s => all.filter(q => drMatch(d, q).w === s).length;
  const row = q => { const x = drMatch(d, q); return h('div', { class: 'dpr' + (q.a === me || q.b === me ? ' on' : '') }, h('span', { class: x.w === q.a ? 'win' : '', text: nm2(q.a) }), h('i', { text: x.s || '–' }), h('span', { class: x.w === q.b ? 'win' : '', text: nm2(q.b) }), h('small', { class: 'mut', text: x.skip ? 'skipped' : x.st === 'play' ? 'playing' : x.st === 'open' ? '' : x.w < 0 ? 'draw' : '' }), x.st === 'play' && q.a !== me && q.b !== me && (S.lobbies[q.id] || {}).status === 'play' ? h('button', { class: 'sm', onclick: () => openGame(q.id) }, 'Watch') : null); };
  return h('div', { class: 'dpn dpair' }, m ? h('div', { class: 'dvs' }, h('div', { class: 'dfc' }, face(me), h('b', { text: 'You' })), h('i', { text: 'vs' }), h('div', { class: 'dfc' }, face(m.foe), h('b', { text: nm2(m.foe) })), h('div', { class: 'dvt' }, h('h3', { text: many2 ? `Round ${m.r + 1} of ${all[all.length - 1].r + 1}` : 'Your match' }), h('p', { class: 'mut', text: busy ? `${nm2(m.foe)} still has to play ${nm2(drFoe(busy, m.foe))} first. ${drSays(d, m)}` : drSays(d, m) })),
      h('div', { class: 'row' }, drGo(id, d, m), many2 && m.st === 'open' ? h('button', { class: 'ghost', onclick: async () => { if (await confirmBox('Skip this match', `Skip the match against ${nm2(m.foe)}? Do this only if it won’t be played.`)) setDraft(id, { skip: { [m.id]: true } }); } }, 'Skip') : null))
    : h('h3', { text: many2 ? 'All your matches are done' : drMatch(d, all[0]).w === me ? 'You won the match' : drMatch(d, all[0]).w < 0 ? 'The match is done' : `${nm2(drMatch(d, all[0]).w)} won the match` }),
    many2 ? h('div', { class: 'drds' }, [...new Set(all.map(q => q.r))].map(r => { const l = all.filter(q => q.r === r), free = d.seats.findIndex((s, i) => s.p && !(d.auto || {})[i] && !l.some(q => q.a === i || q.b === i)); return h('div', {}, h('small', { class: 'mut', text: `Round ${r + 1}` }), l.map(row), free >= 0 ? h('div', { class: 'dpr mut' }, h('span', { text: `${nm2(free)}: bye` })) : null); }),
      h('div', {}, h('small', { class: 'mut', text: 'Matches won' }), d.seats.map((s, i) => i).filter(i => all.some(q => q.a === i || q.b === i)).sort((a, b) => wins(b) - wins(a)).map(i => h('div', { class: 'dpr' + (i === me ? ' on' : '') }, h('span', { text: nm2(i) }), h('b', { text: wins(i) }))))) : null);
}
// In the builder: your deck is ready, so to the table with it.
function drPlayBtn(D, cls = '') {
  const id = D.draft, d = id && ((S.dr && S.dr.id === id && S.dr.doc) || (S.drafts || {})[id]), m = d && drNext(id, d); if (!m) return null; const foe = drName(d.seats[m.foe]), n = deckSize(D.cards);
  return h('button', { class: 'pri drplay' + cls, disabled: n < 40 && m.st === 'open', title: n < 40 ? 'Your deck needs at least 40 cards' : null, onclick: async () => {
    if (m.st === 'play') { go('draft'); return; } await flushSealed(D); if (!D.id) return toast('Your deck isn’t saved yet.'); if (!S.decks[D.id]) S.decks[D.id] = { name: D.name, cards: { ...D.cards }, pool: D.pool, draft: id, seed: D.seed, updated: Date.now() };
    if (!S.dr || S.dr.id !== id) S.dr = openDraft(id, d); S.dr.log = false; go('draft'); drReady(id, d, m, D.id);
  } }, m.st === 'play' ? 'To your match' : `Play ${foe}`);
}
const drCurve = d => copies(d.cards, c => !isLand(c)), drPips = P => h('span', { class: 'pips' }, [...P].map(pip));
function drRow(dr, s) {
  const q = dr.doc.seats[s], me = s === dr.me, open = drShown(dr, s), d = open ? drDeck(dr, s) : null, best = !open ? [] : [...new Set(d ? Object.keys(d.cards) : drPicks(dr, s))].map(card).filter(c => !isLand(c)).sort((a, b) => (+b.sc || 0) - (+a.sc || 0)).slice(0, 5);
  return h('div', { class: 'dtb' + (me ? ' on' : '') }, drFace(q, me ? myLook() : null), h('div', { class: 'dnm' }, h('b', { text: me ? 'You' : drName(q) }), h('small', { title: q.bot ? BTYPES[q.bot][1] : null, text: q.bot ? BTYPES[q.bot][0] : 'Player' })), h('span', { class: 'dcl' }, d ? drPips(d.cols || deckColors(d)) : '–'), d ? curveBars(drCurve(d)) : h('span', { class: 'mut dcv', text: me ? 'No deck yet' : '' }), h('div', { class: 'dbest' }, open ? null : h('span', { class: 'mut dhid', text: 'Hidden until you have played each other' }), best.map(c => h('span', { 'data-peek': c.k }, faceEl(c.k)))),
    h('b', { class: 'dsc', title: 'Score from 0 to 10, as in Quick deck: power, synergy and curve', text: d && d.score != null ? d.score.toFixed(1) : '–' }), h('div', { class: 'row' }, me ? h('button', { class: 'pri', onclick: buildMine }, d ? 'Open my deck' : 'Build my deck') : d ? h('button', { onclick: () => drShow(dr, s) }, 'View deck') : open ? h('button', { onclick: () => drPool(dr, s) }, 'View picks') : null));
}
const drRank = (dr, s) => (dr.doc.seats[s].bot ? drDeck(dr, s).score : 99), drRows = dr => h('div', { class: 'dpn drows' }, h('div', { class: 'dtb hd' }, ['', 'Player', 'Colors', 'Curve', 'Best cards', 'Score', ''].map(t => h('span', { text: t }))), dr.doc.seats.map((_, s) => s).sort((a, b) => (b === dr.me) - (a === dr.me) || drRank(dr, b) - drRank(dr, a)).map(s => drRow(dr, s)));
function drEnd(v, dr) {
  v.put(h('div', { class: 'dhd' }, h('h2', { text: 'The draft is done' }), h('span', { class: 'mut', text: dr.doc.seats.some(q => q.bot) ? 'Now you can see who the bots were.' : '' }), h('span', { class: 'sp' }), h('button', { onclick: () => { dr.log = true; dr.seat = dr.me; renderDraft(); } }, 'Draft log'), h('button', { onclick: drLeave }, 'All drafts'), h('button', { class: 'pri', onclick: buildMine }, drMine(dr).length ? 'Open my deck' : 'Build my deck')), drPairBox(dr), drRows(dr), codeLine('Draft code', dr.doc.seed));
}
function drShow(dr, s) {
  const q = dr.doc.seats[s], d = drDeck(dr, s), l = Object.entries(d.cards), all = l.map(([k, n]) => [card(k), n, k]), side = drPicks(dr, s).length - all.filter(x => !x[0].basic).reduce((a, x) => a + x[1], 0);
  openModal(`${drName(q)}, ${BTYPES[q.bot][0].toLowerCase()}`, h('div', { class: 'dshow' }, h('div', { class: 'row' }, drPips(d.cols), h('span', { class: 'mut', text: `${nice(d.cols)}${d.splash ? `, ${COLNAME[d.splash]} as a splash` : ''} · score ${d.score.toFixed(1)} · ${many(side, 'card')} left in the sideboard` }), h('span', { class: 'sp' }), h('button', { onclick: () => keepBot(s), title: 'So that you can play this deck yourself' }, 'Save with my decks')), drStacks(all)), { wide: true });
}

// ---- looking back: every pick of every seat, with the reasons of the bots. For a draft with only bots this is the whole screen.
function drStep(d) { const dr = S.dr, n = dr.g.bots[0].log.length, at = Math.max(0, Math.min(n - 1, dr.at + d)); if (at !== dr.at) { dr.at = at; drDraw(); } return at < n - 1; }
let drDraw = () => {};
const why = (q, all) => `power ${q.power.toFixed(1)}` + Object.entries(PARTNAME).map(([p, t]) => [t, q[p]]).filter(x => Math.abs(x[1]) >= .08).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, all ? 10 : 3).map(([t, x]) => ` · ${t} ${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`).join('');
function drLog(v, dr) {
  const g = dr.g, only = dr.me < 0, size = dr.doc.packs[0].split('/')[0].split(' ').length, total = g.bots[0].log.length, play = h('button', { onclick: () => { if (S.drPlay) { clearInterval(S.drPlay); S.drPlay = 0; } else S.drPlay = setInterval(() => { if (S.view !== 'draft' || !drStep(1)) { clearInterval(S.drPlay); S.drPlay = 0; drDraw(); } }, 900); drDraw(); } });
  const range = h('input', { type: 'range', min: 0, max: total - 1, value: dr.at, 'aria-label': 'Pick', oninput: () => { dr.at = +range.value; drDraw(); } }), table = h('div', { class: 'dleft' }), panel = h('div', { class: 'dpn dwhy' }), at = h('span', { class: 'mut' }), prev = h('button', { onclick: () => drStep(-1) }, '‹ Pick'), next = h('button', { onclick: () => drStep(1) }, 'Pick ›');
  const tabs = drSeg([['table', 'Table'], ['decks', 'Decks'], ['stats', 'Statistics']], dr.tab, t => { dr.tab = t; renderDraft(); }, 'View');
  const head = h('div', { class: 'dhd' }, h('h2', { text: only ? 'Bots only' : 'Draft log' }), dr.tab === 'table' ? at : null, h('span', { class: 'sp' }), only ? tabs : null, only ? null : h('button', { onclick: () => { dr.log = false; renderDraft(); } }, 'Back'), only ? h('button', { class: 'ghost', onclick: drLeave }, 'Settings') : null, only ? h('button', { class: 'pri', onclick: () => startDraft({ ...drPrefs(), role: 'watch' }) }, 'New draft') : null);
  if (only && dr.tab === 'stats') { v.put(head, drStats(dr)); return; }
  if (only && dr.tab === 'decks') { v.put(head, drRows(dr), codeLine('Draft code', dr.doc.seed)); return; }
  v.put(head, h('div', { class: 'dlook' }, table, panel), h('div', { class: 'dpn dctl' }, prev, play, next, range));
  drDraw = () => {
    if (!table.isConnected) return; const s = dr.seat, l = g.bots[s].log[dr.at], q = dr.doc.seats[s], r = Math.floor(dr.at / size), bot = !!q.bot, mx = Math.max(.1, l.scored[0][1]), rows = bot ? l.scored : l.scored.slice().sort((a, b) => (b[0] === l.got) - (a[0] === l.got)); let done = false;
    at.textContent = `Pack ${r + 1} · pick ${dr.at % size + 1}`; range.value = dr.at; prev.disabled = !dr.at; next.disabled = dr.at >= total - 1; play.textContent = S.drPlay ? '❚❚ Pause' : '▶ Play'; play.disabled = !S.drPlay && dr.at >= total - 1;
    table.put(drTable(dr.doc.seats.map((x, i) => { const e = g.bots[i].log[dr.at], has = i === dr.me || !drShown(dr, i) ? '' : e.main || (dr.at ? e.ref : ''); return { face: drFace(x, i === dr.me ? myLook() : null), name: i === dr.me ? 'You' : drName(x), on: i === s, fn: () => { dr.seat = i; drDraw(); }, tag: [has ? drPips(has) : null, x.bot ? BTYPES[x.bot][0] : 'Player'] }; }), [h('h3', { text: `Pack ${r + 1} · pick ${dr.at % size + 1}` }), h('span', { class: 'mut', text: `${touch ? 'Tap' : 'Click'} a seat to see its booster${dr.doc.seats.some(x => x.bot) ? ' and why it picks' : ''}. The boosters go to the ${r % 2 ? 'right' : 'left'}.` })]));
    const ev = l.events.map(e => (e[0] === 'settle' ? `settles on ${nice(e[1]).toLowerCase()}` : e[0] === 'switch' ? `moves from ${nice(e[1]).toLowerCase()} to ${nice(e[2]).toLowerCase()}` : `wants to play ${card(e[1]).n} and goes for its colors`));
    if (!drShown(dr, s)) { panel.put(h('div', { class: 'dhd' }, h('h3', { text: drName(q) })), h('p', { class: 'mut', text: `You can see what ${drName(q)} picked once you have played each other.` })); return; }
    panel.put(h('div', { class: 'dhd' }, h('h3', { text: s === dr.me ? 'You' : drName(q) }), h('span', { class: 'mut', text: `${bot ? BTYPES[q.bot][0] : 'Player'} · ${many(l.scored.length, 'card')} in this booster` })), bot && ev.length ? h('p', { class: 'dev', text: `${drName(q)} ${ev.join(', and ')}.` }) : null,
      h('div', { class: 'dlist' }, rows.map(([k, val, parts]) => { const got = k === l.got && !done; if (got) done = true; return h('div', { class: 'drd' + (got ? ' on' : '') }, h('span', { class: 'dkl', 'data-peek': k }, faceEl(k)), h('div', {}, h('b', { text: card(k).n }), bot ? h('small', { title: why(parts, true), text: why(parts) }) : got ? h('small', { text: s === dr.me ? 'Your pick' : 'Picked' }) : null), bot ? h('span', { class: 'dbal' }, h('i', { style: `width:${Math.max(3, Math.min(100, val / mx * 100))}%` })) : h('span'), h('b', { text: bot ? val.toFixed(1) : '' })); })));
  };
  drDraw();
}

// ---- many drafts with only bots, with the same settings: how early each card goes, how often it is played, and which colors people end up in
const DST = { key: '', n: 0, todo: 0, cards: {}, cols: {}, decks: 0, sort: 'at', dir: 1, r: '', c: '', all: false };
function drStatRun(dr, n) {
  const o = { n: dr.doc.n, rounds: dr.doc.rounds, bots: drBots(drPrefs()).slice(0, dr.doc.n) }, key = JSON.stringify(o); if (DST.key !== key) Object.assign(DST, { key, n: 0, cards: {}, cols: {}, decks: 0 }); DST.todo = n;
  const step = () => {   // one draft at a time, so the page stays usable
    if (DST.todo <= 0) return; if (S.view !== 'draft' || !S.dr || S.dr.tab !== 'stats') { DST.todo = 0; return; }
    const doc = makeDraft({ ...o, seed: drSeed(), players: [] }); if (!doc) { DST.todo = 0; return drStatShow(); } const d = openDraft('', doc), size = drPackSize(d);
    d.g.bots.forEach((b, s) => {
      const k = drDeck(d, s), left = { ...k.cards }, col = k.cols.replace(k.splash || '-', '') || k.cols, c = DST.cols[col] = DST.cols[col] || { n: 0, sc: 0 }; c.n++; c.sc += k.score; DST.decks++;
      b.log.forEach((l, i) => { const q = DST.cards[l.got] = DST.cards[l.got] || { n: 0, at: 0, in: 0 }; q.n++; q.at += i % size + 1; if (left[l.got] > 0) { left[l.got]--; q.in++; } });
    });
    DST.n++; DST.todo--; drStatShow(); setTimeout(step, 0);
  };
  drStatShow(); setTimeout(step, 0);
}
let drStatShow = () => {};
function drStats(dr) {
  const bar = h('div', { class: 'dpn dctl' }), cols = h('div', { class: 'dpn dcolrs' }), list = h('div', { class: 'dpn dslist' }), box = h('div', { class: 'dstb' }, cols, list); let last = 0;
  const pct = (a, b) => (a && a / b < .005 ? '<1' : Math.round(100 * a / (b || 1))) + '%', line = (P, n, max, extra) => h('div', { class: 'dcr' }, drPips(P), h('span', { class: 'dbal' }, h('i', { style: `width:${100 * n / (max || 1)}%` })), h('b', { text: pct(n, DST.decks) }), h('span', { class: 'mut', text: extra || '' }));
  drStatShow = force => {
    if (!bar.isConnected && force !== 'first') return; const busy = DST.todo > 0;
    bar.put(h('span', { text: busy ? `Draft ${DST.n + 1} of ${DST.n + DST.todo}…` : DST.n ? `${many(DST.n, 'draft')} with these settings` : 'Let the bots do many drafts to see what goes early, what is left over and which colors they play.' }), busy ? h('progress', { max: DST.n + DST.todo, value: DST.n }) : h('span', { class: 'sp' }), busy ? h('button', { onclick: () => { DST.todo = 0; drStatShow(true); } }, 'Stop') : [[50, DST.n ? '50 more' : '50 drafts'], [200, DST.n ? '200 more' : '200 drafts']].map(([n, t], i) => h('button', { class: i || DST.n ? '' : 'pri', onclick: () => drStatRun(dr, n) }, t)));
    if (busy && Date.now() - last < 1500 && force !== true) return; last = Date.now(); box.hidden = !DST.n; if (!DST.n) return;
    const P = Object.entries(DST.cols), one = [...'WUBRG'].map(c => [c, P.filter(q => q[0].includes(c)).reduce((a, q) => a + q[1].n, 0)]), m1 = Math.max(...one.map(q => q[1])), two = P.sort((a, b) => b[1].n - a[1].n), m2 = two[0][1].n;
    cols.put(h('h3', { text: 'Colors' }), h('p', { class: 'mut', text: 'Share of the decks with this color' }), one.map(([c, n]) => line(c, n, m1)), h('h3', { text: 'Color pairs' }), h('p', { class: 'mut', text: 'Share of the decks, and the average score' }), two.slice(0, 15).map(([p, q]) => line(p, q.n, m2, (q.sc / q.n).toFixed(1))));
    const val = { at: q => q.at / q.n, in: q => q.in / q.n, n: q => q.n }, rows = Object.entries(DST.cards).map(([k, q]) => [card(k), q]).filter(([c]) => (!DST.r || c.r === DST.r) && (!DST.c || (isLand(c) ? landCols(c).includes(DST.c) : (c.cols || '').includes(DST.c)))).sort((a, b) => DST.dir * (val[DST.sort](a[1]) - val[DST.sort](b[1])) || byCost(a[0], b[0]));
    const th = (k, t, tip) => h('button', { class: 'dth' + (DST.sort === k ? ' on' : ''), title: tip, 'aria-pressed': String(DST.sort === k), onclick: () => { DST.dir = DST.sort === k ? -DST.dir : k === 'at' ? 1 : -1; DST.sort = k; drStatShow(true); } }, t + (DST.sort === k ? (DST.dir > 0 ? ' ↑' : ' ↓') : ''));
    const old = list.scrollTop; list.put(h('div', { class: 'dhd' }, h('h3', { text: 'Cards' }), h('span', { class: 'sp' }), h('div', { class: 'dseg' }, [...'WUBRG'].map(c => h('button', { class: DST.c === c ? 'on' : '', 'aria-label': COLNAME[c], 'aria-pressed': String(DST.c === c), onclick: () => { DST.c = DST.c === c ? '' : c; drStatShow(true); } }, pip(c)))), drSeg([['', 'All'], ['C', 'Common'], ['U', 'Uncommon'], ['R', 'Rare'], ['M', 'Mythic']], DST.r, r => { DST.r = r; drStatShow(true); }, 'Rarity')),
      h('div', { class: 'dsr hd' }, h('span'), h('span', { class: 'mut', text: many(rows.length, 'card') }), th('at', 'Picked at', 'The average pick at which this card goes; 1 is first'), th('in', 'Played', 'How often it ends up in the deck of who took it'), th('n', 'Seen', 'How often it was in a booster')),
      rows.slice(0, DST.all ? 9999 : 60).map(([c, q]) => h('div', { class: 'dsr' }, h('span', { class: 'dkl', 'data-peek': c.k }, faceEl(c.k)), h('b', { text: c.n }), h('span', { text: val.at(q).toFixed(1) }), h('span', { text: pct(q.in, q.n) }), h('span', { class: 'mut', text: q.n }))), !DST.all && rows.length > 60 ? h('button', { onclick: () => { DST.all = true; drStatShow(true); } }, `Show all ${rows.length}`) : null); list.scrollTop = old;
  };
  drStatShow('first'); return h('div', { class: 'dstw' }, bar, box);
}
