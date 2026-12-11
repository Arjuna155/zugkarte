// ZugKarte – fertige 3D-Kacheln vom Server (Pilot 11.12.2026: Strassen). Die Seite muss die Strassenbänder nicht mehr
// selbst aus den Kartenkacheln rechnen (das gab das Ruckeln nach dem Verschieben), sondern holt sie fertig:
//   GET /api/3d/strassen/14/<x>/<y>   (Binärformat siehe app/geteilt/strassen.mjs, gzip)
// Gebaut wird bei Bedarf (erste Anfrage) und im Hintergrund nach und nach (zuerst Zürich), in einem Arbeits-Thread
// (app/kacheln3d_werk.mjs), damit der Server nie blockiert. Fertige Kacheln liegen in DATA_DIR/3d/strassen/v<V>/14/.
// Neu gebaut wird, wenn die Strassenausstattung (OSM) einen neueren Stand hat als die Kachel.
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), { Worker } = require("worker_threads");

const Z = 14, KACHEL_V = 3;   // muss zu KACHEL_V in app/geteilt/strassen.mjs passen
// Schweiz (mit Rand) in Kachelnummern Stufe 14
const n = 2 ** Z, kx = lng => Math.floor((lng + 180) / 360 * n), ky = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); };
const CH = { x0: kx(5.85), x1: kx(10.6), y0: ky(47.9), y1: ky(45.75) };
const ZUERICH = { x0: kx(8.44), x1: kx(8.63), y0: ky(47.43), y1: ky(47.32) };

function start({ DATA_DIR, log }) {
  const DIR = path.join(DATA_DIR, "3d", "strassen", "v" + KACHEL_V, String(Z));
  const st = { gebaut: 0, fehler: 0, letzterFehler: null, msSumme: 0, warteschlange: 0, hintergrund: "wartet", bytes: 0 };
  let werk = null, naechsteId = 1; const offen = new Map(), schlange = [], laeuft = new Map();
  const werkStarten = () => {
    werk = new Worker(path.join(__dirname, "kacheln3d_werk.mjs"), { workerData: { DATA_DIR }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    werk.on("message", m => { const o = offen.get(m.id); if (!o) return; offen.delete(m.id); o(m); });
    werk.on("error", e => { log("3D-Kacheln: Arbeits-Thread:", e.message); st.letzterFehler = e.message; });
    werk.on("exit", c => { werk = null; for (const [id, o] of offen) o({ id, ok: false, fehler: "Arbeits-Thread beendet (" + c + ")" }); offen.clear(); });
  };
  // eine Kachel nach der anderen (der Server hat auch noch Fahrplan, Echtzeit … zu tun)
  async function pumpe() {
    if (pumpe.laeuft) return; pumpe.laeuft = true;
    while (schlange.length) {
      const k = schlange.shift(); st.warteschlange = schlange.length; const [x, y] = k.split("/").map(Number);
      if (!werk) werkStarten();
      const id = naechsteId++, r = await new Promise(ok => { offen.set(id, ok); werk.postMessage({ id, x, y }); });
      const w = laeuft.get(k); laeuft.delete(k);
      if (r.ok) { st.gebaut++; st.msSumme += r.ms; st.bytes += r.groesse; } else { st.fehler++; st.letzterFehler = k + ": " + r.fehler; log("3D-Kachel", k, r.fehler); }
      for (const fn of w || []) fn(r.ok);
    }
    pumpe.laeuft = false;
  }
  const datei = (x, y) => path.join(DIR, x + "_" + y + ".bin.gz");
  const ausZeit = () => { try { return fs.statSync(path.join(DATA_DIR, "ausstattung.json")).mtimeMs; } catch { return 0; } };
  // fertig und aktuell? (älter als die Ausstattung → neu bauen; die alte Kachel wird bis dahin weiter ausgeliefert)
  const aktuell = (x, y) => { try { return fs.statSync(datei(x, y)).mtimeMs > ausZeit(); } catch { return false; } };
  function bestellen(x, y, vorne) {
    const k = x + "/" + y; return new Promise(ok => {
      if (laeuft.has(k)) { laeuft.get(k).push(ok); if (vorne) { const i = schlange.indexOf(k); if (i > 0) { schlange.splice(i, 1); schlange.unshift(k); } } return; }
      laeuft.set(k, [ok]); vorne ? schlange.unshift(k) : schlange.push(k); st.warteschlange = schlange.length; pumpe();
    });
  }
  async function kachel(x, y) {
    if (x < CH.x0 || x > CH.x1 || y < CH.y0 || y > CH.y1) return null;
    const f = datei(x, y); let da = false; try { fs.statSync(f); da = true; } catch { }
    if (da) { if (!aktuell(x, y)) bestellen(x, y, false); return fs.readFileSync(f); }
    const ok = await Promise.race([bestellen(x, y, true), new Promise(o => setTimeout(() => o(false), 45000))]);
    if (!ok) return undefined; try { return fs.readFileSync(f); } catch { return undefined; }
  }
  // Hintergrund: zuerst Zürich, Mitte zuerst
  setTimeout(() => {
    st.hintergrund = "Zürich";
    const L = []; for (let x = ZUERICH.x0; x <= ZUERICH.x1; x++) for (let y = ZUERICH.y0; y <= ZUERICH.y1; y++) if (!aktuell(x, y)) L.push([x, y]);
    const cx = (ZUERICH.x0 + ZUERICH.x1) / 2, cy = (ZUERICH.y0 + ZUERICH.y1) / 2; L.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    Promise.all(L.map(([x, y]) => bestellen(x, y, false))).then(() => { st.hintergrund = "Zürich fertig"; log("3D-Kacheln: Zürich fertig (" + L.length + " neu)"); });
  }, +(process.env.ZK_3D_START_MS || 5 * 60e3)).unref();
  return {
    kachel,
    status: () => { let auf = 0; try { auf = fs.readdirSync(DIR).filter(f => f.endsWith(".bin.gz")).length; } catch { }
      return { version: KACHEL_V, kachelnAufPlatte: auf, gebaut: st.gebaut, fehler: st.fehler, letzterFehler: st.letzterFehler, msJeKachel: st.gebaut ? Math.round(st.msSumme / st.gebaut) : null, kbJeKachel: st.gebaut ? Math.round(st.bytes / st.gebaut / 1024) : null, warteschlange: schlange.length, hintergrund: st.hintergrund }; },
  };
}
module.exports = { start, KACHEL_V };
