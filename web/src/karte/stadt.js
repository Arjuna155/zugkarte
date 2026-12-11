// Flächen in Städten aus OpenStreetMap (Art «f» der Strassenausstattung, app/ausstattung.js): gepflasterte Plätze und
// Fussgängerflächen, Verkehrsinseln und Kreiselinseln. Gezeichnet im Landschaftsstil (landschaft.js, Quelle «stadt») auf dem
// Gelände: Plätze unter den Strassen, Inseln darüber (grün mit Randstein). Nur, was in OSM erfasst ist.
import { K } from "./karte.js";
import { AU, ausstattungLaden, ausstattungHoeren } from "./strassen3d.js";
import { beiRuhe, lv95, wgs } from "../util.js";

export const Z_STADT = 13.5;
const ST = { flaechen: 0, kacheln: 0 }; window.__stadt = ST;
let gesetzt = "";

function kachelnImBild(map) {
  const b = map.getBounds(), [e0, n0] = lv95(b.getWest(), b.getSouth()), [e1, n1] = lv95(b.getEast(), b.getNorth()), ks = [];
  const x0 = Math.floor((Math.min(e0, e1) - 2480000) / 10000), x1 = Math.floor((Math.max(e0, e1) - 2480000) / 10000);
  const y0 = Math.floor((1300000 - Math.max(n0, n1)) / 10000), y1 = Math.floor((1300000 - Math.min(n0, n1)) / 10000);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) ks.push(x + "_" + y);
  return ks.length <= 12 ? ks : [];   // weiter herausgezoomt sieht man die Flächen ohnehin nicht
}

function aktualisieren() {
  const map = K.map; if (!map || !map.getSource("stadt")) return;
  const ks = map.getZoom() >= Z_STADT ? kachelnImBild(map) : [];
  ausstattungLaden(ks);
  const fertig = ks.filter(k => AU.get(k) && AU.get(k).f), sig = fertig.sort().join(",");
  if (sig === gesetzt) return; gesetzt = sig;
  const F = [], doppelt = new Set();
  for (const k of fertig) for (const f of AU.get(k).f) {
    const key = f.c + ":" + f.pts[0][0] + "," + f.pts[0][1] + ":" + f.pts.length; if (doppelt.has(key)) continue; doppelt.add(key);   // Fläche über eine Kachelgrenze
    const ring = f.pts.map(([E, N]) => wgs((E - 2480000) / 100, (1300000 - N) / 100));
    F.push({ type: "Feature", properties: { c: f.c }, geometry: { type: "Polygon", coordinates: [ring] } });
  }
  ST.flaechen = F.length; ST.kacheln = fertig.length;
  map.getSource("stadt").setData({ type: "FeatureCollection", features: F });
}

export function stadtStarten() {
  const map = K.map; if (!map || !map.getSource("stadt")) return;
  beiRuhe(map, aktualisieren); ausstattungHoeren(() => { gesetzt = ""; aktualisieren(); }); aktualisieren();
}
