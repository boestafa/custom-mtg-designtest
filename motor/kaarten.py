"""Kaartlijst inlezen, aanvullen en controleren.

De lijst staat in set/kaarten.csv (of set/kaarten.json, een lijst met dezelfde veldnamen).
Alles wat uit de kaart zelf af te leiden is, zoals kleur, mana value en creature of niet, vult dit bestand aan.
"""
import csv
import io
import json
import re
import unicodedata
from pathlib import Path

from . import draftsim as ds

FIELDS = ["nr", "naam", "kost", "type", "pt", "r", "tekst", "score", "score_arch", "archetypes", "removal", "bomb",
          "fixing", "build_around", "sideboard", "labels", "maakt", "kleuren", "oordeel", "flavor", "afbeelding", "sleutel"]
BASIC_COLOR = {"plains": "W", "island": "U", "swamp": "B", "mountain": "R", "forest": "G"}
YES = {"ja", "j", "x", "1", "true", "waar", "yes", "y"}
NO = {"nee", "n", "0", "false", "onwaar", "no"}
IMG_EXT = (".webp", ".png", ".jpg", ".jpeg")


def yes(v):
    return v is True or str(v if v is not None else "").strip().lower() in YES


def num(v, default=None):
    if v is None or str(v).strip() == "":
        return default
    return float(str(v).replace(",", "."))


def as_list(v):
    if isinstance(v, (list, tuple)):
        return [str(x).strip() for x in v if str(x).strip()]
    return [x.strip() for x in re.split(r"[;,|]+", str(v or "")) if x.strip()]


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_") or "kaart"


def read_csv(path):
    data = Path(path).read_bytes()
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252")  # Excel bewaart een gewone csv zo
    head = text.split("\n", 1)[0]
    delim = max(";,\t", key=head.count)
    rows = csv.DictReader(io.StringIO(text, newline=""), delimiter=delim)
    return [{(k or "").strip().lower(): (v or "") for k, v in r.items() if k} for r in rows]


def write_csv(path, rows):
    cols = FIELDS + sorted({k for r in rows for k in r} - set(FIELDS))
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, cols, delimiter=";", restval="")
        w.writeheader()
        w.writerows(rows)


def source_file(setdir):
    for n in ("kaarten.csv", "kaarten.json"):
        if (Path(setdir) / n).exists():
            return Path(setdir) / n
    raise SystemExit(f"Geen kaartlijst gevonden: zet kaarten.csv of kaarten.json in {setdir}")


def read_raw(path):
    path = Path(path)
    return read_csv(path) if path.suffix == ".csv" else json.loads(path.read_text(encoding="utf-8-sig"))


def fmt_nr(v):
    v = str(v or "").strip()
    return v.zfill(3) if v.isdigit() else v


def color_type(c):
    """mono / hybride / hybride-gold / gold / kleurloos / land, plus de kleuren waarin de kaart te spelen is."""
    if "Land" in c["type"]:
        return "land", []
    mono, hyb = ds.parse_cost(c["kost"])
    if not mono and not hyb:
        return "kleurloos", []
    can = lambda cfg: all(x in cfg for x in mono) and all(h & set(cfg) for h in hyb)
    single = [x for x in ds.COLORS if can(x)]
    if hyb and single:
        return ("hybride", single) if len(single) > 1 else ("mono", single)
    if hyb and not mono:
        return "hybride-gold", [p for p in ds.PAIRS if can(p)]
    return ("mono" if len(mono) == 1 and not hyb else "gold"), []


def looks_like_fixing(c):
    """Herken fixing uit de tekst: een land met twee kleuren, elke kleur mana, een basic zoeken of een Treasure."""
    t = c["tekst"].lower()
    if re.search(r"add [^.]*any colou?r|search your library for [^.]*(basic land|plains|island|swamp|mountain|forest)|treasure token", t):
        return True
    return len([x for x in ds.land_colors(c).replace("*", ds.COLORS)]) >= 2


def load(setdir):
    """Geeft (kaarten, basics, tokens, meldingen, fouten)."""
    raw = read_raw(source_file(setdir))
    cards, basics, tokens, warn, err = [], [], [], [], []
    seen_nr, seen_key, no_score = {}, set(), []
    for line, x in enumerate(raw, 2):
        x = {str(k).strip().lower(): v for k, v in x.items()}
        name = str(x.get("naam") or "").strip()
        if not name and not str(x.get("nr") or "").strip():
            continue
        c = {"nr": fmt_nr(x.get("nr")), "naam": name, "kost": str(x.get("kost") or "").strip(),
             "type": re.sub(r"\s+-+\s+", " — ", str(x.get("type") or "").strip()), "pt": str(x.get("pt") or "").strip(),
             "tekst": str(x.get("tekst") or "").replace("\\n", "\n").replace("\r\n", "\n").strip(),
             "flavor": str(x.get("flavor") or "").strip(), "oordeel": str(x.get("oordeel") or "").strip(),
             "afbeelding": str(x.get("afbeelding") or "").strip()}
        where = f"{c['nr'] or 'regel ' + str(line)} {name}"
        c["r"] = (str(x.get("r") or "").strip().upper() or "?")[0]
        if "Token" in c["type"]:
            c["r"] = "T"
        elif c["type"].startswith("Basic Land"):
            c["r"] = "L"
        if not name:
            err.append(f"{where}: geen naam")
        if not re.fullmatch(r"[\w.\-]{1,12}", c["nr"]):
            err.append(f"{where}: nummer ontbreekt of bevat vreemde tekens (letters, cijfers, punt en streepje mogen)")
        if not c["type"]:
            err.append(f"{where}: geen type")
        if c["nr"] in seen_nr:
            err.append(f"nummer {c['nr']} komt dubbel voor: {seen_nr[c['nr']]} en {name}")
        seen_nr[c["nr"]] = name
        if c["r"] not in "CURMLT":
            err.append(f"{where}: rarity '{x.get('r')}' is niet C, U, R of M")
        own = str(x.get("sleutel") or "").strip()   # vaste sleutel, zodat bestaande decks en spellen blijven kloppen
        if own:
            key = own
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", own):
                err.append(f"{where}: sleutel '{own}' mag alleen letters, cijfers, _ en - bevatten")
            elif own in seen_key or own.startswith("basic_"):
                err.append(f"{where}: sleutel '{own}' komt dubbel voor of is gereserveerd")
        else:
            key = ("t_" if c["r"] == "T" else "c_") + slug(name)
            if key in seen_key:
                key += "_" + slug(c["nr"])
        seen_key.add(key)
        c["k"] = key
        mono, hyb = ds.parse_cost(c["kost"])
        land = "Land" in c["type"]
        c["cols"] = ds.canon(str(x["kleuren"])) if str(x.get("kleuren") or "").strip() else \
            "" if land else ds.canon("".join(mono) + "".join("".join(h) for h in hyb))
        c["g"] = "L" if land else "C" if not c["cols"] else c["cols"] if len(c["cols"]) == 1 else "M"
        c["mv"] = 0 if land else ds.mana_value(c["kost"])
        c["creature"] = "Creature" in c["type"]
        c["maakt"] = [fmt_nr(n) for n in as_list(x.get("maakt"))]
        if c["r"] == "L":
            c["basicOf"] = BASIC_COLOR.get(name.lower()) or BASIC_COLOR.get(c["type"].split("—")[-1].strip().lower())
            if not c["basicOf"]:
                warn.append(f"{where}: onbekende basic land, wordt overgeslagen")
                continue
            basics.append(c)
            continue
        if c["r"] == "T":
            tokens.append(c)
            continue
        try:
            sc = num(x.get("score"))
            if sc is None:
                no_score.append(name)
                sc = 2.5
            c["score"] = sc
            c["score_arch"] = num(x.get("score_arch"), sc)
            c["fix_gewicht"] = num(x.get("fix_gewicht"))
        except ValueError:
            err.append(f"{where}: score is geen getal")
            c["score"] = c["score_arch"] = 2.5
        if not 0 <= c["score"] <= 5 or not 0 <= c["score_arch"] <= 5:
            warn.append(f"{where}: score hoort tussen 0 en 5 te liggen")
        archs = []
        for a in as_list(x.get("archetypes")):
            if not ds.canon(a) or set(a.upper()) - set(ds.COLORS):
                warn.append(f"{where}: archetype '{a}' is geen kleurcombinatie zoals WU")
            elif ds.canon(a) not in archs:
                archs.append(ds.canon(a))
        c["archetypes"] = archs
        c["archetype"] = ds.canon(str(x.get("archetype") or "")) or (archs[0] if archs else "")
        rem = str(x.get("removal") or "").strip().lower() or "geen"
        rem = "geen" if rem in NO else rem
        if rem not in ds.REMOVAL_Q:
            warn.append(f"{where}: removal '{rem}' ken ik niet; kies onvoorwaardelijk, voorwaardelijk of geen")
            rem = "geen"
        c["removal"] = rem
        for f in ("bomb", "sideboard", "build_around", "on_curve"):
            c[f] = yes(x.get(f))
        fx = str(x.get("fixing") if x.get("fixing") is not None else "").strip()
        c["fixing"] = yes(x["fixing"]) if fx else looks_like_fixing(c)
        fk = str(x.get("fix_kleuren") or "")
        c["fix_kleuren"] = ds.canon(fk)
        if c["fixing"] and not c["fix_kleuren"]:
            cs = ds.parse_fixing({**c, "fix_gewicht": None})[1]
            c["fix_kleuren"] = ds.COLORS if cs == "*" else cs
        c["kleurtype"], c["mono_als"] = color_type(c)
        c["labels"] = x.get("labels") or ""
        cards.append(c)
    if no_score:
        warn.append(f"{len(no_score)} kaarten hebben nog geen score en tellen als 2,5: "
                    + ", ".join(no_score[:8]) + (" …" if len(no_score) > 8 else ""))
    tn = {t["nr"] for t in tokens}
    for c in cards:
        for n in c["maakt"]:
            if n not in tn:
                warn.append(f"{c['nr']} {c['naam']}: maakt token {n}, maar die staat niet in de lijst")
    return cards, basics, tokens, warn, err


def check_boosters(cards, cfg):
    """Kan er met deze kaarten een booster gevuld worden?"""
    out = []
    ds.configure(cfg)
    slots = cfg.get("booster") or ds.DEFAULT_BOOSTER
    for s in slots:
        for src, _ in s["van"]:
            if src not in ds.SOURCES:
                out.append(f"boosterslot '{s['slot']}': bron '{src}' bestaat niet; kies uit {', '.join(ds.SOURCES)}")
    for t in cfg.get("tafel") or []:
        if t not in ds.TYPES:
            out.append(f"spelertype '{t}' bestaat niet; kies uit {', '.join(ds.TYPES)}")
    if cfg.get("tafel") and len(cfg["tafel"]) != 8:
        out.append("tafel moet precies 8 spelers hebben")
    if out:
        return out
    import random
    try:
        m = ds.PackMaker(ds.load_cards(cards), cfg)
        rng = random.Random(1)
        for _ in range(200):
            m.make(rng)
    except ValueError as e:
        out.append(str(e))
    return out


def find_images(setdir, cards):
    """Koppel afbeeldingen in set/afbeeldingen aan kaarten: op de kolom afbeelding, het nummer vooraan of de naam."""
    d = Path(setdir) / "afbeeldingen"
    files = [p for p in sorted(d.rglob("*")) if p.suffix.lower() in IMG_EXT] if d.exists() else []
    by_file = {p.name.lower(): p for p in files}
    by_nr, by_name = {}, {}
    for p in files:
        m = re.match(r"^#?(\d{1,4})(?:[\s._-]+(.*))?$", p.stem)
        if m:
            by_nr.setdefault(m[1].zfill(3), p)
        by_name.setdefault(slug(m[2] if m and m[2] else p.stem), p)
    out = {}
    for c in cards:
        p = by_file.get(c["afbeelding"].lower()) if c["afbeelding"] else None
        p = p or by_nr.get(c["nr"]) or by_name.get(slug(c["naam"]))
        if p:
            out[c["nr"]] = p
    return out, [p for p in files if p not in set(out.values())]
