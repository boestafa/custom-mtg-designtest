// Checks that the bots of Playtest (paginas/playtest/bots.js) draft exactly like the simulation (motor/draftsim.py): the same boosters and
// profiles, without chance, must give the same picks, colors and decks.   node tests/bots.js [--map <map>] [number of drafts]
const { spawnSync } = require('child_process'), path = require('path'), KIT = path.join(__dirname, '..'), BOTS = require('../paginas/playtest/bots.js');
const at = process.argv.indexOf('--map'), map = at > 0 ? process.argv[at + 1] : KIT, n = +process.argv.slice(2).filter((x, i, l) => /^\d+$/.test(x) && l[i - 1] !== '--map')[0] || 3;
const PYCODE = `
import json, random, sys, os, tempfile
import kit
from motor import draftsim as ds
cfg, cards, basics, tokens, syn = kit.load_all(True)
ds.configure(cfg)
with tempfile.TemporaryDirectory() as t:
    p = os.path.join(t, "s.json"); json.dump(syn, open(p, "w")); ds.load_synergy(p)
C = ds.load_cards(cards); maker = ds.PackMaker(C, cfg); out = []
name = [c["k"] for c in cards] + ["basic"]
for seed in range(${n}):
    rng = random.Random(seed); prof = [ds.make_profile(rng, t, s) for s, t in enumerate(ds.REALISTIC_TABLE)]
    for i, p in enumerate(prof): p["bombforce"] = i % 2 * 2
    pl = [ds.Player(p, C, random.Random(1)) for p in prof]; packs = [[maker.make(rng) for _ in range(8)] for _ in range(3)]
    for r in range(3):
        for q in pl: q.new_round(r)
        now = [list(p) for p in packs[r]]
        for pi in range(1, ds.PACK_SIZE + 1):
            for s, q in enumerate(pl): q.read_signals(now[s], pi); now[s].remove(q.pick(now[s], r, pi, quiet=True))
            now = [now[(s - (1 if r != 1 else -1)) % 8] for s in range(8)]
    decks = [ds.build_deck(q) for q in pl]
    out.append({"prof": prof, "packs": [[[name[i] for i in p] for p in r] for r in packs], "picks": [[[name[e["c"]], e["m"], e["k"][0][1]] for e in q.log] for q in pl],
                "decks": [[d["base"], d["splash"] or "", sorted(name[i] for i in d["spells"])] for d in decks]})
cs = []
for c in cards:
    f = ds.parse_fixing(c)
    cs.append({"k": c["k"], "nr": c["nr"], "n": c["naam"], "c": c["kost"], "t": c["type"], "r": c["r"], "cols": c["cols"], "mv": c["mv"], "sc": c["score"], "sa": c["score_arch"], "ar": c["archetypes"], "rm": c["removal"],
               "bomb": bool(c["bomb"]), "sb": bool(c["sideboard"]), "fx": f, "lc": ds.land_colors(c), "ba": bool(c["build_around"])})
pairs = [[a, b, *v] for a, d in ds.SYN.items() for b, (k, x) in d.items() if a < b for v in [[12, 1] if k == "h" else [-4] if k == "n" else [round(x, 1)]]]
json.dump({"cards": cs, "pairs": pairs, "size": ds.PACK_SIZE, "picks": ds.MEANINGFUL_PICKS, "drafts": out}, sys.stdout)
`;
const r = spawnSync(process.env.PYTHON || 'python3', ['-c', PYCODE], { cwd: KIT, encoding: 'utf8', maxBuffer: 1e9, env: { ...process.env, KIT_MAP: map } });
if (r.status) { console.log(r.stderr); process.exit(1); }
const D = JSON.parse(r.stdout.trim().split('\n').pop()), W = BOTS.world([...D.cards, { k: 'basic', nr: 'B', t: 'Basic Land', basic: 1, r: 'L', sc: 0 }], D.pairs, { size: D.size, rounds: 3, picks: D.picks });
let picks = 0, bad = 0, t0 = Date.now();
D.drafts.forEach((d, i) => {
  const g = new BOTS.Draft(W, d.packs, d.prof.map(p => ({ ...p, bot: true })), d.prof.map(() => () => .5)); while (!g.over) for (let s = 0; s < g.n; s++) g.take(s, d.picks[s][g.bots[s].log.length][0], { quiet: true });   // the pick of the simulation is the one that counts, so that one difference doesn't change the rest
  g.bots.forEach((b, s) => {
    const at = b.log.findIndex((l, j) => l.scored[0][1] - l.scored.find(x => x[0] === d.picks[s][j][0])[1] > 1e-9 || l.main !== d.picks[s][j][1] || Math.abs(l.scored[0][1] - d.picks[s][j][2]) > .006); picks += b.log.length;
    if (at >= 0) { bad++; const l = b.log[at]; console.log(`FOUT  draft ${i}, plaats ${s} (${b.p.type}), pick ${at + 1}: ${l.own} ${l.main} ${l.scored[0][1].toFixed(2)}, de simulatie ${d.picks[s][at].join(' ')}`); return; }
    const k = b.deck(), e = d.decks[s]; if (k.base !== e[0] || k.splash !== e[1] || [...k.spells].sort().join() !== e[2].join()) { bad++; console.log(`FOUT  draft ${i}, plaats ${s}: deck ${k.base}+${k.splash}, de simulatie ${e[0]}+${e[1]}`); }
  });
});
console.log(`${bad ? 'FOUT' : 'goed'}  ${D.drafts.length} drafts, ${picks} picks en ${D.drafts.length * 8} decks gelijk aan de simulatie${bad ? `, op ${bad} plaatsen niet` : ''} (${Date.now() - t0} ms)`); process.exit(bad ? 1 : 0);
