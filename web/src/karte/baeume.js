// Bäume in 3D: Wald, lichter Wald, Gebüsch und Obstgärten werden beim Hineinzoomen (ab Zoom ZB) mit einzelnen Bäumen
// bepflanzt. Seit 11.12.2026 fertig vom Server (/api/3d/baeume/14/x/y: je Baum Rasterzelle, Art, Geländehöhe; gebaut mit
// app/geteilt/baeume.mjs aus der swisstopo-Landbedeckung). Raster fest im Raum (7 m, je Zelle ein Baum an zufälliger,
// aber fester Stelle) – weiter weg / weiter draussen eine feste Teilmenge davon, so springen beim Zoomen keine Bäume.
// Nadel- oder Laubbaum nach Höhe über Meer. Gezeichnet mit InstancedMesh (three.js), nach und nach eingeblendet.
import { SCHNEE, schneeAnteil } from "./schnee.js";
import { K } from "./karte.js";
import { ladeThree, szeneMitLicht, gemeinsamerZeichner, schattenWerfer } from "./drei.js";
import { VOR_3D } from "./tageszeit.js";
import { ebene } from "../ui/ebenen.js";
import { istHandy, nachLaden, neuBau, haeppchen, beiRuhe } from "../util.js";
import { ARTEN, hash, baumLage } from "../../../app/geteilt/baeume.mjs";
import { netzeLesen } from "../../../app/geteilt/netze.mjs";
import { DECK, deckHoehe } from "./decks.js";
import { AU, ausstattungLaden, ausstattungHoeren } from "./strassen3d.js";
import { kachelnUm, mercLV } from "./stadtdaten.js";

export const ZB = 14;
const MS_5 = 5 / 40030228.88 / Math.cos(46.8 * Math.PI / 180), RASTER = 7, N_MAX = istHandy() ? 12000 : 90000, WEIT = istHandy() ? 1 : 1.5;   // Computer: weiter und dichter (Ziel 20.11.: Laptops/PCs, nicht Handys)
export const BA = { an: true, n: 0, fertig: 0, liste: null };
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
const BAEUME_V = 1, UEBERHOEHUNG = 1.3;   // = BAEUME_V in app/kacheln3d_werk.mjs; Höhen in den Kacheln wie setTerrain (×1,3)
let anker = null, ams = 1, bauZoom = 0, version = 0, hEx = UEBERHOEHUNG;

// ---- Kacheln vom Server ----
const KZ = 14, KN = 2 ** KZ, KACHELN = new Map();   // "x/y" → {st, t, ix0, iy0, n, pos, a}
let nachKachel = null;   // Neuaufbau, wenn Kacheln angekommen sind (gebündelt)
function kachelHolen(x, y) {
  const k = x + "/" + y, alt = KACHELN.get(k); if (alt && (alt.st !== "fehler" || Date.now() - alt.t < 15000)) return;
  KACHELN.set(k, { st: "laedt", t: Date.now() });
  fetch("/api/3d/baeume/" + KZ + "/" + x + "/" + y + "?v=" + BAEUME_V).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(buf => {
    const d = netzeLesen(buf), B = d.netze.baeume; KACHELN.set(k, { st: "da", t: Date.now(), ix0: d.kopf.ix0, iy0: d.kopf.iy0, n: B ? B.nv : 0, pos: B ? B.pos : null, a: B ? B.mk.a : null }); if (nachKachel) nachKachel();
  }).catch(e => { KACHELN.set(k, { st: "fehler", t: Date.now() }); if (e === 503 && nachKachel) setTimeout(nachKachel, 16000); });
}
function aufraeumen(behalten) {
  if (KACHELN.size <= 80) return;
  const L = [...KACHELN.entries()].filter(([k]) => !behalten.has(k)).sort((a, b) => a[1].t - b[1].t);
  for (const [k] of L.slice(0, KACHELN.size - 80)) KACHELN.delete(k);
}
// Stadtbäume aus OpenStreetMap: jeder einzeln erfasste Baum an seiner echten Stelle, Alleen (Baumreihen) alle 9 m entlang der
// Linie. Einmal je Kachel in Mercator umgerechnet; Geländehöhe erst beim Bauen (bleibt am Baum gespeichert).
const STADT = new Map(), R_STADT = 1500 * WEIT;
function stadtBaeume(k) {
  let L = STADT.get(k); if (L) return L; const a = AU.get(k); if (!a || !a.a) return null; L = [];
  const dazu = (E, N, nd) => { const e = Math.round(E * 2), n = Math.round(N * 2), m = mercLV(E, N); L.push({ mx: m.x, my: m.y, nd, r: hash(e, n, 4), g: hash(e, n, 5), z: null }); };
  for (const [E, N] of a.a) dazu(E, N, false); for (const [E, N] of a.n) dazu(E, N, true);
  const da = new Set(L.map(b => Math.round(b.mx / MS_5) + "," + Math.round(b.my / MS_5)));   // Allee nicht doppelt, wo ihre Bäume auch einzeln erfasst sind
  for (const { pts } of a.r) { let rest = 0; for (let i = 1; i < pts.length; i++) { const A = pts[i - 1], B = pts[i], l = Math.hypot(B[0] - A[0], B[1] - A[1]); for (; rest <= l; rest += 9) { const u = l ? rest / l : 0, E = A[0] + (B[0] - A[0]) * u, N = A[1] + (B[1] - A[1]) * u, m = mercLV(E, N), x = Math.round(m.x / MS_5), y = Math.round(m.y / MS_5); let frei = true; for (let p = -1; p <= 1 && frei; p++) for (let q = -1; q <= 1; q++) if (da.has((x + p) + "," + (y + q))) { frei = false; break; } if (frei) dazu(E, N, false); } rest -= l; } }
  STADT.set(k, L); if (STADT.size > 12) STADT.delete(STADT.keys().next().value); return L;
}
function* bauen() {
  const map = K.map; if (!BA.an || !map || map.getZoom() < ZB) { BA.liste = null; BA.n = 0; return; }
  const z = map.getZoom(), c = map.getCenter(), o = mc(c), ms = o.meterInMercatorCoordinateUnits();
  // Umkreis (m) und Anteil nach Zoom: nah alles, weiter draussen eine feste Teilmenge
  const R = (z >= 16 ? 1300 : z >= 15 ? 2200 : 3200) * WEIT, anteil = z >= 16 ? 1 : z >= 15 ? (WEIT > 1 ? .8 : .55) : (WEIT > 1 ? .45 : .28), r = R * ms;
  const behalten = new Set(), kand = [];
  for (let x = Math.floor((o.x - r) * KN); x <= Math.floor((o.x + r) * KN); x++) for (let y = Math.floor((o.y - r) * KN); y <= Math.floor((o.y + r) * KN); y++) {
    const dx = Math.max(x / KN - o.x, 0, o.x - (x + 1) / KN), dy = Math.max(y / KN - o.y, 0, o.y - (y + 1) / KN); if (Math.hypot(dx, dy) > r) continue;
    behalten.add(x + "/" + y); kachelHolen(x, y);
  }
  aufraeumen(behalten);
  for (const k of behalten) { const T = KACHELN.get(k); if (!T || T.st !== "da" || !T.n) continue; yield;
    for (let i = 0; i < T.n; i++) {
      if ((i & 4095) === 4095) yield;
      const ix = T.ix0 + Math.round(T.pos[i * 3]), iy = T.iy0 + Math.round(T.pos[i * 3 + 1]), A = ARTEN[T.a[i]]; if (!A) continue;
      const h = hash(ix, iy, 1); if (h >= A.dichte * anteil) continue;
      const [mx, my] = baumLage(ix, iy), d = Math.hypot(mx - o.x, my - o.y) / ms; if (d > R) continue;
      kand.push({ mx, my, h: h / A.dichte, d, typ: A.typ, r: hash(ix, iy, 4), g: hash(ix, iy, 5), z: T.pos[i * 3 + 2] });
    }
  }
  // Stadtbäume aus OSM dazu; zufällige Parkbäume in der Nähe eines erfassten Baums weglassen
  BA.stadt = 0;
  if (z >= 15) { const ks = kachelnUm(map, R_STADT), F = new Set(), f = 30 * ms, S = []; ausstattungLaden(ks);
    for (const k of ks) { const L = stadtBaeume(k); if (!L) continue; yield;
      for (let i = 0; i < L.length; i++) { if ((i & 1023) === 1023) yield; const b = L[i], d = Math.hypot(b.mx - o.x, b.my - o.y) / ms; if (d > R_STADT) continue;
        if (b.z === null || b.zz !== (z >= 16)) { const e = map.queryTerrainElevation(new maplibregl.MercatorCoordinate(b.mx, b.my).toLngLat()); if (e == null) continue; b.z = e; b.zz = z >= 16; }
        F.add(Math.floor(b.mx / f) + "," + Math.floor(b.my / f)); S.push({ mx: b.mx, my: b.my, h: 0, d, typ: "stadt", nd: b.nd, r: b.r, g: b.g, z: b.z }); } }
    if (S.length) { for (let i = kand.length - 1; i >= 0; i--) { const b = kand[i]; if (b.typ === "laub" && F.has(Math.floor(b.mx / f) + "," + Math.floor(b.my / f))) { kand[i] = kand[kand.length - 1]; kand.pop(); } } for (const b of S) kand.push(b); BA.stadt = S.length; } }
  // zu viele: nur nach dem festen Zufall der Zelle auswählen (nicht nach der Lage zur Bildmitte) – so bleibt beim
  // Verschieben jeder Baum, der vorher stand, auch stehen. Danach nahe zuerst (werden zuerst eingeblendet).
  if (kand.length > N_MAX) { kand.sort((a, b) => a.h - b.h); kand.length = N_MAX; }
  kand.sort((a, b) => a.d - b.d);
  anker = o; ams = ms; bauZoom = z; version++;
  BA.liste = kand.map(k => { const meer = k.z / UEBERHOEHUNG, nadel = Math.max(.38, Math.min(.92, .38 + (meer - 600) / 1600));
    return { ...k, x: (k.mx - o.x) / ms, y: (k.my - o.y) / ms, nadel: k.typ === "wald" ? k.g < nadel : !!k.nd }; });
  BA.n = BA.liste.length; BA.fertig = 0;
}
// Einblenden in Portionen (die Höhen kommen fertig vom Server): je Bild höchstens 12 000 Bäume neu hochladen
function hoehen() {
  const L = BA.liste; if (!L || BA.fertig >= L.length) return false;
  BA.fertig = Math.min(L.length, BA.fertig + 12000); return true;
}
// Geometrie (z nach oben, Höhe 1, Fuss bei 0) mit Farbe je Ecke
function geo(teile) {
  const p = [], n = [], c = [];
  for (const [g, farbe] of teile) { const q = g.index ? g.toNonIndexed() : g, P = q.attributes.position.array, N = q.attributes.normal.array, C = new THREE.Color(farbe); for (let i = 0; i < P.length; i += 3) { p.push(P[i], P[i + 1], P[i + 2]); n.push(N[i], N[i + 1], N[i + 2]); c.push(C.r, C.g, C.b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); return g;
}
const hoch = (g, z) => { g.rotateX(Math.PI / 2); g.translate(0, 0, z); return g; };
function nadelGeo() { return geo([[hoch(new THREE.CylinderGeometry(.035, .045, .2, 5), .1), "#5a4532"], [hoch(new THREE.ConeGeometry(.3, .55, 7), .4), "#2f5a35"], [hoch(new THREE.ConeGeometry(.23, .45, 7), .68), "#335f39"], [hoch(new THREE.ConeGeometry(.15, .3, 6), .86), "#386640"]]); }
// einfache Formen für entfernte Bäume (wenige Bildpunkte gross): ~10 bzw. 20 statt 60–100 Dreiecke
function nadelGeoF() { return geo([[hoch(new THREE.ConeGeometry(.27, .95, 5), .52), "#305c37"]]); }
function laubGeoF() { const k = new THREE.IcosahedronGeometry(.4, 0); k.scale(1, 1, .9); return geo([[hoch(k, .58), "#4f7a3a"]]); }
const NAH = 450;   // m von der Bildmitte (beim Aufbau): bis hier die ausführlichen Formen
function laubGeo() { const k = new THREE.IcosahedronGeometry(.36, 1); k.scale(1, 1, .85); return geo([[hoch(new THREE.CylinderGeometry(.04, .05, .42, 5), .21), "#5e4a36"], [hoch(k, .62), "#4f7a3a"]]); }

function schicht() {
  return {
    id: "baeume3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.cam = new THREE.Camera(); this.szene = szeneMitLicht();
      this.r = gemeinsamerZeichner(m, gl);
      // y zeigt nach Süden → gespiegelt: die Aussenseiten gelten als Rückseiten. Mit FrontSide sah man die Innenseite der
      // hinteren Hälfte (Licht auf der falschen Seite). BackSide dreht die Normale um, darum unten vorher einmal umgekehrt.
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.BackSide });
      // Schnee auf den Ästen: je Baum ein Anteil (Attribut «schnee»), weiss nur auf nach oben gerichteten Flächen
      mat.onBeforeCompile = sh => {
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float schnee; varying float vSchnee; varying float vOben;")
          .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvSchnee = schnee; vOben = objectNormal.z; objectNormal = -objectNormal;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vSchnee; varying float vOben;")
          .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92, .94, .97), vSchnee * smoothstep(-.25, .45, vOben));");
      };
      this.nadel = new THREE.InstancedMesh(nadelGeo(), mat, N_MAX); this.laub = new THREE.InstancedMesh(laubGeo(), mat, N_MAX);
      this.nadelF = new THREE.InstancedMesh(nadelGeoF(), mat, N_MAX); this.laubF = new THREE.InstancedMesh(laubGeoF(), mat, N_MAX);
      this.alle = [this.nadel, this.laub, this.nadelF, this.laubF];
      // weicher Schatten unter jedem Baum (Scheibe mit Verlauf, etwas nach Nordosten – Sonne meist im Süden/Westen)
      const cv = document.createElement("canvas"); cv.width = cv.height = 64; const g2 = cv.getContext("2d"), gr = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(.55, "rgba(0,0,0,.7)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64);
      const smat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), color: 0x1d2a16, transparent: true, opacity: .42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -20 });
      this.schatten = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), smat, N_MAX); this.schatten.frustumCulled = false; this.schatten.count = 0; this.schatten.renderOrder = -1; this.szene.add(this.schatten);
      for (const x of this.alle) { x.frustumCulled = false; x.count = 0; x.geometry.setAttribute("schnee", new THREE.InstancedBufferAttribute(new Float32Array(N_MAX), 1)); x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N_MAX * 3).fill(1), 3); this.szene.add(x); }
      this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.V = new THREE.Vector3(); this.S = new THREE.Vector3(); this.Z = new THREE.Vector3(0, 0, 1); this.C = new THREE.Color(); this.Q0 = new THREE.Quaternion(); this.v = -1; this.f = -1;
    },
    render(gl, args) {
      const map = K.map;
      if (!BA.an || !BA.liste || map.getZoom() < ZB - .3) return;
      const neu = hoehen();
      // Ganz neu schreiben nur, wenn sich Liste, Brücken oder Schnee geändert haben. Kommen nur weitere fertige Höhen dazu
      // (hoehen() rechnet in Portionen), werden nur die neuen Bäume angehängt und nur dieser Teil hochgeladen – vorher wurde
      // in jedem Bild die ganze Liste neu geschrieben und hochgeladen (gemessen bis 120 ms pro Bild nach dem Verschieben).
      const ganz = this.v !== version || this.dv !== DECK.v || this.sv !== SCHNEE.v || !this.n || BA.fertig < this.f;
      if (ganz || this.f !== BA.fertig) {
        if (ganz) { this.v = version; this.dv = DECK.v; this.sv = SCHNEE.v; this.f = 0; this.n = [0, 0, 0, 0]; this.ns = 0; }
        const exS = hEx || 1, n = this.n, n0 = n.slice(), ns0 = this.ns; let ns = this.ns;
        for (let i = this.f; i < BA.fertig; i++) {
          const b = BA.liste[i]; if (isNaN(b.z)) continue;
          const busch = b.typ === "busch", obst = b.typ === "obst", stadt = b.typ === "stadt";
          const H = busch ? 2.5 + 2.5 * b.r : obst ? 6 + 3 * b.r : stadt ? 7.5 + 7 * b.r : b.nadel ? 18 + 14 * b.r : 14 + 10 * b.r, W = busch ? H * 1.3 : obst ? H * 1.1 : b.nadel ? H * .55 : H * .8;
          // nicht durch eine Brücke wachsen: Baum weg, wenn die Krone in die Fahrbahn ragen würde (Bäume tief unter einem Viadukt bleiben)
          if (DECK.n) { const d = deckHoehe(b.mx, b.my, null, .4 * W + .5); if (d != null && b.z + H > d - 1.5) continue; }
          const w = (b.nadel ? 0 : 1) + (b.d > NAH ? 2 : 0), ziel = this.alle[w], k = n[w]++;
          if (ns < N_MAX) { const sw = W * 1.5; this.V.set(b.x + .18 * W, b.y - .18 * W, b.z + .25); this.S.set(sw, sw, 1); this.M.compose(this.V, this.Q0, this.S); this.schatten.setMatrixAt(ns++, this.M); }
          this.Q.setFromAxisAngle(this.Z, b.g * 6.283); this.V.set(b.x, b.y, b.z - .3); this.S.set(W, W, H); this.M.compose(this.V, this.Q, this.S); ziel.setMatrixAt(k, this.M);
          const t = .82 + .3 * ((b.r * 7.3) % 1); this.C.setRGB(t * (obst ? 1.05 : 1), t * (busch ? 1.05 : 1), t * .95);
          ziel.setColorAt(k, this.C); ziel.geometry.attributes.schnee.array[k] = schneeAnteil(b.z / exS, (b.r * 13.7) % 1) * (b.nadel ? .8 : .9);   // verschneit (Nadelbäume bleiben dunkler)
        }
        this.f = BA.fertig; this.ns = ns;
        // nur den neuen Teil hochladen (beim ganzen Neuschreiben alles)
        const teil = (attr, von, bis, k) => { attr.needsUpdate = true; attr.updateRange.offset = ganz ? 0 : von * k; attr.updateRange.count = ganz ? -1 : Math.max(0, bis - von) * k; };
        this.alle.forEach((x, i) => { x.count = n[i]; teil(x.instanceMatrix, n0[i], n[i], 16); if (x.instanceColor) teil(x.instanceColor, n0[i], n[i], 3); teil(x.geometry.attributes.schnee, n0[i], n[i], 1); });
        this.schatten.count = ns; teil(this.schatten.instanceMatrix, ns0, ns, 16);
      }
      const mm = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix), lm = new THREE.Matrix4().makeTranslation(anker.x, anker.y, 0).scale(new THREE.Vector3(ams, ams, ams));
      schattenWerfer(this.szene, lm); this.cam.projectionMatrix = mm.multiply(lm); this.r.resetState(); this.r.render(this.szene, this.cam);
      if (neu) map.triggerRepaint();
    },
  };
}
export function baeumeStarten() {
  const map = K.map; let geladen = false, t = 0;
  const N = neuBau(map, "baeume", async () => { await haeppchen(map, bauen()); map.triggerRepaint(); }, 150, 0, { R: () => { const z = map.getZoom(); return (z >= 16 ? 1300 : z >= 15 ? 2200 : 3200) * WEIT; }, grenzen: [ZB, 15, 16] }), neu = N.zwang;
  const laden = () => { if (geladen || map.getZoom() < ZB - .5) return; geladen = true; ladeThree().then(() => { try { map.addLayer(schicht(), VOR_3D()); } catch (e) { console.error(e); } neu(); }); };
  beiRuhe(map, () => { laden(); N.bewegt(); });
  ausstattungHoeren(() => { if (map.getZoom() >= 15) nachKachel(); }); let wart = 0; nachKachel = () => { clearTimeout(wart); wart = setTimeout(() => N.zwang(), 150); };
  ebene({ id: "baeume", name: "Bäume (3D, beim Hineinzoomen)", an: true, setze: an => { BA.an = an; if (an) { laden(); neu(); } else { BA.liste = null; } map.triggerRepaint(); } });
  laden();
}
