#!/usr/bin/env python3
"""Draft- en playtestkit voor een zelfgemaakte Magic-set.

  python kit.py start               pagina's openen op http://localhost:8000/
  python kit.py nieuw "Naam"        begin een eigen, lege set (de voorbeeldset gaat naar voorbeeldset/)
  python kit.py check               kaartlijst controleren
  python kit.py bouw                kaartlijst verwerken, drafts simuleren en de pagina's klaarzetten
  python kit.py stemmen             stemmen uit Powerlevels in de kaartscores verwerken
  python kit.py naspelen            feedback op picks testen met het huidige model

Staat je set in een andere map (bijvoorbeeld een eigen repository), geef die dan mee:
  python kit.py --map ../mijn-set bouw     (of zet KIT_MAP=../mijn-set)
In die map staan dan set/, data/, archief/ en build/.

Alleen Python 3.9 of nieuwer is nodig. Met Pillow (pip install pillow) worden afbeeldingen ook verkleind.
"""
import argparse
import base64
import datetime
import html
import json
import os
import re
import shutil
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

from motor import draftsim as ds
from motor import kaarten as kl
from motor import naspelen, server, synergie

ROOT = Path(__file__).resolve().parent


def use_map(folder=None):
    """Kies de map met set/, data/, archief/ en build/. Standaard is dat de map van de kit zelf."""
    global MAP, SET, BUILD, DATA, ARCHIVE
    MAP = Path(folder).expanduser().resolve() if folder else ROOT
    SET, BUILD, DATA, ARCHIVE = MAP / "set", MAP / "build", MAP / "data", MAP / "archief"


use_map(os.environ.get("KIT_MAP") or None)


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def read_set():
    p = SET / "set.json"
    if not p.exists():
        sys.exit(f"{p} ontbreekt. Begin met: python kit.py nieuw \"Naam van je set\"")
    try:
        cfg = json.loads(p.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as e:
        sys.exit(f"set/set.json is geen geldige JSON: regel {e.lineno}, {e.msg}")
    cfg.setdefault("booster", ds.DEFAULT_BOOSTER)
    cfg.setdefault("mythic_kans", 0.125)
    cfg.setdefault("elke_kleur_minstens_een", True)
    return cfg


def load_all(quiet=False):
    cfg = read_set()
    cards, basics, tokens, warn, err = kl.load(SET)
    syn, w2 = synergie.build(cards, SET)
    err += kl.check_boosters(cards, cfg) if cards and not err else ([] if cards else ["de kaartlijst is leeg"])
    if not quiet:
        by = {r: sum(1 for c in cards if c["r"] == r) for r in "CURM"}
        t = syn["telling"]
        print(f"{cfg.get('naam', 'Set')}: {len(cards)} kaarten ({by['C']} common, {by['U']} uncommon, {by['R']} rare, {by['M']} mythic), "
              f"{len(basics)} basic lands, {len(tokens)} tokens")
        print(f"Synergie: {t['positief']} positieve paren, {t['heaven']} match made in heaven, {t['negatief']} negatief")
    for w in (warn + w2):
        print("  let op:", w)
    for e in err:
        print("  FOUT:", e)
    if err:
        sys.exit("Los eerst de fouten op.")
    return cfg, cards, basics, tokens, syn


# -- opslag van de pagina's (stemmen, rangschikkingen, feedback) ---------------------------------
def running_port():
    p = DATA / "server.json"
    if not p.exists():
        return None
    try:
        mark = json.loads(p.read_text())
        port = int(mark["poort"])
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/_ping", timeout=2) as r:
            return port if json.load(r).get("kit") == mark["code"] else None
    except (OSError, ValueError, KeyError):
        return None


def docs(app, col, export=None):
    """Documenten uit een collectie: uit data/<app>.json, of uit een export ({id: document} of een lijst)."""
    if export:
        d = json.loads(Path(export).read_text(encoding="utf-8-sig"))
        if isinstance(d, list):
            return {str(x.get("id") or x.get("_id") or i): (x["data"] if isinstance(x.get("data"), dict) else x) for i, x in enumerate(d)}
        return {k: v["data"] if isinstance(v, dict) and isinstance(v.get("data"), dict) else v for k, v in d.items()}
    p = DATA / f"{app}.json"
    if not p.exists():
        return {}
    d = json.loads(p.read_text(encoding="utf-8"))
    return {k.split("/", 1)[1]: v for k, v in d.items() if k.startswith(col + "/") and k.count("/") == 1}


def write_docs(app, ops):
    """ops: lijst van (bewerking, pad, inhoud). Via de server als die draait, anders rechtstreeks in het bestand."""
    port = running_port()
    if port:
        for op, path, data in ops:
            req = urllib.request.Request(f"http://127.0.0.1:{port}/_api/{app}/db", method="POST",
                                         data=json.dumps({"op": op, "path": path, "data": data}).encode())
            urllib.request.urlopen(req, timeout=5).close()
        return
    st = server.Store(DATA / f"{app}.json")
    for op, path, data in ops:
        st.write(op, path, data)
    st.save()


def rankings(cards):
    """Drietallen uit de tab Rangschikken; via de naam gekoppeld, zodat hernummeren geen kwaad kan."""
    found = list(docs("draftsim", "rankings").values())
    extra = SET / "rankings.json"
    if extra.exists():
        found += list(docs("draftsim", "rankings", extra).values())
    nr = {c["naam"]: c["nr"] for c in cards}
    out = []
    for r in found:
        names = r.get("namen") or []
        if len(names) == 3 and all(n in nr for n in names):
            out.append({"volgorde": [nr[n] for n in names], "gelijk": bool(r.get("gelijk"))})
    return out


# -- opdrachten ----------------------------------------------------------------------------------
def images(cards):
    """Zet de kaartafbeeldingen klaar (verkleind als Pillow er is). Geeft nr -> bestandsnaam."""
    found, unused = kl.find_images(SET, cards)
    cache = BUILD / "_img"
    cache.mkdir(parents=True, exist_ok=True)
    try:
        from PIL import Image
    except ImportError:
        Image = None
        if any(p.suffix.lower() != ".webp" for p in found.values()):
            print("  let op: Pillow ontbreekt, dus afbeeldingen worden niet verkleind (pip install pillow)")
    out = {}
    for nr, p in found.items():
        name = kl.slug(nr) + (".webp" if Image else p.suffix.lower())
        dst = cache / name
        out[nr] = name
        if dst.exists() and dst.stat().st_mtime >= p.stat().st_mtime:
            continue
        if Image:
            with Image.open(p) as im:
                im = im.convert("RGB")
                if im.width > 488:
                    im = im.resize((488, round(im.height * 488 / im.width)), Image.LANCZOS)
                im.save(dst, "WEBP", quality=86)
        else:
            shutil.copy2(p, dst)
    for f in cache.iterdir():
        if f.name not in set(out.values()):
            f.unlink()
    for p in unused:
        print(f"  let op: afbeelding {p.name} hoort bij geen enkele kaart")
    return out


def extra_images(folder, prefix, names, size):
    """Afbeeldingen naast de kaarten, zoals set/ruggen/. De bestandsnaam zonder extensie is het id. Geeft [{id, n, img}]."""
    out = []
    for p in sorted((SET / folder).glob("*")) if (SET / folder).is_dir() else []:
        if p.suffix.lower() not in (".webp", ".png", ".jpg", ".jpeg"):
            continue
        dst = prefix + kl.slug(p.stem) + (".webp" if p.suffix.lower() != ".webp" else p.suffix.lower())
        try:
            from PIL import Image
            with Image.open(p) as im:
                im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
                im.thumbnail(size, Image.LANCZOS)
                im.save(BUILD / "_img" / dst, "WEBP", quality=88)
        except ImportError:
            dst = prefix + kl.slug(p.stem) + p.suffix.lower()
            shutil.copy2(p, BUILD / "_img" / dst)
        key = "" if p.stem.lower() == "standaard" else p.stem
        out.append({"id": key, "n": names.get(key, p.stem if key else "Van de set"), "img": "img/" + dst})
    return sorted(out, key=lambda q: q["id"])


def style_css(folder):
    """Alle lettertypes (<naam>-<dikte>.woff2) en beelden van een map in één stylesheet: hout.jpg wordt var(--hout)."""
    kind = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2"}
    out, pics = [], []
    for p in sorted(folder.iterdir()):
        if p.suffix not in kind:
            continue
        url = f"url(data:{kind[p.suffix]};base64,{base64.b64encode(p.read_bytes()).decode()})"
        if p.suffix == ".woff2":
            name, weight = p.stem.rsplit("-", 1)
            out.append(f"@font-face{{font-family:'{name.replace('-', ' ').title()}';font-weight:{weight};font-display:swap;src:{url} format('woff2')}}")
        else:
            pics.append(f"--{p.stem}:{url}")
    return "\n".join([*out, ":root{" + ";\n".join(pics) + "}"]) + "\n"


def page(app, files, img):
    d = BUILD / app
    keep = {k: (d / k).read_bytes() for k in ("drafts.json", "stats.json") if app == "draftsim" and k not in files and (d / k).exists()}
    if d.exists():
        shutil.rmtree(d)
    (d / "img").mkdir(parents=True)
    for p in [ROOT / "paginas" / app / "index.html", *(ROOT / "paginas" / app).glob("*.js")]:
        shutil.copy2(p, d / p.name)
    if (ROOT / "paginas" / app / "stijl").is_dir():
        (d / "stijl.css").write_text(style_css(ROOT / "paginas" / app / "stijl"), encoding="utf-8")
    for k, v in files.items():
        dump(d / k, v)
    for k, v in keep.items():
        (d / k).write_bytes(v)
    for n in sorted(set(img)):
        shutil.copy2(BUILD / "_img" / n, d / "img" / n)


def next_version():
    done = [int(m[1]) for p in ARCHIVE.glob("drafts-0.*.json") if (m := re.fullmatch(r"drafts-0\.(\d+)\.json", p.name))]
    return max(done, default=0) + 1


def cmd_bouw(a):
    t0 = time.time()
    cfg, cards, basics, tokens, syn = load_all()
    img = images(cards + basics + tokens)
    settings = {k: cfg.get(k) for k in ("naam", "app", "booster", "mythic_kans", "elke_kleur_minstens_een", "sealed_boosters", "mechanieken", "toestanden", "uitleg", "tafel") if cfg.get(k) is not None}
    # Powerlevels
    pub = ["nr", "naam", "kost", "type", "pt", "r", "tekst", "flavor", "g", "cols", "score", "archetype", "score_arch", "sideboard",
           "build_around", "oordeel", "creature", "mv", "on_curve", "bomb", "removal", "fixing", "archetypes", "kleurtype", "mono_als", "fix_kleuren"]
    pl = [{**{k: c[k] for k in pub}, "img": img.get(c["nr"], ""), "mana": "", "mana_bron": [], "mana_noot": ""} for c in cards]
    page("powerlevels", {"kaarten.json": pl, "synergie.json": syn, "set.json": settings}, [img[c["nr"]] for c in cards if c["nr"] in img])
    # Playtest
    tk = {t["nr"]: t["k"] for t in tokens}
    pt = []
    for c in cards + basics + tokens:
        x = {"k": c["k"], "nr": c["nr"], "n": c["naam"], "c": c["kost"], "t": c["type"], "pt": c["pt"], "r": c["r"], "x": c["tekst"],
             "g": c["g"], "cols": c["cols"], "mv": c["mv"]}
        if c["nr"] in img:
            x["img"] = "img/" + img[c["nr"]]
        if c.get("basicOf"):
            x["basicOf"] = c["basicOf"]
        made = [tk[n] for n in c["maakt"] if n in tk]
        if made:
            x["tk"] = made
        if c in cards:  # for the automatic sealed deck: power, archetypes, removal, bomb
            x.update(sc=c["score"], sa=c["score_arch"], ar=c["archetypes"], rm=c["removal"], bomb=bool(c["bomb"]), sb=bool(c["sideboard"]))
            fix, lc = ds.parse_fixing(c), ds.land_colors(c) if "Land" in c["type"] else ""  # and for the bots that draft
            x.update({k: v for k, v in (("fx", fix), ("lc", lc), ("ba", bool(c["build_around"]))) if v})
        pt.append(x)
    # synergy pairs by card number: [a, b, strength], negative strength for pairs that work against each other; a match made in heaven has a 1 behind it
    psyn = []
    for a_, d in syn["syn"].items():
        for b_, v in d.get("p", {}).items():
            if a_ < b_:
                psyn.append([a_, b_, round(float(v[0]), 1)])
        for b_ in d.get("h", {}):
            if a_ < b_:
                psyn.append([a_, b_, 12, 1])
        for b_ in d.get("n", {}):
            if a_ < b_:
                psyn.append([a_, b_, -4])
    backs = extra_images("ruggen", "rug-", {c["nr"]: c["naam"] for c in cards}, (400, 560))
    if backs:
        settings = {**settings, "ruggen": backs}
    # portretten met een dieptekaart: <nr> en <nr>-diepte. Ze gaan samen in één bestand, want een artifact mag maar 512 bestanden hebben
    heads = {q["id"]: q for q in extra_images("avatars", "kop-", {c["nr"]: c["naam"] for c in cards + tokens}, (400, 400))}
    inline = lambda q: "data:image/webp;base64," + base64.b64encode((BUILD / "_img" / q["img"][4:]).read_bytes()).decode()
    avatars = [{**q, "img": inline(q), "d": inline(heads[i + "-diepte"])} for i, q in heads.items() if i + "-diepte" in heads]
    # boosterpacks: <nr> is de bedrukking en <nr>-folie de folie, ook samen in één bestand
    wraps = {q["id"]: q for q in extra_images("boosters", "pack-", {c["nr"]: c["naam"] for c in cards + tokens}, (720, 1296))}
    boosters = [{**q, "img": inline(q), "d": inline(wraps[i + "-folie"])} for i, q in wraps.items() if i + "-folie" in wraps]
    page("playtest", {"cards.json": pt, "set.json": settings, "synergie.json": psyn, "avatars.json": avatars, "boosters.json": boosters},
         [*img.values(), *(q["img"][4:] for q in backs)])
    if cfg.get("app"):   # the name of the app is already in the page before set.json has loaded
        f, app = BUILD / "playtest" / "index.html", html.escape(cfg["app"])
        f.write_text(f.read_text(encoding="utf-8").replace("<title>Playtest</title>", f"<title>{app}</title>", 1).replace('id="logo">Playtest<', f'id="logo">{app}<', 1), encoding="utf-8")
    # Draftsim
    if a.zonder_sim:
        page("draftsim", {}, [img[c["nr"]] for c in cards + tokens if c["nr"] in img])
        print("Powerlevels en Playtest zijn bijgewerkt; de drafts zijn niet opnieuw gedraaid.")
        return
    v = next_version()
    version = a.versie or f"0.{v}"
    seed = a.seed or 1001 + 1000 * (v - 1)
    rk = rankings(cards)
    print(f"Simulatie {version}: {a.drafts} drafts om terug te kijken en 2 x {a.statistiek} voor de statistiek, seeds vanaf {seed}"
          + (f", {len(rk)} rangschikkingen verwerkt" if rk else ""))

    def progress(n, tot):
        if n % 5 == 0 or n == tot:
            left = (time.time() - t1) / n * (tot - n)
            print(f"\r  draft {n} van {tot}, nog ongeveer {left:.0f} s   ", end="", flush=True)

    t1 = time.time()
    drafts, stats = ds.run_series(cards, BUILD / "powerlevels" / "synergie.json", rk, cfg, version, seed, a.drafts, a.statistiek, a.kernen, progress)
    print()
    for c in drafts["cards"]:
        c["img"] = img.get(c["nr"], "")
    tname = {t["nr"]: t for t in tokens}
    tid = {n: img.get(n) or "geen-" + n for n in tname}
    drafts.update({"set": cfg.get("naam", ""), "booster": cfg["booster"], "mythic_kans": cfg["mythic_kans"], "elke_kleur": cfg["elke_kleur_minstens_een"],
                   "ctok": {c["nr"]: [tid[n] for n in c["maakt"] if n in tid] for c in cards if c["maakt"]},
                   "tokens": {tid[n]: t["naam"] for n, t in tname.items()}})
    page("draftsim", {"drafts.json": drafts, "stats.json": stats}, [img[c["nr"]] for c in cards + tokens if c["nr"] in img])
    if not a.versie:
        ARCHIVE.mkdir(exist_ok=True)
        shutil.copy2(BUILD / "draftsim" / "drafts.json", ARCHIVE / f"drafts-{version}.json")
    report(stats["realistisch"])
    print(f"Klaar in {time.time() - t0:.0f} s. Bekijken: python kit.py start")


def report(s):
    n = sum(s["ncol"]["alle"].values())
    lab = {"1": "1 kleur", "1+splash": "1 kleur + splash", "2": "2 kleuren", "2+splash": "2 kleuren + splash", "3": "3 kleuren"}
    print("Decks: " + ", ".join(f"{lab[k]} {s['ncol']['alle'][k] / n:.0%}" for k in lab if k in s["ncol"]["alle"]))
    tot = sum(s["pairs"].values()) or 1
    print("Kleurparen: " + ", ".join(f"{p} {v / tot:.0%}" for p, v in sorted(s["pairs"].items(), key=lambda x: -x[1])))


def cmd_check(a):
    _, cards, basics, tokens, _ = load_all()
    found, unused = kl.find_images(SET, cards + basics + tokens)
    print(f"Afbeeldingen: {len(found)} van {len(cards) + len(basics) + len(tokens)} gekoppeld" + (f", {len(unused)} zonder kaart" if unused else ""))
    print("In orde.")


def cmd_start(a):
    if not (BUILD / "draftsim" / "index.html").exists():
        print("Er is nog niets gebouwd. Ik maak eerst een snelle proefversie (ongeveer een halve minuut).")
        cmd_bouw(argparse.Namespace(zonder_sim=False, versie="proef", seed=None, drafts=4, statistiek=60, kernen=None))
    if not a.geen_browser:
        threading.Timer(0.8, lambda: webbrowser.open(f"http://localhost:{a.poort}/")).start()
    try:
        server.serve(ROOT, MAP, read_set().get("naam", "Mijn set"), a.poort, a.netwerk)
    except OSError as e:
        sys.exit(f"Poort {a.poort} is niet beschikbaar ({e.strerror}). Probeer: python kit.py start --poort {a.poort + 1}")


def cmd_stemmen(a):
    votes = docs("powerlevels", "votes", a.bestand)
    if not votes:
        sys.exit("Geen stemmen gevonden.")
    src = kl.source_file(SET)
    rows = kl.read_raw(src)
    by = {str(r.get("naam") or "").strip(): r for r in rows}
    done, ops = 0, []
    for vid, v in votes.items():
        r = by.get(v.get("naam"))
        if not r:
            print(f"  overgeslagen: {v.get('naam')} staat niet in de kaartlijst")
            continue
        step = 0.5 * (v.get("stap") or 1) * (1 if v.get("richting") == "hoger" else -1)
        base = kl.num(r.get("score"), 2.5)
        arch = kl.num(r.get("score_arch"), base)
        for f, old in (("score", base), ("score_arch", arch)):
            new = round(min(5, max(0, old + step)), 2)
            r[f] = f"{new:g}".replace(".", ",") if src.suffix == ".csv" else new
        print(f"  {v['naam']}: {base:g} → {r['score']}")
        done += 1
        ops.append(("delete", f"votes/{vid}", None))
    if not done:
        return
    bk = SET / "backups"
    bk.mkdir(exist_ok=True)
    shutil.copy2(src, bk / f"{src.stem}-{datetime.datetime.now():%Y%m%d-%H%M%S}{src.suffix}")
    if src.suffix == ".csv":
        kl.write_csv(src, rows)
    else:
        src.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    if not a.bestand:
        write_docs("powerlevels", ops)
    print(f"{done} stemmen verwerkt in {src.name}; de vorige versie staat in set/backups/. Draai nu: python kit.py bouw")
    if a.bestand:
        print("De stemmen kwamen uit een export: wis ze ook zelf in het artifact, anders tellen ze de volgende keer weer mee.")


def cmd_naspelen(a):
    cfg, cards, _, _, syn = load_all(quiet=True)
    fb = docs("draftsim", "feedback", a.bestand)
    if not fb:
        sys.exit("Geen feedback gevonden.")
    ds.configure(cfg)
    tmp = BUILD / "_syn.json"
    dump(tmp, syn)
    ds.load_synergy(tmp)
    tmp.unlink()
    cc = ds.load_cards(cards)
    rk = rankings(cards)
    if rk:
        ds.apply_rankings(cc, rk)
    rows, skipped = naspelen.replay(cc, list(fb.values()), ARCHIVE, BUILD / "draftsim" / "drafts.json")
    for r in rows:
        print(f"  {'goed ' if r['ok'] else 'NIET '} v{r['versie']} draft {r['seed']} speler {r['speler']} R{r['ronde']}·{r['pick']}: {r['doel']}; nu {r['nu']}"
              + (f" (gewenste kaart op plaats {r['plaats']})" if not r["ok"] and r["plaats"] else "") + (f"  \"{r['notitie']}\"" if r["notitie"] else ""))
    print(f"{sum(r['ok'] for r in rows)} van {len(rows)} testgevallen kloppen met het huidige model."
          + (f" {skipped} overgeslagen: die draft of een van de kaarten bestaat niet meer." if skipped else ""))
    if a.markeer and not a.bestand:
        idx = {(str(f.get("version")), f["seed"], f["seat"], f["ronde"], f["pick"]): i for i, f in fb.items()}
        write_docs("draftsim", [("update", "feedback/" + idx[(r["versie"], r["seed"], r["speler"] - 1, r["ronde"], r["pick"])],
                                 {"status": "verwerkt", "resultaat": "klopt nu" if r["ok"] else "klopt nog niet"}) for r in rows])


def cmd_nieuw(a):
    if running_port():
        sys.exit("Stop eerst de server (Ctrl+C in het andere venster).")
    dst = ROOT / "voorbeeldset"
    if SET.exists():
        if MAP != ROOT or dst.exists() or not read_set().get("voorbeeld"):
            sys.exit(f"Er staat al een eigen set in {SET}. Verplaats set/, data/ en archief/ eerst als je opnieuw wilt beginnen.")
        SET.rename(dst)
    elif MAP != ROOT and (ROOT / "set" / "set.json").exists():
        dst = ROOT / "set"
    for d in (BUILD, DATA, ARCHIVE):
        if d.exists():
            shutil.rmtree(d)
    (SET / "afbeeldingen").mkdir(parents=True)
    cfg = json.loads((dst / "set.json").read_text(encoding="utf-8")) if dst.exists() else {"booster": ds.DEFAULT_BOOSTER, "tafel": ds.REALISTIC_TABLE}
    cfg.pop("voorbeeld", None)
    cfg.update({"naam": a.naam, "mechanieken": []})
    (SET / "set.json").write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    (SET / "synergie.json").write_text(json.dumps({"drempel": 2, "themas": {}, "paren": []}, ensure_ascii=False, indent=2), encoding="utf-8")
    kl.write_csv(SET / "kaarten.csv", [])
    print(f"Lege set \"{a.naam}\" staat klaar in {SET}. Vul kaarten.csv en draai: python kit.py check"
          + ("\nDe voorbeeldset staat in voorbeeldset/." if MAP == ROOT else ""))


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--map", help="map met je eigen set/, data/, archief/ en build/ (standaard: deze map, of KIT_MAP)")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("start", help="pagina's openen")
    s.add_argument("--poort", type=int, default=8000)
    s.add_argument("--netwerk", action="store_true", help="ook bereikbaar voor anderen op hetzelfde netwerk")
    s.add_argument("--geen-browser", action="store_true")
    s.set_defaults(f=cmd_start)
    s = sub.add_parser("nieuw", help="begin een eigen set")
    s.add_argument("naam")
    s.set_defaults(f=cmd_nieuw)
    sub.add_parser("check", help="kaartlijst controleren").set_defaults(f=cmd_check)
    s = sub.add_parser("bouw", help="alles verwerken en drafts simuleren")
    s.add_argument("--drafts", type=int, default=12, help="drafts om pick voor pick terug te kijken")
    s.add_argument("--statistiek", type=int, default=300, help="drafts per tafel voor de statistiek")
    s.add_argument("--seed", type=int, help="eerste seed; standaard een nieuw blok per versie")
    s.add_argument("--versie", help="eigen versienaam; zo'n run komt niet in archief/")
    s.add_argument("--kernen", type=int, help="aantal processorkernen")
    s.add_argument("--zonder-sim", action="store_true", help="alleen Powerlevels en Playtest bijwerken")
    s.set_defaults(f=cmd_bouw)
    s = sub.add_parser("stemmen", help="stemmen uit Powerlevels verwerken")
    s.add_argument("--bestand", help="export van de collectie votes uit een artifact")
    s.set_defaults(f=cmd_stemmen)
    s = sub.add_parser("naspelen", help="feedback op picks testen")
    s.add_argument("--bestand", help="export van de collectie feedback uit een artifact")
    s.add_argument("--markeer", action="store_true", help="zet het resultaat bij de feedback op de pagina")
    s.set_defaults(f=cmd_naspelen)
    a = p.parse_args()
    if a.map:
        use_map(a.map)
    if MAP != ROOT and not MAP.is_dir():
        sys.exit(f"De map {MAP} bestaat niet.")
    a.f(a)


if __name__ == "__main__":
    main()
