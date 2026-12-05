#!/usr/bin/env python3
"""Baut die Daten der Website aus data/: app/public/daten/basis.<hash>.json und ersatz.<hash>.json, dazu
app/fahrplan_basis.json, app/sperren.json und app/uics.json. Die Seite selbst baut danach tools/web_bauen.mjs.
(Die alte 2D-Karte aus src/template.html und die alte 3D-Seite wurden am 05.12.2026 gelöscht.)

Aufruf (im Repo-Stammverzeichnis):  python3 tools/build.py && node tools/web_bauen.mjs
"""
import json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
D = ROOT / "data"

# Deutschland (Grundkarte, Bahnnetz, grenzüberschreitende Züge) ein-/ausschalten.
# Arjuna möchte sich vorerst auf die Schweiz konzentrieren (25.10.2026) → aus. Daten und Werkzeuge bleiben erhalten.
MIT_DEUTSCHLAND = False
# Trams, Metro und Schiffe (Etappe 1 «ganzer ÖV», 26.10.2026)
MIT_OEV = True


def load(name):
    return json.loads((D / name).read_text(encoding="utf-8"))


netz = load("netz.json")
lines = [dict(name=s["name"], type=s["typ"], stops=s["halte"], geo=g)
         for s, g in zip(netz["strecken"], load("geo_lines.json"))]
fahrplan = {k: (D / "fahrplan" / f).read_text(encoding="utf-8")
            for k, f in [("wd", "mo-fr.txt"), ("sa", "samstag.txt"), ("su", "sonntag.txt")]}

# Grenzüberschreitende Züge (tools/grenze.py): Halte ausserhalb des Schweizer Netzes anhängen,
# an der Grenze gekappte Schweizer Zeilen durch die ganzen Zugläufe ersetzen.
grenze = load("grenze.json") if MIT_DEUTSCHLAND else {"stationen": {}, "kanten": {}, "tage": {k: {"neu": [], "weg": []} for k in ("wd", "sa", "su")}}
stations = load("stations.json")
stx = {n: {"n": n, "E": round(x * 100 + 2480000), "N": round(1300000 - y * 100)}
       for n, (x, y) in grenze["stationen"].items() if n not in stations}
# Tram-, Metro- und Schiffshalte (tools/oev_netz.py) als weitere Zusatzhalte; Fahrten nur aus dem GTFS-Fahrplan des Servers
oev = load("oev_netz.json") if MIT_OEV else {"halte": {}, "kanten": {}, "geo": {}, "art": {}}
oev_name = {}
for did, (nm, x, y, art) in oev["halte"].items():
    n = nm
    if n in stations or n in stx: n = f"{nm} ({'Schiff' if art == 's' else 'Tram'})"
    k = 2
    while n in stations or n in stx: n = f"{nm} ({k})"; k += 1
    stx[n] = {"n": n, "E": round(x * 100 + 2480000), "N": round(1300000 - y * 100), "a": art}; oev_name[did] = n
kanten = dict(grenze["kanten"]); kanten1 = {}; oev_art = {"t": [], "s": []}
for key, val in oev["kanten"].items():
    a, b = key.split("|"); kk = f"{oev_name[a]}|{oev_name[b]}"; kanten[kk] = val; oev_art[oev["art"][key]].append(kk)
    if key in oev.get("kanten1", {}): kanten1[kk] = oev["kanten1"][key]
sn = list(stations) + list(stx); sidx = {n: i for i, n in enumerate(sn)}
for k, txt in fahrplan.items():
    zl = txt.split("\n"); head = zl[0].split("|"); rows = [l for l in zl[1:] if l]
    weg = set(grenze["tage"][k]["weg"]); rows = [l for l in rows if l not in weg]
    for kat, nr, ziel, seq in grenze["tage"][k]["neu"]:
        if ziel not in head: head.append(ziel)
        stops = ";".join(f"{sidx[n]:x},{a}" + (f",{d}" if d != a else "") for n, a, d in seq)
        rows.append(f"{kat},{nr},{head.index(ziel)}|{stops}")
    fahrplan[k] = "|".join(head) + "\n" + "\n".join(rows)

# Grundlage für den automatischen GTFS-Fahrplan des Servers (app/fahrplan.js); die Kennung kommt auch in die Seite
import sys; sys.path.insert(0, str(ROOT / "tools")); import fahrplan_basis
fb = fahrplan_basis.build(lines, stations, load("stuic.json"), stx, oev, oev_name)
(ROOT / "app" / "fahrplan_basis.json").write_text(json.dumps(fb, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

# Neue Website (web/, tools/web_bauen.mjs): Daten als eigene, lange zwischenspeicherbare Dateien statt in der Seite
import hashlib
DATEN = ROOT / "app" / "public" / "daten"; DATEN.mkdir(parents=True, exist_ok=True)
def daten_datei(name, obj):
    txt = json.dumps(obj, ensure_ascii=False, separators=(",", ":")); h = hashlib.sha1(txt.encode()).hexdigest()[:10]
    fn = f"{name}.{h}.json"
    for alt in DATEN.glob(name + ".*.json"):
        if alt.name != fn: alt.unlink()
    (DATEN / fn).write_text(txt, encoding="utf-8"); return "daten/" + fn
basis = {"fpv": fb["v"], "st": {n: [v["E"], v["N"], round(v["lat"], 5), round(v["lon"], 5)] for n, v in stations.items()},
         "stx": {n: [v["E"], v["N"], v.get("a", "")] for n, v in stx.items()}, "lines": [[L["name"], L["type"], L["stops"], L["geo"]] for L in lines],
         "kanten": {k: v for k, v in kanten.items() if k not in kanten1}, "kanten1": kanten1, "oev": oev_art, "stuic": load("stuic.json"), "tier0": netz["stufe0"], "tier1": netz["stufe1"]}
web_daten = {"basis": daten_datei("basis", basis), "ersatz": daten_datei("ersatz", fahrplan)}
(ROOT / "app" / "public" / "daten" / "index.json").write_text(json.dumps(web_daten), encoding="utf-8")
(ROOT / "app" / "uics.json").write_text((D / "uics.json").read_text(encoding="utf-8"), encoding="utf-8")
# Grundlage für die tägliche Sperrungsprüfung des Servers (nur Schweizer Netz)
import sperren_daten
sp = sperren_daten.build(lines, load("stations.json"), load("stuic.json"),
                         {k: (D / "fahrplan" / f).read_text(encoding="utf-8") for k, f in [("wd", "mo-fr.txt"), ("sa", "samstag.txt"), ("su", "sonntag.txt")]})
(ROOT / "app" / "sperren.json").write_text(json.dumps(sp, separators=(",", ":")), encoding="utf-8")
print(f"app/fahrplan_basis.json: Kennung {fb['v']}, {len(fb['kanten'])} Streckenteile")
print(f"app/sperren.json: {len(sp['teile'])} Streckenteile, {len(sp['abfrage'])} Abfrage-Bahnhöfe")
for k, f in web_daten.items(): print(f"app/public/{f}: {(ROOT / 'app' / 'public' / f).stat().st_size/1e6:.2f} MB")
