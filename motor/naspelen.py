"""Feedback op picks als testgevallen: speel de oude draft na met het huidige model en kijk of de pick nu klopt."""
import json
from pathlib import Path

from . import draftsim as ds


def remap(old, cards):
    """Vertaal kaartindexen uit een oude draft naar de huidige kaartlijst: op naam, en anders op nummer
    (een hernoemde kaart met hetzelfde nummer). None: kaart bestaat niet meer."""
    by_name = {k.naam: k.i for k in cards}
    by_nr = {k.nr: k.i for k in cards}
    return [by_name.get(c["naam"], by_nr.get(c.get("nr"))) for c in old["cards"]]


def translate(draft, mp):
    packs = [[[mp[i] for i in p] for p in rnd] for rnd in draft["packs"]]
    logs = [[{"c": mp[e["c"]]} for e in lg] for lg in draft["logs"]]
    if any(i is None for rnd in packs for p in rnd for i in p):
        return None
    return {"profiles": draft["profiles"], "packs": packs, "logs": logs}


def replay(cards, feedback, archive, current=None):
    """cards: kaarten met de huidige scores. archive: map met drafts-<versie>.json. Geeft (regels, aantal overgeslagen)."""
    by_ver, rows, skipped = {}, [], 0
    for f in feedback:
        if f.get("oordeel") or f.get("mijn") or f.get("alternatief"):
            by_ver.setdefault(str(f.get("version")), []).append(f)
    for ver, items in sorted(by_ver.items()):
        path = Path(archive) / f"drafts-{ver}.json"
        if not path.exists() and current:
            path = Path(current)  # de drafts die nu in build/ staan
        old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        if str(old.get("version")) != ver:
            skipped += len(items)
            continue
        mp = remap(old, cards)
        nr_name = {c["nr"]: c["naam"] for c in old["cards"]}
        for dr in old["drafts"]:
            mine = [f for f in items if f["seed"] == dr["seed"]]
            if not mine:
                continue
            tr = translate(dr, mp)
            if not tr or len(tr["logs"][0]) != 3 * ds.PACK_SIZE:
                skipped += len(mine)
                continue
            res = ds.replay_draft(cards, tr, {(f["seat"], f["ronde"], f["pick"]) for f in mine})
            for f in mine:
                lg = res[(f["seat"], f["ronde"], f["pick"])]
                order = [cards[r[0]].naam for r in lg["k"]]
                want = nr_name.get(f.get("mijn")) or (f.get("alternatief") or {}).get("naam")
                sim = f["gekozen"]["naam"]
                if f.get("oordeel") == "logisch" or want == sim:
                    ok, goal = order[0] in (sim, want), f"{sim} blijft de keuze"
                elif want:
                    ok, goal = order[0] == want, f"{want} in plaats van {sim}"
                else:
                    ok, goal = order[0] != sim, f"niet meer {sim}"
                target = want or sim
                rows.append({"ok": ok, "versie": ver, "seed": f["seed"], "speler": f["seat"] + 1, "ronde": f["ronde"],
                             "pick": f["pick"], "doel": goal, "nu": order[0],
                             "plaats": order.index(target) + 1 if target in order else None, "notitie": f.get("notitie") or ""})
    return rows, skipped
