// ZugKarte – fertige 3D-Kacheln vom Server. Die Seite muss die 3D-Teile nicht mehr selbst aus den Kartenkacheln
// rechnen (das gab das Ruckeln nach dem Verschieben), sondern holt sie fertig:
//   GET /api/3d/strassen/14/<x>/<y>   (Pilot 11.12.2026, Format app/geteilt/strassen.mjs, gzip)
//   GET /api/3d/fahrleitung/14/<x>/<y> (11.12.2026: Masten, Joche, Ausleger, Drähte – nur wo OSM elektrifiziert)
//   GET /api/3d/bauwerke/14/<x>/<y>   (11.12.2026: Brücken, Tunnelportale, Fahrbahnlinien der Brücken, Format netze.mjs)
//   GET /api/3d/baeume/14/<x>/<y>     (11.12.2026: Bäume je Rasterzelle mit Art und Geländehöhe, Format netze.mjs)
//   GET /api/3d/daecher/14/<x>/<y>    (11.12.2026: Dächer, Fenster, Schattenklötze, Format app/geteilt/netze.mjs, gzip)
// Gebaut wird bei Bedarf (erste Anfrage zuerst) und im Hintergrund nach und nach, in einem Arbeits-Thread
// (app/kacheln3d_werk.mjs), damit der Server nie blockiert. Fertige Kacheln liegen in DATA_DIR/3d/<art>/v<V>/14/.
"use strict";
const fs = require("fs"), path = require("path"), { Worker } = require("worker_threads");

const Z = 14;
const n = 2 ** Z, kx = lng => Math.floor((lng + 180) / 360 * n), ky = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); };
// Kacheln, die die Schweiz berühren (aus data/geo.json, Rand ≤ 1 Kachel): {z, zeilen: {y: [[x0, x1], …]}}
const CH_ZEILEN = require("./geteilt/ch_kacheln14.json").zeilen;
const inCH = (x, y) => (CH_ZEILEN[y] || []).some(([a, b]) => x >= a && x <= b);
const chListe = () => { const L = []; for (const [y, R] of Object.entries(CH_ZEILEN)) for (const [a, b] of R) for (let x = a; x <= b; x++) L.push([x, +y]); return L; };
const ZUERICH = { x0: kx(8.44), x1: kx(8.63), y0: ky(47.43), y1: ky(47.32) };
// Reihenfolge im Hintergrund: Städte zuerst (nach Abstand zur nächsten), dann der Rest
const STAEDTE = [[8.54, 47.377], [7.447, 46.948], [7.589, 47.558], [6.143, 46.204], [6.633, 46.52], [8.31, 47.05], [9.376, 47.424], [8.724, 47.5], [8.951, 46.004], [7.246, 47.137], [8.228, 47.39], [7.36, 46.233], [9.532, 46.85], [6.93, 46.99]].map(([lng, lat]) => [kx(lng) + .5, ky(lat) + .5]);
const naheStadt = (x, y) => Math.min(...STAEDTE.map(([a, b]) => Math.hypot(a - x, b - y)));

// Arten: Version (muss zur Rechnung passen: KACHEL_V in app/geteilt/strassen.mjs, DAECHER_V in app/kacheln3d_werk.mjs),
// Hintergrund-Gebiet, und ob die Kachel von der Strassenausstattung (OSM) abhängt
const ARTEN = {
  strassen: { v: 3, gebiet: "schweiz", ausstattung: true },
  daecher: { v: 1, gebiet: "schweiz", ausstattung: false },
  baeume: { v: 1, gebiet: "schweiz", ausstattung: false },
  bauwerke: { v: 1, gebiet: "schweiz", ausstattung: false },
  fahrleitung: { v: 1, gebiet: "schweiz", ausstattung: true },
  // Echte Gebäude (swisstopo, app/haeuser_bau.mjs), auf der Seite für alle Computer (28.12.2026). Ein Auftrag schreibt beide
  // Fassungen, darum läuft im Hintergrund nur «haeuserfern» (paar: fehlt eine der beiden, wird neu gerechnet).
  haeuserfern: { v: 4, gebiet: "schweiz", ausstattung: false, paar: "haeuser" },
  haeuser: { v: 4, gebiet: null, ausstattung: false, paar: "haeuserfern" },
};

function start({ DATA_DIR, log }) {
  const DIR = a => path.join(DATA_DIR, "3d", a, "v" + ARTEN[a].v, String(Z));
  const st = {}; for (const a in ARTEN) st[a] = { gebaut: 0, fehler: 0, letzterFehler: null, msSumme: 0, bytes: 0, hintergrund: "wartet", offen: 0 };
  let werk = null, naechsteId = 1; const offen = new Map(), schlange = [], laeuft = new Map(), eilig = new Set();
  const werkStarten = () => {
    werk = new Worker(path.join(__dirname, "kacheln3d_werk.mjs"), { workerData: { DATA_DIR }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    werk.on("message", m => { const o = offen.get(m.id); if (!o) return; offen.delete(m.id); o(m); });
    werk.on("error", e => log("3D-Kacheln: Arbeits-Thread:", e.message));
    werk.on("exit", c => { werk = null; for (const [id, o] of offen) o({ id, ok: false, fehler: "Arbeits-Thread beendet (" + c + ")" }); offen.clear(); });
  };
  // eine Kachel nach der anderen (der Server hat auch noch Fahrplan, Echtzeit … zu tun)
  // Platz auf der Platte (Hausdaten der Schweiz ~10 GB): unter 10 GB frei zuerst die Rohdaten von swisstopo löschen (werden bei
  // Bedarf wieder geholt), unter 6 GB keine Häuser mehr im Hintergrund rechnen (gewünschte Kacheln schon)
  const ROH = path.join(DATA_DIR, "haeuser_quelle", "b3dm"); let platz = { t: 0, gb: Infinity };
  const frei = () => { if (Date.now() - platz.t > 60000) { try { const s = fs.statfsSync(DATA_DIR); platz = { t: Date.now(), gb: s.bavail * s.bsize / 1e9 }; } catch { platz = { t: Date.now(), gb: Infinity }; } } return platz.gb; };
  function platzReicht() {
    if (frei() < (+process.env.ZK_PLATZ_ROH || 10) && fs.existsSync(ROH)) { log("3D-Häuser: nur noch " + platz.gb.toFixed(1) + " GB frei, Rohdaten werden gelöscht"); const weg = ROH + "_weg_" + Date.now(); try { fs.renameSync(ROH, weg); } catch { } fs.rm(weg, { recursive: true, force: true }, e => { if (e) log("Rohdaten:", e.message); platz.t = 0; }); }
    return frei() >= (+process.env.ZK_PLATZ_STOPP || 6);
  }
  async function pumpe() {
    if (pumpe.laeuft) return; pumpe.laeuft = true;
    while (schlange.length) {
      const k = schlange.shift(), [a, xs, ys] = k.split("/"), x = +xs, y = +ys;
      const fertig = ok => { eilig.delete(k); const w = laeuft.get(k); laeuft.delete(k); for (const fn of w || []) fn(ok); };
      if (ARTEN[a] && ARTEN[a].paar) {   // Häuser: schon mit der anderen Fassung gerechnet? Platz da?
        if (aktuell(a, x, y) && aktuell(ARTEN[a].paar, x, y)) { fertig(true); continue; }
        if (!eilig.has(k) && !platzReicht()) { st[a].hintergrund = "angehalten: zu wenig Platz"; fertig(false); continue; }
      }
      if (!werk) werkStarten();
      const id = naechsteId++, r = await new Promise(ok => { offen.set(id, ok); werk.postMessage({ id, art: a, x, y }); });
      const s = st[a] || (st[a] = { gebaut: 0, fehler: 0, letzterFehler: null, msSumme: 0, bytes: 0 });
      if (r.ok) { s.gebaut++; s.msSumme += r.ms; s.bytes += r.groesse; } else { s.fehler++; s.letzterFehler = x + "/" + y + ": " + r.fehler; log("3D-Kachel", k, r.fehler); }
      fertig(r.ok);
      await new Promise(o => setImmediate(o));
    }
    pumpe.laeuft = false;
  }
  const datei = (a, x, y) => path.join(DIR(a), x + "_" + y + ".bin.gz");
  // Stand der Ausstattung: ausstattung.json.zeit (nur bei einem ganz neuen Stand neu); fehlt die Datei, die Änderungszeit
  const ausZeit = () => { try { return +fs.readFileSync(path.join(DATA_DIR, "ausstattung.json.zeit"), "utf8") || 0; } catch { } try { return fs.statSync(path.join(DATA_DIR, "ausstattung.json")).mtimeMs; } catch { return 0; } };
  // fertig und aktuell? (Strassen älter als die Ausstattung → neu bauen; die alte Kachel wird bis dahin weiter ausgeliefert)
  const aktuell = (a, x, y) => { try { const t = fs.statSync(datei(a, x, y)).mtimeMs; return !ARTEN[a].ausstattung || t > ausZeit(); } catch { return false; } };
  function bestellen(a, x, y, vorne) {
    const k = a + "/" + x + "/" + y; if (vorne) eilig.add(k); return new Promise(ok => {
      if (laeuft.has(k)) { laeuft.get(k).push(ok); if (vorne) { const i = schlange.indexOf(k); if (i > 0) { schlange.splice(i, 1); schlange.unshift(k); } } return; }
      laeuft.set(k, [ok]); vorne ? schlange.unshift(k) : schlange.push(k); pumpe();
    });
  }
  async function kachel(a, x, y) {
    if (!ARTEN[a] || !inCH(x, y)) return null;
    const f = datei(a, x, y); let da = false; try { fs.statSync(f); da = true; } catch { }
    if (da) { if (!aktuell(a, x, y)) bestellen(a, x, y, false); return fs.readFileSync(f); }
    const ok = await Promise.race([bestellen(a, x, y, true), new Promise(o => setTimeout(() => o(false), 45000))]);
    if (!ok) return undefined; try { return fs.readFileSync(f); } catch { return undefined; }
  }
  // Hintergrund: Strassen in Zürich (Mitte zuerst), Dächer in der ganzen Schweiz (Städte zuerst). Nur, was fehlt.
  setTimeout(() => {
    for (const a in ARTEN) {
      if (!ARTEN[a].gebiet) continue; let L;
      if (ARTEN[a].gebiet === "zuerich") { L = []; for (let x = ZUERICH.x0; x <= ZUERICH.x1; x++) for (let y = ZUERICH.y0; y <= ZUERICH.y1; y++) L.push([x, y]);
        const cx = (ZUERICH.x0 + ZUERICH.x1) / 2, cy = (ZUERICH.y0 + ZUERICH.y1) / 2; L.sort((p, q) => Math.hypot(p[0] - cx, p[1] - cy) - Math.hypot(q[0] - cx, q[1] - cy)); }
      else L = chListe().sort((p, q) => naheStadt(p[0] + .5, p[1] + .5) - naheStadt(q[0] + .5, q[1] + .5));
      L = L.filter(([x, y]) => !aktuell(a, x, y) || (ARTEN[a].paar && !aktuell(ARTEN[a].paar, x, y))); const s = st[a]; s.offen = L.length; s.hintergrund = L.length ? (ARTEN[a].gebiet === "zuerich" ? "Zürich" : "Schweiz") + " läuft" : "fertig";
      Promise.all(L.map(([x, y]) => bestellen(a, x, y, false).then(() => s.offen--))).then(() => { if (/^angehalten/.test(s.hintergrund)) return; s.hintergrund = "fertig"; log("3D-Kacheln " + a + ": Hintergrund fertig (" + L.length + " neu)"); });
    }
  }, +(process.env.ZK_3D_START_MS || 5 * 60e3)).unref();
  // Autobahnnetz der ganzen Schweiz (eine Datei, für den Verkehr): neu, wenn es fehlt oder älter als 30 Tage ist
  const AB_V = 1, abDatei = path.join(DATA_DIR, "3d", "autobahn", "v" + AB_V, "netz.bin.gz");   // AB_V = AUTOBAHN_V in kacheln3d_werk.mjs
  const abAlt = () => { try { return Date.now() - fs.statSync(abDatei).mtimeMs > 30 * 86400e3; } catch { return true; } };
  async function autobahn() {
    let da = false; try { fs.statSync(abDatei); da = true; } catch { }
    if (abAlt()) bestellen("autobahn", 0, 0, !da);
    if (!da) return undefined; return fs.readFileSync(abDatei);
  }
  setTimeout(() => { if (abAlt()) bestellen("autobahn", 0, 0, false); }, +(process.env.ZK_3D_START_MS || 5 * 60e3) / 2).unref();
  return {
    autobahn,
    kachel,
    status: () => {
      const o = { warteschlange: schlange.length, kachelnSchweiz: chListe().length, freiGB: Math.round(frei() * 10) / 10 };
      try { const t = fs.statSync(abDatei); o.autobahn = { stand: new Date(t.mtimeMs).toISOString(), kb: Math.round(t.size / 1024), ...(st.autobahn ? { ms: st.autobahn.msSumme, fehler: st.autobahn.letzterFehler } : {}) }; } catch { o.autobahn = { stand: null, ...(st.autobahn ? { fehler: st.autobahn.letzterFehler } : {}) }; }
      for (const a in ARTEN) { const s = st[a]; let auf = 0; try { auf = fs.readdirSync(DIR(a)).filter(f => f.endsWith(".bin.gz")).length; } catch { }
        o[a] = { version: ARTEN[a].v, kachelnAufPlatte: auf, gebaut: s.gebaut, fehler: s.fehler, letzterFehler: s.letzterFehler, msJeKachel: s.gebaut ? Math.round(s.msSumme / s.gebaut) : null, kbJeKachel: s.gebaut ? Math.round(s.bytes / s.gebaut / 1024) : null, hintergrund: s.hintergrund, nochOffen: s.offen }; }
      return o;
    },
  };
}
module.exports = { start, ARTEN };
