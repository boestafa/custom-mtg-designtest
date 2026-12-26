"""Draftsimulatie: 8 spelers, 3 boosters. De boosteropbouw en de tafel komen uit set/set.json.

Wordt aangeroepen door kit.py. Elke draft heeft een seed; met dezelfde seed, dezelfde kaarten en
dezelfde code komt exact dezelfde draft terug.
"""
import collections
import itertools
import json
import math
import os
import random
import re
from concurrent.futures import ProcessPoolExecutor

COLORS = "WUBRG"


def canon(s):
    return "".join(c for c in COLORS if c in s.upper())


PAIRS = [canon(a + b) for a, b in itertools.combinations(COLORS, 2)]
TRIPLES = [canon("".join(t)) for t in itertools.combinations(COLORS, 3)]
MONOS = list(COLORS)
CONFIGS = MONOS + PAIRS + TRIPLES

RARITY_BONUS = {"C": 0.0, "U": 0.1, "R": 0.5, "M": 0.7}
REMOVAL_Q = {"onvoorwaardelijk": 1.0, "voorwaardelijk": 0.55, "geen": 0.0}
PLAYABLE = 2.0          # vanaf deze waarde telt een kaart als bruikbaar voor het deck
DECK_SPELLS = 23
PACK_SIZE = 15          # wordt door configure() uit set.json gehaald
MEANINGFUL_PICKS = 42   # 3 x het aantal kaarten per booster zonder de basic

# ----------------------------------------------------------------------------
# Kaartdata
# ----------------------------------------------------------------------------
SYM = re.compile(r"\{([^}]*)\}|(\d+|[WUBRGXCwubrgxc])")
BARE_HYBRID = re.compile(r"(?<![{/])([WUBRGwubrg])/([WUBRGwubrg])(?![^{]*\})")


def mana_value(kost):
    """Mana value uit de manakosten; hybride {2/W} telt als 2, X als 0."""
    k = BARE_HYBRID.sub(r"{\1/\2}", kost or "")
    t = 0
    for br, bare in SYM.findall(k):
        x = (br or bare).upper()
        if x.isdigit():
            t += int(x)
        elif x == "X":
            continue
        elif "/" in x:
            a = x.split("/")[0]
            t += int(a) if a.isdigit() else 1
        else:
            t += sum(1 for ch in x if ch in COLORS + "C")
    return t


def parse_cost(kost):
    """Geeft (vaste kleurpips, lijst hybride symbolen) terug."""
    k = BARE_HYBRID.sub(r"{\1/\2}", kost or "")
    mono = collections.Counter()
    hyb = []
    for br, bare in SYM.findall(k):
        t = (br or bare).upper()
        if "/" in t:
            cs = frozenset(x for x in t.split("/") if x in COLORS)
            if len(cs) >= 2:
                hyb.append(cs)
            elif len(cs) == 1:
                mono[next(iter(cs))] += 1
        else:
            for ch in t:
                if ch in COLORS:
                    mono[ch] += 1
    return mono, hyb


ADD_RE = re.compile(r"add[^.]*", re.I)


def parse_fixing(card):
    """Fixing uit de kaarttekst: (gewicht, kleuren) of None. '*' = elke kleur."""
    if not card.get("fixing"):
        return None
    if card.get("fix_gewicht") and card.get("fix_kleuren"):  # met de hand opgegeven
        fk = canon(card["fix_kleuren"])
        return float(card["fix_gewicht"]), "*" if fk == COLORS else fk
    t = card.get("tekst", "")
    tl = t.lower()
    is_land = "Land" in card.get("type", "")
    adds = " ".join(ADD_RE.findall(t))
    cols = set(re.findall(r"\{([WUBRGwubrg])\}", adds))
    cols = {c.upper() for c in cols}
    if "any color" in tl or "any colour" in tl or "plains, island, swamp, mountain, or forest" in tl:
        w, cs = (0.8 if is_land else 0.7), "*"
    elif len(cols) >= 2:
        w, cs = (1.0 if is_land else 0.7), canon("".join(cols))
    elif "basic land card" in tl:
        w, cs = (0.8 if is_land else 0.5), "*"
    elif "treasure" in tl:
        cond = ("whenever" in tl and "combat damage" in tl) or "destroy all" in tl
        w, cs = (0.2 if cond else 0.3), "*"
    else:
        w, cs = 0.3, "*"
    if "only to" in tl or "use this mana only" in tl:
        w *= 0.5
    return round(w, 2), cs


class Card:
    __slots__ = ("i", "nr", "naam", "r", "score", "sarch", "arch", "bomb", "remq", "removal",
                 "fix", "creature", "mv", "cols", "mono", "hyb", "land", "basic", "sideboard",
                 "build_around", "cast", "ext", "need_colors", "type", "lcols", "kost", "tekst")


def load_cards(raw):
    cards = []
    for c in raw:
        k = Card()
        k.i = len(cards)
        k.nr = c["nr"]
        k.naam = c["naam"]
        k.type = c.get("type", "")
        k.kost = c.get("kost") or ""
        k.tekst = c.get("tekst") or ""
        k.r = c["r"]
        k.score = float(c["score"])
        k.sarch = float(c.get("score_arch") or c["score"])
        k.arch = sorted({canon(a) for a in (c.get("archetypes") or []) if canon(a)})
        k.bomb = bool(c.get("bomb"))
        k.removal = c.get("removal") or "geen"
        k.remq = REMOVAL_Q.get(k.removal, 0.0)
        k.fix = parse_fixing(c)
        k.creature = bool(c.get("creature"))
        k.mv = mana_value(c.get("kost")) if "Land" not in k.type else 0
        k.cols = set(canon(c.get("cols") or ""))
        k.mono, k.hyb = parse_cost(c.get("kost"))
        k.land = "Land" in k.type
        k.lcols = land_colors(c) if k.land else ""
        k.basic = False
        k.sideboard = bool(c.get("sideboard"))
        k.build_around = bool(c.get("build_around"))
        k.need_colors = set(k.mono) | set().union(*k.hyb) if k.hyb else set(k.mono)
        cards.append(k)
    basic = Card()
    basic.i = len(cards); basic.nr = "B"; basic.naam = "Basic land"; basic.type = "Basic Land"
    basic.r = "L"; basic.score = 0.0; basic.sarch = 0.0; basic.arch = []; basic.bomb = False
    basic.removal = "geen"; basic.remq = 0.0; basic.fix = None; basic.creature = False; basic.mv = 0
    basic.cols = set(); basic.mono = collections.Counter(); basic.hyb = []; basic.land = True
    basic.lcols = ""; basic.kost = ""; basic.tekst = ""; basic.basic = True; basic.sideboard = True; basic.build_around = False; basic.need_colors = set()
    cards.append(basic)
    for k in cards:
        k.cast = {}
        k.ext = {}
        for cfg in CONFIGS:
            S = set(cfg)
            k.cast[cfg] = all(col in S for col in k.mono) and all(h & S for h in k.hyb)
            ex = {col for col in k.mono if col not in S}
            pips = sum(k.mono[col] for col in ex)
            for h in k.hyb:
                if not (h & (S | ex)):
                    ex.add(sorted(h, key=COLORS.index)[0])
                    pips += 1
            k.ext[cfg] = (frozenset(ex), pips)
    return cards


def land_colors(card_raw):
    """Kleuren die een land kan maken volgens de tekst ('*' = elke kleur)."""
    t = card_raw.get("tekst", "")
    tl = t.lower()
    if "any color" in tl or "plains, island" in tl or "basic land card" in tl:
        return "*"
    cols = {c.upper() for c in re.findall(r"\{([WUBRGwubrg])\}", " ".join(ADD_RE.findall(t)))}
    return canon("".join(cols))


SYN = {}


def load_synergy(path):
    """synergie.json (gemaakt door motor/synergie.py): per kaartnummer de partners per categorie."""
    global SYN
    data = json.load(open(path, encoding="utf-8"))
    SYN = {}
    for nr, v in data["syn"].items():
        e = {}
        for pnr, val in (v.get("p") or {}).items():
            e[pnr] = ("p", float(val[0]) if isinstance(val, list) else float(val))
        for pnr in (v.get("h") or {}):
            e[pnr] = ("h", 8.0)
        for pnr in (v.get("n") or {}):
            e[pnr] = ("n", 0.0)
        SYN[nr] = e
    return SYN


def learned_deltas(rankings, base, k=1.6, lam=4.0, iters=400, lr=0.08):
    """Zelfde leerregel als de tab Rangschikken: MAP-schatting van scoreverschuivingen uit drietallen."""
    pairs, ties = [], []
    for r in rankings:
        v = r["volgorde"]
        (ties if r.get("gelijk") else pairs).extend([(v[0], v[1]), (v[0], v[2]), (v[1], v[2])])
    nrs = {n for p in pairs + ties for n in p if n in base}
    d = {n: 0.0 for n in nrs}
    for _ in range(iters):
        g = {n: lam * d[n] for n in nrs}
        for a, b in pairs:
            if a not in d or b not in d:
                continue
            x = (base[a] + d[a]) - (base[b] + d[b])
            pr = 1 / (1 + math.exp(-k * x))
            gr = -k * (1 - pr)
            g[a] += gr
            g[b] -= gr
        for a, b in ties:  # "liggen dicht bij elkaar": trek de scores naar elkaar toe
            if a not in d or b not in d:
                continue
            x = (base[a] + d[a]) - (base[b] + d[b])
            pr = 1 / (1 + math.exp(-k * x))
            gr = -k * (0.5 - pr)
            g[a] += gr
            g[b] -= gr
        for n in nrs:
            d[n] -= lr * g[n]
    return d


def apply_rankings(cards, rk):
    """Pas kaartscores aan met de rangschikkingen uit de tab Rangschikken (collectie rankings)."""
    base = {k.nr: k.score for k in cards if not k.basic}
    d = learned_deltas(rk, base)
    for k in cards:
        if k.nr in d:
            k.score = round(k.score + d[k.nr], 2)
            k.sarch = round(k.sarch + d[k.nr], 2)
    return d


def demanding_bomb(k):
    """Een bomb die niet in 1 of 2 kleuren te casten is: alleen sterk met veel fixing."""
    return k.bomb and not any(k.cast[c] for c in MONOS + PAIRS)


# ----------------------------------------------------------------------------
# Boosters
# ----------------------------------------------------------------------------
DEFAULT_BOOSTER = [
    {"n": 7, "slot": "Common", "van": [["C", 1]]},
    {"n": 3, "slot": "Uncommon", "van": [["U", 1]]},
    {"n": 1, "slot": "Rare or mythic", "van": [["RM", 1]]},
    {"n": 1, "slot": "Land or common/uncommon", "van": [["landCU", 3], ["C", 4], ["U", 2]]},
    {"n": 1, "slot": "Wildcard", "van": [["RM", 1], ["U", 1], ["C", 2]]},
    {"n": 1, "slot": "Foil wildcard", "van": [["landAll", 4], ["RM", 6], ["U", 6], ["C", 12]]},
    {"n": 1, "slot": "Basic land", "van": [["basic", 1]]},
]
SOURCES = ("C", "U", "RM", "landC", "landU", "landCU", "landAll", "basic")


def configure(cfg):
    """Zet boostergrootte en tafel volgens set.json."""
    global PACK_SIZE, MEANINGFUL_PICKS, REALISTIC_TABLE
    slots = cfg.get("booster") or DEFAULT_BOOSTER
    PACK_SIZE = sum(s["n"] for s in slots)
    basics = sum(s["n"] for s in slots if all(v[0] == "basic" for v in s["van"]))
    MEANINGFUL_PICKS = 3 * (PACK_SIZE - basics)
    if cfg.get("tafel"):
        REALISTIC_TABLE = list(cfg["tafel"])


class PackMaker:
    """Maakt boosters volgens de slots in set.json. De getallen achter de bronnen zijn verhoudingen."""

    def __init__(self, cards, cfg=None):
        cfg = cfg or {}
        nb = [k for k in cards if not k.basic]
        self.pools = {
            "C": [k.i for k in nb if k.r == "C" and not k.land],
            "U": [k.i for k in nb if k.r == "U" and not k.land],
            "R": [k.i for k in nb if k.r == "R"],
            "M": [k.i for k in nb if k.r == "M"],
            "landC": [k.i for k in nb if k.land and k.r == "C"],
            "landU": [k.i for k in nb if k.land and k.r == "U"],
            "landCU": [k.i for k in nb if k.land and k.r in "CU"],
            "landAll": [k.i for k in nb if k.land],
        }
        self.slots = cfg.get("booster") or DEFAULT_BOOSTER
        self.mythic = cfg.get("mythic_kans", 1 / 8)
        self.every_color = cfg.get("elke_kleur_minstens_een", True)
        self.cards = cards
        self.basic = cards[-1].i
        if self.every_color == "common":
            self._plan_commons()

    def _plan_commons(self):
        """Elke booster heeft van elke kleur een common van alleen die kleur. De overige commons worden zo verdeeld
        dat elke common uiteindelijk even vaak voorkomt: multicolor en kleurloze commons vullen nooit een van die
        vijf plekken en wegen hier dus zwaarder."""
        com = self.pools["C"]
        self.groups = {col: [i for i in com if self.cards[i].cols == {col}] for col in COLORS}
        self.groups[""] = [i for i in com if len(self.cards[i].cols) != 1]
        if not all(self.groups[col] for col in COLORS):
            raise ValueError("Niet elke kleur heeft een common van alleen die kleur. Zet elke_kleur_minstens_een op true "
                             "of false in set.json.")
        # gemiddeld aantal commons per booster
        avg = sum(s["n"] * sum(p for f, p in s["van"] if f == "C" or (f in ("landC", "landCU", "landAll") and not self.pools[f]))
                  / sum(p for _, p in s["van"]) for s in self.slots)
        self.weights = [max(0, len(g) * avg / len(com) - (1 if col else 0)) for col, g in self.groups.items()]

    def _fill_commons(self, rng, pack, used):
        holes = [n for n, i in enumerate(pack) if i is None]
        if len(holes) < len(COLORS):
            return False
        want = list(COLORS) + (rng.choices(list(self.groups), self.weights, k=len(holes) - len(COLORS))
                               if len(holes) > len(COLORS) else [])
        rng.shuffle(want)
        for n, col in zip(holes, want):
            options = [i for i in self.groups[col] if i not in used] or [i for i in self.pools["C"] if i not in used]
            if not options:
                return False
            pack[n] = rng.choice(options)
            used.add(pack[n])
        return True

    def _source(self, rng, frm):
        x = rng.random() * sum(p for _, p in frm)
        src = frm[-1][0]
        for name, p in frm:
            if x < p:
                src = name
                break
            x -= p
        if src == "RM":
            src = "M" if self.pools["M"] and (rng.random() < self.mythic or not self.pools["R"]) else "R"
        if src.startswith("land") and not self.pools[src]:
            src = "U" if src == "landU" else "C"
        return src

    def make(self, rng):
        for _ in range(200):
            used, pack = set(), []
            for slot in self.slots:
                for _ in range(slot["n"]):
                    src = self._source(rng, slot["van"])
                    if src == "basic":
                        pack.append(self.basic)
                        continue
                    if src == "C" and self.every_color == "common":
                        pack.append(None)  # kiezen we hieronder, als bekend is hoeveel commons er zijn
                        continue
                    options = [i for i in self.pools[src] if i not in used]
                    if not options:
                        raise ValueError(f"Te weinig kaarten om het boosterslot '{slot['slot']}' te vullen (bron {src}).")
                    i = rng.choice(options)
                    used.add(i)
                    pack.append(i)
            if self.every_color == "common":
                if self._fill_commons(rng, pack, used):
                    return pack
                continue
            # kleurcontrole: elke kleur minstens 1x bij de commons en uncommons
            cu = [self.cards[i] for i in used if self.cards[i].r in "CU" and not self.cards[i].land]
            if not self.every_color or all(any(col in k.cols for k in cu) for col in COLORS):
                return pack
        raise ValueError("Kon geen booster maken waarin elke kleur voorkomt. Zijn er genoeg commons en uncommons "
                         "per kleur? Anders: zet elke_kleur_minstens_een op false in set.json.")


# ----------------------------------------------------------------------------
# Spelers
# ----------------------------------------------------------------------------
TYPES = {
    # stub: koppigheid (vermenigvuldiger op de wisseldrempels); commit: pick waarop iemand zich vastlegt
    # sig: hoe sterk signalen meewegen; noise: ruis; rar: rarity-bias; syn: gewicht synergie
    # curve: ronde waarin de speler serieus naar de curve gaat kijken; cap5: max 5+-drops voor vroege curvekijkers
    # rem: (min, max) prioriteit voor removal; bombforce: kans dat een bomb laat forcen; pref: voorkeur kleurpaar
    "signaallezer": dict(stub=0.7, commit=6, sig=1.3, noise=0.12, rar=0.1, syn=0.6, curve=(1, 2), cap5=(2, 3),
                         rem=(0.3, 0.8), bombforce=0.25, pref=(0.0, 1.0)),
    "forcer": dict(stub=2.2, commit=3, sig=0.5, noise=0.15, rar=0.15, syn=0.6, curve=(2, 2), cap5=(3, 3),
                   rem=(0.3, 0.8), bombforce=0.9, pref=(2.5, 4.0)),
    "rare-drafter": dict(stub=0.5, commit=8, sig=0.6, noise=0.25, rar=1.2, syn=0.3, curve=(3, 3), cap5=(3, 4),
                         rem=(0.1, 0.5), bombforce=0.5, pref=(0.0, 0.5)),
    "synergiebouwer": dict(stub=1.0, commit=5, sig=0.9, noise=0.15, rar=0.1, syn=1.0, curve=(1, 2), cap5=(2, 3),
                           rem=(0.2, 0.6), bombforce=0.3, pref=(0.5, 1.5)),
    "beginner": dict(stub=1.0, commit=10, sig=0.3, noise=0.6, rar=0.5, syn=0.2, curve=(3, 3), cap5=(4, 4),
                     rem=(0.0, 0.4), bombforce=0.6, pref=(0.0, 1.0)),
}
REALISTIC_TABLE = ["signaallezer", "signaallezer", "signaallezer", "forcer", "forcer",
                   "rare-drafter", "synergiebouwer", "beginner"]
BASE_THRESHOLD = {0: 3.0, 1: 7.0, 2: 13.0}  # in punten verwachte deckwaarde


def jitter(rng, v, f=0.2):
    return v * (1 + rng.uniform(-f, f))


def make_profile(rng, typ, seat):
    t = TYPES[typ]
    curve = rng.randint(*t["curve"])
    return {
        "seat": seat, "type": typ, "naam": f"Speler {seat + 1}",
        "stub": round(jitter(rng, t["stub"]), 2),
        "commit": max(2, int(round(jitter(rng, t["commit"], 0.25)))),
        "sig": round(jitter(rng, t["sig"]), 2),
        "noise": round(jitter(rng, t["noise"]), 2),
        "rar": round(jitter(rng, t["rar"]), 2),
        "syn": round(min(1.0, jitter(rng, t["syn"])), 2),
        "curve": curve,
        "cap5": rng.randint(*t["cap5"]),
        "rem": round(rng.uniform(*t["rem"]), 2),
        "remtarget": rng.randint(3, 5),
        "bombforce": round(min(1.0, jitter(rng, t["bombforce"])), 2),
        "pref_pair": rng.choice(PAIRS),
        "pref": round(rng.uniform(*t["pref"]), 2),
    }


COMPONENTS = ["kracht", "kleurfit", "archetype", "synergie", "doel", "curve", "removal", "fixing", "rarity", "bomb", "ruis"]


class Player:
    def __init__(self, prof, cards, rng):
        self.p = prof
        self.cards = cards
        self.rng = rng
        self.pool = []
        self.S = {c: 0.0 for c in COLORS}
        self.S_p1 = None
        self.main = None
        self.forced = None
        self.events = []
        self.switches = 0
        self.log = []

    # -- hulpfuncties -------------------------------------------------------
    def fixc(self):
        f = {c: 0.0 for c in COLORS}
        for i in self.pool:
            k = self.cards[i]
            if k.fix:
                w, cs = k.fix
                for c in (COLORS if cs == "*" else cs):
                    f[c] += w
        return f

    def fix_triple(self, cfg):
        F = 0.0
        S = set(cfg)
        for i in self.pool:
            k = self.cards[i]
            if k.fix:
                w, cs = k.fix
                ov = 3 if cs == "*" else len(S & set(cs))
                F += w * (1.0 if ov >= 2 else 0.5 if ov == 1 else 0.0)
        return F

    def value_in(self, k, cfg):
        v = k.score
        d = k.sarch - k.score
        if d > 0 and k.arch:
            if cfg in k.arch:
                v += self.p["syn"] * d
            elif len(cfg) == 3 and any(len(a) == 2 and set(a) <= set(cfg) for a in k.arch):
                v += 0.5 * self.p["syn"] * d
        return v

    def synergy(self, k, rel):
        """Synergie van kaart k met de pool: (bonus, beste partner, soort). rel: nr -> relevantie 0..1."""
        e = SYN.get(k.nr)
        if not e:
            return 0.0, None, None
        pos, heav, neg = [], 0.0, 0.0
        best = (0.0, None, None)
        for j in self.pool:
            pj = self.cards[j]
            hit = e.get(pj.nr)
            if not hit:
                continue
            r = rel.get(pj.nr, 0.0)
            if r <= 0:
                continue
            kind, st = hit
            if kind == "h":
                heav += 0.7 * r
                v = 0.7 * r
            elif kind == "n":
                neg += 0.5 * r
                v = -0.5 * r
            else:
                v = max(0.0, st - 1.5) * 0.12 * r
                pos.append(v)
            if abs(v) > abs(best[0]):
                best = (v, pj.naam, kind)
        pos.sort(reverse=True)
        damp = [1.0, 0.7, 0.5, 0.35, 0.25, 0.2]
        ps = sum(v * damp[min(i, 5)] for i, v in enumerate(pos))
        b = min(1.5, ps) + min(1.4, heav) - min(1.0, neg)
        return b, best[1], best[2]

    def p_rate(self, cfg):
        s = sum(self.S[c] for c in cfg) * self.p["sig"]
        if len(cfg) == 1:
            return min(0.5, max(0.1, 0.28 + 0.15 * s))
        if len(cfg) == 2:
            return min(0.85, max(0.25, 0.6 + 0.12 * s))
        return min(0.9, max(0.3, 0.7 + 0.08 * s))

    def picks_done(self):
        return sum(1 for i in self.pool if not self.cards[i].basic)

    def config_table(self, rnd):
        rem = MEANINGFUL_PICKS - self.picks_done()
        fx = None
        rows = {}
        for cfg in CONFIGS:
            vals = sorted((self.value_in(self.cards[i], cfg) for i in self.pool
                           if not self.cards[i].land and not self.cards[i].sideboard and self.cards[i].cast[cfg]),
                          reverse=True)
            vals = [v for v in vals if v >= PLAYABLE]
            n = len(vals)
            quality = sum(vals[:DECK_SPELLS])
            E = rem * self.p_rate(cfg)
            slots = min(max(0, DECK_SPELLS - n), E)
            sig = sum(self.S[c] for c in cfg) / len(cfg) * self.p["sig"]
            D = quality + slots * (2.4 + 0.35 * max(-1, min(1, sig))) - 1.5 * max(0.0, DECK_SPELLS - n - E)
            pen = 0.0
            if len(cfg) == 3:
                F = self.fix_triple(cfg)
                pen = 4.0 + 8.0 * max(0.0, 1 - F / 3.0)
                D -= pen
            if self.picks_done() >= 1:
                pp = self.p["pref_pair"]
                if cfg == pp:
                    D += self.p["pref"]
                elif len(cfg) == 3 and set(pp) <= set(cfg):
                    D += 0.5 * self.p["pref"]
            if self.forced is not None and self.cards[self.forced].cast[cfg]:
                D += 5.0
            rows[cfg] = dict(D=D, n=n, E=E, pen=pen)
        return rows

    def threshold(self, rnd):
        t = BASE_THRESHOLD[rnd] * self.p["stub"]
        if self.forced is not None and self.main and self.cards[self.forced].cast[self.main]:
            t *= 2.0
        return t

    def temperature(self):
        prog = self.picks_done() / MEANINGFUL_PICKS
        return 2.2 * (1 - prog) + 0.4

    def raw_fit(self, k, w, fixc):
        """Hoe goed kaart k past bij de kleurcombinaties waar de speler naartoe gaat (0..1)."""
        if k.land:
            lc = k.lcols
            if lc == "*":
                return 1.0
            if not lc:
                return 0.7  # kleurloos land: speelbaar, maar kost je een gekleurde bron
            return sum(w[cfg] * (1.0 if len(set(cfg) & set(lc)) >= min(2, len(lc)) else
                                 0.4 if set(cfg) & set(lc) else 0.1) for cfg in CONFIGS)
        fit = 0.0
        for cfg in CONFIGS:
            if k.cast[cfg]:
                f = 1.0
            elif len(cfg) == 3:
                f = 0.0
            else:
                exs, pips = k.ext[cfg]
                if len(exs) == 1:
                    c = next(iter(exs))
                    f = (0.3 + min(0.4, fixc[c] * 0.3)) if pips == 1 else (0.1 + min(0.2, fixc[c] * 0.1))
                else:
                    mf = min(fixc[c] for c in exs)
                    f = min(0.5, mf / (1.5 * pips))
            fit += w[cfg] * f
        return fit

    # -- signalen ------------------------------------------------------------
    def read_signals(self, pack, pi):
        if pi <= 1:
            return
        best, good = {}, {}
        for c in COLORS:
            cand = [self.cards[i] for i in pack if not self.cards[i].land and c in self.cards[i].cols
                    and len(self.cards[i].cols) <= 2]
            best[c] = max([k.score for k in cand], default=1.0)
            good[c] = sum(1 for k in cand if k.score >= 3.0)
        mb = sum(best.values()) / 5
        mg = sum(good.values()) / 5
        a = 0.2 * min(1.0, (pi - 1) / 4)
        for c in COLORS:
            x = (best[c] - mb) + 0.3 * (good[c] - mg)
            self.S[c] += a * (x - self.S[c])

    def new_round(self, rnd):
        if rnd == 1:
            self.S_p1 = dict(self.S)
            for c in COLORS:
                self.S[c] *= 0.3
        elif rnd == 2:
            for c in COLORS:
                self.S[c] = 0.6 * self.S_p1[c] + 0.4 * self.S[c]

    # -- de pick ---------------------------------------------------------------
    def pick(self, pack, rnd, pi, forced=None, quiet=False):
        """rnd 0..2, pi 1..PACK_SIZE. Geeft gekozen kaartindex terug en logt alles.
        forced: kies deze kaart (naspelen van een eerdere draft); quiet: zonder ruis (voor testgevallen)."""
        events = []
        ndone = self.picks_done()
        rows = self.config_table(rnd)
        # hoofdconfiguratie met drempel om te wisselen
        Deff = {cfg: r["D"] for cfg, r in rows.items()}
        if self.main:
            Deff[self.main] += self.threshold(rnd)
        best = max(Deff, key=Deff.get)
        if self.main is None and ndone + 1 >= self.p["commit"] and ndone >= 1:
            self.main = best
            events.append(f"legt zich vast op {self.main}")
        elif self.main and best != self.main:
            old = self.main
            lost = set(old) - set(best)
            won = set(best) - set(old)
            sig = ", ".join(f"{c} {self.S[c]:+.2f}" for c in COLORS)
            events.append(
                f"wisselt van {old} naar {best}: verwachte deckwaarde {rows[old]['D']:.1f} → {rows[best]['D']:.1f} "
                f"(drempel {self.threshold(rnd):.1f}); weg: {''.join(sorted(lost, key=COLORS.index)) or '-'}, "
                f"erbij: {''.join(sorted(won, key=COLORS.index)) or '-'}; signalen {sig}")
            self.main = best
            self.switches += 1
        # gewichten over configuraties
        T = self.temperature()
        mx = max(Deff.values())
        if ndone == 0:
            w = {cfg: 1.0 / len(CONFIGS) for cfg in CONFIGS}  # pick 1: volledig vrij
        else:
            ex = {cfg: math.exp((Deff[cfg] - mx) / T) for cfg in CONFIGS}
            z = sum(ex.values())
            w = {cfg: v / z for cfg, v in ex.items()}
            if self.main:
                # vastgelegd: kleuren tellen zwaarder mee, maar wisselen via de deckwaarde blijft mogelijk
                lock = {0: 0.45, 1: 0.65, 2: 0.8}[rnd]
                w = {cfg: (1 - lock) * v + (lock if cfg == self.main else 0.0) for cfg, v in w.items()}
        ref = self.main or max(w, key=w.get)
        fixc = self.fixc()

        # referentiedeck: curve, removal, tekort
        refcards = [self.cards[i] for i in self.pool if not self.cards[i].land and self.cards[i].cast[ref]
                    and self.value_in(self.cards[i], ref) >= PLAYABLE and not self.cards[i].sideboard]
        cb = {"2-": 0, "3": 0, "4": 0, "5+": 0}
        for k in refcards:
            cb["2-" if k.mv <= 2 else "3" if k.mv == 3 else "4" if k.mv == 4 else "5+"] += 1
        ncre = sum(1 for k in refcards if k.creature)
        n2c = sum(1 for k in refcards if k.creature and k.mv == 2)
        nrem = sum(1 for k in refcards if k.remq > 0)
        short = DECK_SPELLS - rows[ref]["n"] - rows[ref]["E"]

        # interesse in fixing: 3-kleurenconfiguraties en splashkandidaten
        tri_w = sum(w[c] for c in TRIPLES)
        splash_c = [k for k in (self.cards[i] for i in self.pool) if k.score >= 3.2 and not k.land
                    and not k.cast[ref] and len(k.ext[ref][0]) == 1 and k.ext[ref][1] == 1]
        fix_interest = tri_w + 0.5 * min(1.0, len(splash_c) / 3)
        splash_cols = {next(iter(k.ext[ref][0])) for k in splash_c}

        openness = math.exp(-((ndone / (0.6 * self.p["commit"])) ** 1.5))
        # kleurprofiel van de pool, voor de voorkeur voor monokleur vroeg in de draft
        poolcols = collections.Counter()
        for j in self.pool:
            pj = self.cards[j]
            if not pj.land:
                for c in pj.need_colors:
                    poolcols[c] += 1
        # relevantie van de pool voor synergie: past de partner bij de kleuren waar de speler heen gaat?
        prel = {}
        for j in self.pool:
            pj = self.cards[j]
            if pj.basic:
                continue
            fj = self.raw_fit(pj, w, fixc) if ndone > 0 else 1.0
            prel[pj.nr] = max(prel.get(pj.nr, 0.0), fj + openness * (1.0 - fj))
        syn_w = 0.4 + self.p["syn"]
        mono_cfgs = MONOS
        curve_on = (rnd + 1) >= self.p["curve"]
        prog_in_pack = (pi - 1) / max(1, PACK_SIZE - 1)

        scored = []
        for i in pack:
            k = self.cards[i]
            comp = dict.fromkeys(COMPONENTS, 0.0)
            if k.basic:
                comp["kracht"] = -10.0
                scored.append((sum(comp.values()), i, comp))
                continue
            # kleurfit
            fit = self.raw_fit(k, w, fixc)
            fit = fit + openness * (1.0 - fit)  # vroeg in de draft telt kleur nog nauwelijks
            comp["kracht"] = k.score
            comp["kleurfit"] = k.score * (fit - 1.0)
            # vroeg in de draft: een meerkleurige kaart houdt je minder open dan een monokleurige
            if not k.land and len(k.need_colors) >= 2 and not any(k.cast[c] for c in mono_cfgs) and self.main is None:
                missing = sum(1 for c in k.need_colors if poolcols[c] == 0)
                frac_new = missing / len(k.need_colors)
                early = max(0.0, 1.0 - ndone / max(2, self.p["commit"]))
                comp["kleurfit"] -= 0.18 * k.score * (len(k.need_colors) - 1) * early * (0.4 + 0.6 * frac_new)
            # synergie met wat de speler al heeft
            if ndone > 0 and SYN:
                sb, _, _ = self.synergy(k, prel)
                comp["synergie"] = syn_w * sb * min(1.0, fit + 0.35)
            # archetype
            if k.sarch > k.score and k.arch and ndone > 0:
                gate = 1.0
                if k.build_around:
                    have = sum(1 for j in self.pool if set(self.cards[j].arch) & set(k.arch))
                    gate = 1.0 if have >= 3 else 0.3
                a = 0.0
                for cfg in CONFIGS:
                    if not k.cast[cfg]:
                        continue
                    if cfg in k.arch:
                        a += w[cfg]
                    elif len(cfg) == 3 and any(len(x) == 2 and set(x) <= set(cfg) for x in k.arch):
                        a += 0.5 * w[cfg]
                comp["archetype"] = self.p["syn"] * (k.sarch - k.score) * a * gate
            # doel: tekort aan bruikbare kaarten in de referentieconfiguratie
            if not k.land and not k.sideboard and ndone > 0:
                d = 0.0
                for cfg in PAIRS + TRIPLES:
                    sh = DECK_SPELLS - rows[cfg]["n"] - rows[cfg]["E"]
                    if sh > 0 and k.cast[cfg] and self.value_in(k, cfg) >= PLAYABLE:
                        d += w[cfg] * min(8.0, sh)
                comp["doel"] = 0.15 * d
            # curve
            if not k.land and k.cast[ref] and ndone > 0:
                c = 0.0
                if curve_on:
                    c += 0.05 * (3 - min(k.mv, 6)) * (1 if (rnd + 1) <= 2 else 0.5)  # bij gelijke kaarten: lagere MV
                    if k.mv >= 5 and cb["5+"] >= self.p["cap5"]:
                        c -= 0.6
                # gaten vullen: vanaf de curve-ronde, en in ronde 3 doet iedereen het
                gap_f = 0.0
                if curve_on:
                    gap_f = 0.6 + 0.4 * prog_in_pack if rnd == 2 else 0.5
                if rnd == 2:
                    gap_f = max(gap_f, 0.7 + 0.5 * prog_in_pack)  # laatkomers proberen nog wat bij elkaar te krijgen
                if gap_f > 0:
                    bucket = "2-" if k.mv <= 2 else "3" if k.mv == 3 else "4" if k.mv == 4 else "5+"
                    target = {"2-": 8, "3": 5, "4": 3}.get(bucket)
                    if target:
                        need = max(0.0, (target - cb[bucket]) / target)
                        c += 0.5 * gap_f * need
                    elif cb["5+"] >= 4:
                        c -= 0.4 * gap_f
                    if k.creature:
                        c += 0.4 * gap_f * max(0.0, (15 - ncre) / 15) * min(1.0, ndone / 20)
                # 2-drop creatures: elk deck wil er een stuk of vijf
                if k.creature and k.mv == 2 and (curve_on or rnd >= 1):
                    c += 0.35 * max(0.0, (5 - n2c) / 5) * min(1.0, ndone / 12)
                comp["curve"] = c
            # removal
            if k.remq > 0:
                dim = max(0.0, 1 - nrem / self.p["remtarget"])
                comp["removal"] = 1.2 * self.p["rem"] * k.remq * dim * fit
            # fixing
            if k.fix and ndone > 0:
                wgt, cs = k.fix
                if cs == "*":
                    rel = 1.0
                else:
                    rel_t = sum(w[cfg] for cfg in TRIPLES if len(set(cfg) & set(cs)) >= 2) / max(tri_w, 1e-9)
                    rel_s = 1.0 if (splash_cols & set(cs)) and (set(ref) & set(cs)) else 0.3
                    rel = 0.5 * rel_t + 0.5 * rel_s
                comp["fixing"] = 1.2 * wgt * fix_interest * rel
            # rarity
            comp["rarity"] = self.p["rar"] * RARITY_BONUS.get(k.r, 0.0)
            # bomb
            if k.bomb:
                if demanding_bomb(k):
                    cover = 0.0
                    for cfg in CONFIGS:
                        if k.cast[cfg]:
                            cv = 1.0
                        else:
                            exs, pips = k.ext[cfg]
                            cv = min(1.0, min(fixc[c] for c in exs) / 1.5) if exs else 1.0
                        cover += w[cfg] * cv
                    comp["bomb"] = (max(4.0, k.score) - k.score) * cover
                else:
                    comp["bomb"] = 0.3 * fit
            comp["ruis"] = 0.0 if quiet else self.rng.gauss(0, self.p["noise"])
            scored.append((sum(comp.values()), i, comp))
        scored.sort(key=lambda x: -x[0])
        choice = scored[0][1] if forced is None else forced
        ck = self.cards[choice]
        # forcen na een bomb in de eerste picks
        if ck.bomb and not demanding_bomb(ck) and self.forced is None and rnd == 0 and pi <= 6:
            if self.rng.random() < self.p["bombforce"]:
                self.forced = choice
                events.append(f"gaat forcen op de kleuren van {ck.naam}")
            else:
                events.append(f"pakt bomb {ck.naam}, maar blijft open")
        self.pool.append(choice)
        # log
        top = sorted(rows.items(), key=lambda kv: -kv[1]["D"])
        self.log.append({
            "r": rnd + 1, "p": pi, "c": choice,
            "k": [[i, round(t, 2)] + [round(comp[x], 2) for x in COMPONENTS] for t, i, comp in scored],
            "m": self.main, "ref": ref, "f": self.forced,
            "cfg": [[cfg, round(r["D"], 1), r["n"], round(r["E"], 1)] for cfg, r in top],
            "S": [round(self.S[c], 2) for c in COLORS],
            "cb": [cb["2-"], cb["3"], cb["4"], cb["5+"], ncre, nrem],
            "fx": [round(fixc[c], 1) for c in COLORS],
            "o": round(openness, 2),
            "sy": {str(i): [nm, kd] for _, i, comp in scored[:6] if comp["synergie"]
                   for _, nm, kd in [self.synergy(self.cards[i], prel)] if nm},
            "e": events,
        })
        return choice


# ----------------------------------------------------------------------------
# Deckbouw na de draft
# ----------------------------------------------------------------------------
def choose_23(allc):
    """Kies 23 spells: hoogste waarde, maar met genoeg creatures en niet te veel dure kaarten."""
    deck = list(allc[:DECK_SPELLS])
    rest = list(allc[DECK_SPELLS:])
    for _ in range(10):
        ncre = sum(1 for _, k in deck if k.creature)
        if ncre >= 14:
            break
        cre = [x for x in rest if x[1].creature]
        non = [x for x in deck if not x[1].creature]
        if not cre or not non:
            break
        bc = max(cre, key=lambda x: x[0]); wn = min(non, key=lambda x: x[0])
        if bc[0] < wn[0] - 1.0:
            break
        deck.remove(wn); rest.remove(bc); deck.append(bc); rest.append(wn)
    for _ in range(10):
        big = [x for x in deck if x[1].mv >= 5]
        if len(big) <= 5:
            break
        small = [x for x in rest if x[1].mv <= 4]
        if not small:
            break
        wb = min(big, key=lambda x: x[0]); bs = max(small, key=lambda x: x[0])
        if bs[0] < wb[0] - 0.7:
            break
        deck.remove(wb); rest.remove(bs); deck.append(bs); rest.append(wb)
    # genoeg 2-drops: minstens vijf kaarten met MV 2 als de pool ze heeft
    for _ in range(6):
        n2 = sum(1 for _, k in deck if k.mv == 2)
        if n2 >= 5:
            break
        twos = [x for x in rest if x[1].mv == 2]
        if not twos:
            break
        ncre = sum(1 for _, k in deck if k.creature)
        bt = max(twos, key=lambda x: (x[0] + (0.3 if x[1].creature else 0.0)))
        outs = [x for x in deck if x[1].mv >= 3 and (bt[1].creature or not x[1].creature or ncre > 14)]
        if not outs:
            break
        wo = min(outs, key=lambda x: x[0] - 0.15 * x[1].mv)
        if bt[0] < wo[0] - 0.8:
            break
        deck.remove(wo); rest.remove(bt); deck.append(bt); rest.append(wo)
    deck.sort(key=lambda x: -x[0])
    return deck


def build_deck(player):
    cards = player.cards
    pool = [cards[i] for i in player.pool if not cards[i].basic]
    fixc = player.fixc()
    best = None
    options = []
    for base in MONOS + PAIRS + TRIPLES:
        options.append((base, None))
        if len(base) <= 2:
            for c in COLORS:
                if c not in base:
                    options.append((base, c))
    syn_w = 0.5 * (0.4 + player.p["syn"])
    for base, spl in options:
        cols_ok = canon(base + (spl or ""))
        drel = {k.nr: 1.0 for k in pool if not k.land and (k.cast[base] or (spl and k.cast.get(cols_ok, False)))}
        def dv(k, cfg):
            v = player.value_in(k, cfg)
            if SYN:
                v += syn_w * player.synergy(k, drel)[0]
            return v
        main = [(dv(k, base), k) for k in pool if not k.land and not k.sideboard and k.cast[base]]
        splash = []
        if spl:
            cands = [(dv(k, canon(base + spl)) - 0.6, k) for k in pool if not k.land and not k.sideboard
                     and not k.cast[base] and k.ext[base] == (frozenset(spl), 1) and k.score >= 3.0]
            cands.sort(key=lambda x: -x[0])
            splash = cands[:3]
            if not splash:
                continue
        allc = sorted(main + splash, key=lambda x: -x[0])
        deck = choose_23(allc)
        n_play = sum(1 for v, _ in allc if v >= PLAYABLE)
        val = sum(v for v, _ in deck)
        missing = max(0, DECK_SPELLS - len(deck))
        val -= 3.0 * missing
        val -= 1.5 * sum(1 for v, _ in deck if v < PLAYABLE)
        pen = 0.0
        if len(base) == 3:
            pen = 4.0 + 8.0 * max(0.0, 1 - player.fix_triple(base) / 3.0)
        if spl:
            spl_in = [k for v, k in deck if not k.cast[base]]
            if not spl_in:
                continue
            pen += 1.5 + (0.0 if fixc[spl] >= 0.5 else 2.0)
        val -= pen
        if best is None or val > best["val"]:
            deck_cards = [k for _, k in deck]
            cb = [0, 0, 0, 0]
            for k in deck_cards:
                cb[0 if k.mv <= 2 else 1 if k.mv == 3 else 2 if k.mv == 4 else 3] += 1
            lands = [k for k in pool if k.land and (k.fix is None or k.fix[1] == "*" or len(set(k.fix[1]) & set(base + (spl or ""))) >= 2
                                                        or (not k.fix and (not k.mono or set(k.mono) <= set(base))))]
            best = dict(val=val, base=base, splash=spl, n_play=min(n_play, 99), spells=[k.i for k in deck_cards],
                        avg=round(sum(v for v, _ in deck) / max(1, len(deck)), 2), curve=cb,
                        creatures=sum(1 for k in deck_cards if k.creature),
                        removal=sum(1 for k in deck_cards if k.remq > 0),
                        splash_cards=[k.i for k in deck_cards if not k.cast[base]],
                        lands=[k.i for k in lands][:4],
                        n_colors=len(base) + (1 if spl else 0))
    best["val"] = round(best["val"], 1)
    best["ok"] = best["n_play"] >= DECK_SPELLS
    best["label"] = best["base"] + (f"+{best['splash']}" if best["splash"] else "")
    return best


# ----------------------------------------------------------------------------
# Een draft
# ----------------------------------------------------------------------------
def run_draft(cards, maker, seed, table=None, keep_log=True):
    rng = random.Random(seed)
    table = list(table or REALISTIC_TABLE)
    rng.shuffle(table)
    profiles = [make_profile(rng, typ, s) for s, typ in enumerate(table)]
    players = [Player(p, cards, random.Random(rng.random())) for p in profiles]
    packs_all = [[maker.make(rng) for _ in range(8)] for _ in range(3)]
    opened = [[list(p) for p in rnd] for rnd in packs_all]
    for rnd in range(3):
        for pl in players:
            pl.new_round(rnd)
        packs = [list(p) for p in packs_all[rnd]]
        step = 1 if rnd != 1 else -1  # ronde 1 en 3 naar links, ronde 2 naar rechts
        for pi in range(1, PACK_SIZE + 1):
            choices = []
            for s, pl in enumerate(players):
                pl.read_signals(packs[s], pi)
                choices.append(pl.pick(packs[s], rnd, pi))
            for s in range(8):
                packs[s].remove(choices[s])
            packs = [packs[(s - step) % 8] for s in range(8)]
    decks = [build_deck(pl) for pl in players]
    out = {"seed": seed, "profiles": profiles, "decks": decks,
           "switches": [pl.switches for pl in players]}
    if keep_log:
        out["logs"] = [pl.log for pl in players]
        out["packs"] = opened
    else:
        out["picks"] = [[(e["r"], e["p"], e["c"]) for e in pl.log] for pl in players]
    return out


def replay_draft(cards, old, targets):
    """Speel een eerdere draft exact na (zelfde boosters, zelfde picks) met het huidige model.
    targets: set van (seat, ronde, pick); geeft per target de nieuwe rangorde terug (zonder ruis)."""
    players = [Player(p, cards, random.Random(0)) for p in old["profiles"]]
    out = {}
    for rnd in range(3):
        for pl in players:
            pl.new_round(rnd)
        packs = [list(p) for p in old["packs"][rnd]]
        step = 1 if rnd != 1 else -1
        for pi in range(1, PACK_SIZE + 1):
            choices = []
            for s_, pl in enumerate(players):
                oldc = old["logs"][s_][rnd * PACK_SIZE + pi - 1]["c"]
                pl.read_signals(packs[s_], pi)
                pl.pick(packs[s_], rnd, pi, forced=oldc, quiet=True)
                if (s_, rnd + 1, pi) in targets:
                    out[(s_, rnd + 1, pi)] = pl.log[-1]
                choices.append(oldc)
            for s_ in range(8):
                packs[s_].remove(choices[s_])
            packs = [packs[(s_ - step) % 8] for s_ in range(8)]
    return out


def card_table(cards):
    return [{"i": k.i, "nr": k.nr, "naam": k.naam, "r": k.r, "s": k.score, "sa": k.sarch, "cols": canon("".join(k.cols)),
             "mv": k.mv, "cre": k.creature, "bomb": k.bomb, "rem": k.removal, "fix": k.fix, "land": k.land,
             "sb": k.sideboard, "ba": k.build_around, "arch": k.arch, "type": k.type,
             "kost": k.kost, "tekst": k.tekst} for k in cards]


def stats(cards, results):
    by_type = collections.defaultdict(lambda: collections.Counter())
    ncol = collections.defaultdict(collections.Counter)
    pairs = collections.Counter()
    ata = collections.defaultdict(list)
    seen = collections.Counter()
    for res in results:
        for prof, deck, sw in zip(res["profiles"], res["decks"], res["switches"]):
            t = prof["type"]
            c = by_type[t]
            c["n"] += 1
            c["ok"] += deck["ok"]
            c["val"] += deck["val"]
            c["avg"] += deck["avg"]
            c["switch"] += sw
            c["splash"] += 1 if deck["splash"] else 0
            ncol[t][len(deck["base"])] += 1
            ncol["alle"][("1" if len(deck["base"]) == 1 else "2" if len(deck["base"]) == 2 else "3") +
                         ("+splash" if deck["splash"] else "")] += 1
            if len(deck["base"]) == 2:
                pairs[deck["base"]] += 1
        for plog in res["picks"]:
            for r, p, c in plog:
                if not cards[c].basic:
                    ata[c].append(p)
    typ_rows = []
    for t, c in by_type.items():
        n = c["n"]
        typ_rows.append(dict(type=t, n=n, ok=round(c["ok"] / n, 3), val=round(c["val"] / n, 1), avg=round(c["avg"] / n, 2),
                             switch=round(c["switch"] / n, 2), splash=round(c["splash"] / n, 3)))
    ata_rows = [dict(i=i, ata=round(sum(v) / len(v), 2), n=len(v)) for i, v in ata.items()]
    curve = collections.Counter()
    nd = 0
    for res in results:
        for deck in res["decks"]:
            nd += 1
            for i in deck["spells"]:
                k = cards[i]
                b = "1" if k.mv <= 1 else "6+" if k.mv >= 6 else str(k.mv)
                curve[b] += 1
                if k.creature:
                    curve[b + "c"] += 1
    deckcurve = {k: round(v / max(1, nd), 2) for k, v in curve.items()}
    return dict(types=typ_rows, ncol={k: dict(v) for k, v in ncol.items()}, pairs=dict(pairs), ata=ata_rows,
                drafts=len(results), deckcurve=deckcurve)


# ----------------------------------------------------------------------------
# Een reeks drafts, verdeeld over de processorkernen
# ----------------------------------------------------------------------------
_W = {}


def _init(raw, syn_path, rankings, cfg):
    configure(cfg)
    load_synergy(syn_path)
    cards = load_cards(raw)
    if rankings:
        apply_rankings(cards, rankings)
    _W["cards"] = cards
    _W["maker"] = PackMaker(cards, cfg)


def _job(job):
    seed, table, keep = job
    return run_draft(_W["cards"], _W["maker"], seed, table=table, keep_log=keep)


def run_series(raw, syn_path, rankings, cfg, version, seed, n_logs, n_stats, workers=None, progress=None):
    """Geeft (drafts.json-inhoud, stats.json-inhoud) terug."""
    jobs = [(seed + d, None, True) for d in range(n_logs)]
    jobs += [(seed + d, None, False) for d in range(n_stats)]
    jobs += [(50000 + seed + d, ["signaallezer"] * 8, False) for d in range(n_stats)]
    _init(raw, syn_path, rankings, cfg)
    results = []
    workers = workers or os.cpu_count() or 1
    if workers == 1:
        it = map(_job, jobs)
        pool = None
    else:
        pool = ProcessPoolExecutor(workers, initializer=_init, initargs=(raw, syn_path, rankings, cfg))
        it = pool.map(_job, jobs, chunksize=2)
    try:
        for n, res in enumerate(it, 1):
            results.append(res)
            if progress:
                progress(n, len(jobs))
    finally:
        if pool:
            pool.shutdown(cancel_futures=True)
    cards = _W["cards"]
    table = collections.Counter(REALISTIC_TABLE)
    st = {"realistisch": stats(cards, results[n_logs:n_logs + n_stats]),
          "signaallezers": stats(cards, results[n_logs + n_stats:]),
          "tafel": dict(table), "version": version}
    return {"version": version, "cards": card_table(cards), "drafts": results[:n_logs]}, st
