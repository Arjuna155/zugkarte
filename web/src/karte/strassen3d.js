// Strassen nah an der Kamera als echte Flächen: Die Strassenbänder der Grundkarte werden aufs Gelände «gemalt», und die
// Kartendaten reichen nur bis Zoom 14 – ganz nah (ab ~Zoom 17) sind sie deshalb unscharf und verwaschen. Hier werden die
// Strassen im Umkreis der Bildmitte als Bänder mit scharfen Kanten gebaut (wie die Brücken in welt3d.js): Asphalt, heller
// Rand, Markierungen. Jedes Band folgt dem Gelände an Mitte und beiden Rändern (liegt also auch am Hang auf).
// Die gemalten Bänder bleiben darunter (in der Ferne sieht man nur sie).
import { K } from "./karte.js";
import { ladeThree, gemeinsamerZeichner } from "./drei.js";
import { VOR_3D } from "./tageszeit.js";
import { W3 } from "./welt3d.js";
import { lichtAnmelden } from "./lichter.js";
import { bauStrassen, kachelLesen, FARBTAFEL, hexLin, KACHEL_V } from "../../../app/geteilt/strassen.mjs";
import { neuBau, haeppchen, beiRuhe, quellMerkmale, istHandy, wgs, lv95 } from "../util.js";

export const S3 = { n: 0, ms: 0, lampen: 0, trottoir: 0, streifen: 0, leitplanken: 0, gehwege: 0, kacheln: 0, quelle: "server", serverKacheln: 0, laedt: 0, fehler: 0 };

// ---- Ausstattung aus OpenStreetMap (/api/ausstattung): nur, was dort erfasst ist ----
// je Kachel {l: [[E, N]], s: [[E, N]], t: [{c, pts}], g: [{pts}], b: [{c, pts}]} in LV95-Metern
// AU_V: bei neuen Arten in app/ausstattung.js erhöhen – der Service Worker speichert die Kacheln je Adresse 7 Tage
// und holt sie sonst erst danach neu (2 = mit Flächen «f», 11.12.2026; 3 = Stadtbäume a/n/r und Brunnen w, 27.12.2026; 4 = gleiche Daten, aber nach dem Laden auf dem Server:
// eine neue Kennung immer erst hochladen, wenn der Server die neuen Arten hat – sonst speichern Besucher leere Kacheln 7 Tage)
export const AU_V = 3;
export const AU = new Map(); const auHoerer = new Set();
export const ausstattungHoeren = fn => auHoerer.add(fn);
const auLinien = L => L.map(f => { const pts = [[f[1] / 10, f[2] / 10]]; for (let i = 3; i + 1 < f.length; i += 2) pts.push([pts[pts.length - 1][0] + f[i] / 10, pts[pts.length - 1][1] + f[i + 1] / 10]); return { c: f[0], pts }; });
const auPunkte = A => { const o = []; for (let i = 0; i + 1 < A.length; i += 2) o.push([A[i] / 10, A[i + 1] / 10]); return o; };
export function ausstattungLaden(ks) {
  const fehlt = ks.filter(k => { const a = AU.get(k); return !a || (a.fehler && Date.now() - a.t > 10 * 60000); }); if (!fehlt.length) return;
  for (const k of fehlt) AU.set(k, { lauf: true });
  fetch("/api/ausstattung?v=" + AU_V + "&k=" + fehlt.join(",")).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => {
    for (const k of fehlt) { const d = j.k[k] || {}; AU.set(k, { l: auPunkte(d.l || []), s: auPunkte(d.s || []), t: auLinien(d.t || []), g: auLinien(d.g || []), b: auLinien(d.b || []), e: auLinien(d.e || []), f: auLinien(d.f || []), a: auPunkte(d.a || []), n: auPunkte(d.n || []), r: auLinien(d.r || []), w: auPunkte(d.w || []) }); }
    S3.kacheln = AU.size; for (const fn of auHoerer) fn();
  }).catch(() => { for (const k of fehlt) AU.set(k, { fehler: true, t: Date.now() }); });
}
const Z_AB = 16.2;
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
const LOKAL = /[?&]s3=lokal/.test(location.search);   // Rückfall: wie bisher im Browser rechnen (zum Vergleichen)
const umkreis = map => { const z = map.getZoom(); return (z >= 18 ? 320 : z >= 17 ? 480 : 700) * (istHandy() ? .7 : 1.5); };   // Computer: weiter (Ziel 20.11.)

// ---- Rückfall: im Browser rechnen (wie bis 11.12.2026), mit derselben Rechnung wie der Server ----
function* bauenLokal(map, quelle) {
  const z = map.getZoom(); if (z < Z_AB || !map.getTerrain() || !quelle) return null;
  const t0 = performance.now(), o = mc(map.getCenter()), ms = o.meterInMercatorCoordinateUnits(), R = umkreis(map);
  const lokal = ll => { const m = mc(ll); return [(m.x - o.x) / ms, (m.y - o.y) / ms]; };
  const hoehe = q => { const e = map.queryTerrainElevation(new maplibregl.MercatorCoordinate(o.x + q[0] * ms, o.y + q[1] * ms).toLngLat()); return e == null ? null : e; };
  const F = quellMerkmale(map, quelle, "transportation"); let zmax = 0; for (const f of F) if (f.tile && f.tile.z > zmax) zmax = f.tile.z;
  const linien = [];
  for (const f of F) { if (f.tile && f.tile.z !== zmax) continue;   // gröbere Kacheln (weiter weg geladen) haben dieselben Strassen nochmals, vereinfacht
    const g = f.geometry, L = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const ll of L) linien.push({ pts: ll.map(lokal), p: f.properties }); }
  // Ausstattung aus OSM im Umkreis (Kacheln 10 km, LV95) → lokale Koordinaten
  const c0 = map.getCenter(), [cE, cN] = lv95(c0.lng, c0.lat), ks = [];
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) { const k = Math.floor((cE + dx * R - 2480000) / 10000) + "_" + Math.floor((1300000 - cN - dy * R) / 10000); if (!ks.includes(k)) ks.push(k); }
  ausstattungLaden(ks);
  const lokalLV = ([E, N]) => lokal(wgs((E - 2480000) / 100, (1300000 - N) / 100));
  const AUS = { l: [], s: [], t: [], g: [], b: [] };
  for (const k of ks) { const a = AU.get(k); if (!a || !a.l) continue;
    for (const art of ["l", "s"]) for (const q of a[art]) AUS[art].push(lokalLV(q));
    for (const art of ["t", "g", "b"]) for (const f of a[art]) AUS[art].push({ c: f.c, P: f.pts.map(lokalLV) }); }
  const nah = (q, r = 0) => Math.hypot(q[0], q[1]) < R + r;
  const e = yield* bauStrassen({ linien, AUS, hoehe, nah, lampenMax: istHandy() ? 800 : 2500 });
  Object.assign(S3, e.zahl, { n: e.zahl.strassen, ms: Math.round(performance.now() - t0) });
  const geo = (G) => { const d = G.dreiecke(), g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(d.p, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(d.c, 3)); return d.p.length ? g : null; };
  return [{ o, ms, G: geo(e.G), GR: geo(e.GR), lampen: e.lampen }];
}

// ---- vom Server: fertige Kacheln Stufe 14 (app/kacheln3d.js) ----
const KZ = 14, KN = 2 ** KZ, KACHELN = new Map();   // "x/y" → {st: "laedt"|"da"|"fehler", o, ms, G, GR, lampen, t}
const PAL = FARBTAFEL.map(hexLin);
function kachelGeo(N) {
  if (!N || !N.idx.length) return null;
  const g = new THREE.BufferGeometry(), col = new Float32Array(N.farbe.length * 3);
  for (let i = 0; i < N.farbe.length; i++) { const c = PAL[N.farbe[i]] || PAL[0]; col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
  g.setAttribute("position", new THREE.BufferAttribute(N.pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(N.idx, 1));
  return g;
}
function kachelHolen(x, y, fertig) {
  const k = x + "/" + y, alt = KACHELN.get(k); if (alt && (alt.st !== "fehler" || Date.now() - alt.t < 15000)) return;
  KACHELN.set(k, { st: "laedt", t: Date.now() }); S3.laedt++;
  fetch("/api/3d/strassen/" + KZ + "/" + x + "/" + y + "?v=" + KACHEL_V).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(buf => {
    const d = kachelLesen(buf), o = new maplibregl.MercatorCoordinate(x / KN, y / KN, 0);
    KACHELN.set(k, { st: "da", t: Date.now(), o, ms: o.meterInMercatorCoordinateUnits(), G: kachelGeo(d.G), GR: kachelGeo(d.GR), lampen: d.lampen, zahl: d.kopf.zahl });
    S3.serverKacheln++; fertig();
  }).catch(e => { KACHELN.set(k, { st: "fehler", t: Date.now() }); S3.fehler++; if (e === 503) setTimeout(fertig, 16000); }).finally(() => S3.laedt--);
}
// Kacheln, die den Umkreis um die Bildmitte berühren
function noetig(map) {
  const o = mc(map.getCenter()), r = umkreis(map) * o.meterInMercatorCoordinateUnits(), L = [];
  for (let x = Math.floor((o.x - r) * KN); x <= Math.floor((o.x + r) * KN); x++) for (let y = Math.floor((o.y - r) * KN); y <= Math.floor((o.y + r) * KN); y++) L.push([x, y]);
  return L;
}
// alte Kacheln aus dem Speicher (höchstens 40 behalten, die nötigen nie)
function aufraeumen(behalten) {
  if (KACHELN.size <= 40) return;
  const L = [...KACHELN.entries()].filter(([k]) => !behalten.has(k)).sort((a, b) => a[1].t - b[1].t);
  for (const [k, v] of L.slice(0, KACHELN.size - 40)) { if (v.G) v.G.dispose(); if (v.GR) v.GR.dispose(); KACHELN.delete(k); }
}

// polygonOffset: vor das Gelände gezogen – das gezeichnete Geländenetz ist gröber als queryTerrainElevation, sonst sägezahnartige Ränder
function ebene3d() {
  return {
    id: "strassen3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.cam = new THREE.Camera(); this.szene = new THREE.Scene(); this.r = gemeinsamerZeichner(m, gl); this.netz = null; this.o = null;
      this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -40 });
      this.netzR = null;
      // feine Struktur im Belag (Körnung ~1 m, Flecken ~8 m, Fahrspuren etwas dunkler wäre zu viel) – fest am Ort: Lage modulo 1024 m
      this.uOff = { value: new THREE.Vector2() };
      this.mat.onBeforeCompile = sh => {
        sh.uniforms.uOff = this.uOff;
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vOrt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvOrt = (modelMatrix * vec4(position, 1.0)).xy;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec2 vOrt; uniform vec2 uOff;
float zh(vec2 p) { p = mod(p, 1024.0); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float zr(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(zh(i), zh(i + vec2(1, 0)), f.x), mix(zh(i + vec2(0, 1)), zh(i + vec2(1, 1)), f.x), f.y); }`)
          .replace("#include <color_fragment>", `#include <color_fragment>
{ vec2 p = vOrt + uOff; float n = zr(p * 1.3) * .5 + zr(p / 8.0) * .35 + zr(p / 40.0) * .15; diffuseColor.rgb *= .93 + .14 * n; }`);
      };
      const cv = document.createElement("canvas"); cv.width = cv.height = 32; const g2 = cv.getContext("2d"), gr = g2.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, "rgba(255,240,205,1)"); gr.addColorStop(.35, "rgba(255,222,160,.55)"); gr.addColorStop(1, "rgba(255,210,140,0)"); g2.fillStyle = gr; g2.fillRect(0, 0, 32, 32);
      const cv2 = document.createElement("canvas"); cv2.width = cv2.height = 64; const g3 = cv2.getContext("2d"), gr2 = g3.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr2.addColorStop(0, "rgba(255,255,255,1)"); gr2.addColorStop(.3, "rgba(255,255,255,.45)"); gr2.addColorStop(.65, "rgba(255,255,255,.12)"); gr2.addColorStop(1, "rgba(255,255,255,0)"); g3.fillStyle = gr2; g3.fillRect(0, 0, 64, 64);
      this.kmat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv2), color: 0x4a361f, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -60 });
      this.lmat = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 5, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      this.lszene = new THREE.Scene(); this.lm = new THREE.Matrix4(); this.lpunkte = null; this.lkegel = null;
      lichtAnmelden({ aktiv: () => !!this.lpunkte && K.map.getZoom() >= Z_AB - .2, szene: this.lszene, matrix: this.lm, nacht: t => { this.lmat.opacity = Math.min(1, t * 1.4); this.kmat.opacity = Math.min(1, t * 1.2); } });
    },
    // Stücke [{o, ms, G, GR, lampen, eigen}] – je Serverkachel eines (oder eines aus dem lokalen Bau); gemeinsamer Ursprung = erstes Stück
    setze(stuecke) {
      for (const m of this.netze || []) { this.szene.remove(m); if (m.userData.eigen) m.geometry.dispose(); }
      this.netze = [];
      if (this.lpunkte) { this.lszene.remove(this.lpunkte); this.lpunkte.geometry.dispose(); this.lpunkte = null; }
      if (this.lkegel) { this.lszene.remove(this.lkegel); this.lkegel.geometry.dispose(); this.lkegel = null; }
      stuecke = (stuecke || []).filter(e => e && (e.G || e.GR)); if (!stuecke.length) { this.o = null; return; }
      const o = this.o = stuecke[0].o, s = o.meterInMercatorCoordinateUnits();
      this.uOff.value.set((o.x / s) % 1024, (o.y / s) % 1024);
      if (!this.matR) { this.matR = this.mat.clone(); this.matR.depthWrite = false; this.matR.onBeforeCompile = this.mat.onBeforeCompile; }
      const kopf = [], boden = [], uv = [];
      for (const e of stuecke) {
        const k = e.ms / s, dx = (e.o.x - o.x) / s, dy = (e.o.y - o.y) / s, mm = new THREE.Matrix4().makeTranslation(dx, dy, 0).multiply(new THREE.Matrix4().makeScale(k, k, 1));
        for (const [g, mat, ro] of [[e.GR, this.matR, -1], [e.G, this.mat, 0]]) { if (!g) continue;
          const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.matrix.copy(mm); m.frustumCulled = false; m.renderOrder = ro; m.userData.eigen = !!e.eigen; this.szene.add(m); this.netze.push(m); }
        const L = e.lampen || [];
        for (let i = 0; i < L.length; i += 4) { const x = dx + L[i] * k, y = dy + L[i + 1] * k, z = L[i + 3], r = 7; kopf.push(x, y, L[i + 2]);
          for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { boden.push(x + a * r, y + b * r, z); uv.push((a + 1) / 2, (b + 1) / 2); } }
      }
      if (kopf.length) {
        const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(kopf, 3)); this.lpunkte = new THREE.Points(lg, this.lmat); this.lpunkte.frustumCulled = false; this.lszene.add(this.lpunkte);
        // Lichtkegel auf der Strasse unter jeder Lampe (warm, weich auslaufend)
        const bg = new THREE.BufferGeometry(); bg.setAttribute("position", new THREE.Float32BufferAttribute(boden, 3)); bg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        this.lkegel = new THREE.Mesh(bg, this.kmat); this.lkegel.frustumCulled = false; this.lszene.add(this.lkegel);
      }
    },
    render(gl, args) {
      const map = K.map; if (!this.netze || !this.netze.length || !this.o || map.getZoom() < Z_AB - .2 || !map.getTerrain()) return;
      const s = this.o.meterInMercatorCoordinateUnits(), m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix), l = new THREE.Matrix4().makeTranslation(this.o.x, this.o.y, 0).scale(new THREE.Vector3(s, s, s));
      this.lm.copy(l); this.cam.projectionMatrix = m.multiply(l); this.r.resetState(); this.r.render(this.szene, this.cam);
    },
  };
}

export function strassen3dStarten() {
  const map = K.map; let schicht = null, laedt = false;
  const bereit = async () => { if (!schicht) { if (laedt) return false; laedt = true; await ladeThree(); schicht = ebene3d(); map.addLayer(schicht, VOR_3D()); } return true; };
  const N = neuBau(map, "strassen3d", async () => {
    if (map.getZoom() < Z_AB || !map.getTerrain() || (LOKAL && !W3.quelle)) { if (schicht) { schicht.setze(null); map.triggerRepaint(); } return; }
    if (!(await bereit())) return;
    if (LOKAL) { S3.quelle = "lokal"; const e = await haeppchen(map, bauenLokal(map, W3.quelle)); if (e) e[0].eigen = true; schicht.setze(e); map.triggerRepaint(); return; }
    // vom Server: nötige Kacheln holen, die schon da sind sofort zeigen; jede neu angekommene löst einen neuen (billigen) Aufbau aus
    const L = noetig(map), behalten = new Set(L.map(([x, y]) => x + "/" + y));
    for (const [x, y] of L) kachelHolen(x, y, () => N.zwang());
    aufraeumen(behalten);
    const st = []; let zahl = { strassen: 0, lampen: 0, trottoir: 0, streifen: 0, leitplanken: 0, gehwege: 0 };
    for (const k of behalten) { const e = KACHELN.get(k); if (e && e.st === "da") { st.push(e); if (e.zahl) for (const n in zahl) zahl[n] += e.zahl[n] || 0; } }
    Object.assign(S3, zahl, { n: zahl.strassen }); schicht.setze(st); map.triggerRepaint();
  }, 250, 4, { R: () => umkreis(map), grenzen: [Z_AB, 17, 18] });
  ausstattungHoeren(() => { if (LOKAL) N.zwang(); }); beiRuhe(map, N.bewegt); map.on("terrain", N.zwang);
  map.on("sourcedata", e => { if (LOKAL && W3.quelle && e.sourceId === W3.quelle && e.isSourceLoaded) N.kacheln(); });
  window.__s3 = S3; N.zwang();
}
