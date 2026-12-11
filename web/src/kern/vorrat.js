// Vorrat auf dem Gerät (05.12.2026): Service Worker anmelden (app/public/sw.js), dauerhaften Speicher erbitten und im
// Hintergrund laden, was die Karte später braucht – damit beim Verschieben nichts mehr übers Netz nachgeladen werden muss.
//  1. eigene Daten der ganzen Schweiz: Strassenausstattung und Perrons (je 10-km-Kachel, der Service Worker speichert sie einzeln)
//  2. Grobpaket: alle Kacheln der Grundkarte, des Reliefs und des Geländes bis Zoom 11 über der Schweiz (~2000 Kacheln)
//  3. nach jedem Verschieben: ein Ring von Kacheln rund um den Ausschnitt auf der aktuellen Zoomstufe
// Alles langsam (wenige Abfragen gleichzeitig) und erst, wenn die Karte ruht. Live-Daten laden die Ebenen wie bisher.
import { AU_V } from "../karte/strassen3d.js";
import { beiRuhe } from "../util.js";
import { BODEN_CACHE, BODEN_V } from "../karte/boden.js";

export const VR = { sw: false, dauerhaft: null, eigene: 0, eigeneN: 0, grob: 0, grobN: 0, ring: 0, laeuft: false };
const CH = [5.85, 45.75, 10.55, 47.85], GROB_Z = 11, GROB_V = 1;
const warte = ms => new Promise(r => setTimeout(r, ms));
const ruhig = map => !map.isMoving() && !map.isZooming() && !map.isRotating();

// Kachelnummern (Web-Mercator) für lng/lat
const kx = (lng, z) => Math.floor((lng + 180) / 360 * 2 ** z);
const ky = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return Math.floor((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z); };

// gemeinsame Warteschlange: höchstens n Abfragen gleichzeitig, wartet, solange die Karte bewegt wird
async function abarbeiten(map, urls, n, nachJeder) {
  let i = 0;
  const arbeiter = async () => {
    while (i < urls.length) {
      while (!ruhig(map)) await warte(400);
      const u = urls[i++];
      try { const r = await fetch(u); if (r.ok) await r.arrayBuffer(); } catch (e) { }
      if (nachJeder) nachJeder();
    }
  };
  await Promise.all(Array.from({ length: n }, arbeiter));
}

// Kachelquellen aus dem Stil: Vorlagen ({z}/{x}/{y}) mit Zoombereich, doppelte Vorlagen nur einmal
function quellen(map) {
  const aus = new Map();
  for (const id of Object.keys(map.getStyle().sources || {})) {
    const q = map.getSource(id); if (!q || !q.tiles || !q.tiles.length) continue;
    if (!/^https:/.test(q.tiles[0])) continue;   // boden:// usw. rechnet die Seite selbst
    const t = q.tiles[0]; if (!aus.has(t)) aus.set(t, { t, min: q.minzoom || 0, max: q.maxzoom ?? 22 });
  }
  return [...aus.values()];
}
const url = (q, z, x, y) => q.t.replace("{z}", z).replace("{x}", x).replace("{y}", y);
function kachelnIn(q, z, w, s, o, n) {
  const zq = Math.min(z, q.max); if (zq < q.min) return [];
  const out = [], x0 = kx(w, zq), x1 = kx(o, zq), y0 = ky(n, zq), y1 = ky(s, zq);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([zq, x, y]);
  return out;
}

// 1. eigene Daten: Strassenausstattung (30 Kacheln je Abfrage) und Perrons (60)
async function eigeneDaten(map) {
  const ks = []; for (let x = 0; x < 36; x++) for (let y = 0; y < 23; y++) ks.push(x + "_" + y);
  const urls = [];
  for (let i = 0; i < ks.length; i += 30) urls.push("/api/ausstattung?v=" + AU_V + "&k=" + ks.slice(i, i + 30).join(","));
  for (let i = 0; i < ks.length; i += 60) urls.push("/api/perrons?k=" + ks.slice(i, i + 60).join(","));
  VR.eigeneN = urls.length;
  await abarbeiten(map, urls, 2, () => VR.eigene++);
}

// 2. Grobpaket bis Zoom 11; Fortschritt in localStorage (nach dem Neuladen weiter, wo es war)
async function grobpaket(map) {
  let stand = null; try { stand = JSON.parse(localStorage.getItem("zk_grob") || "null"); } catch (e) { }
  const qs = quellen(map), urls = [];
  for (const q of qs) for (let z = 0; z <= GROB_Z; z++) for (const [zq, x, y] of kachelnIn(q, z, CH[0], CH[1], CH[2], CH[3])) urls.push(url(q, zq, x, y));
  const alle = [...new Set(urls)], sig = GROB_V + ":" + qs.map(q => q.t).join("|");
  VR.grobN = alle.length;
  if (stand && stand.sig === sig && stand.fertig && Date.now() - stand.fertig < 30 * 86400e3) { VR.grob = alle.length; return; }
  const ab = stand && stand.sig === sig && !stand.fertig ? stand.i : 0; VR.grob = ab;
  let seit = 0;
  await abarbeiten(map, alle.slice(ab), 3, () => {
    VR.grob++;
    if (++seit % 50 === 0) try { localStorage.setItem("zk_grob", JSON.stringify({ sig, i: VR.grob })); } catch (e) { }
  });
  try { localStorage.setItem("zk_grob", JSON.stringify({ sig, fertig: Date.now() })); } catch (e) { }
}

// 3. Ring um den Ausschnitt: Kacheln der aktuellen Stufe bis 2 Kacheln ausserhalb des Bildes (höchstens 80)
let ringNr = 0;
async function ring(map) {
  const nr = ++ringNr, z = Math.floor(map.getZoom()), b = map.getBounds(), qs = quellen(map), urls = [];
  if (map.getPitch() > 60) return;   // stark geneigt: der Horizont ist ohnehin auf gröberen Stufen
  for (const q of qs) {
    const zq = Math.min(z, q.max); if (zq < q.min || zq <= GROB_Z) continue;
    const x0 = kx(b.getWest(), zq), x1 = kx(b.getEast(), zq), y0 = ky(b.getNorth(), zq), y1 = ky(b.getSouth(), zq);
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, l = [];
    for (let x = x0 - 2; x <= x1 + 2; x++) for (let y = y0 - 2; y <= y1 + 2; y++) if (x < x0 || x > x1 || y < y0 || y > y1) l.push([(x - mx) ** 2 + (y - my) ** 2, url(q, zq, x, y)]);
    l.sort((a, c) => a[0] - c[0]); for (const [, u] of l.slice(0, 40)) urls.push(u);
  }
  await warte(1500); if (nr !== ringNr || !ruhig(map)) return;
  await abarbeiten(map, urls.slice(0, 80), 3, () => VR.ring++);
}

// alte Bodenkacheln (andere Fassung oder anderer Monat) aus dem Gerätespeicher entfernen
async function bodenAufraeumen() {
  try {
    const c = await caches.open(BODEN_CACHE), m = new Date().getMonth() + 1, gut = "/__boden/" + BODEN_V + "/" + m + "/";
    for (const r of await c.keys()) if (!new URL(r.url).pathname.startsWith(gut)) await c.delete(r);
  } catch (e) { }
}

export async function vorratStarten(map) {
  if (!("serviceWorker" in navigator) || !window.isSecureContext || /vorrat=aus/.test(location.search)) return;
  try { await navigator.serviceWorker.register("/sw.js", { scope: "/" }); VR.sw = true; } catch (e) { console.warn("Service Worker:", e.message); return; }
  try { if (navigator.storage && navigator.storage.persist) VR.dauerhaft = await navigator.storage.persist(); } catch (e) { }
  window.__vorrat = VR;
  // erst laden, wenn die Karte steht und der Service Worker die Seite übernommen hat (sonst landet nichts im Speicher)
  if (!navigator.serviceWorker.controller) await new Promise(r => { navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }); setTimeout(r, 10000); });
  if (!navigator.serviceWorker.controller) return;
  beiRuhe(map, () => ring(map));
  await warte(15000); bodenAufraeumen();
  VR.laeuft = true;
  try { await eigeneDaten(map); await grobpaket(map); } finally { VR.laeuft = false; }
}
