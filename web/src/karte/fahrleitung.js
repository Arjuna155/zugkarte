// Fahrleitungen über den Gleisen – nur, wo das Gleis in OpenStreetMap als elektrifiziert eingetragen ist
// (/api/ausstattung, Art «e»: electrified=contact_line|yes). Gezeichnet entlang der Kartengleise (swisstopo), damit Draht
// und Masten genau über den Schienen und Zügen liegen; ein Kartengleis gilt als elektrisch, wenn ein OSM-Gleis mit
// Fahrleitung ≤ 5 m daneben in gleicher Richtung läuft.
// Bahn: Masten alle ~55 m. Ein Gleis → ein Mast mit Ausleger, zwei Gleise → Masten beidseits mit je einem Ausleger,
// ab drei Gleisen (Bahnhöfe) → Quertragwerk (Joch) über alle Gleise mit Masten an den Enden. Fahrdraht 5,5 m über
// Schiene mit Zickzack (±20 cm), Tragseil 6,8 m. Tram: Masten am Strassenrand alle ~35 m, Querdraht, Fahrdraht 5,8 m.
// Ab Zoom 15, Umkreis 1,2 km (Computer 1,8 km). Ebene «fahrleitung».
// Seit 11.12.2026 fertig vom Server (/api/3d/fahrleitung/14/x/y, gebaut mit app/geteilt/fahrleitung.mjs): hier nur laden
// und zeigen. Netze: «masten» (Masten, Joche, Ausleger; beleuchtet), «draht» (Liniensegmente: Fahrdraht, Tragseil, Hänger).
import { K } from "./karte.js";
import { ladeThree, gemeinsamerZeichner, szeneMitLicht, ohneUmkehr, schattenWerfer } from "./drei.js";
import { VOR_3D } from "./tageszeit.js";
import { ebene } from "../ui/ebenen.js";
import { neuBau, beiRuhe, istHandy } from "../util.js";
import { netzeLesen } from "../../../app/geteilt/netze.mjs";

export const FL = { an: true, kacheln: 0, masten: 0, joche: 0 };
const Z_AB = 15, FAHRLEITUNG_V = 1;   // = FAHRLEITUNG_V in app/kacheln3d_werk.mjs
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
const umkreis = map => (map.getZoom() >= 17 ? 700 : 1200) * (istHandy() ? .7 : 1.5);
const KZ = 14, KN = 2 ** KZ, KACHELN = new Map();
function kachelBauen(x, y, d) {
  const o = new maplibregl.MercatorCoordinate(x / KN, y / KN, 0), e = { st: "da", t: Date.now(), o, ms: o.meterInMercatorCoordinateUnits(), zahl: d.kopf.zahl || {} }, T = d.kopf.tafel, M = d.netze.masten, D = d.netze.draht;
  if (M && M.idx && M.idx.length) { const g = new THREE.BufferGeometry(), col = new Float32Array(M.nv * 3); for (let i = 0; i < M.nv; i++) col.set(T[M.mk.c[i]] || T[0], i * 3);
    g.setAttribute("position", new THREE.BufferAttribute(M.pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(M.mk.n, 3, true)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(M.idx, 1)); e.masten = g; }
  if (D && D.nv >= 2) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(D.pos, 3)); e.draht = g; }
  return e;
}
function kachelHolen(x, y, fertig) {
  const k = x + "/" + y, alt = KACHELN.get(k); if (alt && (alt.st !== "fehler" || Date.now() - alt.t < 15000)) return;
  KACHELN.set(k, { st: "laedt", t: Date.now() });
  fetch("/api/3d/fahrleitung/" + KZ + "/" + x + "/" + y + "?v=" + FAHRLEITUNG_V).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status))
    .then(buf => { KACHELN.set(k, kachelBauen(x, y, netzeLesen(buf))); fertig(); })
    .catch(e => { KACHELN.set(k, { st: "fehler", t: Date.now() }); if (e === 503) setTimeout(fertig, 16000); });
}
function aufraeumen(behalten) {
  if (KACHELN.size <= 60) return;
  const L = [...KACHELN.entries()].filter(([k]) => !behalten.has(k)).sort((a, b) => a[1].t - b[1].t);
  for (const [k, v] of L.slice(0, KACHELN.size - 60)) { if (v.masten) v.masten.dispose(); if (v.draht) v.draht.dispose(); KACHELN.delete(k); }
}

function ebene3d() {
  return {
    id: "fahrleitung3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.cam = new THREE.Camera(); this.szene = szeneMitLicht(); this.r = gemeinsamerZeichner(m, gl); this.o = null;
      this.mat = ohneUmkehr(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      this.dmat = new THREE.LineBasicMaterial({ color: 0x2f3438, transparent: true, opacity: .85 });
    },
    setze(L) {
      for (const c of [...this.szene.children]) if (c.isMesh || c.isLineSegments) this.szene.remove(c);
      if (!L.length) { this.o = null; return; }
      const o = this.o = L[0].o, s = o.meterInMercatorCoordinateUnits();
      for (const e of L) { const k = e.ms / s, mm = new THREE.Matrix4().makeTranslation((e.o.x - o.x) / s, (e.o.y - o.y) / s, 0).multiply(new THREE.Matrix4().makeScale(k, k, 1));
        if (e.masten) { const x = new THREE.Mesh(e.masten, this.mat); x.matrixAutoUpdate = false; x.matrix.copy(mm); x.frustumCulled = false; this.szene.add(x); }
        if (e.draht) { const x = new THREE.LineSegments(e.draht, this.dmat); x.matrixAutoUpdate = false; x.matrix.copy(mm); x.frustumCulled = false; this.szene.add(x); } }
    },
    render(gl, args) {
      const map = K.map; if (!this.o || map.getZoom() < Z_AB - .2 || !map.getTerrain()) return;
      const s = this.o.meterInMercatorCoordinateUnits(), m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix), l = new THREE.Matrix4().makeTranslation(this.o.x, this.o.y, 0).scale(new THREE.Vector3(s, s, s));
      schattenWerfer(this.szene, l); this.cam.projectionMatrix = m.multiply(l); this.r.resetState(); this.r.render(this.szene, this.cam);
    },
  };
}

export function fahrleitungStarten() {
  const map = K.map; let schicht = null, laedt = false, noetig = [], wartet = false;
  // neue Kacheln nacheinander einblenden (höchstens eine je ~2 Bilder, nächste zuerst)
  const zeigen = () => {
    if (!schicht) return; let neu = 0; const L = [];
    for (const e of noetig) { const k = KACHELN.get(e.x + "/" + e.y); if (!k || k.st !== "da") continue; if (!k.gezeigt) { if (neu) continue; k.gezeigt = true; neu++; } L.push(k); }
    schicht.setze(L); FL.kacheln = L.length; FL.masten = L.reduce((a, k) => a + (k.zahl.masten || 0), 0); FL.joche = L.reduce((a, k) => a + (k.zahl.joche || 0), 0); map.triggerRepaint();
    if (!wartet && noetig.some(e => { const k = KACHELN.get(e.x + "/" + e.y); return k && k.st === "da" && !k.gezeigt; })) { wartet = true; map.once("render", () => setTimeout(() => { wartet = false; zeigen(); }, 30)); }
  };
  const N = neuBau(map, "fahrleitung", async () => {
    if (!FL.an || map.getZoom() < Z_AB || !map.getTerrain()) { if (schicht) { schicht.setze([]); map.triggerRepaint(); } return; }
    if (!schicht) { if (laedt) return; laedt = true; await ladeThree(); schicht = ebene3d(); map.addLayer(schicht, VOR_3D()); }
    const c = mc(map.getCenter()), msC = c.meterInMercatorCoordinateUnits(), R = umkreis(map), r = R * msC, L = [];
    for (let x = Math.floor((c.x - r) * KN); x <= Math.floor((c.x + r) * KN); x++) for (let y = Math.floor((c.y - r) * KN); y <= Math.floor((c.y + r) * KN); y++) {
      const dx = Math.max(x / KN - c.x, 0, c.x - (x + 1) / KN), dy = Math.max(y / KN - c.y, 0, c.y - (y + 1) / KN), d = Math.hypot(dx, dy) / msC; if (d <= R) L.push({ x, y, d }); }
    L.sort((a, b) => a.d - b.d); noetig = L;
    for (const { x, y } of L) kachelHolen(x, y, zeigen);
    aufraeumen(new Set(L.map(e => e.x + "/" + e.y))); zeigen();
  }, 150, 0, { R: () => umkreis(map) / 2, grenzen: [Z_AB, 17] });
  ebene({ id: "fahrleitung", name: "Fahrleitungen (nach OpenStreetMap)", an: true, setze: an => { FL.an = an; N.zwang(); } });
  beiRuhe(map, N.bewegt); map.on("terrain", N.zwang);
  window.__fl = FL; N.zwang();
}
