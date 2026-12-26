/* The Cards tab under Results, for the owner of the page: how often a deck wins with a card, and how early people draft it.
   The numbers are those of 17lands, but with few games. So groups of cards come first, a card with fewer than CF.few games is grey, and "Corrected" acts as if every card had 20 more games, 10 of them won. */
const CF = { by: 'r', sort: 'co', dir: -1, days: 0, few: 20, hide: false, picks: null };
const corr = (w, n) => (w + 10) / (n + 20);
// The middle one: a single odd pick doesn't move it. For winning this can't be used, because a game is only won or lost.
const median = l => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Human picks only, from finished drafts with boosters that are passed (not Winston). at: at which pick a card was taken; seen: the last pick at which somebody still saw it in a booster.
function pickStats(drafts) {
  const out = {}, add = (k, f, v) => { const y = out[k] = out[k] || { at: [], seen: [] }; y[f].push(v); };
  for (const d of drafts) {
    if (!d || !d.packs || !d.p || !d.seats || drWin(d)) continue; const rounds = d.packs.map(r => r.split('/').map(b => b.split(' '))), n = d.seats.length, size = rounds[0][0].length, mine = drKnown(d);
    if (rounds.some(r => r.length !== n) || mine.some(l => l.length < rounds.length * size)) continue;
    const human = s => !!d.seats[s].p && !d.seats[s].bot && !(d.auto || {})[s];
    rounds.forEach((packs, r) => packs.forEach((pack, from) => {
      const left = [...pack], last = {}; let s = from;
      for (let i = 0; i < size; i++) {
        const k = mine[s][r * size + i], at = left.indexOf(k); if (at < 0) break;   // not a draft we can follow
        if (human(s)) { add(k, 'at', i + 1); for (const c of new Set(left)) (last[c] = last[c] || {})[s] = i + 1; }
        left.splice(at, 1); s = r % 2 ? (s + n - 1) % n : (s + 1) % n;
      }
      for (const [k, by] of Object.entries(last)) for (const v of Object.values(by)) add(k, 'seen', v);
    }));
  }
  return out;
}
const CGROUPS = {
  r: ['Rarity', c => [{ C: 'Common', U: 'Uncommon', R: 'Rare', M: 'Mythic' }[c.r] || 'Other']], mv: ['Mana value', c => [isLand(c) ? 'Lands' : c.mv >= 6 ? '6 or more' : String(c.mv)]],
  col: ['Color', c => [isLand(c) ? 'Lands' : !c.cols ? 'Colorless' : c.cols.length > 1 ? 'Multicolor' : { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' }[c.cols]]], t: ['Type', c => [(String(c.t || '').match(/Creature|Planeswalker|Instant|Sorcery|Artifact|Enchantment|Land/) || ['Other'])[0]]],
  rm: ['Removal', c => [c.rm && c.rm !== 'geen' ? 'Removal' : 'Other cards']], ar: ['Archetype', c => (c.ar && c.ar.length ? c.ar : ['No archetype'])],
};
const CCOLS = [['n', 'Card', ''], ['h', 'Games in hand', 'Games in which somebody had this card in hand'], ['hp', 'Won in hand', 'How often that player won (GIH WR at 17lands)'], ['co', 'Corrected', 'The same, as if there were 20 more games of which 10 were won: with few games it stays near 50%'], ['op', 'Opening hand', 'How often a player won with this card in the opening hand (OH WR)'], ['np', 'Not drawn', 'How often a player won while the card stayed in the deck (GND WR)'], ['di', 'Difference', 'Won in hand minus not drawn: what drawing the card adds (IWD)'], ['at', 'Taken at pick', 'At which pick people take it: half of them earlier, half later (the median)'], ['se', 'Last seen at', 'The last pick at which it’s still in a booster: half of the time earlier, half later (the median)']];
function statRows(res, picks, by) {   // by: a group of CGROUPS, or '' for single cards
  const o = {}, zero = () => ({ h: 0, hw: 0, o: 0, ow: 0, d: 0, dw: 0, at: [], seen: [] });
  const keys = k => { const c = card(k); return !LIB.has(k) || c.basic ? [] : by ? CGROUPS[by][1](c) : [k]; }, get = k => o[k] = o[k] || { k, ...zero() };
  for (const y of cardStats(res)) for (const g of keys(y.k)) { const q = get(g); for (const f of ['h', 'hw', 'o', 'ow', 'd', 'dw']) q[f] += y[f]; }
  for (const [k, y] of Object.entries(picks || {})) for (const g of keys(k)) { const q = get(g); for (const f of ['at', 'seen']) q[f].push(...y[f]); }
  const p = (a, b) => (b ? a / b : null);
  return Object.values(o).map(q => { const hp = p(q.hw, q.h), np = p(q.dw, q.d); return { k: q.k, n: by ? q.k : card(q.k).n, h: q.h, hp, co: q.h ? corr(q.hw, q.h) : null, op: p(q.ow, q.o), np, di: hp == null || np == null ? null : hp - np, at: median(q.at), se: median(q.seen) }; });
}
function cardsView(all) {
  const draw = () => renderRes(), res = gamesLike(all, false).map(([, x]) => x).filter(x => !CF.days || x.ts > Date.now() - CF.days * 864e5);
  if (!CF.picks && !CF.busy && S.db) { CF.busy = true; S.db.collection('drafts').get().then(s => { CF.picks = pickStats(s.docs.map(d => d.data())); }).catch(() => { CF.picks = {}; }).finally(() => { CF.busy = false; if (S.view === 'res') renderRes(); }); }
  const seg = h('div', { class: 'row cfg' }, [...Object.entries(CGROUPS).map(([k, [t]]) => [k, t]), ['', 'Single cards']].map(([k, t]) => h('button', { class: 'sm' + (CF.by === k ? ' on' : ''), 'aria-pressed': String(CF.by === k), onclick: () => { CF.by = k; draw(); } }, t)));
  const bar = h('div', { class: 'row gfil' }, gamesSel(all, draw), h('select', { 'aria-label': 'Period', onchange: e => { CF.days = +e.target.value; draw(); } }, [[0, 'All time'], [7, 'Last 7 days'], [30, 'Last 30 days'], [365, 'Last year']].map(([v, t]) => h('option', { value: v, selected: CF.days === v }, t))), CF.by ? null : h('label', { class: 'cfh' }, h('input', { type: 'checkbox', checked: CF.hide, onchange: e => { CF.hide = e.target.checked; draw(); } }), `Hide cards with fewer than ${CF.few} games`));
  let l = statRows(res, CF.picks, CF.by); if (!CF.by && CF.hide) l = l.filter(y => y.h >= CF.few);
  const v = (y, f) => y[f] ?? (CF.dir < 0 ? -1e9 : 1e9); l.sort((a, b) => (CF.sort === 'n' ? CF.dir * String(a.n).localeCompare(String(b.n), 'en', { numeric: true }) : !CF.by && (b.h >= CF.few) - (a.h >= CF.few) || CF.dir * (v(a, CF.sort) - v(b, CF.sort))) || b.h - a.h || String(a.n).localeCompare(String(b.n)));
  const num = (y, f) => (f === 'h' ? y.h : f === 'at' || f === 'se' ? (y[f] == null ? '–' : String(y[f])) : f === 'di' ? (y.di == null ? '–' : (n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n))(Math.round(y.di * 100))) : pct(y[f]));
  const head = CCOLS.map(([f, t, tip]) => h('th', { class: f === 'n' ? '' : 'num', title: tip }, h('button', { class: CF.sort === f ? 'on' : '', onclick: () => { CF.dir = CF.sort === f ? -CF.dir : f === 'n' || f === 'at' || f === 'se' ? 1 : -1; CF.sort = f; draw(); } }, (f === 'n' && CF.by ? CGROUPS[CF.by][0] : t) + (CF.sort === f ? (CF.dir < 0 ? ' ↓' : ' ↑') : ''))));
  const show = y => { FIL.card = y.n; S.resTab = 'games'; draw(); };
  return [seg, bar, h('p', { class: 'intro' }, `From ${res.length} ${res.length === 1 ? 'game' : 'games'}. ${CF.by ? 'A group adds up all its cards, so it says something sooner than a single card.' : `Grey means fewer than ${CF.few} games in hand; those percentages say next to nothing. Click a card to see its games.`}`),
    l.length ? h('div', { class: 'wide cft' }, h('table', {}, h('tr', {}, head), l.slice(0, CF.more ? 1e9 : 80).map(y => h('tr', { class: !CF.by && y.h < CF.few ? 'few' : '', ...(CF.by ? {} : { 'data-peek': y.k }) }, CCOLS.map(([f]) => f === 'n' ? h('td', {}, CF.by ? y.n : h('button', { class: 'cfn', onclick: () => show(y) }, h('span', { class: 'cfi', style: card(y.k).img ? `background-image:url("${card(y.k).img}")` : '' }), y.n)) : h('td', { class: 'num', text: num(y, f) })))))) : h('p', { class: 'mut', text: 'No numbers yet: they come after the first game with a result.' }),
    l.length > 80 && !CF.more ? h('button', { onclick: () => { CF.more = true; draw(); } }, 'Show all cards') : null];
}
