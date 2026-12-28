// Strassenausstattung aus OpenStreetMap – nur, was dort wirklich erfasst ist:
//   l  Strassenlampen (highway=street_lamp)
//   s  Fussgängerstreifen (highway=crossing, markiert: crossing=zebra/marked/uncontrolled/traffic_signals, crossing:markings, crossing_ref=zebra)
//   t  Strassen mit Trottoir als Merkmal (sidewalk=both|left|right|yes, sidewalk:both|left|right=yes) → Seite 1 links, 2 rechts, 3 beide
//   g  eigene Trottoir-Linien (footway=sidewalk)
//   b  Leitplanken (barrier=guard_rail → 1) und Betonelemente (barrier=jersey_barrier → 2)
//   e  elektrifizierte Gleise (railway=rail|light_rail|narrow_gauge|tram|subway mit electrified=contact_line|yes) für die Fahrleitungen
//   f  Flächen in Städten (seit 11.12.2026) als geschlossene Ringe: 1 Platz/Fussgängerfläche (highway=pedestrian|footway mit
//      area=yes, area:highway=pedestrian|footway, place=square, auch Multipolygone), 2 Verkehrsinsel (area:highway=traffic_island,
//      traffic_calming=island als Fläche), 3 Kreiselinsel (junction=roundabout: Ring aus den Stücken zusammengesetzt und um die
//      halbe Fahrbahnbreite zur Mitte hin verkleinert)
//   a  einzelne Laubbäume, n einzelne Nadelbäume (natural=tree, leaf_type), r Baumreihen/Alleen (natural=tree_row) – seit 27.12.2026
//   w  Brunnen (amenity=fountain, Punkt oder Mitte der Fläche)
// Einmal pro Monat über die Overpass-API (ganze Schweiz, je Art eine Abfrage, nacheinander), gespeichert in
// DATA_DIR/ausstattung.json, ausgeliefert je 10-km-Kachel wie die Perrons (/api/ausstattung?k=x_y,…).
// Koordinaten LV95 in dm; Linien als [Art, E0, N0, dE, dN, …]. OSM-Daten © OpenStreetMap-Mitwirkende (ODbL).
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib");

// Schweizer Overpass-Server (nur Schweizer Daten). Der weltweite overpass-api.de lehnte am 27.12.2026 ab den Baumreihen alles ab.
const URL_OVERPASS = process.env.ZK_OVERPASS_URL || "https://overpass.osm.ch/api/interpreter";
const KENNUNG = "ZugKarte/1.0 (+https://3d-swiss.ch; Strassenausstattung 1x pro Monat)";
// Die ganze Schweiz in einer Abfrage war Overpass zu viel (504) → je Art 20 Gebiete (5 × 4 über die Schweiz) nacheinander.
const KOPF = `[out:json][timeout:300][maxsize:536870912];`;
const ABFRAGEN = {
  l: b => `node["highway"="street_lamp"](${b});out skel qt;`,
  s: b => `node["highway"="crossing"](${b});out qt;`,
  t: b => `(way["highway"]["sidewalk"~"^(both|left|right|yes)$"](${b});way["highway"]["sidewalk:both"="yes"](${b});way["highway"]["sidewalk:left"="yes"](${b});way["highway"]["sidewalk:right"="yes"](${b}););out geom qt;`,
  g: b => `way["footway"="sidewalk"](${b});out skel geom qt;`,
  b: b => `way["barrier"~"^(guard_rail|jersey_barrier)$"](${b});out geom qt;`,
  e: b => `way["railway"~"^(rail|light_rail|narrow_gauge|tram|subway)$"]["electrified"~"contact_line|yes"](${b});out skel geom qt;`,
  f: b => `(way["highway"~"^(pedestrian|footway)$"]["area"="yes"](${b});way["area:highway"~"^(pedestrian|footway|traffic_island)$"](${b});way["place"="square"](${b});way["traffic_calming"="island"]["area"="yes"](${b});way["junction"~"^(roundabout|circular)$"](${b});rel["type"="multipolygon"]["highway"="pedestrian"](${b});rel["type"="multipolygon"]["place"="square"](${b}););out tags geom qt;`,
  a: b => `node["natural"="tree"]["leaf_type"!="needleleaved"](${b});out skel qt;`,
  n: b => `node["natural"="tree"]["leaf_type"="needleleaved"](${b});out skel qt;`,
  r: b => `way["natural"="tree_row"](${b});out skel geom qt;`,
  w: b => `(node["amenity"="fountain"](${b});way["amenity"="fountain"](${b}););out skel center qt;`,
};
const PUNKTE = new Set(["l", "s", "a", "n", "w"]);   // Arten, die nur aus Punkten bestehen
// Fahrbahnbreite je Strassenklasse in m (wie STRASSENBREITE in app/geteilt/strassen.mjs, nur grob) – für die Kreiselinsel
const BREITE_KREISEL = { motorway_link: 6.5, trunk_link: 6.5, primary: 8, primary_link: 6.5, secondary: 7, secondary_link: 6, tertiary: 6.5, tertiary_link: 6, residential: 5.5, unclassified: 5.5, service: 4 };
const GEBIETE = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) { const w = 5.9 + i * .93, s = 45.8 + j * .52; GEBIETE.push([s, w, s + .52, w + .93].map(v => +v.toFixed(3)).join(",")); }
const ALTER = 30 * 86400e3, PAUSE = +(process.env.ZK_AUSSTATTUNG_PAUSE_MS || 8000);

function lv95(lat, lon) {   // WGS84 → LV95 (Näherung swisstopo)
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  return [2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3, 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3];
}
const kachel = (E, N) => Math.floor((E - 2480000) / 10000) + "_" + Math.floor((1300000 - N) / 10000);

// Linienstücke (je [[E, N], …] in dm) zu geschlossenen Ringen verbinden (Enden ≤ 1 m auseinander)
function ringe(stuecke) {
  const offen = stuecke.map(p => p.slice()), fertig = [], nah = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 10;
  while (offen.length) {
    let r = offen.pop(), weiter = true;
    while (!nah(r[0], r[r.length - 1]) && weiter) { weiter = false;
      for (let i = 0; i < offen.length; i++) { const q = offen[i], e = r[r.length - 1];
        if (nah(q[0], e)) { r = r.concat(q.slice(1)); } else if (nah(q[q.length - 1], e)) { r = r.concat(q.slice(0, -1).reverse()); } else continue;
        offen.splice(i, 1); weiter = true; break; } }
    if (r.length >= 4 && nah(r[0], r[r.length - 1])) fertig.push(r);
  }
  return fertig;
}
const flaeche = r => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 200; };   // m² (dm → /100, /2)

// markierter Fussgängerstreifen? (in der Schweiz gelb; unmarkierte Querungen nicht)
function markiert(t) {
  if (!t) return false;
  const c = t.crossing || "", m = t["crossing:markings"] || "";
  if (/^(no|unmarked|informal)$/.test(c) || m === "no") return false;
  return /^(zebra|marked|uncontrolled|traffic_signals)$/.test(c) || (m && m !== "no") || t.crossing_ref === "zebra";
}
function seite(t) {
  const s = t.sidewalk || "";
  let l = s === "both" || s === "yes" || s === "left" || t["sidewalk:both"] === "yes" || t["sidewalk:left"] === "yes";
  let r = s === "both" || s === "yes" || s === "right" || t["sidewalk:both"] === "yes" || t["sidewalk:right"] === "yes";
  if (t["sidewalk:left"] === "no" || t["sidewalk:left"] === "separate") l = false;
  if (t["sidewalk:right"] === "no" || t["sidewalk:right"] === "separate") r = false;
  return (l ? 1 : 0) + (r ? 2 : 0);
}

// eine Overpass-Antwort einer Art → in die Kacheln K einsortieren; gibt die Anzahl zurück
function einsortieren(art, j, K, ids) {
  const neu = k => { const v = K[k] || (K[k] = { l: [], s: [], t: [], g: [], b: [], e: [], f: [] }); if (!v.e) v.e = []; if (!v.f) v.f = []; if (!v[art]) v[art] = []; return v; }; let n = 0;
  const ablegen = (code, pts) => { const flach = [code, pts[0][0], pts[0][1]]; for (let i = 1; i < pts.length; i++) flach.push(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    for (const k of new Set(pts.map(([E, N]) => kachel(E / 10, N / 10)))) neu(k)[art].push(flach); n++; };
  const geo = g => (g || []).filter(q => q && q.lat != null).map(q => lv95(q.lat, q.lon).map(v => Math.round(v * 10)));
  if (art === "f") {   // Flächen in Städten: Ringe
    const kreisel = new Map();   // Kreiselstücke je Strassenklasse sammeln, danach zu Ringen verbinden
    for (const el of j.elements || []) {
      const t = el.tags || {};
      if (el.type === "way" && /^(roundabout|circular)$/.test(t.junction || "")) { const p = geo(el.geometry); if (p.length < 2) continue; const h = t.highway || "";
        (kreisel.get(h) || kreisel.set(h, []).get(h)).push(p); continue; }
      if (ids) { const id = el.type + el.id; if (ids.has(id)) continue; ids.add(id); }
      const code = (t["area:highway"] === "traffic_island" || t.traffic_calming === "island") ? 2 : 1;
      let R = [];
      if (el.type === "way") { const p = geo(el.geometry); if (p.length >= 4 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) <= 10) R = [p]; }
      else if (el.type === "relation") R = ringe((el.members || []).filter(m => m.type === "way" && m.role !== "inner").map(m => geo(m.geometry)).filter(p => p.length >= 2));
      for (const r of R) if (Math.abs(flaeche(r)) >= 4 && Math.abs(flaeche(r)) < 400000) ablegen(code, r);
    }
    for (const [h, stuecke] of kreisel) for (const r of ringe(stuecke)) {
      // zur Mitte hin verkleinern: Insel = Ring (Fahrbahnmitte) minus halbe Breite und 0,5 m Rand
      let cx = 0, cy = 0; const m = r.length - 1; for (let i = 0; i < m; i++) { cx += r[i][0]; cy += r[i][1]; } cx /= m; cy /= m;
      let rad = 0; for (let i = 0; i < m; i++) rad += Math.hypot(r[i][0] - cx, r[i][1] - cy); rad /= m;
      const innen = rad - ((BREITE_KREISEL[h] || 6) / 2 + .5) * 10; if (innen < 15 || rad > 1500) continue;   // Minikreisel (< 1,5 m Insel) und Riesenringe weg
      ablegen(3, r.map(([E, N]) => [Math.round(cx + (E - cx) * innen / rad), Math.round(cy + (N - cy) * innen / rad)]));
    }
    return n;
  }
  for (const el of j.elements || []) {
    if (ids) { const id = el.type + el.id; if (el.id != null && ids.has(id)) continue; ids.add(id); }   // Linien über Gebietsgrenzen nur einmal
    if (PUNKTE.has(art)) {
      if (el.center) { el.lat = el.center.lat; el.lon = el.center.lon; } else if (el.type !== "node") continue;
      if (el.lat == null) continue;
      if (art === "s" && !markiert(el.tags)) continue;
      const [E, N] = lv95(el.lat, el.lon); neu(kachel(E, N))[art].push(Math.round(E * 10), Math.round(N * 10)); n++; continue;
    }
    if (el.type !== "way" || !el.geometry || el.geometry.length < 2) continue;
    let code = 0;
    if (art === "t") { code = seite(el.tags || {}); if (!code) continue; }
    if (art === "e" || art === "r") code = 1;
    if (art === "b") code = (el.tags || {}).barrier === "jersey_barrier" ? 2 : 1;
    const pts = el.geometry.filter(g => g && g.lat != null).map(g => lv95(g.lat, g.lon).map(v => Math.round(v * 10))); if (pts.length < 2) continue;
    const flach = [code, pts[0][0], pts[0][1]]; for (let i = 1; i < pts.length; i++) flach.push(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    for (const k of new Set(pts.map(([E, N]) => kachel(E / 10, N / 10)))) neu(k)[art].push(flach);
    n++;
  }
  return n;
}

function start({ DATA_DIR, log }) {
  const DATEI = path.join(DATA_DIR, "ausstattung.json"), TEIL = DATEI + ".teil";
  let D = null, fehler = null, letzte = null, laeuft = false, schritt = null, abfrageFehler = null;
  try { D = JSON.parse(fs.readFileSync(DATEI, "utf8")); } catch { }
  // Lücken (Gebiete ohne Antwort) einzeln nachladen und in die vorhandenen Kacheln einfügen; was da ist, bleibt
  const geladen = () => D.geladen || ((D.fehlend || []).length ? D.zeit + ALTER - 2 * 86400e3 : D.zeit);   // bis 28.12.2026 stand bei Lücken ein zurückgesetztes Datum in «zeit»
  const luecken = () => !!D && (D.fehlend || []).length > 0;
  async function abfrage(art, g) {
    const r = await fetch(URL_OVERPASS, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": KENNUNG, Referer: "https://3d-swiss.ch/" }, body: "data=" + encodeURIComponent(KOPF + ABFRAGEN[art](GEBIETE[g])), signal: AbortSignal.timeout(400e3) });
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.halt = [403, 406, 429].includes(r.status); throw e; }   // abgelehnt → nicht weiter anklopfen
    const j = await r.json(); if (/error|timed out|out of memory/i.test(j.remark || "")) throw new Error("Overpass: " + j.remark.slice(0, 120));   // Teilergebnis nicht als vollständig nehmen
    return j;
  }
  const sichern = d => { fs.writeFileSync(DATEI + ".tmp", JSON.stringify(d)); fs.renameSync(DATEI + ".tmp", DATEI); };
  async function lueckenFuellen() {
    if (laeuft) return; laeuft = true; abfrageFehler = null;
    const warte = ms => new Promise(ok => setTimeout(ok, ms)), alt = [...new Set(D.fehlend)], offen = [], neu = {}, seit = geladen(); let basis = false;
    try {
      let halt = false;
      for (let i = 0; i < alt.length; i++) {
        const art = alt[i][0], g = +alt[i].slice(1); schritt = "Lücke " + (i + 1) + "/" + alt.length;
        if (halt || !ABFRAGEN[art] || !GEBIETE[g]) { if (halt) offen.push(alt[i]); continue; }
        let ok = false;
        for (let v = 0; v < 2 && !ok && !halt; v++) {
          try { D.n[art] = (D.n[art] || 0) + einsortieren(art, await abfrage(art, g), D.k, neu[art] || (neu[art] = new Set())); ok = true; if ("lstgbe".includes(art)) basis = true; }
          catch (e) { abfrageFehler = art + (g + 1) + ": " + e.message; log("Ausstattung: Lücke", abfrageFehler); if (e.halt) halt = true; else await warte(60e3); }
        }
        if (!ok) offen.push(alt[i]);
        await warte(PAUSE);
      }
      if (offen.length < alt.length) {
        // «nach» ändert den Kopf der Antwort → der Speicher im Browser holt die Kacheln neu
        D = { ...D, geladen: seit, fehlend: offen, nach: Date.now() }; if (basis) D.zeit = Date.now(); sichern(D);
        if (basis) fs.writeFileSync(DATEI + ".zeit", String(D.zeit));   // Lampen, Trottoirs … ergänzt → 3D-Strassen und Fahrleitungen neu rechnen
      }
      fehler = null; log("Ausstattung: Lücken gefüllt", alt.length - offen.length, "von", alt.length);
    } catch (e) { fehler = e.message; log("Ausstattung:", e.message); }
    letzte = Date.now(); laeuft = false; schritt = null;
  }
  async function laden() {
    if (laeuft) return; laeuft = true;
    try {
      // Zwischenstand nach jedem Gebiet sichern – ein Neustart (neue Version) macht dort weiter, statt von vorne
      let T = null; try { T = JSON.parse(fs.readFileSync(TEIL, "utf8")); if (Date.now() - T.start > 86400e3) T = null; } catch { }
      const K = T ? T.K : {}, n = T ? T.n : {}, fehlend = T ? T.fehlend : [], fertig = new Set(T ? T.fertig : []), start = T ? T.start : Date.now(), warte = ms => new Promise(ok => setTimeout(ok, ms));
      const idsAlle = T ? Object.fromEntries(Object.entries(T.ids).map(([a, l]) => [a, new Set(l)])) : {};
      if (T) log("Ausstattung: mache beim Zwischenstand weiter (" + fertig.size + " Abfragen fertig)");
      // nur fehlende Arten (neue Art, alter Datenstand noch gültig) → in die vorhandenen Kacheln einfügen
      const nurFehlende = T ? !!T.nur : !!(D && Date.now() - D.zeit <= ALTER && Object.keys(ABFRAGEN).some(a => D.n[a] == null));
      const arten = T && T.arten ? T.arten : nurFehlende ? Object.keys(ABFRAGEN).filter(a => D.n[a] == null) : Object.keys(ABFRAGEN);
      if (nurFehlende && !T) { Object.assign(K, D.k); Object.assign(n, D.n); log("Ausstattung: lade nur neue Arten " + arten.join(",")); }
      let halt = false; abfrageFehler = null;   // abgelehnt (403/406/429) → Rest als Lücke merken, später nochmals
      for (const art of arten) {
        const ids = idsAlle[art] || (idsAlle[art] = new Set()); if (n[art] == null) n[art] = 0;
        for (let g = 0; g < GEBIETE.length; g++) {
          if (fertig.has(art + g)) continue;
          schritt = art + " " + (g + 1) + "/" + GEBIETE.length; let ok = false;
          for (let versuch = 0; versuch < 3 && !ok && !halt; versuch++) {
            try {
              n[art] += einsortieren(art, await abfrage(art, g), K, ids); ok = true;
            } catch (e) { log("Ausstattung:", art, "Gebiet", g + 1, e.message, versuch < 2 && !e.halt ? "– neuer Versuch" : "– übersprungen"); abfrageFehler = art + (g + 1) + ": " + e.message; if (e.halt) { halt = true; break; } await warte(60e3 * (versuch + 1)); }
          }
          if (!ok) fehlend.push(art + g);
          fertig.add(art + g);
          try { fs.writeFileSync(TEIL, JSON.stringify({ start, nur: nurFehlende, arten, K, n, fehlend, fertig: [...fertig], ids: Object.fromEntries(Object.entries(idsAlle).map(([a, st]) => [a, PUNKTE.has(a) ? [] : [...st]])) })); } catch (e) { log("Ausstattung: Zwischenstand:", e.message); }
          if (!halt) await warte(PAUSE);   // Overpass schonen
        }
        log("Ausstattung:", art, n[art]);
      }
      if (!n.l && !n.s && !n.t) throw new Error("keine Daten erhalten");
      try { fs.unlinkSync(TEIL); } catch { }
      // nie schlechter werden: hat ein ganz neuer Stand mehr Lücken als der alte, bleibt der alte (nächster Versuch in 2 Tagen)
      if (!nurFehlende && D && fehlend.length > (D.fehlend || []).length) { D = { ...D, geladen: Date.now() - ALTER + 2 * 86400e3, fehlend: D.fehlend || [] }; sichern(D); throw new Error("neuer Stand mit " + fehlend.length + " Lücken verworfen, alter bleibt"); }
      D = nurFehlende ? { ...D, geladen: geladen(), n, k: K, fehlend: (D.fehlend || []).concat(fehlend) } : { zeit: Date.now(), geladen: Date.now(), n, k: K, fehlend };   // Lücken füllt lueckenFuellen()
      sichern(D);
      // Datenstand für app/kacheln3d.js: nur ein ganz neuer Stand macht die 3D-Kacheln alt (eine neu dazugekommene Art nicht)
      fs.writeFileSync(DATEI + ".zeit", String(D.zeit));
      fehler = null; letzte = Date.now(); log("Ausstattung aus OpenStreetMap:", JSON.stringify(n));
    } catch (e) { fehler = e.message; letzte = Date.now(); log("Ausstattung:", e.message); }
    laeuft = false; schritt = null;
  }
  const neuNoetig = () => !D || Date.now() - geladen() > ALTER || Object.keys(ABFRAGEN).some(a => D.n[a] == null);
  const pruefen = () => { if (laeuft) return; if (neuNoetig()) laden(); else if (luecken()) lueckenFuellen(); };
  setTimeout(pruefen, +(process.env.ZK_AUSSTATTUNG_START_MS || 240000)).unref();
  setInterval(pruefen, 6 * 3600e3).unref();
  return {
    kacheln(ks) { if (!D) return null; const k = {}; for (const x of ks) if (D.k[x]) k[x] = D.k[x]; return zlib.gzipSync(JSON.stringify({ zeit: D.zeit, nach: D.nach, arten: Object.keys(D.n).join(""), k })); },
    status: () => ({ stand: D ? new Date(geladen()).toISOString() : null, anzahl: D ? D.n : null, fehlendeGebiete: D ? (D.fehlend || []).length : null, luecken: D ? (D.fehlend || []).reduce((o, x) => (o[x[0]] = (o[x[0]] || 0) + 1, o), {}) : null, abfrageFehler, fehler, laeuft, schritt }),
  };
}
module.exports = { start, einsortieren, markiert, seite, ringe };
