"""Synergie per kaartpaar, uit labels.

Elke kaart krijgt in de kolom `labels` wat hij voor een thema doet, met sterkte 1 tot 3:
    tokens:geeft2      deze kaart levert tokens
    tokens:wil3        deze kaart profiteert sterk van tokens
    tokens:stoort1     deze kaart werkt tokens tegen
Per richting en per thema telt geeft x wil; de som over alle thema's en beide richtingen is de sterkte
van het paar. Vanaf de drempel (standaard 2) is een paar positief. `stoort` tegenover `geeft` of `wil` maakt
een paar negatief. In set/synergie.json staan de uitleg van de thema's en losse oordelen over paren; die winnen altijd.
Alleen paren die samen in een deck van hoogstens drie kleuren te casten zijn, doen mee; lands passen overal.
"""
import json
import re
from pathlib import Path

from . import draftsim as ds

LABEL = re.compile(r"^(.+?)\s*:\s*(geeft|wil|stoort)\s*([1-3])?$", re.I)
KIND = {"h": "h", "heaven": "h", "p": "p", "positief": "p", "n": "n", "negatief": "n", "geen": "geen"}


def parse_labels(v):
    out, bad = {}, []
    items = [f"{t}:{d}" for t, d in v.items()] if isinstance(v, dict) else [x.strip() for x in re.split(r"[,;|]+", str(v or ""))]
    for it in items:
        if not it:
            continue
        m = LABEL.match(it)
        if not m:
            bad.append(it)
            continue
        t = m[1].strip().lower()
        out.setdefault(t, {})[m[2].lower()] = int(m[3] or 1)
    return out, bad


def build(cards, setdir):
    path = Path(setdir) / "synergie.json"
    cfg = json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else {}
    themes = {k.lower(): v for k, v in (cfg.get("themas") or {}).items()}
    limit = cfg.get("drempel", 2)
    warn, lab = [], {}
    for c in cards:
        lab[c["nr"]], bad = parse_labels(c.get("labels"))
        for b in bad:
            warn.append(f"{c['nr']} {c['naam']}: label '{b}' snap ik niet; schrijf bijvoorbeeld tokens:geeft2")
        for t in lab[c["nr"]]:
            if themes and t not in themes:
                warn.append(f"{c['nr']} {c['naam']}: thema '{t}' staat niet in set/synergie.json")
    k = {x.nr: x for x in ds.load_cards(cards) if not x.basic}
    names = {}
    for c in cards:
        names[c["nr"]] = c["nr"]
        names[c["naam"].lower()] = c["nr"]
    manual = {}
    for p in cfg.get("paren") or []:
        a, b = (names.get(str(p.get(q, "")).zfill(3)) or names.get(str(p.get(q, "")).lower()) for q in "ab")
        kd = KIND.get(str(p.get("soort", "")).lower())
        if not a or not b or not kd or a == b:
            warn.append(f"paar {p.get('a')} + {p.get('b')} in synergie.json klopt niet (onbekende kaart of soort)")
            continue
        manual[frozenset((a, b))] = (kd, p.get("sterkte", 4), p.get("reden", ""))
    syn = {c["nr"]: {} for c in cards}
    count = {"h": 0, "p": 0, "n": 0}

    def put(a, b, kd, val):
        count[kd] += 1
        syn[a].setdefault(kd, {})[b] = val
        syn[b].setdefault(kd, {})[a] = val

    for i, ca in enumerate(cards):
        a = ca["nr"]
        for cb in cards[i + 1:]:
            b = cb["nr"]
            man = manual.get(frozenset((a, b)))
            if man:
                if man[0] != "geen":
                    put(a, b, man[0], [man[1], man[2]] if man[0] == "p" else man[2])
                continue
            la, lb = lab[a], lab[b]
            shared = la.keys() & lb.keys()
            if not shared:
                continue
            if not (k[a].land or k[b].land or any(k[a].cast[t] and k[b].cast[t] for t in ds.TRIPLES)):
                continue
            total, why, against = 0, [], []
            for t in sorted(shared):
                x, y = la[t], lb[t]
                s = x.get("geeft", 0) * y.get("wil", 0) + y.get("geeft", 0) * x.get("wil", 0)
                if s:
                    total += s
                    why.append((s, t))
                if (x.get("stoort") and (y.get("geeft") or y.get("wil"))) or (y.get("stoort") and (x.get("geeft") or x.get("wil"))):
                    against.append(t)
            if against:
                put(a, b, "n", "werkt tegen: " + ", ".join(against))
            elif total >= limit:
                put(a, b, "p", [total, ", ".join(t for _, t in sorted(why, reverse=True))])
    out = {"telling": {"heaven": count["h"], "positief": count["p"], "negatief": count["n"]},
           "themas": themes, "kaarten": {c["nr"]: {"naam": c["naam"], "labels": lab[c["nr"]]} for c in cards}, "syn": syn}
    return out, warn
