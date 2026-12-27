// Dächer, Fenster und Schattenklötze der Häuser – seit 11.12.2026 fertig vom Server (/api/3d/daecher/14/x/y, gebaut mit
// app/geteilt/daecher.mjs aus den swisstopo-Kacheln und dem Gelände). Hier wird nur noch geladen und gezeichnet:
// Dächer (Sattel-, Walm-, Flachdächer mit Kaminen), Fenster am Tag (ab Zoom 15.6) und nachts (lichter.js), Schatten-
// klötze für schatten.js. Die Mauern zeichnet weiterhin die Grundkarte (fill-extrusion «gebaeude-3d», welt3d.js).
// Schnee auf den Dächern rechnet der Shader aus der aktuellen Schneegrenze (schnee.js), die Kachel kennt nur Höhe + Zufall.
import { SCHNEE, UEBERGANG } from "./schnee.js";
import { K } from "./karte.js";
import { ladeThree, szeneMitLicht, gemeinsamerZeichner } from "./drei.js";
import { VOR_3D, TZ } from "./tageszeit.js";
import { lichtAnmelden, fensterAnteil } from "./lichter.js";
import { W3 } from "./welt3d.js";
import { HN } from "./haeuser.js";
import { istHandy, neuBau, beiRuhe, an } from "../util.js";
import { ZD, FENSTER, FENSTER_TAFEL, SCHNEEWEISS, DACH_TAFEL, fensterAuspacken } from "../../../app/geteilt/daecher.mjs";
import { netzeLesen } from "../../../app/geteilt/netze.mjs";
import { hexLin } from "../../../app/geteilt/strassen.mjs";
export { ZD, H_MIN, H_MAX, DACH_ANTEIL, DACH_MIN, DACH_MAX, dachH, FASSADE, huelle, rechteck, einruecken } from "../../../app/geteilt/daecher.mjs";

const DAECHER_V = 1;   // = DAECHER_V in app/kacheln3d_werk.mjs (Kachelformat)
const WEIT = istHandy() ? 1 : 1.5, Z_TAG = 15.6;
// Fenster: höchstens so viele (nächste Kacheln zuerst) – Tagfenster nur im näheren Umkreis
const MAX_TAG = istHandy() ? 5000 : 45000, MAX_NACHT = istHandy() ? 15000 : 120000, R_TAG = istHandy() ? 500 : 1000;   // wie vor dem Umbau (20.11.)
export const DA = { kacheln: 0, laedt: 0, fehler: 0, tag: 0, nacht: 0, v: 0 };
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
const umkreis = map => { const z = map.getZoom(); return (z >= 17 ? 700 : z >= 16 ? 1100 : 1600) * WEIT; };

// ---- Kacheln ----
const KZ = 14, KN = 2 ** KZ, KACHELN = new Map();   // "x/y" → {st, o, ms, dach, sch, tag, nacht, nTag, nNacht, t}
let MAT = null;   // Materialien (nach dem Laden von three.js)
function kachelBauen(x, y, d) {
  const o = new maplibregl.MercatorCoordinate(x / KN, y / KN, 0), e = { st: "da", t: Date.now(), o, ms: o.meterInMercatorCoordinateUnits(), nTag: 0, nNacht: 0 };
  const T = d.kopf.tafel, N = d.netze;
  if (N.dach && N.dach.idx && N.dach.idx.length) {
    const D = N.dach, g = new THREE.BufferGeometry(), col = new Float32Array(D.nv * 3), sn = new Float32Array(D.nv * 2);
    for (let i = 0; i < D.nv; i++) { const c = T[D.mk.c[i]] || T[0]; col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; sn[i * 2] = D.mk.s[i]; sn[i * 2 + 1] = D.mk.m[i]; }
    g.setAttribute("position", new THREE.BufferAttribute(D.pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(D.mk.n, 3, true));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setAttribute("schnee", new THREE.BufferAttribute(sn, 2)); g.setIndex(new THREE.BufferAttribute(D.idx, 1));
    e.dach = g;
  }
  if (N.sch && N.sch.idx && N.sch.idx.length) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(N.sch.pos, 3)); g.setIndex(new THREE.BufferAttribute(N.sch.idx, 1)); e.sch = g; }
  if (N.waende && N.waende.nv) {
    const F = fensterAuspacken(N.waende);
    const inst = (basis, A, n) => { const g = new THREE.InstancedBufferGeometry(); g.index = basis.index; for (const k in basis.attributes) g.setAttribute(k, basis.attributes[k]);
      const ib = new THREE.InstancedInterleavedBuffer(A, 10, 1); g.setAttribute("iA", new THREE.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute("iB", new THREE.InterleavedBufferAttribute(ib, 4, 4)); g.setAttribute("iC", new THREE.InterleavedBufferAttribute(ib, 2, 8));
      g.instanceCount = n; return g; };
    // iA = (x, y, z, ux), iB = (uy, nx, ny, w), iC = (Glas bzw. r, Laden bzw. Licht)
    if (F.nTag) { e.tag = inst(MAT.tagBasis, F.tag, F.nTag); e.nTag = F.nTag; }
    if (F.nNacht) { e.nacht = inst(MAT.nachtBasis, F.nacht, F.nNacht); e.nNacht = F.nNacht; }
  }
  e.zahl = d.kopf.zahl; return e;
}
function kachelHolen(x, y, fertig) {
  const k = x + "/" + y, alt = KACHELN.get(k); if (alt && (alt.st !== "fehler" || Date.now() - alt.t < 15000)) return;
  KACHELN.set(k, { st: "laedt", t: Date.now() }); DA.laedt++;
  fetch("/api/3d/daecher/" + KZ + "/" + x + "/" + y + "?v=" + DAECHER_V).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status))
    .then(buf => { KACHELN.set(k, kachelBauen(x, y, netzeLesen(buf))); DA.kacheln++; fertig(); })
    .catch(e => { KACHELN.set(k, { st: "fehler", t: Date.now() }); DA.fehler++; if (e === 503) setTimeout(fertig, 16000); if (!(typeof e === "number")) console.error("Dachkachel", k, e); })
    .finally(() => DA.laedt--);
}
const weg = e => { for (const n of ["dach", "sch", "tag", "nacht"]) if (e[n]) e[n].dispose(); };
function aufraeumen(behalten) {
  if (KACHELN.size <= 48) return;
  const L = [...KACHELN.entries()].filter(([k]) => !behalten.has(k)).sort((a, b) => a[1].t - b[1].t);
  for (const [k, v] of L.slice(0, KACHELN.size - 48)) { weg(v); KACHELN.delete(k); }
}

// ---- Materialien ----
function materialien() {
  const schneeU = { uLinie: { value: 99999 }, uUeb: { value: UEBERGANG }, uWeiss: { value: new THREE.Color().fromArray(hexLin(SCHNEEWEISS)) } };
  // polygonOffset: Dächer und Fenster liegen genau auf bzw. wenige cm vor den Mauern von MapLibre (fill-extrusion). Aus 1–2 km
  // Entfernung reicht die Tiefengenauigkeit dafür nicht → Dächer und Fenster «kämpften» mit den Mauern und flackerten
  // (gemeldet 12.12.2026, Brave). Mit dem Versatz gewinnen sie den Tiefentest immer.
  const VERSATZ = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }, VERSATZ_F = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 };
  const dach = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...VERSATZ });
  dach.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, schneeU);
    // Normalen sind nach aussen/oben gerechnet → nicht nach Blickseite umdrehen (y nach Süden kehrt den Umlaufsinn um)
    sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"));
    // Schnee wie schnee.js schneeAnteil(): u = (Höhe − Linie + Ü/2)/Ü + (Zufall − ½)/2, Deckung 92 %
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 schnee; uniform float uLinie; uniform float uUeb; uniform vec3 uWeiss;")
      .replace("#include <color_vertex>", `#include <color_vertex>
if (schnee.x > 0.5) { float zf = (schnee.x - 1.0) / 254.0; float u = clamp((schnee.y - uLinie + uUeb * 0.5) / uUeb + (zf - 0.5) * 0.5, 0.0, 1.0); vColor.rgb = mix(vColor.rgb, uWeiss, u * 0.92); }`);
  };
  // Fenster am Tag: je Fenster Rahmen, Glas und (bei Wohnhäusern) zwei Läden; Grundform in (a, b, t) mit Lage längs s = a·w/2 + b,
  // q = (Abstand vor der Mauer, Teil 0 Rahmen / 1 Glas / 2 Laden)
  const f = FENSTER, p = [], q = [], idx = [];
  const rechteck = (a0, b0, a1, b1, t0, t1, ab, teil) => { const i = p.length / 3; for (const [a, b, t] of [[a0, b0, t0], [a1, b1, t0], [a1, b1, t1], [a0, b0, t1]]) { p.push(a, b, t); q.push(ab, teil); } idx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  rechteck(-1, -f.rahmen, 1, f.rahmen, -f.rahmen, f.hoehe + f.rahmen, f.abRahmen, 0);
  rechteck(-1, 0, 1, 0, 0, f.hoehe, f.abGlas, 1);
  rechteck(-2, -f.laden, -1, -f.laden, -.05, f.hoehe + .05, f.abLaden, 2);
  rechteck(1, f.laden, 2, f.laden, -.05, f.hoehe + .05, f.abLaden, 2);
  const tagBasis = new THREE.BufferGeometry(); tagBasis.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); tagBasis.setAttribute("q", new THREE.Float32BufferAttribute(q, 2)); tagBasis.setIndex(idx);
  const farben = L => L.map(i => new THREE.Color().fromArray(FT[i]));
  const FT = MAT_TAFEL;
  const tag = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...VERSATZ_F });
  tag.onBeforeCompile = sh => {
    sh.uniforms.uGlas = { value: farben(FENSTER_TAFEL.glas) }; sh.uniforms.uLaden = { value: farben(FENSTER_TAFEL.laden) }; sh.uniforms.uRahmen = { value: new THREE.Color().fromArray(FT[FENSTER_TAFEL.rahmen]) };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>
attribute vec2 q; attribute vec4 iA; attribute vec4 iB; attribute vec2 iC; uniform vec3 uGlas[${FENSTER_TAFEL.glas.length}]; uniform vec3 uLaden[${FENSTER_TAFEL.laden.length}]; uniform vec3 uRahmen; varying vec3 vFarbe;`)
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3(iB.y, iB.z, 0.0);")
      .replace("#include <begin_vertex>", `float s = position.x * iB.w * 0.5 + position.y; vec3 transformed = vec3(iA.x + iA.w * s + iB.y * q.x, iA.y + iB.x * s + iB.z * q.x, iA.z + position.z);
if (q.y > 1.5 && iC.y < -0.5) transformed = iA.xyz;   // keine Läden: Fläche auf einen Punkt
vFarbe = q.y < 0.5 ? uRahmen : q.y < 1.5 ? uGlas[int(iC.x + 0.5)] : uLaden[int(max(iC.y, 0.0) + 0.5)];`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vFarbe;").replace("#include <color_fragment>", "diffuseColor.rgb = vFarbe;")
      .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"));
  };
  // Fenster nachts: Rechteck 12 cm vor der Mauer; brennt, wenn der Zufallswert unter dem Anteil der Uhrzeit liegt
  const nachtBasis = new THREE.BufferGeometry(); nachtBasis.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 0, f.hoehe, -1, 0, f.hoehe], 3)); nachtBasis.setIndex([0, 1, 2, 0, 2, 3]);
  const nacht = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...VERSATZ_F,
    uniforms: { uNacht: { value: 0 }, uAnteil: { value: .3 }, uLicht: { value: farben(FENSTER_TAFEL.licht) } },
    vertexShader: `attribute vec4 iA; attribute vec4 iB; attribute vec2 iC; uniform vec3 uLicht[${FENSTER_TAFEL.licht.length}]; varying float vR; varying vec3 vC;
void main(){ float s = position.x * iB.w * 0.5; vec3 p = vec3(iA.x + iA.w * s + iB.y * ${f.abLicht.toFixed(2)}, iA.y + iB.x * s + iB.z * ${f.abLicht.toFixed(2)}, iA.z + position.z);
vR = iC.x; vC = uLicht[int(iC.y + 0.5)]; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: "uniform float uNacht; uniform float uAnteil; varying float vR; varying vec3 vC; void main(){ if (vR > uAnteil) discard; gl_FragColor = vec4(vC, uNacht); }" });
  return { dach, tag, nacht, tagBasis, nachtBasis, schneeU };
}
const MAT_TAFEL = DACH_TAFEL;   // lineare Farben (gleiche Tafel wie die Kacheln dieser Fassung)

// ---- Ebene ----
const SCH = { szene: null, anker: null, ams: 1, v: 0 };   // Schattenklötze für schatten.js
function schicht() {
  return {
    id: "daecher3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.cam = new THREE.Camera(); this.szene = szeneMitLicht(); this.r = gemeinsamerZeichner(m, gl);
      this.fensterSzene = new THREE.Scene(); this.fensterM = new THREE.Matrix4(); this.netze = []; this.o = null;
      SCH.szene = new THREE.Scene();
      lichtAnmelden({ aktiv: () => !HN.aktiv && !!this.o && this.fensterSzene.children.length > 0 && K.map.getZoom() >= ZD - .2 && W3.gebaeudeAn, szene: this.fensterSzene, matrix: this.fensterM,
        nacht: v => { if (MAT) { MAT.nacht.uniforms.uNacht.value = v; MAT.nacht.uniforms.uAnteil.value = fensterAnteil(); } } });
    },
    // Kacheln [e] (nächste zuerst) zeigen; gemeinsamer Ursprung = erste
    setze(L, tagAn) {
      for (const sz of [this.szene, this.fensterSzene, SCH.szene]) for (const c of [...sz.children]) if (c.isMesh) sz.remove(c);
      if (!L.length) { this.o = null; SCH.anker = null; SCH.v++; return; }
      const o = this.o = L[0].o, s = o.meterInMercatorCoordinateUnits(); let nT = 0, nN = 0;
      for (const e of L) {
        const k = e.ms / s, mm = new THREE.Matrix4().makeTranslation((e.o.x - o.x) / s, (e.o.y - o.y) / s, 0).multiply(new THREE.Matrix4().makeScale(k, k, 1));
        const dazu = (sz, g, mat) => { const x = new THREE.Mesh(g, mat); x.matrixAutoUpdate = false; x.matrix.copy(mm); x.frustumCulled = false; sz.add(x); };
        if (e.dach) dazu(this.szene, e.dach, MAT.dach);
        if (e.tag && tagAn && e.nah && nT + e.nTag <= MAX_TAG) { dazu(this.szene, e.tag, MAT.tag); nT += e.nTag; }
        if (e.nacht && nN + e.nNacht <= MAX_NACHT) { dazu(this.fensterSzene, e.nacht, MAT.nacht); nN += e.nNacht; }
        if (e.sch) dazu(SCH.szene, e.sch, MAT.dach);   // nie null: three.js bricht sonst ab (auch mit overrideMaterial), das Kartenbild fiel aus
      }
      DA.tag = nT; DA.nacht = nN; SCH.anker = o; SCH.ams = s; SCH.v++;
    },
    render(gl, args) {
      const map = K.map; if (!this.o || HN.aktiv || !W3.gebaeudeAn || map.getZoom() < ZD - .2) return;
      const s = this.o.meterInMercatorCoordinateUnits(), mm = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix), lm = new THREE.Matrix4().makeTranslation(this.o.x, this.o.y, 0).scale(new THREE.Vector3(s, s, s));
      this.fensterM.copy(lm); this.cam.projectionMatrix = mm.multiply(lm); this.r.resetState(); this.r.render(this.szene, this.cam);
    },
  };
}
export function daecherStarten() {
  const map = K.map; let ebene = null, laedt = false;
  const schnee = () => { if (MAT) MAT.schneeU.uLinie.value = SCHNEE.an ? SCHNEE.linie : 99999; };
  const N = neuBau(map, "daecher", async () => {
    if (!W3.gebaeudeAn || map.getZoom() < ZD) { if (ebene) { ebene.setze([]); map.triggerRepaint(); } return; }
    if (!ebene) { if (laedt) return; laedt = true; await ladeThree(); try { MAT = null; ebene = schicht(); map.addLayer(ebene, VOR_3D()); } catch (e) { console.error(e); return; } }
    // nötige Kacheln (Umkreis um die Bildmitte), nächste zuerst
    const c = mc(map.getCenter()), msC = c.meterInMercatorCoordinateUnits(), R = umkreis(map), r = R * msC, L = [];
    for (let x = Math.floor((c.x - r) * KN); x <= Math.floor((c.x + r) * KN); x++) for (let y = Math.floor((c.y - r) * KN); y <= Math.floor((c.y + r) * KN); y++) {
      const dx = Math.max(x / KN - c.x, 0, c.x - (x + 1) / KN), dy = Math.max(y / KN - c.y, 0, c.y - (y + 1) / KN), d = Math.hypot(dx, dy) / msC; if (d <= R) L.push({ x, y, d }); }
    L.sort((a, b) => a.d - b.d);
    if (!MAT) { MAT = materialien(); schnee(); }
    for (const { x, y } of L) kachelHolen(x, y, () => zeigen());
    aufraeumen(new Set(L.map(e => e.x + "/" + e.y)));
    for (const e of L) { const k = KACHELN.get(e.x + "/" + e.y); if (k && k.st === "da") k.nah = e.d <= R_TAG; }
    noetig = L; zeigen();
  }, 150, 0, { R: () => umkreis(map) / 2, grenzen: [ZD, Z_TAG, 16, 17] });   // Vorrang 0: kostet fast nichts mehr (Kacheln vom Server)
  // Neue Kacheln nicht alle auf einmal zeigen: jede wird beim ersten Zeichnen auf die Grafikkarte geladen (gemessen
  // 0,12–0,19 s pro Bild, wenn mehrere gleichzeitig kamen). Darum höchstens eine neue Kachel je ~2 Bilder, nächste zuerst.
  let noetig = [], wartet = false;
  const zeigen = () => {
    if (!ebene) return; let neu = 0;
    const da = []; for (const e of noetig) { const k = KACHELN.get(e.x + "/" + e.y); if (!k || k.st !== "da") continue; if (!k.gezeigt) { if (neu) continue; k.gezeigt = true; neu++; } da.push(k); }
    // Tagfenster nur bei Tag (nachts leuchten die Nachtfenster, die Tagfenster sind dann ohnehin fast schwarz)
    ebene.setze(da, map.getZoom() >= Z_TAG && TZ.nacht < .6); map.triggerRepaint();
    if (noetig.some(e => { const k = KACHELN.get(e.x + "/" + e.y); return k && k.st === "da" && !k.gezeigt; }) && !wartet) { wartet = true; map.once("render", () => setTimeout(() => { wartet = false; zeigen(); }, 30)); }
  };
  an("schnee", () => { schnee(); map.triggerRepaint(); });
  // Tag ↔ Nacht: Tagfenster ein-/ausblenden, ohne auf das nächste Verschieben zu warten
  let warNacht = TZ.nacht >= .6; setInterval(() => { const n = TZ.nacht >= .6; if (n !== warNacht) { warNacht = n; zeigen(); } }, 5000);
  beiRuhe(map, N.bewegt); map.on("terrain", N.zwang);
  window.__da = DA; N.zwang();
}
// Schattenklötze (Grundriss × Höhe) der geladenen Kacheln: Szene mit je Kachel einem Netz, Lage relativ zu anker
export const schattenHaeuser = () => SCH;
// nur für Prüfungen ohne Karte (Headless-Browser)
export const _pruef = { materialien: () => (MAT = materialien()), kachelBauen, schicht };
