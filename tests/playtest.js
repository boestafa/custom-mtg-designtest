// Speelt vaste situaties na in Playtest, met twee spelers in een echte browser.
//   node tests/playtest.js            alles
//   node tests/playtest.js equip      alleen de tests met "equip" in de naam ("equip|stack": een van beide)
//   DEEL=1/2 node tests/playtest.js   de eerste helft; draai de tweede tegelijk met een andere POORT
// Nodig: Node, Chrome en playwright-core (npm install --no-save playwright-core).
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();

const KIT = path.join(__dirname, '..'), PY = process.env.PYTHON || 'python3';
const PORT = +process.env.POORT || 8765, WORKERS = +process.env.TAFELS || 3;
const only = process.argv.slice(2).join(' ').toLowerCase();

/* the example set plus a few cards that exist only for these tests */
function makeSet() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-test-'));
  fs.cpSync(path.join(KIT, 'set'), path.join(dir, 'set'), { recursive: true });
  const file = path.join(dir, 'set', 'kaarten.csv');
  const head = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(';');
  const [cols, ...rows] = fs.readFileSync(path.join(__dirname, 'kaarten.csv'), 'utf8').trim().split('\n').map(splitCsv);
  const cell = x => /[;"\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;
  const extra = rows.map(r => head.map(c => cell((r[cols.indexOf(c)] || '').replace(/\\n/g, '\n'))).join(';'));
  fs.appendFileSync(file, (fs.readFileSync(file, 'utf8').endsWith('\n') ? '' : '\n') + extra.join('\n') + '\n');
  const sj = path.join(dir, 'set', 'set.json'), set = JSON.parse(fs.readFileSync(sj, 'utf8'));
  set.mechanieken = [...(set.mechanieken || []), { naam: 'Oogst', bij_resolven: 'exile a land you control' },
    { naam: 'Plicht', teken: 'zandloper', vanuit: 'battlefield', sorcery: true, eens_per_beurt: true, offer_eindstap: true },
    { naam: 'Spiegel', vanuit: 'hand', cast: true, bij_binnenkomst: "create a token that's a copy of ~" },
    { naam: 'Sluip', vanuit: 'hand', cast: true, onder_tegenstander: true },
    { naam: 'Draagtocht', effect: 'Ride target creature you control.', sorcery: true, koppel: { min_toughness: 1, toestand: 'gedragen' } }];
  fs.writeFileSync(sj, JSON.stringify(set));
  const r = spawnSync(PY, [path.join(KIT, 'kit.py'), '--map', dir, 'bouw', '--zonder-sim'], { encoding: 'utf8' });
  if (r.status) { console.error(r.stdout + r.stderr); process.exit(1); }
  return dir;
}
function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (const ch of line.replace(/\r$/, '')) { if (ch === '"') q = !q; else if (ch === ';' && !q) { out.push(cur); cur = ''; } else cur += ch; }
  return [...out, cur];
}

/* a table with two players. f = the active player, o = the opponent */
class Table {
  constructor(browser, id) { this.browser = browser; this.id = id; this.errors = []; this.fails = []; }
  async open() {
    const one = async name => {
      const ctx = await this.browser.newContext({ viewport: { width: 1300, height: 850 }, reducedMotion: process.env.ANIMATIES ? 'no-preference' : 'reduce' }), p = await ctx.newPage();
      p.setDefaultTimeout(6000);
      p.on('pageerror', e => this.errors.push(e.message));
      await p.goto(`http://localhost:${PORT}/playtest/`);
      await p.waitForFunction(() => typeof S !== 'undefined' && S.db && LIB.size > 5);
      await p.waitForFunction(() => S.uid && S.accReady);
      await p.evaluate(n => { S.idleWait = 1e9; return S.db.doc('accounts/' + S.uid).set({ n, ts: 1 }); }, name);
      await p.waitForFunction(() => S.acc && !modalClose);   // the window that asks for a username closes by itself
      return p;
    };
    const [p, q] = await Promise.all([one('A'), one('B')]);
    await p.evaluate(async ([id, tab]) => {
      const deck = { deck: 'd' + id, deckName: 'D', ready: true };
      await S.db.doc('decks/d' + id).set({ name: 'D', cards: { basic_G: 20, basic_R: 10, basic_U: 10 }, by: 'x' });
      await S.db.doc('lobby/' + id).set({ title: id, created: 1, status: 'lobby', host: S.tab, seats: { a: { tab: S.tab, name: 'A', ...deck }, b: { tab, name: 'B', ...deck } } });
    }, [this.id, await q.evaluate(() => S.tab)]);
    await p.waitForFunction(id => S.lobbies ? S.lobbies[id] : true, this.id);
    await p.evaluate(async id => { for (let i = 0; i < 40; i++) { try { await startGame(id); return; } catch (e) { await new Promise(r => setTimeout(r, 150)); } } }, this.id);
    for (const x of [p, q]) await x.waitForFunction(() => S.view === 'game' && G && G.status === 'play' && !S.spect, null, { timeout: 15000 });
    this.F = await p.evaluate(() => G.turn.active); this.O = this.F === 'a' ? 'b' : 'a';
    [this.f, this.o] = this.F === 'a' ? [p, q] : [q, p];
    await p.evaluate(() => upd({ mg: null }));   // both keep their hand; one of the tests is about the opening hands
    for (const x of [p, q]) await x.waitForFunction(() => !G.mg && !modalClose);
  }
  // an empty table in the first main phase, with exactly these cards: { id: ['Name', 'F' or 'O', { extra fields }] }
  async setup(cards = {}, more = {}) {
    for (const p of [this.f, this.o]) await p.evaluate(() => { if (S.pick) endPick(null); if (typeof modalClose === 'function') modalClose(); hideMenu(); });
    await this.f.evaluate(([F, O, cs, more]) => {
      const p = {}, all = [...LIB.values()];
      const key = n => { const c = all.find(c => c.n === n); if (!c) throw Error('kaart bestaat niet: ' + n); return c.k; };
      for (const [i, c] of Object.entries(G.cards)) if (c && c.z !== 'lib') p[i] = null;
      const etb = {}; for (const i of Object.keys(G.etb || {})) etb[i] = null;
      let i = 0;
      for (const [id, [n, s, x]] of Object.entries(cs)) p[id] = { ...Object.fromEntries(Object.keys(G.cards[id] || {}).map(k => [k, null])), k: key(n), z: 'bf', o: s === 'F' ? F : O, c: s === 'F' ? F : O, et: -3, s: i++, t: false, ...(x || {}) };   // patches are merged: without the nulls a card keeps the damage or counters that a card with the same id had in the test before
      upd({ status: 'play', mg: null, bd: 0, res: null, over: null, lostDraw: null, cd: 0, cdr: null, cdm: null, etb, find: { a: null, b: null }, dl: Object.fromEntries(Object.keys(G.dl || {}).map(k => [k, null])), tc: Object.fromEntries(Object.keys(G.tc || {}).map(k => [k, null])), _: { nt: true }, rx: null, life: { a: 20, b: 20 }, cards: p, lp: { a: 0, b: 0 },
        pass: { a: 0, b: 0 }, turn: { n: G.turn.n, active: F, ph: PHIDX.main1, ack: { a: false, b: false }, pr: F, step: G.turn.step + 1 }, ...more });
    }, [this.F, this.O, cards, more]);
    const want = Object.keys(cards).sort().join();
    for (const p of [this.f, this.o]) await p.waitForFunction(w => Object.entries(G.cards).filter(([, c]) => c && c.z !== 'lib').map(([i]) => i).sort().join() === w && !WQ && !WBUSY, want);
  }
  lands(n, basic = 'Mountain', side = 'F') { const o = {}; for (let i = 0; i < n; i++) o[`l${side}${basic[0]}${i}`] = [basic, side, { z: 'land' }]; return o; }
  // waits until the expression (seen by the opponent, so it was synchronised) has the expected value
  async is(what, expr, expected, page = this.o) {
    let got; const end = Date.now() + 10000;   // the players pass by themselves with a pause in between, so a trigger on a spell takes about 4 seconds
    do {
      got = await page.evaluate(e => { try { return (0, eval)(e); } catch (x) { return 'fout: ' + x.message; } }, expr);
      if (JSON.stringify(got) === JSON.stringify(expected)) return;
      await new Promise(r => setTimeout(r, 60));
    } while (Date.now() < end);
    throw Error(`${what}: ${JSON.stringify(got)}, verwacht ${JSON.stringify(expected)}`);
  }
  zone(id) { return `(G.cards.${id} || {}).z || 'weg'`; }
  life(side) { return `G.life.${side === 'F' ? this.F : this.O}`; }
  async do(fn, arg, page = this.f) { await page.evaluate(fn, arg); }
  async calm(page) { if (process.env.ANIMATIES) { await page.waitForFunction(() => !fxBusy()); await new Promise(r => setTimeout(r, 120)); await page.waitForFunction(() => !fxBusy()); } }   // what follows an animation has appeared
  async click(id, page = this.f) { await this.calm(page); await page.locator(`#v-game .gc[data-cid="${id}"]`).first().click({ force: true }); }
  async button(name, page = this.f) { await page.getByRole('button', { name, exact: typeof name === 'string' }).first().click(); }
  async pass(page) { await page.waitForFunction(() => !$('#okbtn').disabled); await page.evaluate(() => okClick()); }
  // both players pass until the stack is empty; somebody who cannot respond is not asked, so who has to pass is not fixed
  async resolve() {
    for (let i = 0; i < 60; i++) {
      if (!await this.o.evaluate(() => stackCards().length)) return;
      for (const p of [this.f, this.o]) await p.evaluate(() => { if (stackCards().length && !fxBusy() && prioOf(G.turn) === S.persp && !$('#okbtn').disabled) okClick(); });
      await new Promise(r => setTimeout(r, 100));
    }
    throw Error('de stack loopt niet leeg');
  }
  // what both players see when a test fails: helps with failures that only happen on a slow machine
  async state() {
    const one = p => p.evaluate(() => [PH[G.turn.ph].id, 'kaarten ' + Object.entries(G.cards).filter(([, c]) => c && c.z !== 'lib').map(([i, c]) => i + ':' + c.z).join(' '), WQ || WBUSY ? 'nog aan het opslaan' : '', S.view === 'game' ? '' : 'pagina ' + S.view + (S.tafel ? ', tafel' : '') + (S.dr ? ', draft' : ''), S.pick ? 'kiest ' + [...S.pick.ids].join() : '', modalClose ? 'venster ' + $('#modal').textContent.slice(0, 90) : ''].filter(Boolean).join(' | ')).catch(e => e.message.split('\n')[0]);
    return `\n      actief: ${await one(this.f)}\n      ander:  ${await one(this.o)}`;
  }
  // the same page on a phone: a small screen and a finger. Afterwards the page is a computer again.
  async phone(w, hgt, fn, page = this.f) {
    const size = page.viewportSize(), cd = await page.context().newCDPSession(page), wait = ms => new Promise(r => setTimeout(r, ms));
    const ev = (type, p) => cd.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
    // a list that is being redrawn has no place for a moment, so look again for up to a second
    const at = async q => { if (Array.isArray(q)) return q; let b; for (let i = 0; !b && i < 20; i++) { if (i) await wait(50); b = await page.locator(q).first().boundingBox(); } if (!b) throw Error('niet in beeld: ' + q); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const finger = {
      tap: async q => { await ev('touchStart', await at(q)); await ev('touchEnd'); await wait(60); },
      hold: async q => { await ev('touchStart', await at(q)); await wait(450); await ev('touchEnd'); await wait(60); },
      move: async (q, to, during) => { const a = await at(q), b = await at(to); await ev('touchStart', a); for (let i = 1; i <= 6; i++) await ev('touchMove', [0, 1].map(k => a[k] + (b[k] - a[k]) * i / 6)); if (during) await during(); await ev('touchEnd'); await wait(60); },
      hand: id => page.evaluate(id => { const o = $('[data-hand]').getBoundingClientRect(), e = CE.get(id); return [o.left + e.offsetLeft - (e.offsetParent === $('[data-hand]').offsetParent ? $('[data-hand]').offsetLeft : 0) + 6, o.top + 40]; }, id),   // the strip of a card that sticks out of the fan
    };
    await page.setViewportSize({ width: w, height: hgt }); await cd.send('Emulation.setTouchEmulationEnabled', { enabled: true }); await wait(150);
    try { await fn(finger); } finally { await cd.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await cd.detach(); await page.evaluate(() => { hideMenu(); if (modalClose) modalClose(); touch = false; }); await page.setViewportSize(size); }
  }
  async phase(id, page = this.o) { await this.is('fase', 'PH[G.turn.ph].id', id, page); }
}

const TESTS = [];
// { apart: true }: the test changes something for every table (they share one database), so it runs after the others, on its own
const test = (name, fn, o = {}) => TESTS.push([name, fn, !!o.apart]);
require('./situaties.js')(test);

(async () => {
  const [part, parts] = (process.env.DEEL || '1/1').split('/').map(Number);
  const todo = TESTS.filter(([n]) => only.split('|').some(q => n.toLowerCase().includes(q))).filter((_, i) => i % parts === part - 1), dir = makeSet();
  const srv = spawn(PY, [path.join(KIT, 'kit.py'), '--map', dir, 'start', '--poort', String(PORT), '--geen-browser'], { stdio: 'ignore' });
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : { channel: 'chrome', args: ['--no-sandbox'] });
  let bad = 0, n = 0; const total = todo.length, t0 = Date.now();
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`http://localhost:${PORT}/playtest/`); break; } catch (e) { await new Promise(r => setTimeout(r, 200)); } }
    const run = async (todo, w) => {
      let t = new Table(browser, 'T' + w); await t.open();
      for (let x; (x = todo.shift());) {
        let err = null; t.errors.length = 0;
        try { await x[1](t); } catch (e) { err = e.message.split('\n')[0] + await t.state(); }
        if (!err && t.errors.length) err = 'fout in de pagina: ' + t.errors[0];
        n++; if (err) bad++;
        console.log((err ? 'FOUT  ' : 'goed  ') + x[0] + (err ? '\n      ' + err : ''));
        if (err) { await t.f.context().close(); await t.o.context().close(); t = new Table(browser, 'T' + w + 'x' + n); await t.open(); }   // a clean table after a failure
      }
    };
    const same = todo.filter(x => !x[2]), apart = todo.filter(x => x[2]);
    await Promise.all(Array.from({ length: Math.min(WORKERS, same.length) }, (_, w) => run(same, w)));
    if (apart.length) await run(apart, 'apart');
  } finally { await browser.close(); srv.kill(); await new Promise(r => srv.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  console.log(`${n - bad} van ${total} goed, ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
