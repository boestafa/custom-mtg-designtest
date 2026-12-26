/* Watching a recorded game again (replays/<key>, made by opname.js), the list of games under Results, and marked moments.
   A replay uses the game screen itself: S.rep is set, S.spect is true, S.gid is empty, and G is the game as it stood after step S.rep.i. Nothing is written to the game.
   A step is a change that shows something: passing priority or setting a stop goes along with the next one.
   Who may watch: the players of that game and the owner of the page, once the whole match is over. A player sees their own hand, and the other one only if that player shared it (open.<seat> in the replay). The owner sees both.
   momenten/<id> = { g: key, i: step, n: turn, seat, x: question or note, by, uid, ts, pub: 1 if everyone may see it, h: the hand of that seat (only with pub), ans: { <id>: { by, uid, x, ts } } } */
const repMine = x => ['a', 'b'].filter(s => { const q = (x.seats || {})[s] || {}; return q.uid ? q.uid === S.uid : !S.uid && !!q.name && q.name === S.name; });
const repBusy = key => Object.values(S.lobbies || {}).some(l => l && isMatch(l) && l.status !== 'done' && pastOf(l).some(q => q.g === key));   // the match goes on
const repMay = (key, x) => (S.owner === true || repMine(x).length > 0) && !repBusy(key);
const repSees = s => !!S.rep && !!S.rep.sees[s] && (s === S.persp || S.rep.both);
const REPI = { back: 'M5 4h3v16H5zM20 4v16L9 12z', prev: 'M17 4v16L6 12z', play: 'M7 4l13 8-13 8z', stop: 'M6 4h4v16H6zM14 4h4v16h-4z', next: 'M7 4v16l11-8z', on: 'M16 4h3v16h-3zM4 4v16l11-8z' };
const repIcon = p => svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: p }));

async function repOpen(key, opt = {}) {
  if (!S.db || !key) return; let r = null; toast('Loading the replay…');
  for (let i = 0; i < 8 && !r; i++) { if (i) await recWait(1500); const s = await S.db.doc('replays/' + key).get().catch(() => null); if (s && s.exists) r = s.data(); else if (!i) recFinish(key, false).catch(() => {}); }
  if (!r) { toast('There is no replay of this game (yet).'); return; }
  const m = opt.moment && opt.moment.pub ? opt.moment : null; if (!repMay(key, r) && !m) { toast(repBusy(key) ? 'You can watch this once the match is over.' : 'Only the players of this game can watch it.'); return; }
  const o = await recUnpack(r.d), names = { ...o.k }, sees = { a: false, b: false }, mine = repMine(r), locked = !repMay(key, r);
  for (const s of ['a', 'b']) {
    const u = r.seats[s].uid; sees[s] = !locked && (S.owner === true || mine.includes(s) || !!(r.open || {})[s]);
    if (sees[s] && u) try { if ((r.open || {})[s]) Object.assign(names, await recUnpack(r.open[s])); else { const d = (await S.db.doc(`geheim/${u}/potjes/${key}`).get()).data(); if (d) Object.assign(names, await recUnpack(d.d)); } } catch (e) { console.warn('replay', e && e.code); }
  }
  if (locked) { Object.assign(names, m.h ? await recUnpack(m.h) : {}); sees[m.seat] = true; }
  for (const [i, c] of Object.entries(o.s.cards)) { const n = names[i]; if (n) { c.k = n[0]; if (n[1]) c.art = n[1]; } }
  Object.assign(o.s, { solo: false }); for (const s of ['a', 'b']) o.s.seats[s].tab = '';
  // which changes show something, and what stands on the timeline
  const g = clone(o.s), steps = [{ at: -1, n: g.turn.n, act: g.turn.active, a: g.life.a, b: g.life.b, t: 0 }];
  o.e.forEach(([t, , p], at) => {
    dmerge(g, p); if (p.seats) for (const s of ['a', 'b']) g.seats[s].tab = '';
    if ((p.log && Object.values(p.log).some(Boolean)) || p.life || p.status || (p.cards && Object.values(p.cards).some(c => !c || Object.keys(c).some(k => k !== 's')))) steps.push({ at, n: g.turn.n, act: g.turn.active, a: g.life.a, b: g.life.b, t });
  });
  if (S.view === 'game' && S.gid) leaveGame();
  const from = S.rep ? S.rep.from : S.view, persp = locked ? m.seat : mine[0] || 'a'; repStop();
  S.rep = { key, r, o, steps, sees, names, both: false, i: 0, speed: 1, locked, m, from: from === 'game' ? 'res' : from };
  $('#toast').style.display = 'none'; G = null; S.gid = ''; S.spect = true; S.persp = persp; S.view = 'game'; S.pick = S.bsel = null; S.lastStep = -1; S.sideUp = false; S.chatSeen = null; CE.clear(); WRAP.clear(); hideMenu(); if (modalClose) modalClose();
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 'v-game')); document.body.classList.add('rep'); document.body.classList.toggle('replock', locked);
  buildGameSkeleton(); repBar(); let to = 0; if (opt.at != null) while (to < steps.length - 1 && steps[to + 1].at <= opt.at) to++; repShow(to); if (window.plMoved) plMoved();
}
function repClose(to) { const R = S.rep; if (!R) return; repStop(); S.rep = null; document.body.classList.remove('rep', 'replock'); $('#repbar') && $('#repbar').remove(); G = null; S.spect = false; CE.clear(); if (to !== false) go(to || R.from || 'res'); }
function repShow(i) {
  const R = S.rep; if (!R) return; i = Math.max(0, Math.min(R.steps.length - 1, i)); const at = R.steps[i].at, fwd = G && i === R.i + 1;
  if (!fwd) { G = clone(R.o.s); R.done = -1; FX.snap = null; FX.until = 0; S.lastStep = -1; S.banner = null; }
  for (let j = R.done + 1; j <= at; j++) { const p = R.o.e[j][2]; dmerge(G, p); if (p.seats) for (const s of ['a', 'b']) G.seats[s].tab = ''; }
  R.done = Math.max(R.done, at); R.i = i; renderGame(); repDraw(); const lb = $('#logbox'); if (lb) { lb.scrollTop = lb.scrollHeight; const l = lb.querySelectorAll(':scope>div'); l.length && l[l.length - 1].classList.add('nu'); }
}
function repStop() { const R = S.rep; if (R) { clearTimeout(R.timer); R.timer = 0; } }
function repPlay() {
  const R = S.rep; if (!R || R.locked) return; if (R.timer) { repStop(); return repDraw(); } if (R.i >= R.steps.length - 1) repShow(0);
  const tick = () => { const a = R.steps[R.i], b = R.steps[R.i + 1]; if (!b) { repStop(); return repDraw(); } R.timer = setTimeout(() => { if (S.rep !== R) return; repShow(R.i + 1); tick(); repDraw(); }, Math.max(FX.until - Date.now(), Math.min(1900, Math.max(450, b.t - a.t)) / R.speed)); };   // long pauses to think are skipped
  tick(); repDraw();
}
const repTurn = d => { const R = S.rep, n = R.steps[R.i].n, first = x => R.steps.findIndex(q => q.n === x); repStop(); if (d > 0) { const i = first(n + 1); repShow(i < 0 ? R.steps.length - 1 : i); } else repShow(R.i > first(n) ? first(n) : Math.max(0, first(n - 1))); };
const repStep = d => { repStop(); repShow(S.rep.i + d); };
function repBar() {
  const R = S.rep, N = R.steps.length, b = (id, t, f, c) => h('button', { 'data-r': id, class: c || '', title: t, 'aria-label': t, onclick: f }, repIcon(REPI[id]));
  if (R.locked) return repAsk();
  const T = []; for (const q of R.steps) { if (!T.length || T[T.length - 1].n !== q.n) T.push({ n: q.n, act: q.act, c: 0 }); T[T.length - 1].c++; }
  const max = Math.max(20, ...R.steps.flatMap(q => [q.a, q.b])), y = v => (47 - Math.max(0, v) / max * 42).toFixed(1), x = i => (i / Math.max(1, N - 1) * 100).toFixed(2), path = s => R.steps.map((q, i) => (i ? `H${x(i)}V` : 'M0 ') + y(q[s])).join('');
  const gr = h('div', { class: 'rgr' }, svgEl('svg', { viewBox: '0 0 100 50', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, ...['b', 'a'].map(s => svgEl('path', { class: 'l' + s, d: path(s), fill: 'none', 'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke' }))), h('div', { class: 'rst' }), h('i', { class: 'rhd' }));
  const line = h('div', { class: 'rtl', role: 'slider', tabindex: 0, 'aria-label': 'Step', 'aria-valuemin': 0, 'aria-valuemax': N - 1 }, h('div', { class: 'rtr' }, T.map(t => h('span', { class: 's' + t.act, 'data-n': t.n, style: `flex:${t.c}`, title: `Turn ${t.n}, ${R.r.seats[t.act].name}` }, String(t.n)))), gr);
  const at = e => { const q = line.getBoundingClientRect(); repStop(); repShow(Math.round((e.clientX - q.left) / q.width * (N - 1))); };
  line.addEventListener('pointerdown', e => { line.setPointerCapture(e.pointerId); at(e); }); line.addEventListener('pointermove', e => { if (e.buttons) at(e); });
  const bar = h('div', { id: 'repbar' }, h('div', { class: 'rkn' }, b('back', 'Previous turn (Shift + ←)', () => repTurn(-1)), b('prev', 'Previous step (←)', () => repStep(-1)), b('play', 'Play (space bar)', repPlay, 'pri'), b('next', 'Next step (→)', () => repStep(1)), b('on', 'Next turn (Shift + →)', () => repTurn(1)), h('button', { class: 'rsp', title: 'Speed', 'aria-label': `Speed: ${R.speed}×`, onclick: () => { R.speed = { 1: 2, 2: 4, 4: 1 }[R.speed]; repBar(); repDraw(); } }, R.speed + '×')),
    h('div', { class: 'rmid' }, line, h('div', { class: 'rle' })), h('div', { class: 'rop' }, repItems().map(([t, f, on]) => h('button', { class: on ? 'on' : '', onclick: f }, t))));
  $('#repbar') ? $('#repbar').replaceWith(bar) : document.body.append(bar);
}
// The buttons on the right; on a phone they are in the menu under the cog.
function repItems() {
  const R = S.rep; if (!R || R.locked) return []; const me = repMine(R.r)[0], shared = me && (R.r.open || {})[me], all = Object.keys(R.o.s.cards).every(i => R.names[i]);
  return [R.sees.a && R.sees.b ? [R.both ? 'Hide the other hand' : 'Show both hands', () => { R.both = !R.both; repAgain(); }, R.both] : me && R.r.seats[me].uid ? [shared ? 'Stop sharing my hand' : 'Share my hand', repShare, !!shared] : null,
    ['★ Mark this moment', repMark], R.sees.a && R.sees.b ? ['Switch sides', () => { S.persp = other(S.persp); repAgain(); }] : null, all ? ['Play on from here', repOn] : null].filter(Boolean);
}
function repAgain() { CE.clear(); buildGameSkeleton(); FX.snap = null; renderGame(); repBar(); repDraw(); }
function repDraw() {
  const R = S.rep, bar = $('#repbar'); if (!R || !bar || R.locked) return; const q = R.steps[R.i], N = R.steps.length - 1;
  bar.querySelector('.rhd').style.left = R.i / Math.max(1, N) * 100 + '%'; bar.querySelectorAll('.rtr span').forEach(e => e.classList.toggle('nu', +e.dataset.n === q.n));
  bar.querySelector('.rst').put(...momOf(R.key).map(([, m]) => { let i = 0; while (i < N && R.steps[i + 1].at <= m.i) i++; return h('b', { title: m.x || 'Marked moment', style: `left:${i / Math.max(1, N) * 100}%` }, '★'); }));
  bar.querySelector('.rle').put(...['a', 'b'].map(s => h('span', {}, h('i', { class: 'l' + s }), `${R.r.seats[s].name}: ${q[s]} life`)), h('span', { text: `Turn ${q.n}, step ${R.i} of ${N}` }), R.r.gap ? h('span', { class: 'rgap', title: 'Some changes of this game didn’t arrive, so parts of it can be wrong.', text: 'Incomplete' }) : null);
  const p = bar.querySelector('[data-r=play]'), on = !!R.timer; if (p._on !== on) { p._on = on; p.put(repIcon(on ? REPI.stop : REPI.play)); p.title = (on ? 'Pause' : 'Play') + ' (space bar)'; p.setAttribute('aria-label', on ? 'Pause' : 'Play'); }
  const l = bar.querySelector('.rtl'); l.setAttribute('aria-valuenow', R.i); l.setAttribute('aria-valuetext', `Turn ${q.n}, step ${R.i}`);
}
async function repShare() {
  const R = S.rep, me = repMine(R.r)[0], on = !(R.r.open || {})[me]; if (on && !(await confirmBox('Share my hand', 'The other player can then see your hand and library in this replay. You can stop sharing later.', 'Share'))) return;
  try { const v = on ? await recPack(Object.fromEntries(Object.entries(R.names).filter(([i]) => R.o.s.cards[i] && R.o.s.cards[i].o === me))) : null; await S.db.doc('replays/' + R.key).update({ open: { [me]: v } }); R.r = { ...R.r, open: { ...(R.r.open || {}), [me]: v } }; if (S.rep === R) { repBar(); repDraw(); } toast(on ? 'Your hand is shared.' : 'Your hand is closed again.'); }
  catch (e) { toast('That didn’t work: ' + (e.message || e.code)); }
}
async function repOn() {   // a solo game that begins with the table as it stands here
  const R = S.rep, id = rid(10), now = Date.now(), g = clone(G), seat = s => ({ tab: S.tab, uid: S.uid || '', name: R.r.seats[s].name, deck: '', deckName: R.r.seats[s].deckName || '', look: (R.o.s.seats[s] || {}).look || {} }); repStop();
  if (!(await confirmBox('Play on from here', `This starts a solo test with the table as it stands on turn ${G.turn.n}. You play both sides. The recorded game doesn’t change.`, 'Play on'))) return;
  Object.assign(g, { title: `From a replay, turn ${g.turn.n}`, solo: true, status: 'play', created: now, res: null, over: null, mg: null, rv: {}, rec: 0, bo: null, match: null, no: null, draft: null, seats: { a: seat('a'), b: seat('b') } }); g.turn.step = (g.turn.step || 0) + 1;
  for (const k of ['rec', 'bo', 'match', 'no', 'draft', 'mg', 'res', 'over']) delete g[k];
  try { await S.db.doc('games/' + id).set(g); await S.db.doc('lobby/' + id).set({ title: g.title, created: now, status: 'play', solo: true, host: S.tab, hostUid: S.uid || '', seats: Object.fromEntries(['a', 'b'].map(s => [s, { ...g.seats[s], ready: true }])) }); repClose(false); openGame(id); }
  catch (e) { toast('Starting failed: ' + (e.message || e.code)); }
}

/* ---- moments ---- */
const momOf = key => Object.entries(S.moments || {}).filter(([, m]) => m && m.g === key && (m.pub || momMine(m) || S.owner === true));
const momMine = m => m.uid ? m.uid === S.uid : !S.uid && m.by === S.name;
function repMark() {
  const R = S.rep, q = R.steps[R.i]; repStop(); const t = h('textarea', { rows: 3, maxlength: 400, placeholder: 'What would you play here?' }), pub = h('input', { type: 'checkbox' });
  const save = async e => { e.preventDefault(); const seat = S.persp, hand = Object.fromEntries(zoneOf(seat, 'hand').filter(([, c]) => c.k).map(([i, c]) => [i, c.art ? [c.k, c.art] : [c.k]]));
    try { await S.db.collection('momenten').doc().set({ g: R.key, i: q.at, n: q.n, seat, x: t.value.trim(), by: S.name || '', uid: S.uid || '', ts: Date.now(), ...(pub.checked ? { pub: 1, h: await recPack(hand) } : {}) }); close(); toast('Saved. You’ll find it under Results, Moments.'); } catch (e2) { toast('That didn’t work: ' + (e2.message || e2.code)); } };
  const close = openModal(`Turn ${q.n}`, h('form', { class: 'momf', onsubmit: save }, h('label', {}, 'Note or question', t), h('label', { class: 'momp' }, pub, h('span', { text: `Ask everyone. They see this moment with the hand of ${nm(S.persp)}, not the other hand or what happened next.` })), h('div', { class: 'row' }, h('button', { class: 'pri', type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: () => close() }, 'Cancel')))); t.focus();
}
const momWatch = (id, m) => repOpen(m.g, { at: m.i, moment: { ...m, id } });
async function momAnswer(id) {
  const x = await ask('Your answer', 'What would you play here?'); if (!x || !x.trim()) return;
  try { await S.db.doc('momenten/' + id).update({ ans: { [rid(8)]: { by: S.name || '', uid: S.uid || '', x: x.trim().slice(0, 400), ts: Date.now() } } }); } catch (e) { toast('That didn’t work: ' + (e.message || e.code)); }
}
function momAnswers(m) { return Object.values(m.ans || {}).filter(Boolean).sort((a, b) => a.ts - b.ts).map(a => h('div', { class: 'mans' }, h('b', { text: playerName({ uid: a.uid, name: a.by }) + ': ' }), a.x)); }
function repAsk() {   // somebody asked everyone: only this moment, with the question where the timeline would be
  const R = S.rep, m = (S.moments || {})[R.m.id] || R.m, bar = h('div', { id: 'repbar', class: 'ask' }, h('div', { class: 'rq' }, h('b', { text: m.x || 'What would you play here?' }), h('span', { class: 'mut', text: `${playerName({ uid: m.uid, name: m.by })}, turn ${m.n}` }), momAnswers(m)), h('div', { class: 'row' }, h('button', { class: 'pri', onclick: () => momAnswer(R.m.id) }, 'Answer'), h('button', { onclick: () => repClose() }, 'Close')));
  $('#repbar') ? $('#repbar').replaceWith(bar) : document.body.append(bar);
}
function momList() {
  const l = Object.entries(S.moments || {}).filter(([, m]) => m && (m.pub || momMine(m) || S.owner === true)).sort((a, b) => b[1].ts - a[1].ts);
  return !l.length ? h('p', { class: 'mut', text: 'No moments yet. Open a replay and choose "Mark this moment".' }) : h('div', { class: 'moms' }, l.map(([id, m]) => h('div', { class: 'mom' }, h('div', {}, h('b', { text: m.x || 'Marked moment' }), h('div', { class: 'small mut', text: [playerName({ uid: m.uid, name: m.by }), `turn ${m.n}`, day(m.ts), m.pub ? 'for everyone' : ''].filter(Boolean).join(' · ') }), momAnswers(m)),
    h('div', { class: 'row' }, h('button', { onclick: () => momWatch(id, m) }, 'Look'), m.pub ? h('button', { onclick: () => momAnswer(id) }, 'Answer') : null, momMine(m) || S.owner === true ? h('button', { class: 'sm ghost', title: 'Delete', onclick: delDoc('momenten/' + id, 'this moment') }, '✕') : null))));
}

/* ---- the list of games ---- */
const FMT = { deck: 'Constructed', sealed: 'Sealed', draft: 'Draft', winston: 'Winston' };
const fmtOf = x => ((x.seats || {}).a || {}).fmt || '';
const resCols = q => deckColors({ cards: Object.fromEntries(Object.entries(q.cards || {}).map(([k, y]) => [k, y.n || 1])) });
const FIL = { who: '', fmt: '', col: '', card: '' };
function gamesLike(res, byCard = true) {
  const has = byCard ? normName(FIL.card || '') : '';
  return res.filter(([, x]) => (!FIL.who || (FIL.who === 'me' ? repMine(x).length : ['a', 'b'].some(s => (x.seats[s].uid || x.seats[s].name) === FIL.who))) && (!FIL.fmt || fmtOf(x) === FIL.fmt) && (!FIL.col || ['a', 'b'].some(s => resCols(x.seats[s]).includes(FIL.col))) && (!has || ['a', 'b'].some(s => Object.entries(x.seats[s].cards || {}).some(([k, y]) => y.p && normName(card(k).n).includes(has)))));
}
function gamesSel(res, draw) {
  const who = {}; for (const [, x] of res) for (const s of ['a', 'b']) { const q = x.seats[s]; who[q.uid || q.name] = playerName(q); }
  const sel = (k, first, l, label) => h('select', { 'aria-label': label, onchange: e => { FIL[k] = e.target.value; draw(); } }, h('option', { value: '' }, first), l.map(([v, t]) => h('option', { value: v, selected: FIL[k] === v }, t)));
  return [sel('who', 'Everyone', [['me', 'My games'], ...Object.entries(who).filter(([k]) => k && k !== S.uid).sort((a, b) => a[1].localeCompare(b[1]))], 'Player'), sel('fmt', 'All formats', Object.entries(FMT), 'Format'), sel('col', 'All colors', [['W', 'White'], ['U', 'Blue'], ['B', 'Black'], ['R', 'Red'], ['G', 'Green']], 'Color')];
}
function gamesBar(res, draw) {
  return h('div', { class: 'row gfil' }, gamesSel(res, draw),
    h('input', { type: 'search', placeholder: 'Card that was played', 'aria-label': 'Card that was played', value: FIL.card, onchange: e => { FIL.card = e.target.value; draw(); } }));
}
function gameTable(res, all) {
  const draw = () => renderRes(), l = all ? gamesLike(res) : res, min = x => x.t0 ? Math.round((x.ts - x.t0) / 6e4) : 0, last = n => (S.moreRes || 30) < n;
  const row = ([id, x]) => {
    const sd = s => h('span', { class: 'gsd' + (x.w === s ? ' won' : '') }, avThumb((accOf(x.seats[s].uid) || {}).look || {}, s), h('span', {}, h('b', { text: playerName(x.seats[s]) }), x.w === s ? h('em', { text: 'won' }) : null, h('small', { class: 'mut', text: x.seats[s].deckName })), h('span', { class: 'gco' }, resCols(x.seats[s]).map(c => pip(c))));
    const m = ['a', 'b'].reduce((n, s) => n + (x.seats[s].mull || 0), 0), t = min(x), dur = t ? (t < 180 ? `${t} min` : `${Math.round(t / 60)} h`) : '';
    const mayDel = S.owner === true || !S.uid || ['a', 'b'].some(s => !x.seats[s].uid || x.seats[s].uid === S.uid), k = (h1, t1, s1) => h('span', { class: h1 }, h('span', { text: t1 }), s1 ? h('small', { class: 'mut', text: s1 }) : null);
    return h('div', { class: 'gmr' }, k('gwh', day(x.ts), x.w ? x.why : 'draw'), sd('a'), h('span', { class: 'gvs mut', text: 'vs' }), sd('b'), k('gfm', FMT[fmtOf(x)] || '', [x.bo ? `best of three, game ${x.no}` : '', m ? `${m} mulligan${m > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ') || (x.first ? `${playerName(x.seats[x.first])} went first` : '')), k('gtu', `${x.n} turns`, dur),
      h('span', { class: 'gbt' }, x.turns && repMay(id, x) ? h('button', { onclick: () => repOpen(id) }, '▶ Watch') : null, mayDel ? h('button', { class: 'sm ghost', title: 'Delete result', onclick: delDoc('uitslagen/' + id, 'this result') }, '✕') : null));
  };
  return [all ? gamesBar(res, draw) : null, h('div', { class: 'gml' }, l.length ? l.slice(0, S.moreRes || 30).map(row) : h('p', { class: 'mut', text: 'No games with these filters.' })), last(l.length) ? h('button', { onclick: () => { S.moreRes = (S.moreRes || 30) + 60; draw(); } }, 'Show more') : null];
}

addEventListener('keydown', e => {
  if (!S.rep || modalClose || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const f = S.rep.locked ? null : { ArrowRight: () => (e.shiftKey ? repTurn(1) : repStep(1)), ArrowLeft: () => (e.shiftKey ? repTurn(-1) : repStep(-1)), ' ': repPlay, Home: () => repStep(-1e9), End: () => repStep(1e9) }[e.key];
  if (f) { e.preventDefault(); f(); }
});
{ const wait = setInterval(() => { if (!S.db) return; clearInterval(wait); S.db.collection('momenten').onSnapshot(snap => { S.moments = Object.fromEntries(snap.docs.map(d => [d.id, d.data()])); if (S.view === 'res') refreshView(); if (S.rep) S.rep.locked ? repAsk() : repDraw(); }, e => console.warn('momenten', e && e.code)); }, 300); }
