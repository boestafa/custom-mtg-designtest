'use strict';
/* ================= DRAFT =================
   The tab Draft. A draft is a seed, the boosters that came from it, who sits where, and the picks. The bots (bots.js) follow from those, so a page only has to
   remember picks: it can always work out the rest again. In the database a draft is drafts/<id>: seats, packs (a string per round) and p, the picks per seat. */
const BTYPES = {
  signaallezer: ['Signal reader', 'Watches which colors keep coming and moves in easily'], forcer: ['Forcer', 'Settles early on a favorite color pair'],
  'rare-drafter': ['Rare drafter', 'Likes to take rares and mythics'], synergiebouwer: ['Synergy builder', 'Looks for cards that work well together'],
  beginner: ['Beginner', 'Picks erratically and thinks of the curve late']
};
const PARTNAME = { colors: 'fits its colors', archetype: 'archetype', synergy: 'synergy', need: 'needs playables', curve: 'curve', removal: 'removal', fixing: 'fixing', rarity: 'rarity', bomb: 'bomb', noise: 'whim' };
const drMe = () => S.uid || (S.name ? 'n:' + normName(S.name) : 'me'), drName = s => s.n.split(',')[0], drSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
const drPrefs = () => ({ n: 8, rounds: 3, role: 'draft', mix: true, bots: {}, ...(S.prefs.draft || {}) });
function drPref(p) { S.prefs.draft = { ...drPrefs(), ...p }; store.set('mtgkit.prefs', JSON.stringify(S.prefs)); renderDraft(); }
const drBots = o => (o.mix ? [] : Object.keys(BTYPES).flatMap(t => Array(o.bots[t] || 0).fill(t)));

// ---- making a draft. o: { seed, n, rounds, bots: the types that were chosen, players: [{ p, n, look }] }
function makeDraft(o) {
  const rnd = rngFrom(o.seed), P = boosterPools(), basic = k => isBasicCard(card(k)), packs = [];
  for (let r = 0; r < o.rounds; r++) { packs.push([]); for (let s = 0; s < o.n; s++) { const b = makeBooster(rnd, P); if (!b) return null; packs[r].push(b.filter(k => !basic(k))); } }
  const rs = rngFrom(o.seed ^ 0x5bd1e995), mix = l => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rs() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; }, free = o.n - o.players.length;
  const types = [...o.bots, ...BOTS.types(rs, o.n, SET.tafel)].slice(0, free), taken = new Set(o.players.map(p => (avOf(p.look) || {}).id)), heads = mix(avatars().filter(q => !taken.has(q.id)));
  const bots = types.map((t, i) => ({ bot: t, av: (heads[i] || {}).id || '', n: heads[i] ? heads[i].n : 'Bot ' + (i + 1) }));
  return { v: 1, seed: o.seed, n: o.n, rounds: o.rounds, seats: mix([...o.players, ...bots]), packs: packs.map(r => r.map(b => b.join(' ')).join('/')), by: S.name || '', created: Date.now(), status: 'run', p: {} };
}
// The draft as it stands: the boosters are dealt again and every pick that is known is made again. Known picks of bots are kept too, so a draft goes on as it was after an update of the bots.
function openDraft(id, doc) {
  const packs = doc.packs.map(r => r.split('/').map(b => b.split(' '))), all = [...new Set(packs.flat(2))].map(card), W = BOTS.world(all, SYN_PAIRS, { size: packs[0][0].length, rounds: packs.length });
  const prof = doc.seats.map((s, i) => { const r = rngFrom(doc.seed * 31 + i + 1); return [{ ...BOTS.profile(r, s.bot || 'signaallezer'), bot: !!s.bot }, r]; }), known = doc.seats.map((_, i) => ((doc.p || {})[i] || '').split(' ').filter(Boolean));
  const dr = { id, doc, g: new BOTS.Draft(W, packs, prof.map(q => q[0]), prof.map(q => q[1])), me: doc.seats.findIndex(s => s.p && s.p === drMe()), sel: null, place: {}, at: 0, seat: 0, tab: 'table' };
  dr.g.run((s, i) => known[s][i] || null); return dr;
}
const drPicks = (dr, s) => dr.g.bots[s].pool.map(k => k.k), drCount = l => { const o = {}; for (const k of l) o[k] = (o[k] || 0) + 1; return o; };

function startDraft(o) {
  const watch = o.role === 'watch'; if (!watch && S.db && S.uid === undefined) { toast('Still connecting, one moment.'); return; } if (!watch && !S.name && S.db && S.uid === null) { needName(); return; }
  const doc = makeDraft({ seed: o.seed || drSeed(), n: o.n, rounds: o.rounds, bots: drBots(o), players: watch ? [] : [{ p: drMe(), n: S.name || 'You', look: { av: (avOf(myLook()) || {}).id || '' } }] });
  if (!doc) { toast('Couldn’t make legal boosters.'); return; }
  S.dr = openDraft(watch || !canKeep() ? '' : S.db.collection('drafts').doc().id, doc); if (S.dr.id) saveDraft(S.dr, true); renderDraft();
}
// Only the last state counts, so while one write is on its way the next ones wait and go together.
async function saveDraft(dr, first) {
  if (!dr.id || !S.db) return; if (dr.busy) { dr.again = true; return; } dr.busy = true;
  const p = Object.fromEntries(dr.doc.seats.map((_, s) => [s, drPicks(dr, s).join(' ')])), now = { p, status: dr.g.over ? 'done' : 'run', at: Date.now() }; Object.assign(dr.doc, now);
  try { const ref = S.db.doc('drafts/' + dr.id); if (first) await ref.set(clone(dr.doc)); else await ref.update(now); dr.bad = false; } catch (e) { dr.bad = true; dr.fresh = first; toast('Saving the draft failed: ' + (e && (e.message || e.code) || e)); }
  dr.busy = false; if (dr.again) { dr.again = false; saveDraft(dr, dr.bad && dr.fresh); }
}
function takeDrafts(docs) { S.drafts = Object.fromEntries(docs); if (S.view === 'draft' && !S.dr) refreshView(); }

function drTake(k) {
  const dr = S.dr, g = dr.g; if (g.over || !g.take(dr.me, k)) return; hidePeek(); g.run(); dr.sel = null; dr.moved = true; if (g.over) dr.lade = false;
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
  const D = have ? deckFromDoc(...have) : { id: null, name: 'Draft ' + dr.doc.seed, cards: {}, pool: drCount(drPicks(dr, dr.me)), packs: [], seed: dr.doc.seed, draft: dr.id || 'los', place: { ...dr.place } };
  S.bufs = { ...S.bufs, sealed: { deck: D, dirty: !have } }; S.slv = S.cmp = S.open = null; go('sealed');
}
async function openLog(D) {   // from the builder back to the draft that this pool comes from
  if (S.dr && S.dr.doc.seed === D.seed && (S.dr.id || 'los') === D.draft) return go('draft');
  let d = (S.drafts || {})[D.draft]; if (!d && S.db) try { const s = await S.db.doc('drafts/' + D.draft).get(); if (s.exists) d = s.data(); } catch {}
  if (!d) { toast('This draft wasn’t kept.'); return; } S.dr = openDraft(D.draft, d); go('draft');
}
async function keepBot(s) {
  const dr = S.dr, q = dr.doc.seats[s]; if (!canKeep()) { if (!needName()) toast('Decks can be saved once the database is connected.'); return; }
  try { await deckRef(S.db.collection('decks').doc().id).set({ name: `${drName(q)} (draft ${dr.doc.seed})`, by: S.name || '', cards: { ...drDeck(dr, s).cards }, updated: Date.now(), made: Date.now() }); toast('Saved with your decks. You can play it from the tab Play.'); } catch (e) { toast('Saving failed: ' + (e.message || e.code)); }
}

// ================= the screens =================
function renderDraft() {
  const v = $('#v-draft'), dr = S.dr; if (!v || !BUNDLE.length) return; clearInterval(S.drPlay); S.drPlay = 0;
  if (dr && dr.me < 0 && !dr.doc.seats.every(s => s.bot)) { dr.me = dr.doc.seats.findIndex(s => s.p === drMe()); }
  const mode = !dr ? 'home' : dr.log || dr.me < 0 ? 'log' : dr.g.over ? 'end' : 'pick'; v.className = v.className.replace(/ ?\bdr-\w+/g, '') + ' dr-' + mode;
  ({ home: drHome, log: drLog, end: drEnd, pick: drPick })[mode](v, dr);
}
const drSeg = (l, now, fn, label) => h('div', { class: 'dseg', role: 'group', 'aria-label': label }, l.map(([id, t, tip]) => h('button', { class: id === now ? 'on' : '', 'aria-pressed': String(id === now), title: tip, onclick: () => fn(id) }, t)));
const drField = (t, ...k) => h('div', { class: 'dfld' }, h('span', { text: t }), ...k), drFace = (s, look) => avThumb(s.bot ? { av: s.av } : look || s.look);
// seats around the table; the first one sits at the bottom, the others follow clockwise
function drTable(seats, mid) {
  return h('div', { class: 'dtw' }, h('div', { class: 'dtafel' }, h('div', { class: 'dmid' }, mid), seats.map((s, i) => { const t = Math.PI / 2 + i * 2 * Math.PI / seats.length; return h(s.fn ? 'button' : 'div', { class: 'dst' + (s.on ? ' on' : ''), style: `--x:${(50 + 50 * Math.cos(t)).toFixed(1)}%;--y:${(50 + 50 * Math.sin(t)).toFixed(1)}%`, onclick: s.fn, 'aria-pressed': s.fn ? String(!!s.on) : null }, s.face, h('b', { text: s.name }), h('span', { class: 'dtag' }, s.tag)); })));
}
function drHome(v) {
  const o = drPrefs(), watch = o.role === 'watch', free = o.n - (watch ? 0 : 1), chosen = drBots(o).slice(0, free), step = (now, min, max, fn, name) => h('div', { class: 'dstp' }, h('button', { 'aria-label': 'Fewer: ' + name, disabled: now <= min, onclick: () => fn(now - 1) }, '−'), h('b', { text: now }), h('button', { 'aria-label': 'More: ' + name, disabled: now >= max, onclick: () => fn(now + 1) }, '+'));
  const code = h('input', { type: 'number', id: 'drcode', placeholder: 'empty = random', value: S.drCode || '', oninput: () => { S.drCode = code.value; } }), start = () => { const seed = code.value ? parseInt(code.value, 10) >>> 0 : 0; S.drCode = ''; startDraft({ ...o, seed }); };
  const set = h('div', { class: 'dpn dset' }, h('h3', { text: 'Settings' }), drField('My role', drSeg([['draft', 'I draft'], ['watch', 'I only watch', 'A draft with only bots']], o.role, role => drPref({ role }), 'My role')),
    drField('Seats at the table', step(o.n, 2, 8, n => drPref({ n }), 'seats')), drField('Boosters per player', drSeg([[2, '2'], [3, '3'], [4, '4']], o.rounds, rounds => drPref({ rounds }), 'Boosters per player')),
    drField('Bots', drSeg([[true, 'Mixed table'], [false, 'Choose']], o.mix, mix => drPref({ mix }), 'Bots'), o.mix ? h('p', { class: 'mut', text: 'A mix of signal readers, forcers, a rare drafter, a synergy builder and a beginner.' + (watch ? '' : ' Who is who stays secret until the end.') })
      : [Object.entries(BTYPES).map(([t, [n, tip]]) => h('div', { class: 'dbt' }, h('span', {}, h('b', { text: n }), h('small', { text: tip })), step(o.bots[t] || 0, 0, (o.bots[t] || 0) + Math.max(0, free - drBots(o).length), x => drPref({ bots: { ...o.bots, [t]: x } }), n))), h('p', { class: 'mut', text: chosen.length < free ? `The other ${many(free - chosen.length, 'bot')} will be drawn.` : 'All bots are chosen.' })]),
    drField('Draft code', code, h('p', { class: 'mut', text: 'The same code gives exactly the same boosters.' })));
  const seats = [...(watch ? [] : [{ face: avThumb(myLook()), name: S.name || 'You', tag: 'You', on: true }]), ...Array.from({ length: free }, (_, i) => ({ face: h('span', { class: 'dbot', 'aria-hidden': 'true' }, rugEl(null)), name: chosen[i] ? BTYPES[chosen[i]][0] : 'Bot', tag: chosen[i] ? 'Bot' : 'Drawn' }))];
  const mine = Object.entries(S.drafts || {}).filter(([, d]) => d.packs && d.seats && d.seats.some(s => s.p === drMe())).sort((a, b) => (b[1].at || b[1].created) - (a[1].at || a[1].created));
  const line = d => { const i = d.seats.findIndex(s => s.p === drMe()), n = ((d.p || {})[i] || '').split(' ').filter(Boolean).length, size = d.packs[0].split('/')[0].split(' ').length; return d.status === 'done' ? 'finished' : `pack ${Math.floor(n / size) + 1}, pick ${n % size + 1}`; };
  v.put(h('div', { class: 'dhd' }, h('h2', { text: 'Draft' }), h('span', { class: 'mut', text: `${o.rounds} boosters each, ${drSize()} cards per booster. Where everyone sits is drawn at the start.` })),
    h('div', { class: 'dhome' }, set, drTable(seats, [h('div', { class: 'drugs' }, Array.from({ length: o.rounds }, () => rugEl(rugOf(myLook())))), h('b', { text: watch ? `${o.n} bots` : `You and ${many(free, 'bot')}` }), h('button', { class: 'pri', onclick: start }, watch ? 'Run the draft' : 'Start the draft')])),
    mine.length ? h('div', { class: 'mdks' }, h('h3', { text: 'Your drafts' }), mine.slice(0, 12).map(([id, d]) => h('div', { class: 'mdk' }, h('div', { class: 'mdn' }, h('b', { text: 'Draft ' + d.seed }), h('div', { class: 'small mut', text: `${many(d.n, 'seat')} · ${line(d)} · ${day(d.at || d.created)}` })), h('div', { class: 'row' }, h('button', { class: d.status === 'done' ? '' : 'pri', onclick: () => { S.dr = openDraft(id, d); renderDraft(); } }, d.status === 'done' ? 'View' : 'Continue'),
      h('button', { class: 'ghost', onclick: async () => { if (await confirmBox('Delete draft', `Delete draft ${d.seed}? Decks you built from it stay.`)) await S.db.doc('drafts/' + id).delete().catch(e => toast('Deleting failed: ' + (e.message || e.code))); } }, 'Delete'))))) : null);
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
function drPick(v, dr) {
  const g = dr.g, me = dr.me, pack = packSort(g.pack(me).map(k => k.k)), n = g.n, right = g.r % 2, mine = drPicks(dr, me), phone = PHONE.matches; if (!pack.includes(dr.sel)) dr.sel = null;
  const ids = Array.from({ length: n }, (_, i) => (me - Math.floor((n - 1) / 2) + i + 2 * n) % n), strip = h('div', { class: 'dstrip' }, ids.flatMap((s, i) => [i ? h('i', { 'aria-hidden': 'true', text: right ? '←' : '→' }) : null, h('div', { class: s === me ? 'on' : '' }, drFace(dr.doc.seats[s], s === me ? myLook() : null), h('span', { text: s === me ? 'You' : drName(dr.doc.seats[s]) }))]));
  const take = h('button', { class: 'pri dtake', disabled: !dr.sel, onclick: () => dr.sel && drTake(dr.sel) }, dr.sel ? 'Take ' + card(dr.sel).n : 'Choose a card'), old = v.querySelector('.dpick'), top = old && !dr.moved ? old.scrollTop : 0;
  const sel = k => { dr.sel = k; for (const e of grid.children) { e.classList.toggle('sel', e.dataset.peek === k); e.setAttribute('aria-pressed', String(e.dataset.peek === k)); } take.disabled = false; take.textContent = 'Take ' + card(k).n; };
  const grid = h('div', { class: 'dpack' + (dr.moved ? ' new' : '') }, pack.map((k, i) => h('div', { role: 'button', tabindex: '0', class: 'dk' + (k === dr.sel ? ' sel' : ''), style: `--i:${i}`, 'data-peek': k, 'aria-pressed': String(k === dr.sel), 'aria-label': card(k).n, onclick: () => sel(k), onkeydown: e => { if (e.key === ' ' || e.key === 'Enter' && dr.sel !== k) { e.preventDefault(); e.stopPropagation(); sel(k); } }, ondblclick: () => drTake(k) }, faceEl(k)))); dr.moved = false;
  const head = h('div', { class: 'dhd' }, h('div', {}, h('h2', { text: `Pack ${g.r + 1} · pick ${g.pi(me)}` }), h('span', { class: 'mut', text: n > 2 ? `Passing to the ${right ? 'right' : 'left'}` : `${many(pack.length, 'card')} left in this booster` })), phone ? h('span', { class: 'sp' }) : strip, h('button', { class: 'ghost', title: S.dr.id ? 'The draft stays with your drafts' : null, onclick: async () => { if (dr.id || await confirmBox('Leave the draft', 'This draft isn’t saved. Leave anyway?')) drLeave(); } }, 'Leave'));
  const cloth = h('div', { class: 'dpick' }, grid), title = [h('b', { text: 'Your picks' }), h('span', { class: 'mut', text: many(mine.length, 'card') })];
  if (phone) { const bar = h('button', { class: 'dbar', 'aria-expanded': String(!!dr.lade), onclick: () => { dr.lade = !dr.lade; renderDraft(); } }, title); v.put(head, cloth, h('div', { class: 'dlade' + (dr.lade ? ' open' : '') }, dr.lade ? null : take, bar, dr.lade ? [drCols(dr, mine), h('p', { class: 'mut', text: 'Slide a card sideways to put it in another column. Hold it to see it large.' })] : null)); }
  else v.put(head, cloth, h('div', { class: 'dhd' }, title, h('span', { class: 'mut', text: mine.length ? 'Drag them to other columns if you like.' : '' }), h('span', { class: 'sp' }), h('span', { class: 'mut', text: 'Double-click also takes a card' }), take), h('div', { class: 'dpn dmine' }, drCols(dr, mine)));
  cloth.scrollTop = top; drFit(cloth, grid, pack.length);
}
function drFit(box, grid, n) {   // as large as the cards can be without scrolling; on a phone three next to each other
  if (PHONE.matches) return; const w = box.clientWidth - 28, H = box.clientHeight - 28, gap = 12; let best = 0; n = Math.max(n, 5);
  for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c); best = Math.max(best, Math.min((w - gap * (c - 1)) / c, (H - gap * (r - 1)) / r / 1.4)); } grid.style.setProperty('--dw', Math.floor(Math.min(230, best)) + 'px');
}
addEventListener('resize', () => { const g = S.view === 'draft' && $('#v-draft .dpack'); if (g) drFit(g.parentElement, g, g.children.length); });
addEventListener('keydown', e => {
  const dr = S.dr; if (S.view !== 'draft' || !dr || modalClose || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if ($('#v-draft.dr-log') && dr.tab === 'table' && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); drStep(e.key === 'ArrowLeft' ? -1 : 1); } else if (e.key === 'Enter' && dr.sel && $('#v-draft.dr-pick')) { e.preventDefault(); drTake(dr.sel); }
});

// ---- the end: who the bots were and what everyone drafted
const drCurve = d => copies(d.cards, c => !isLand(c)), drPips = P => h('span', { class: 'pips' }, [...P].map(pip));
function drRow(dr, s) {
  const q = dr.doc.seats[s], me = s === dr.me, d = drDeck(dr, s), best = [...new Set(d ? Object.keys(d.cards) : drPicks(dr, s))].map(card).filter(c => !isLand(c)).sort((a, b) => (+b.sc || 0) - (+a.sc || 0)).slice(0, 5);
  return h('div', { class: 'dtb' + (me ? ' on' : '') }, drFace(q, me ? myLook() : null), h('div', { class: 'dnm' }, h('b', { text: me ? 'You' : drName(q) }), h('small', { title: q.bot ? BTYPES[q.bot][1] : null, text: q.bot ? BTYPES[q.bot][0] : 'Player' })), h('span', { class: 'dcl' }, d ? drPips(d.cols || deckColors(d)) : '–'), d ? curveBars(drCurve(d)) : h('span', { class: 'mut dcv', text: 'No deck yet' }), h('div', { class: 'dbest' }, best.map(c => h('span', { 'data-peek': c.k }, faceEl(c.k)))),
    h('b', { class: 'dsc', title: 'Score from 0 to 10, as in Quick deck: power, synergy and curve', text: d && d.score != null ? d.score.toFixed(1) : '–' }), h('div', { class: 'row' }, me ? h('button', { class: 'pri', onclick: buildMine }, d ? 'Open my deck' : 'Build my deck') : d ? h('button', { onclick: () => drShow(dr, s) }, 'View deck') : null));
}
const drRows = dr => h('div', { class: 'dpn drows' }, h('div', { class: 'dtb hd' }, ['', 'Player', 'Colors', 'Curve', 'Best cards', 'Score', ''].map(t => h('span', { text: t }))), dr.doc.seats.map((_, s) => s).sort((a, b) => (b === dr.me) - (a === dr.me) || ((drDeck(dr, b) || {}).score ?? 99) - ((drDeck(dr, a) || {}).score ?? 99)).map(s => drRow(dr, s)));
function drEnd(v, dr) {
  v.put(h('div', { class: 'dhd' }, h('h2', { text: 'The draft is done' }), h('span', { class: 'mut', text: `Draft ${dr.doc.seed}. Now you can see who the bots were.` }), h('span', { class: 'sp' }), h('button', { onclick: () => { dr.log = true; dr.seat = dr.me; renderDraft(); } }, 'Draft log'), h('button', { onclick: drLeave }, 'All drafts'), h('button', { class: 'pri', onclick: buildMine }, drMine(dr).length ? 'Open my deck' : 'Build my deck')), drRows(dr));
}
function drShow(dr, s) {
  const q = dr.doc.seats[s], d = drDeck(dr, s), l = Object.entries(d.cards), all = l.map(([k, n]) => [card(k), n, k]), side = drPicks(dr, s).length - all.filter(x => !x[0].basic).reduce((a, x) => a + x[1], 0);
  const col = ([g, t]) => { const c = all.filter(x => homeCol(x[0]) === g).sort((a, b) => byCost(a[0], b[0])); return h('div', {}, h('div', { class: 'ch', text: `${t} (${amount(c)})` }), h('div', { class: 'stk' }, c.map(([, n, k]) => h('div', { class: 'sc', 'data-peek': k }, faceEl(k), n > 1 ? h('span', { class: 'xn', text: '×' + n }) : null)))); };
  openModal(`${drName(q)}, ${BTYPES[q.bot][0].toLowerCase()}`, h('div', { class: 'dshow' }, h('div', { class: 'row' }, drPips(d.cols), h('span', { class: 'mut', text: `${nice(d.cols)}${d.splash ? `, ${COLNAME[d.splash]} as a splash` : ''} · score ${d.score.toFixed(1)} · ${many(side, 'card')} left in the sideboard` }), h('span', { class: 'sp' }), h('button', { onclick: () => keepBot(s), title: 'So that you can play this deck yourself' }, 'Save with my decks')), h('div', { class: 'dcols', style: '--kol:7' }, [['1', '0–1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6+'], ['L', 'Lands']].map(col))), { wide: true });
}

// ---- looking back: every pick of every seat, with the reasons of the bots. For a draft with only bots this is the whole screen.
function drStep(d) { const dr = S.dr, n = dr.g.bots[0].log.length, at = Math.max(0, Math.min(n - 1, dr.at + d)); if (at !== dr.at) { dr.at = at; drDraw(); } return at < n - 1; }
let drDraw = () => {};
const why = (q, all) => `power ${q.power.toFixed(1)}` + Object.entries(PARTNAME).map(([p, t]) => [t, q[p]]).filter(x => Math.abs(x[1]) >= .08).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, all ? 10 : 3).map(([t, x]) => ` · ${t} ${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`).join('');
function drLog(v, dr) {
  const g = dr.g, only = dr.me < 0, size = dr.doc.packs[0].split('/')[0].split(' ').length, total = g.bots[0].log.length, play = h('button', { onclick: () => { if (S.drPlay) { clearInterval(S.drPlay); S.drPlay = 0; } else S.drPlay = setInterval(() => { if (S.view !== 'draft' || !drStep(1)) { clearInterval(S.drPlay); S.drPlay = 0; drDraw(); } }, 900); drDraw(); } });
  const range = h('input', { type: 'range', min: 0, max: total - 1, value: dr.at, 'aria-label': 'Pick', oninput: () => { dr.at = +range.value; drDraw(); } }), table = h('div', { class: 'dleft' }), panel = h('div', { class: 'dpn dwhy' }), at = h('span', { class: 'mut' }), prev = h('button', { onclick: () => drStep(-1) }, '‹ Pick'), next = h('button', { onclick: () => drStep(1) }, 'Pick ›');
  const tabs = drSeg([['table', 'Table'], ['decks', 'Decks']], dr.tab, t => { dr.tab = t; renderDraft(); }, 'View');
  const head = h('div', { class: 'dhd' }, h('h2', { text: only ? `Bots only · draft ${dr.doc.seed}` : `Draft log · ${dr.doc.seed}` }), dr.tab === 'table' ? at : null, h('span', { class: 'sp' }), only ? tabs : null, only ? null : h('button', { onclick: () => { dr.log = false; renderDraft(); } }, 'Back'), only ? h('button', { class: 'ghost', onclick: drLeave }, 'Settings') : null, only ? h('button', { class: 'pri', onclick: () => startDraft({ ...drPrefs(), role: 'watch' }) }, 'New draft') : null);
  if (only && dr.tab === 'decks') { v.put(head, drRows(dr)); return; }
  v.put(head, h('div', { class: 'dlook' }, table, panel), h('div', { class: 'dpn dctl' }, prev, play, next, range));
  drDraw = () => {
    if (!table.isConnected) return; const s = dr.seat, l = g.bots[s].log[dr.at], q = dr.doc.seats[s], r = Math.floor(dr.at / size), bot = !!q.bot, mx = Math.max(.1, l.scored[0][1]), rows = bot ? l.scored : l.scored.slice().sort((a, b) => (b[0] === l.got) - (a[0] === l.got)); let done = false;
    at.textContent = `Pack ${r + 1} · pick ${dr.at % size + 1}`; range.value = dr.at; prev.disabled = !dr.at; next.disabled = dr.at >= total - 1; play.textContent = S.drPlay ? '❚❚ Pause' : '▶ Play'; play.disabled = !S.drPlay && dr.at >= total - 1;
    table.put(drTable(dr.doc.seats.map((x, i) => { const e = g.bots[i].log[dr.at], has = i === dr.me ? '' : e.main || (dr.at ? e.ref : ''); return { face: drFace(x, i === dr.me ? myLook() : null), name: i === dr.me ? 'You' : drName(x), on: i === s, fn: () => { dr.seat = i; drDraw(); }, tag: [has ? drPips(has) : null, x.bot ? BTYPES[x.bot][0] : 'Player'] }; }), [h('h3', { text: `Pack ${r + 1} · pick ${dr.at % size + 1}` }), h('span', { class: 'mut', text: `${touch ? 'Tap' : 'Click'} a seat to see its booster${dr.doc.seats.some(x => x.bot) ? ' and why it picks' : ''}. The boosters go to the ${r % 2 ? 'right' : 'left'}.` })]));
    const ev = l.events.map(e => (e[0] === 'settle' ? `settles on ${nice(e[1]).toLowerCase()}` : e[0] === 'switch' ? `moves from ${nice(e[1]).toLowerCase()} to ${nice(e[2]).toLowerCase()}` : `wants to play ${card(e[1]).n} and goes for its colors`));
    panel.put(h('div', { class: 'dhd' }, h('h3', { text: s === dr.me ? 'You' : drName(q) }), h('span', { class: 'mut', text: `${bot ? BTYPES[q.bot][0] : 'Player'} · ${many(l.scored.length, 'card')} in this booster` })), bot && ev.length ? h('p', { class: 'dev', text: `${drName(q)} ${ev.join(', and ')}.` }) : null,
      h('div', { class: 'dlist' }, rows.map(([k, val, parts]) => { const got = k === l.got && !done; if (got) done = true; return h('div', { class: 'drd' + (got ? ' on' : '') }, h('span', { class: 'dkl', 'data-peek': k }, faceEl(k)), h('div', {}, h('b', { text: card(k).n }), bot ? h('small', { title: why(parts, true), text: why(parts) }) : got ? h('small', { text: s === dr.me ? 'Your pick' : 'Picked' }) : null), bot ? h('span', { class: 'dbal' }, h('i', { style: `width:${Math.max(3, Math.min(100, val / mx * 100))}%` })) : h('span'), h('b', { text: bot ? val.toFixed(1) : '' })); })));
  };
  drDraw();
}
