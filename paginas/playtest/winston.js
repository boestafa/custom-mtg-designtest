'use strict';
/* ================= WINSTON =================
   The second kind of draft, for two to four players: all boosters go on one stack and there are a few closed piles. On your turn you look at the piles in a fixed order;
   you take a pile or leave it, and a pile that you leave gets a card that you don't see. As soon as you leave a pile, the next player may already look at it.
   The document is that of a normal draft (draft.js) with kind: 'winston', packs[0] = the stack, and p = what each seat decided: per turn the number of the pile it took,
   0 for nobody's pile but the top card of the stack, and at the end a dash for every pile it left in a turn that is still going on. */
const WINSTON = (() => {
  const isRare = c => c.r === 'R' || c.r === 'M', KEEP = 2, LAST = 1.1, SPARE = 1.4;   // a bot takes a pile that is worth KEEP times an average card; for the last pile LAST is enough
  class Draft {
    // o: { piles, even (new rares and mythics in pile 1 for everyone in turn), size: cards per booster, rounds }
    constructor(world, stack, seats, rngs, o) {
      Object.assign(this, { w: world, n: seats.length, seats, K: o.piles, o, over: false, turns: [], held: [], rares: Array(seats.length).fill(0), done: 0, id: 0 });
      this.bots = seats.map((p, i) => new BOTS.Bot(world, p, rngs[i])); this.seen = seats.map(() => new Set()); this.vals = seats.map(() => []);
      this.queue = stack.map(k => ({ c: world.by.get(k), id: this.id++ })); this.piles = []; for (let i = 0; i < this.K; i++) this.piles.push(i ? this.queue.splice(0, 1) : [this.first(0)]); this.open();
    }
    left() { return this.queue.length + this.held.length + this.turns.reduce((a, t) => a + (t.back ? 0 : t.block.length - t.used), 0); }   // cards on the stack, those set apart for a turn included
    first(q) {   // the card for pile 1, that player q will see first. With 'even' a rare waits when q is ahead of someone else
      const l = this.queue; if (!this.o.even) return l.shift(); const low = this.rares[q] === Math.min(...this.rares); let x;
      if (isRare(l[0].c) && !low) { const j = l.findIndex(e => !isRare(e.c)); if (j > 0) { this.held.push(l[0]); x = l.splice(j, 1)[0]; l.shift(); } else x = l.shift(); } else x = low && !isRare(l[0].c) && this.held.length ? this.held.shift() : l.shift();
      if (isRare(x.c)) this.rares[q]++; return x;
    }
    /* Several players can be busy at once, and no page knows who is first. So the cards for a turn are set apart when it starts, as many as it can ever need, and what it didn't use
       goes back under the stack, turn after turn. That way the outcome only depends on what everyone decides. When too few cards are left, a turn waits until the ones before it are over. */
    open() {
      for (;;) {
        while (this.done < this.turns.length && this.turns[this.done].end) { const t = this.turns[this.done++]; this.queue.push(...t.block.slice(t.used)); t.back = true; }
        const n = this.turns.length, s = n % this.n, prev = this.turns[n - 1], all = this.done === n, need = this.K + 1; if (this.over || prev && !prev.end && !prev.i || this.now(s)) return;
        if (all && this.queue.length < need) this.queue.push(...this.held.splice(0)); if (!all && (this.queue.length <= need || this.o.even && this.queue.every(e => isRare(e.c)))) return;
        if (all && !this.queue.length && this.piles.every(p => !p.length)) { this.over = true; return; }
        const t = { t: n, s, m: Math.floor(n / this.n), i: 0, block: this.queue.length ? [this.first((s + 1) % this.n)] : [], used: 0, end: null, looks: [] }; t.block.push(...this.queue.splice(0, need - t.block.length)); this.turns.push(t); this.skip(t); this.look(t);
      }
    }
    now(s) { for (let i = this.turns.length - 1; i >= this.done; i--) if (this.turns[i].s === s && !this.turns[i].end) return this.turns[i]; return null; }   // the turn that this player is in
    skip(t) { while (t.i < this.K && !this.piles[t.i].length) t.i++; }
    free(t) { for (let i = this.done; i < t.t; i++) if (!this.turns[i].end && this.turns[i].i <= t.i) return this.turns[i].s; return -1; }   // who still has to leave the pile that this turn is at
    look(t) { if (t.end || t.i >= this.K || t.looks.some(l => l.i === t.i) || this.free(t) >= 0) return; const cards = [...this.piles[t.i]]; for (const e of cards) this.seen[t.s].add(e.id); t.looks.push({ i: t.i, cards, ...this.rate(t, cards) }); }
    must(t) { return t.used >= t.block.length && !this.piles.slice(t.i + 1).some(p => p.length); }   // the stack is empty and this is the last pile
    rate(t, cards) {   // what the bot of this seat thinks of a pile: the cards that it has a use for, against what a card is worth to it on average
      const b = this.bots[t.s], { size, rounds } = this.o, nd = b.pool.length, pool = [...b.pool], log = b.log.length, forced = b.forced; this.w.picks = Math.max(size * rounds, nd + 6);
      b.pick(cards.map(e => e.c), Math.min(rounds - 1, Math.floor(nd / size)), nd % size + 1); const l = b.log[log].scored.map(([k, v]) => [k, Math.max(0, v - SPARE)]); b.pool = pool; b.log.length = log; b.forced = forced;
      const all = this.vals[t.s]; all.push(...l.map(x => x[1])); const last = all.slice(-60), val = l.reduce((a, x) => a + x[1], 0), need = (this.piles.slice(t.i + 1).some(p => p.length) ? KEEP : LAST) * last.reduce((a, x) => a + x, 0) / last.length;
      return { val, need, take: val >= need, scored: l };
    }
    pack(s) { const t = !this.over && this.now(s), l = t && t.looks[t.looks.length - 1]; return l && l.i === t.i ? l.cards.map(e => e.c) : null; }   // the pile in front of this player
    at(s) { return this.pack(s) ? this.now(s).t * 10 + this.now(s).i + 1 : 0; }
    act(s, take) {
      const t = this.now(s); if (!this.pack(s)) return false; const p = this.piles[t.i], draw = () => (t.used < t.block.length ? [t.block[t.used++]] : []), stop = (pile, got) => { t.end = { pile, got }; this.bots[s].pool.push(...got.map(e => e.c)); };
      if (take || this.must(t)) { this.piles[t.i] = draw(); stop(t.i, p); } else { p.push(...draw()); t.i++; this.skip(t); if (t.i >= this.K) { const got = draw(); for (const e of got) this.seen[s].add(e.id); stop(-1, got); } }
      for (const q of this.turns.slice(this.done)) this.look(q); this.open(); return true;
    }
    take(s) { return this.act(s, this.now(s).looks[this.now(s).looks.length - 1].take); }   // what a bot would do
    // known: per seat what is already decided. After that the bots go on, at most max decisions.
    run(known = [], max = Infinity) {
      for (let go = true; go && !this.over;) {
        go = false; for (const t of this.turns.slice(this.done)) {
          if (t.end || !this.pack(t.s)) continue; const k = (known[t.s] || [])[t.m], d = k == null ? null : k[0] === '-' ? (t.i < k.length ? false : null) : +k ? (t.i < +k - 1 ? false : t.i === +k - 1 ? true : null) : false;
          if (d != null) this.act(t.s, d); else if (this.seats[t.s].bot && max > 0) { max--; this.take(t.s); } else continue; go = true; break;
        }
      }
      return this;
    }
    busy() { return !this.over && this.turns.slice(this.done).some(t => this.seats[t.s].bot && this.pack(t.s)); }   // a bot can go on
    said(s) { return this.turns.filter(t => t.s === s && (t.end || t.i)).map(t => (t.end ? String(t.end.pile + 1) : '-'.repeat(t.i))); }
    wait(s) {   // who has to do something before this player can go on
      let q = s; for (let i = 0; i <= this.n; i++) { const t = this.now(q), next = t ? this.free(t) : this.turns.length > this.done ? this.turns.slice(this.done).reverse().find(x => !x.end).s : -1; if (next < 0 || next === s) return -1; if (this.pack(next)) return next; q = next; } return -1;
    }
  }
  const far = (l, K) => l.reduce((a, k) => a + (k[0] === '-' ? k.length : K + 1), 0);   // how far a seat is
  const fits = (a, b) => a.every((x, i) => { const y = b[i]; if (y == null || x === y) return true; const [p, q] = x[0] === '-' ? [x, y] : [y, x]; return p[0] === '-' && (q[0] === '-' || !+q || +q > p.length); });   // no decision in one that the other contradicts
  return { Draft, far, fits };
})();
if (typeof module !== 'undefined') module.exports = WINSTON;

// ================= the screen =================
const wiPiles = n => (n > 3 ? 4 : 3), WI_COL = ['#f1d58a', '#8fc27c', '#7fb2e0', '#e08f80'];   // the usual number of piles; a color per player for the lines
let WI_PACE = 650;   // the bots decide one at a time, so that you can follow them
function wiFields(o, put, step, seats) {
  const flip = (t, k, tip) => drField(t, drSeg([[false, 'Off'], [true, 'On']], !!o[k], x => put({ [k]: x }), t), h('p', { class: 'mut', text: tip }));
  return [h('div', { class: 'dpaar' }, seats, drField('Piles', step(o.piles || wiPiles(o.n), 2, 5, x => put({ piles: x === wiPiles(o.n) ? 0 : x }), 'piles'))), flip('Known cards', 'known', 'Cards you have already seen in a pile stay visible for you.'), flip('Rare balance', 'even', 'Everyone gets a new rare or mythic in pile 1 about equally often.')];
}
const wiState = dr => { const g = dr.g, all = g.seats.map((_, s) => g.at(s)); return { strip: JSON.stringify([all, g.piles.map(p => p.length), g.bots.map(b => b.pool.length)]), main: JSON.stringify([g.over, all[dr.me], dr.me < 0 ? 0 : g.bots[dr.me].pool.length, dr.me < 0 || all[dr.me] ? 0 : wiNews(dr), dr.doc.vote || {}, dr.doc.auto || {}, dr.doc.skip || {}]) }; };
const wiName = (dr, s) => (s === dr.me ? 'You' : drName(dr.doc.seats[s]));
function wiNews(dr) {   // while you wait: for whom, and what you can do after that
  const g = dr.g, s = g.wait(dr.me); if (s < 0) return ['Waiting for the next turn', '']; const mine = g.now(dr.me), at = g.now(s).i + 1, next = mine || (g.turns.length % g.n) === dr.me;
  return [`${wiName(dr, s)} is looking at pile ${at}`, mine ? `You can look at pile ${mine.i + 1} as soon as it is free.` : next && g.piles.every(p => p.length) && g.left() > g.K ? 'You’re next, as soon as pile 1 is free.' : next ? 'You’re next. The last cards go one turn at a time.' : 'You see who looks at which pile, not what is in it.'];
}
function wiAct(dr, take) {   // your decision; null leaves it to the bot
  const g = dr.g; if (g.over || g.seats[dr.me].bot || !g.pack(dr.me)) return; hidePeek(); if (take == null) g.take(dr.me); else g.act(dr.me, take);
  drSince(dr); dr.moved = true; if (g.over) dr.lade = false; saveDraft(dr, dr.bad && dr.fresh); renderDraft(); wiGo(dr);
}
function wiGo(dr) {   // the next decision of a bot. Every page works it out for itself and gets the same
  if (dr.pace || dr.deal || dr.me < 0 || !dr.g.busy()) return;
  dr.pace = setTimeout(() => { dr.pace = 0; if (S.dr !== dr) return; const was = wiState(dr); dr.g.run([], WI_PACE ? 1 : Infinity); drSince(dr); if (dr.g.over) saveDraft(dr, dr.bad && dr.fresh); wiShow(dr, was); wiGo(dr); }, WI_PACE);
}
function wiShow(dr, was) { const now = wiState(dr); if (S.view !== 'draft') return drDot(); if (now.main !== was.main) { dr.moved = true; renderDraft(); } else if (now.strip !== was.strip) wiTop(dr); }
function wiSync(dr, doc, known) {   // the document changed: take over what the others decided. Where the two contradict each other the document wins
  const was = wiState(dr), g = dr.g;
  if (known.some((l, s) => !WINSTON.fits(g.said(s), l))) { const { g: G2, me } = openDraft(dr.id, doc); Object.assign(dr, { doc, g: G2, me, decks: null }); }
  else { dr.doc = doc; doc.seats.forEach((s, i) => { g.seats[i].bot = !!s.bot || !!(doc.auto || {})[i]; }); g.run(known, 0); }
  drSince(dr); if (dr.g.over && doc.status !== 'done' || doc.seats.some((q, s) => !q.bot && drAhead(dr, dr.g.said(s), known[s]))) saveDraft(dr); wiShow(dr, was); wiGo(dr); return true;
}
// ---- the players, the stack and the piles, with a line from every player to the pile that they look at
function wiPile(dr, i) {
  const g = dr.g, me = dr.me, p = g.piles[i], t = g.pack(me) && !g.seats[me].bot ? g.now(me) : null, on = t && t.i === i, next = t && !g.must(t) && i > t.i && g.piles.slice(t.i + 1, i).every(q => !q.length) && p.length, open = dr.doc.known && !on && p.some(e => g.seen[me].has(e.id));
  const l = open ? p.slice(-6).map(e => (g.seen[me].has(e.id) ? h('div', { 'data-peek': e.c.k }, faceEl(e.c.k)) : rugEl(rugOf(myLook())))) : Array.from({ length: Math.min(4, p.length) }, () => rugEl(rugOf(myLook()))), phone = PHONE.matches; l.forEach((e, j) => e.style.setProperty('--i', j));
  return h('button', { class: 'wp' + (on ? ' on' : '') + (open ? ' fan' : '') + (next ? ' nx' : ''), 'data-i': i, disabled: !on && !next && !open, title: next ? 'Leave this pile and look at the next one' : null, 'aria-label': `Pile ${i + 1}, ${many(p.length, 'card')}`, onclick: () => { if (next) wiAct(dr, false); } }, h('div', { class: 'wb', style: `--k:${l.length};--o:${Math.min(phone ? 13 : 20, Math.round((phone ? 40 : 60) / Math.max(1, l.length - 1)))}px` }, l), h('b', { text: `Pile ${i + 1}` }), h('span', { text: phone ? p.length : many(p.length, 'card') }));
}
function wiTop(dr) {
  const g = dr.g, me = dr.me, n = g.n, phone = PHONE.matches, ids = Array.from({ length: n }, (_, i) => (me + i) % n), left = g.left();
  const did = s => { const t = g.turns.filter(x => x.s === s && x.end).pop(); return !t ? '' : t.end.pile < 0 ? 'drew from the stack' : `took ${t.end.got.length} from pile ${t.end.pile + 1}`; };
  const e = h('div', { class: 'wl' }, h('div', { class: 'wav' }, ids.map((s, i) => h('div', { class: 'wa' + (g.pack(s) ? ' on' : '') + (s === me ? ' me' : ''), 'data-at': g.pack(s) ? g.now(s).i : null, style: `--c:${WI_COL[i]}` }, drFace(dr.doc.seats[s], s === me ? myLook() : null), h('b', { text: wiName(dr, s) }), h('span', { text: many(g.bots[s].pool.length, 'card') }), h('small', { text: did(s) })))),
    h('div', { class: 'wps' }, h('div', { class: 'wp stk' }, h('div', { class: 'wb' }, Array.from({ length: Math.min(4, left) }, () => rugEl(rugOf(myLook())))), h('b', { text: 'Stack' }), h('span', { text: phone ? left : many(left, 'card') })), g.piles.map((_, i) => wiPile(dr, i))));
  ids.forEach((s, i) => { if (g.pack(s)) { const p = e.querySelector(`.wp[data-i="${g.now(s).i}"]`); p.style.setProperty('--c', WI_COL[i]); p.classList.add('see'); } });
  const old = $('#v-draft .wl'); if (old) { old.replaceWith(e); wiFit(); } return e;
}
function wiFit() {   // the cards as large as they fit, and the lines from where everything stands now
  const box = $('#v-draft .wi'), l = box && box.querySelector('.wl'), o = box && box.querySelector('.wo'); if (!l) return;
  if (o && !PHONE.matches) { const n = o.children.length, w = o.clientWidth - 12, H = o.clientHeight - 12, gap = 14; let best = 0; for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c); best = Math.max(best, Math.min((w - gap * (c - 1)) / c, (H - gap * (r - 1)) / r / 1.4)); } o.style.setProperty('--dw', Math.floor(Math.min(270, best)) + 'px'); }
  const R = l.getBoundingClientRect(), ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), put = (t, a) => { const e = document.createElementNS(ns, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); svg.append(e); }; svg.setAttribute('aria-hidden', 'true');
  for (const a of l.querySelectorAll('.wa[data-at]')) {
    const p = l.querySelector(`.wp[data-i="${a.dataset.at}"]`).getBoundingClientRect(), q = a.getBoundingClientRect(), x1 = q.left + q.width / 2 - R.left, y1 = q.bottom - R.top + 2, x2 = p.left + p.width / 2 - R.left, y2 = p.top - R.top - 1, m = (y1 + y2) / 2, c = a.style.getPropertyValue('--c');
    put('path', { d: `M${x1},${y1} C${x1},${m + 6} ${x2},${m - 6} ${x2},${y2}`, fill: 'none', stroke: c, 'stroke-width': 3, 'stroke-linecap': 'round' }); put('circle', { cx: x2, cy: y2, r: 4.5, fill: c });
  }
  const old = l.querySelector(':scope > svg'); if (old) old.remove(); l.append(svg);
}
function wiPick(v, dr) {
  const g = dr.g, me = dr.me, pack = g.seats[me].bot ? null : g.pack(me), t = pack && g.now(me), last = t && !g.piles.slice(t.i + 1).some(p => p.length), must = t && g.must(t), mine = drPicks(dr, me), phone = PHONE.matches, old = v.querySelector('.wi'), top = old && !dr.moved ? old.scrollTop : 0;
  const news = pack ? null : wiNews(dr), slow = g.wait(me), idle = !pack && slow >= 0 && drMulti(dr) && !dr.doc.clock && !g.seats[slow].bot && !g.seats[me].bot && !(dr.doc.vote || {})[slow] && Date.now() - dr.since[slow] > DR_IDLE, drew = !pack && !g.now(me) && g.turns.filter(x => x.s === me && x.end).pop();
  const take = pack && h('button', { class: 'pri dtake', onclick: () => wiAct(dr, true) }, `Take pile ${t.i + 1} (${many(pack.length, 'card')})`), leave = pack && !must ? h('button', { class: 'wlv', onclick: () => wiAct(dr, false) }, last ? 'Leave it and draw a card' : 'Leave it') : null;
  const head = h('div', { class: 'dhd' }, h('div', { class: 'wh' }, h('h2', { text: pack ? 'Your turn' : 'Winston draft' }), h('span', { class: 'mut', text: !pack ? '' : must ? 'The stack is empty, so this pile is yours.' : pack.length > 1 ? 'The newest card comes first, with a golden edge.' : last ? 'The last pile. Leave it and you get the top card of the stack.' : 'Leave it and it gets a card that you don’t see.' })), dr.doc.clock && pack ? h('div', { class: 'dclk', role: 'timer' }, h('span'), h('i')) : null, h('button', { class: 'ghost', title: dr.id ? 'The draft stays with your drafts' : null, onclick: async () => { if (dr.id || await confirmBox('Leave the draft', 'This draft isn’t saved. Leave anyway?')) drLeave(); } }, 'Leave'));
  const right = pack ? h('div', { class: 'wo' + (dr.moved ? ' new' : ''), style: `--n:${pack.length}` }, pack.slice().reverse().map((c, i) => h('div', { class: 'wk' + (i ? '' : ' nw'), style: `--i:${i}`, 'data-peek': c.k }, faceEl(c.k))))
    : h('div', { class: 'dwt' }, drew && drew.end.pile < 0 && drew.end.got.length ? h('div', { class: 'wdr' }, h('div', { 'data-peek': drew.end.got[0].c.k }, faceEl(drew.end.got[0].c.k)), h('span', { class: 'mut', text: 'You left every pile and drew this card.' })) : null, h('b', { text: news[0] }), h('span', { class: 'mut', text: news[1] }), idle ? h('button', { onclick: () => drVote(slow, true) }, drVoters(dr, slow).length > 1 ? `Vote to give the seat of ${drName(dr.doc.seats[slow])} to a bot` : `Give the seat of ${drName(dr.doc.seats[slow])} to a bot`) : null);
  const title = [h('b', { text: 'Your picks' }), h('span', { class: 'mut', text: many(mine.length, 'card') })]; dr.moved = false; for (const e of v.querySelectorAll('.wl')) e.remove(); const cloth = h('div', { class: 'wi' }, wiTop(dr), right), ask = drAsk(dr);
  if (phone) { const bar = h('button', { class: 'dbar', 'aria-expanded': String(!!dr.lade), onclick: () => { dr.lade = !dr.lade; renderDraft(); } }, title); v.put(head, ask, cloth, h('div', { class: 'dlade' + (dr.lade ? ' open' : '') }, dr.lade || !pack ? null : h('div', { class: 'wbt' }, leave, take), bar, dr.lade ? [drCols(dr, mine), h('p', { class: 'mut', text: 'Slide a card sideways to put it in another column. Hold it to see it large.' })] : null)); }
  else v.put(head, ask, cloth, h('div', { class: 'dhd' }, title, h('span', { class: 'mut', text: mine.length ? 'Drag them to other columns if you like.' : '' }), h('span', { class: 'sp' }), leave, take), h('div', { class: 'dpn dmine' }, drCols(dr, mine)));
  cloth.scrollTop = top; wiFit(); drClock(); wiGo(dr);
}

// ---- looking back, turn by turn: which piles someone looked at, what they left and what they took
function wiLog(v, dr) {
  const g = dr.g, only = dr.me < 0, all = g.turns.filter(t => t.end), total = all.length, tab = dr.tab === 'decks' ? 'decks' : 'table';
  const tabs = drSeg([['table', 'Table'], ['decks', 'Decks']], tab, t => { dr.tab = t; renderDraft(); }, 'View'), at = h('span', { class: 'mut' });
  const head = h('div', { class: 'dhd' }, h('h2', { text: only ? 'Bots only' : 'Draft log' }), tab === 'table' ? at : null, h('span', { class: 'sp' }), only ? tabs : h('button', { onclick: () => { dr.log = false; renderDraft(); } }, 'Back'), only ? h('button', { class: 'ghost', onclick: drLeave }, 'Settings') : null, only ? h('button', { class: 'pri', onclick: () => startDraft({ ...drPrefs(), n: drPrefs().wn, role: 'watch' }) }, 'New draft') : null);
  if (only && tab === 'decks') { v.put(head, drRows(dr), codeLine('Draft code', dr.doc.seed)); return; }
  const step = d => { const n = Math.max(0, Math.min(total - 1, dr.at + d)); if (n !== dr.at) { dr.at = n; drDraw(); } return n < total - 1; }, stop = () => { clearInterval(S.drPlay); S.drPlay = 0; }; dr.at = Math.min(dr.at, total - 1);
  const play = h('button', { onclick: () => { if (S.drPlay) stop(); else S.drPlay = setInterval(() => { if (S.view !== 'draft' || !step(1)) { stop(); drDraw(); } }, 1400); drDraw(); } }), range = h('input', { type: 'range', min: 0, max: total - 1, value: dr.at, 'aria-label': 'Turn', oninput: () => { dr.at = +range.value; drDraw(); } }), prev = h('button', { onclick: () => step(-1) }, '‹ Turn'), next = h('button', { onclick: () => step(1) }, 'Turn ›'), table = h('div', { class: 'dleft' }), panel = h('div', { class: 'dpn dwhy' });
  v.put(head, h('div', { class: 'dlook' }, table, panel), h('div', { class: 'dpn dctl' }, prev, play, next, range));
  drDraw = () => {
    if (!table.isConnected) return; const t = all[dr.at], s = t.s, q = dr.doc.seats[s], open = drShown(dr, s), n = t.end.got.length, name = wiName(dr, s), says = t.end.pile < 0 ? (n ? 'left every pile and drew a card' : 'left every pile') : `took pile ${t.end.pile + 1} (${many(n, 'card')})`;
    at.textContent = `Turn ${dr.at + 1} of ${total}`; range.value = dr.at; prev.disabled = !dr.at; next.disabled = dr.at >= total - 1; play.textContent = S.drPlay ? '❚❚ Pause' : '▶ Play'; play.disabled = !S.drPlay && dr.at >= total - 1;
    const has = i => all.slice(0, dr.at + 1).filter(x => x.s === i).reduce((a, x) => a + x.end.got.length, 0), jump = i => { const k = all.findIndex((x, j) => j > dr.at && x.s === i), b = all.findIndex(x => x.s === i); dr.at = k < 0 ? b : k; drDraw(); };
    table.put(drTable(dr.doc.seats.map((x, i) => ({ face: drFace(x, i === dr.me ? myLook() : null), name: wiName(dr, i), on: i === s, fn: () => jump(i), tag: many(has(i), 'card') })), [h('h3', { text: `Turn ${dr.at + 1}` }), h('span', { class: 'mut', text: `${name} ${says}.` })]));
    const cards = l => h('div', { class: 'wlc' }, l.map(e => h('span', { 'data-peek': e.c.k }, faceEl(e.c.k))));
    panel.put(h('div', { class: 'dhd' }, h('h3', { text: name }), h('span', { class: 'mut', text: q.bot ? BTYPES[q.bot][0] : 'Player' })), !open ? h('p', { class: 'mut', text: `You can see what ${name} looked at once you have played each other.` }) : h('div', { class: 'dlist' }, t.looks.map(l => { const got = t.end.pile === l.i; return h('div', { class: 'wlk' + (got ? ' on' : '') }, h('div', { class: 'dhd' }, h('b', { text: `Pile ${l.i + 1}` }), h('span', { text: got ? 'taken' : 'left' }), q.bot ? h('span', { class: 'mut', title: 'What the cards are worth to this bot, and from which value it takes the pile', text: `worth ${l.val.toFixed(1)}, takes it from ${l.need.toFixed(1)}` }) : null), cards(l.cards.slice().reverse())); }),
      t.end.pile < 0 && n ? h('div', { class: 'wlk on' }, h('div', { class: 'dhd' }, h('b', { text: 'Stack' }), h('span', { text: 'drew this card' })), cards(t.end.got)) : null));
  };
  drDraw(); wiKeys = step;
}
let wiKeys = () => {};
