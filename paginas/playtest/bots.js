'use strict';
/* The bots that draft along in Playtest. This is the player model of motor/draftsim.py, line by line: the same boosters and profiles give the
   same picks, which tests/bots.js checks. Change the model in both places. The page and the test use it through BOTS; nothing here touches the page. */
const BOTS = (() => {
  const COLORS = [...'WUBRG'], RARITY = { C: 0, U: .1, R: .5, M: .7 }, REMQ = { onvoorwaardelijk: 1, voorwaardelijk: .55 }, PLAYABLE = 2, SPELLS = 23;
  const comb = (n, from = 0) => (n ? COLORS.flatMap((c, i) => (i < from ? [] : comb(n - 1, i + 1).map(r => c + r))) : ['']);
  const PAIRS = comb(2), TRIPLES = comb(3), CONFIGS = [...COLORS, ...PAIRS, ...TRIPLES], canon = s => COLORS.filter(c => s.includes(c)).join('');
  const PARTS = ['power', 'colors', 'archetype', 'synergy', 'need', 'curve', 'removal', 'fixing', 'rarity', 'bomb', 'noise'];
  const sum = (l, f = x => x) => l.reduce((a, x) => a + f(x), 0), max = (l, f, none) => (l.length ? l.reduce((a, x) => (f(x) > f(a) ? x : a)) : none), min = (l, f) => l.reduce((a, x) => (f(x) < f(a) ? x : a));
  const byVal = (a, b) => b[0] - a[0], drop = (l, x) => l.splice(l.indexOf(x), 1);

  // stub: how hard to move off its colors; commit: the pick at which it settles; sig: weight of signals; noise; rar: likes rares; syn: weight of synergy
  // curve: round in which the curve starts to count; cap5: most 5+ drops before that hurts; rem: weight of removal; bombforce: chance that a bomb decides its colors; pref: liking for one color pair
  const TYPES = {
    signaallezer: { stub: .7, commit: 6, sig: 1.3, noise: .12, rar: .1, syn: .6, curve: [1, 2], cap5: [2, 3], rem: [.3, .8], bombforce: .25, pref: [0, 1] },
    forcer: { stub: 2.2, commit: 3, sig: .5, noise: .15, rar: .15, syn: .6, curve: [2, 2], cap5: [3, 3], rem: [.3, .8], bombforce: .9, pref: [2.5, 4] },
    'rare-drafter': { stub: .5, commit: 8, sig: .6, noise: .25, rar: 1.2, syn: .3, curve: [3, 3], cap5: [3, 4], rem: [.1, .5], bombforce: .5, pref: [0, .5] },
    synergiebouwer: { stub: 1, commit: 5, sig: .9, noise: .15, rar: .1, syn: 1, curve: [1, 2], cap5: [2, 3], rem: [.2, .6], bombforce: .3, pref: [.5, 1.5] },
    beginner: { stub: 1, commit: 10, sig: .3, noise: .6, rar: .5, syn: .2, curve: [3, 3], cap5: [4, 4], rem: [0, .4], bombforce: .6, pref: [0, 1] }
  };
  const TABLE = ['signaallezer', 'signaallezer', 'signaallezer', 'forcer', 'forcer', 'rare-drafter', 'synergiebouwer', 'beginner'];
  const THRESHOLD = [3, 7, 13];

  function profile(rng, type) {
    const t = TYPES[type], uni = (a, b) => a + rng() * (b - a), int = (a, b) => a + Math.floor(rng() * (b - a + 1)), jit = (v, f = .2) => v * (1 + uni(-f, f));
    return { type, stub: jit(t.stub), commit: Math.max(2, Math.round(jit(t.commit, .25))), sig: jit(t.sig), noise: jit(t.noise), rar: jit(t.rar), syn: Math.min(1, jit(t.syn)), curve: int(...t.curve), cap5: int(...t.cap5),
      rem: uni(...t.rem), remtarget: int(3, 5), bombforce: Math.min(1, jit(t.bombforce)), pref_pair: PAIRS[int(0, 9)], pref: uni(...t.pref) };
  }
  const gauss = (rng, sd) => sd * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

  // ---- cards. c is a card from cards.json; sc, sa, ar, rm, bomb, sb, ba (needs a deck around it), fx (fixing: weight and colors, '*' is any) and lc (what a land makes) come from the set
  function cost(s) {
    const mono = {}, hyb = [];
    for (const [, t] of String(s || '').toUpperCase().matchAll(/\{([^}]*)\}/g)) {
      if (t.includes('/')) { const cs = [...new Set(t.split('/').filter(x => COLORS.includes(x)))]; if (cs.length > 1) hyb.push(cs); else if (cs.length) mono[cs[0]] = (mono[cs[0]] || 0) + 1; } else for (const x of t) if (COLORS.includes(x)) mono[x] = (mono[x] || 0) + 1;
    }
    return { mono, hyb };
  }
  function prepare(c) {
    const land = /\bLand\b/.test(c.t || ''), { mono, hyb } = cost(c.c), ms = Object.keys(mono), score = +(c.sc ?? 2), k = { k: c.k, nr: c.nr, n: c.n, r: c.r, score, sarch: +(c.sa || score), arch: [...new Set((c.ar || []).map(canon).filter(Boolean))], bomb: !!c.bomb, remq: REMQ[c.rm] || 0,
      fix: c.fx || null, creature: /\bCreature\b/.test(c.t || ''), mv: land ? 0 : c.mv || 0, cols: canon(c.cols || ''), mono, hyb, land, lcols: land ? c.lc || '' : '', basic: !!(c.basic || c.basicOf), sb: !!c.sb, ba: !!c.ba, need: [...new Set([...ms, ...hyb.flat()])], cast: {}, ext: {} };
    for (const cfg of CONFIGS) {
      k.cast[cfg] = ms.every(x => cfg.includes(x)) && hyb.every(q => q.some(x => cfg.includes(x)));
      const ex = ms.filter(x => !cfg.includes(x)); let pips = sum(ex, x => mono[x]);
      for (const q of hyb) if (!q.some(x => cfg.includes(x) || ex.includes(x))) { ex.push(canon(q.join(''))[0]); pips++; }
      k.ext[cfg] = [ex, pips];
    }
    k.greedy = k.bomb && ![...COLORS, ...PAIRS].some(x => k.cast[x]);   // a bomb that no deck of two colors can cast
    return k;
  }
  // a table of cards with their synergies; size is the number of cards in a booster, rounds the number of boosters per player, picks what a player takes in total without basics
  function world(cards, pairs, { size, rounds = 3, picks = size * rounds }) {
    const by = new Map(cards.map(c => [c.k, prepare(c)])), syn = new Map(), add = (a, b, v) => { if (!syn.has(a)) syn.set(a, new Map()); syn.get(a).set(b, v); };
    for (const [a, b, v, heaven] of pairs || []) for (const [x, y] of [[a, b], [b, a]]) add(x, y, heaven ? Infinity : v);
    return { by, syn, size, rounds, picks };
  }

  class Bot {
    constructor(world, prof, rng) { Object.assign(this, { w: world, p: prof, rng, pool: [], S: Object.fromEntries(COLORS.map(c => [c, 0])), mem: {}, main: null, forced: null, switches: 0, log: [] }); }
    done() { return this.pool.filter(k => !k.basic).length; }
    fixc() { const f = Object.fromEntries(COLORS.map(c => [c, 0])); for (const k of this.pool) if (k.fix) for (const c of k.fix[1] === '*' ? COLORS : k.fix[1]) f[c] += k.fix[0]; return f; }
    fixTriple(cfg) { return sum(this.pool, k => { if (!k.fix) return 0; const ov = k.fix[1] === '*' ? 3 : [...cfg].filter(c => k.fix[1].includes(c)).length; return k.fix[0] * (ov >= 2 ? 1 : ov ? .5 : 0); }); }
    valueIn(k, cfg) {
      const d = k.sarch - k.score; if (d <= 0 || !k.arch.length) return k.score;
      return k.score + (k.arch.includes(cfg) ? this.p.syn * d : cfg.length === 3 && k.arch.some(a => a.length === 2 && [...a].every(c => cfg.includes(c))) ? .5 * this.p.syn * d : 0);
    }
    synergy(k, rel) {   // how well a card goes with what it has; rel: per card number, how likely it is that this card gets played
      const e = this.w.syn.get(k.nr); if (!e) return 0;
      const pos = []; let heav = 0, neg = 0;
      for (const p of this.pool) { const v = e.get(p.nr), r = rel.get(p.nr) || 0; if (v == null || r <= 0) continue; if (v === Infinity) heav += .7 * r; else if (v < 0) neg += .5 * r; else pos.push(Math.max(0, v - 1.5) * .12 * r); }
      pos.sort((a, b) => b - a); const damp = [1, .7, .5, .35, .25, .2];
      return Math.min(1.5, sum(pos.map((v, i) => v * damp[Math.min(i, 5)]))) + Math.min(1.4, heav) - Math.min(1, neg);
    }
    rate(cfg) { const s = sum([...cfg], c => this.S[c]) * this.p.sig, l = cfg.length, cl = (a, b, x) => Math.min(b, Math.max(a, x)); return l === 1 ? cl(.1, .5, .28 + .15 * s) : l === 2 ? cl(.25, .85, .6 + .12 * s) : cl(.3, .9, .7 + .08 * s); }
    table() {   // what the deck is expected to be worth in each combination of colors
      const n0 = this.done(), rem = this.w.picks - n0, rows = {}, spells = this.pool.filter(k => !k.land && !k.sb);
      for (const cfg of CONFIGS) {
        const vals = spells.filter(k => k.cast[cfg]).map(k => this.valueIn(k, cfg)).filter(v => v >= PLAYABLE).sort((a, b) => b - a), n = vals.length, E = rem * this.rate(cfg), slots = Math.min(Math.max(0, SPELLS - n), E);
        const sig = sum([...cfg], c => this.S[c]) / cfg.length * this.p.sig;
        let D = sum(vals.slice(0, SPELLS)) + slots * (2.4 + .35 * Math.max(-1, Math.min(1, sig))) - 1.5 * Math.max(0, SPELLS - n - E);
        if (cfg.length === 3) D -= 4 + 8 * Math.max(0, 1 - this.fixTriple(cfg) / 3);
        if (n0) { const pp = this.p.pref_pair; if (cfg === pp) D += this.p.pref; else if (cfg.length === 3 && [...pp].every(c => cfg.includes(c))) D += .5 * this.p.pref; }
        if (this.forced && this.forced.cast[cfg]) D += 5;
        rows[cfg] = { D, n, E };
      }
      return rows;
    }
    fit(k, w, fixc) {   // how well a card suits the colors it is heading for, 0 to 1
      if (k.land) { const lc = k.lcols; if (lc === '*') return 1; if (!lc) return .7; return sum(CONFIGS, cfg => { const n = [...cfg].filter(c => lc.includes(c)).length; return w[cfg] * (n >= Math.min(2, lc.length) ? 1 : n ? .4 : .1); }); }
      return sum(CONFIGS, cfg => {
        let f = 0;
        if (k.cast[cfg]) f = 1;
        else if (cfg.length < 3) { const [ex, pips] = k.ext[cfg]; f = ex.length === 1 ? (pips === 1 ? .3 + Math.min(.4, fixc[ex[0]] * .3) : .1 + Math.min(.2, fixc[ex[0]] * .1)) : Math.min(.5, Math.min(...ex.map(c => fixc[c])) / (1.5 * pips)); }
        return w[cfg] * f;
      });
    }
    signals(pack, pi) {   // good cards that come late say that the players before you don't want that color
      if (pi <= 1) return; const best = {}, good = {};
      for (const c of COLORS) { const l = pack.filter(k => !k.land && k.cols.includes(c) && k.cols.length <= 2); best[c] = l.length ? Math.max(...l.map(k => k.score)) : 1; good[c] = l.filter(k => k.score >= 3).length; }
      const mb = sum(COLORS, c => best[c]) / 5, mg = sum(COLORS, c => good[c]) / 5, a = .2 * Math.min(1, (pi - 1) / 4);
      for (const c of COLORS) this.S[c] += a * (best[c] - mb + .3 * (good[c] - mg) - this.S[c]);
    }
    newRound(r) {   // the boosters come from the other side: what you saw there before counts again
      if (!r) return; this.mem[(r - 1) % 2] = { ...this.S }; const m = this.mem[r % 2];
      for (const c of COLORS) this.S[c] = m ? .6 * m[c] + .4 * this.S[c] : this.S[c] * .3;
    }
    // r: round from 0, pi: pick from 1. forced: this card is taken whatever it thinks (a player's own pick); quiet: without chance
    pick(pack, r, pi, { forced = null, quiet = false } = {}) {
      const p = this.p, pool = this.pool, nd = this.done(), rnd = this.w.rounds < 2 ? 0 : Math.round(r * 2 / (this.w.rounds - 1)), rows = this.table(), events = [];
      const Deff = Object.fromEntries(CONFIGS.map(c => [c, rows[c].D])), thr = () => THRESHOLD[rnd] * p.stub * (this.forced && this.main && this.forced.cast[this.main] ? 2 : 1);
      if (this.main) Deff[this.main] += thr();
      const best = max(CONFIGS, c => Deff[c]);
      if (!this.main && nd + 1 >= p.commit && nd >= 1) { this.main = best; events.push(['settle', best]); } else if (this.main && best !== this.main) { events.push(['switch', this.main, best]); this.main = best; this.switches++; }
      const T = 2.2 * (1 - nd / this.w.picks) + .4, mx = Math.max(...Object.values(Deff)); let w = {};
      if (!nd) for (const c of CONFIGS) w[c] = 1 / CONFIGS.length;
      else {
        for (const c of CONFIGS) w[c] = Math.exp((Deff[c] - mx) / T);
        const z = sum(CONFIGS, c => w[c]), lock = this.main ? [.45, .65, .8][rnd] : 0; for (const c of CONFIGS) { w[c] /= z; if (this.main) w[c] = (1 - lock) * w[c] + (c === this.main ? lock : 0); }
      }
      const ref = this.main || max(CONFIGS, c => w[c]), fixc = this.fixc(), bucket = k => (k.mv <= 2 ? 2 : Math.min(5, k.mv));
      const refs = pool.filter(k => !k.land && k.cast[ref] && this.valueIn(k, ref) >= PLAYABLE && !k.sb), cb = { 2: 0, 3: 0, 4: 0, 5: 0 }; for (const k of refs) cb[bucket(k)]++;
      const ncre = refs.filter(k => k.creature).length, n2c = refs.filter(k => k.creature && k.mv === 2).length, nrem = refs.filter(k => k.remq > 0).length;
      const triW = sum(TRIPLES, c => w[c]), splash = pool.filter(k => k.score >= 3.2 && !k.land && !k.cast[ref] && k.ext[ref][0].length === 1 && k.ext[ref][1] === 1), fixI = triW + .5 * Math.min(1, splash.length / 3), splashC = splash.map(k => k.ext[ref][0][0]);
      const open = Math.exp(-((nd / (.6 * p.commit)) ** 1.5)), has = new Set(pool.filter(k => !k.land).flatMap(k => k.need)), rel = new Map();
      for (const k of pool) if (!k.basic) { const f = nd ? this.fit(k, w, fixc) : 1; rel.set(k.nr, Math.max(rel.get(k.nr) || 0, f + open * (1 - f))); }
      const curveOn = rnd + 1 >= p.curve, deep = (pi - 1) / Math.max(1, this.w.size - 1);
      const scored = pack.map(k => {
        const q = Object.fromEntries(PARTS.map(x => [x, 0]));
        if (k.basic) { q.power = -10; return [-10, k, q]; }
        let fit = this.fit(k, w, fixc); fit += open * (1 - fit);
        q.power = k.score; q.colors = k.score * (fit - 1);
        if (!k.land && k.need.length >= 2 && !COLORS.some(c => k.cast[c]) && !this.main) q.colors -= .18 * k.score * (k.need.length - 1) * Math.max(0, 1 - nd / Math.max(2, p.commit)) * (.4 + .6 * k.need.filter(c => !has.has(c)).length / k.need.length);
        if (nd) q.synergy = (.4 + p.syn) * this.synergy(k, rel) * Math.min(1, fit + .35);
        if (k.sarch > k.score && k.arch.length && nd) {
          const a = sum(CONFIGS, c => (!k.cast[c] ? 0 : k.arch.includes(c) ? w[c] : c.length === 3 && k.arch.some(x => x.length === 2 && [...x].every(y => c.includes(y))) ? .5 * w[c] : 0));
          q.archetype = p.syn * (k.sarch - k.score) * a * (k.ba && pool.filter(j => j.arch.some(x => k.arch.includes(x))).length < 3 ? .3 : 1);
        }
        if (!k.land && !k.sb && nd) q.need = .15 * sum([...PAIRS, ...TRIPLES], c => { const sh = SPELLS - rows[c].n - rows[c].E; return sh > 0 && k.cast[c] && this.valueIn(k, c) >= PLAYABLE ? w[c] * Math.min(8, sh) : 0; });
        if (!k.land && k.cast[ref] && nd) {
          let c = 0, gap = 0; const b = bucket(k);
          if (curveOn) { c += .05 * (3 - Math.min(k.mv, 6)) * (rnd <= 1 ? 1 : .5); if (k.mv >= 5 && cb[5] >= p.cap5) c -= .6; gap = rnd === 2 ? .6 + .4 * deep : .5; }
          if (rnd === 2) gap = Math.max(gap, .7 + .5 * deep);
          if (gap > 0) {
            const want = { 2: 8, 3: 5, 4: 3 }[b]; if (want) c += .5 * gap * Math.max(0, (want - cb[b]) / want); else if (cb[5] >= 4) c -= .4 * gap;
            if (k.creature) c += .4 * gap * Math.max(0, (15 - ncre) / 15) * Math.min(1, nd / 20);
          }
          if (k.creature && k.mv === 2 && (curveOn || rnd >= 1)) c += .35 * Math.max(0, (5 - n2c) / 5) * Math.min(1, nd / 12);
          q.curve = c;
        }
        if (k.remq > 0) q.removal = 1.2 * p.rem * k.remq * Math.max(0, 1 - nrem / p.remtarget) * fit;
        if (k.fix && nd) {
          const [wg, cs] = k.fix, hit = l => [...l].filter(c => cs.includes(c)).length;
          q.fixing = 1.2 * wg * fixI * (cs === '*' ? 1 : .5 * sum(TRIPLES.filter(c => hit(c) >= 2), c => w[c]) / Math.max(triW, 1e-9) + .5 * (hit(splashC) && hit(ref) ? 1 : .3));
        }
        q.rarity = p.rar * (RARITY[k.r] || 0);
        if (k.bomb) q.bomb = k.greedy ? (Math.max(4, k.score) - k.score) * sum(CONFIGS, c => w[c] * (k.cast[c] || !k.ext[c][0].length ? 1 : Math.min(1, Math.min(...k.ext[c][0].map(x => fixc[x])) / 1.5))) : .3 * fit;
        q.noise = quiet ? 0 : gauss(this.rng, p.noise);
        return [sum(PARTS, x => q[x]), k, q];
      }).sort(byVal);
      const own = scored[0][1], got = forced ? pack.find(k => k.k === forced) || own : own;
      if (got.bomb && !got.greedy && !this.forced && rnd === 0 && pi <= 6 && this.rng() < p.bombforce) { this.forced = got; events.push(['force', got.k]); }
      pool.push(got); this.log.push({ r, pi, got: got.k, own: own.k, main: this.main, ref, scored: scored.map(([v, k, q]) => [k.k, v, q]), events });
      return got;
    }

    // ---- the deck after the draft: the best 23 spells in one, two or three colors, perhaps with a splash
    deck() {
      const pool = this.pool.filter(k => !k.basic), spells = pool.filter(k => !k.land && !k.sb), fixc = this.fixc(), synW = .5 * (.4 + this.p.syn), opts = CONFIGS.flatMap(b => [[b, ''], ...(b.length < 3 ? COLORS.filter(c => !b.includes(c)).map(c => [b, c]) : [])]); let best = null;
      for (const [base, spl] of opts) {
        const all = canon(base + spl), rel = new Map(pool.filter(k => !k.land && (k.cast[base] || spl && k.cast[all])).map(k => [k.nr, 1])), val = (k, cfg) => this.valueIn(k, cfg) + synW * this.synergy(k, rel);
        const main = spells.filter(k => k.cast[base]).map(k => [val(k, base), k]);
        const extra = spl ? spells.filter(k => !k.cast[base] && k.ext[base][0].length === 1 && k.ext[base][0][0] === spl && k.ext[base][1] === 1 && k.score >= 3).map(k => [val(k, all) - .6, k]).sort(byVal).slice(0, 3) : [];
        if (spl && !extra.length) continue;
        const cand = [...main, ...extra].sort(byVal), deck = choose(cand); if (spl && !deck.some(([, k]) => !k.cast[base])) continue;
        const v = sum(deck, x => x[0]) - 3 * Math.max(0, SPELLS - deck.length) - 1.5 * deck.filter(x => x[0] < PLAYABLE).length - (base.length === 3 ? 4 + 8 * Math.max(0, 1 - this.fixTriple(base) / 3) : 0) - (spl ? 1.5 + (fixc[spl] >= .5 ? 0 : 2) : 0);
        if (!best || v > best.val) best = { val: v, base, splash: spl, spells: deck.map(x => x[1].k), short: SPELLS - deck.length };
      }
      const cols = best.base + best.splash;
      best.lands = pool.filter(k => k.land && (!k.fix || k.fix[1] === '*' || [...cols].filter(c => k.fix[1].includes(c)).length >= 2)).slice(0, 4).map(k => k.k);
      return best;
    }
  }
  function choose(all) {
    const deck = all.slice(0, SPELLS), rest = all.slice(SPELLS), v = x => x[0], cre = () => deck.filter(x => x[1].creature).length, swap = (out, inn) => { drop(deck, out); drop(rest, inn); deck.push(inn); rest.push(out); };
    for (let i = 0; i < 10 && cre() < 14; i++) { const c = rest.filter(x => x[1].creature), n = deck.filter(x => !x[1].creature); if (!c.length || !n.length) break; const inn = max(c, v), out = min(n, v); if (inn[0] < out[0] - 1) break; swap(out, inn); }
    for (let i = 0; i < 10; i++) { const big = deck.filter(x => x[1].mv >= 5), small = rest.filter(x => x[1].mv <= 4); if (big.length <= 5 || !small.length) break; const out = min(big, v), inn = max(small, v); if (inn[0] < out[0] - .7) break; swap(out, inn); }
    for (let i = 0; i < 6; i++) {
      const twos = rest.filter(x => x[1].mv === 2); if (deck.filter(x => x[1].mv === 2).length >= 5 || !twos.length) break;
      const n = cre(), inn = max(twos, x => x[0] + (x[1].creature ? .3 : 0)), outs = deck.filter(x => x[1].mv >= 3 && (inn[1].creature || !x[1].creature || n > 14)); if (!outs.length) break;
      const out = min(outs, x => x[0] - .15 * x[1].mv); if (inn[0] < out[0] - .8) break; swap(out, inn);
    }
    return deck.sort(byVal);
  }

  // which types sit at a table with n bots: the table of the set, or a draw from it when there are fewer
  function types(rng, n, table = TABLE) { const l = [...table]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return Array.from({ length: n }, (_, i) => l[i % l.length]); }

  /* A draft: packs[round][seat] is a list of cards, seats a profile per seat with bot true or false. Boosters wait at a seat until its player has picked, so nobody waits
     for the others within a round. Nothing depends on the order in which seats pick: the same packs, bots and picks of the players always give the same draft. */
  class Draft {
    constructor(world, packs, seats, rngs) {
      Object.assign(this, { w: world, packs, n: seats.length, seats, r: -1, over: false, start: [] }); this.bots = seats.map((p, i) => new Bot(world, p, rngs[i])); this.next();
    }
    next() { this.r++; if (this.r >= this.packs.length) { this.over = true; this.r = this.packs.length - 1; return; } this.start[this.r] = this.bots.map(b => b.log.length); this.bots.forEach(b => b.newRound(this.r)); this.q = this.packs[this.r].map(p => [p.map(k => this.w.by.get(k))]); }
    left(s) { return this.r % 2 ? (s + this.n - 1) % this.n : (s + 1) % this.n; }   // who gets the booster next
    pi(s) { return this.bots[s].log.length - this.start[this.r][s] + 1; }
    pack(s) { return !this.over && this.q[s][0] || null; }
    take(s, k = null, opt = {}) {   // a player takes k, a bot (without k) takes what it likes best
      const pack = this.pack(s); if (!pack || k && !pack.some(c => c.k === k)) return null;
      const pi = this.pi(s), b = this.bots[s]; b.signals(pack, pi); const got = b.pick(pack, this.r, pi, { forced: k, ...opt }); this.q[s].shift(); const rest = [...pack]; drop(rest, got); if (rest.length) this.q[this.left(s)].push(rest);
      if (this.q.every(l => !l.length)) this.next();
      return got.k;
    }
    run(play = () => null) {   // play(seat, how many cards it has) gives a pick that is already known; without one a player has to choose, and the bots go on as far as they can
      for (let go = true; go && !this.over;) { go = false; for (let s = 0; s < this.n && !this.over; s++) while (this.pack(s)) { const bot = this.seats[s].bot, k = play(s, this.bots[s].log.length); if (!bot && !k || !this.take(s, k) && !(bot && k && this.take(s))) break; go = true; if (this.over) break; } }
      return this;
    }
  }
  return { COLORS, CONFIGS, PARTS, TYPES, TABLE, profile, prepare, world, Bot, Draft, types };
})();
if (typeof module !== 'undefined') module.exports = BOTS;
