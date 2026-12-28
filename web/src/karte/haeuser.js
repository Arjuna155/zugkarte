// Echte Gebäude von swisstopo (27.12.2026, seit 28.12.2026 für alle auf Computern): ganze Schweiz. ?haeuser=alt zeigt die früheren Klötze, ?haeuser=neu schaltet sie auch auf dem Handy ein. Kacheln fertig
// vom Server (/api/3d/haeuser bzw. haeuserfern, app/haeuser_bau.mjs). Ersetzt dort die Klötze der Grundkarte
// (fill-extrusion «gebaeude-3d») samt Dächern, Fenstern und Schattenklötzen aus daecher.js.
// Fenster, Türen, Läden, Sockel malt der Shader auf die Mauern (keine einzelnen Fenster-Objekte). Schatten fallen auch auf
// Mauern und Dächer (Schattenkarte von schatten.js). Nachts zeichnet lichter.js dasselbe Netz nochmals, nur die brennenden Fenster.
import { K } from "./karte.js";
import { ladeThree, szeneMitLicht, gemeinsamerZeichner, SCHATTEN, LICHT } from "./drei.js";
import { VOR_3D } from "./tageszeit.js";
import { SCHNEE, UEBERGANG } from "./schnee.js";
import { lichtAnmelden, fensterAnteil } from "./lichter.js";
import { neuBau, beiRuhe, an, istHandy } from "../util.js";
import { netzeLesen } from "../../../app/geteilt/netze.mjs";
import { hexLin } from "../../../app/geteilt/strassen.mjs";

const HAEUSER_V = 4;   // = HAEUSER_V in app/kacheln3d_werk.mjs
const ZH = 14.2, Z_NAH = 15.4, R_NAH = 420, KZ = 14, KN = 2 ** KZ;
// an: eingeschaltet (Handy vorerst nicht: Kacheln bis 7 MB, dort nie geprüft); aktiv: gerade gezeichnet (dann sind die alten Häuser aus); sch: Netze für die Schattenkarte
export const HN = { an: typeof location !== "undefined" && (/[?&]haeuser=neu/.test(location.search) || (!/[?&]haeuser=alt/.test(location.search) && !istHandy())), aktiv: false, sch: { szene: null, anker: null, ams: 1 }, kacheln: 0, laedt: 0, fehler: 0, dreiecke: 0 };
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
const umkreis = map => map.getZoom() >= 16 ? 2200 : 3000;
const KACHELN = new Map();   // "art/x/y" → {st, t, o, ms, g, n}
const LADEN = ["#4f6b4a", "#5d7550", "#6f7f86", "#7f4f36", "#4f6474", "#8a4436"];

function kachelBauen(x, y, d) {
  const o = new maplibregl.MercatorCoordinate(x / KN, y / KN, 0), e = { st: "da", t: Date.now(), o, ms: o.meterInMercatorCoordinateUnits(), n: 0, g: null }, N = d.netze.haus, T = d.kopf.tafel;
  if (!N || !N.idx || !N.idx.length) return e;
  const g = new THREE.BufferGeometry(), n = N.nv, M = N.mk, col = new Uint8Array(n * 4), wa = new Float32Array(n * 4), ex = new Uint8Array(n * 4);
  const srgb = T.map(c => c.map(v => Math.round(255 * Math.sqrt(v))));   // Farbe als Wurzel in 8 Bit (Shader quadriert)
  for (let i = 0; i < n; i++) {
    const c = srgb[M.c[i]] || srgb[0]; col[i * 4] = c[0]; col[i * 4 + 1] = c[1]; col[i * 4 + 2] = c[2]; col[i * 4 + 3] = 255;
    wa[i * 4] = M.u[i] / 100; wa[i * 4 + 1] = N.pos[i * 3 + 2] - M.b[i] / 100; wa[i * 4 + 2] = M.w[i] / 100; wa[i * 4 + 3] = M.h[i] / 100;
    ex[i * 4] = M.a[i]; ex[i * 4 + 1] = M.s[i] & 7; ex[i * 4 + 2] = M.r[i]; ex[i * 4 + 3] = M.s[i] >> 3;
  }
  g.setAttribute("position", new THREE.BufferAttribute(N.pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(M.n, 3, true));
  g.setAttribute("farbe", new THREE.BufferAttribute(col, 4, true)); g.setAttribute("wa", new THREE.BufferAttribute(wa, 4)); g.setAttribute("ex", new THREE.BufferAttribute(ex, 4)); g.setIndex(new THREE.BufferAttribute(N.idx, 1));
  // 16 Felder: je Feld eine Geometrie, die sich die Ecken teilt (nur Bereich und Umkugel sind eigen)
  e.f = d.kopf.felder.map(([von, zahl]) => { if (!zahl) return null; const f = new THREE.BufferGeometry(); for (const k in g.attributes) f.setAttribute(k, g.attributes[k]); f.setIndex(g.index); f.setDrawRange(von, zahl);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = von; i < von + zahl; i++) for (let k = 0, v = N.idx[i] * 3; k < 3; k++) { const w = N.pos[v + k]; if (w < lo[k]) lo[k] = w; if (w > hi[k]) hi[k] = w; }
    f.boundingSphere = new THREE.Sphere(new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2); f.userData.n = zahl / 3; return f; });
  e.g = g; e.n = N.idx.length / 3; return e;
}
function holen(art, x, y, fertig) {
  const k = art + "/" + x + "/" + y, alt = KACHELN.get(k); if (alt && (alt.st !== "fehler" || Date.now() - alt.t < 15000)) return;
  KACHELN.set(k, { st: "laedt", t: Date.now() }); HN.laedt++;
  fetch("/api/3d/" + art + "/" + KZ + "/" + x + "/" + y + "?v=" + HAEUSER_V).then(r => r.ok ? r.arrayBuffer() : r.status === 404 ? null : Promise.reject(r.status))
    .then(b => { KACHELN.set(k, b ? kachelBauen(x, y, netzeLesen(b)) : { st: "da", t: Date.now(), g: null, n: 0 }); HN.kacheln++; fertig(); })
    .catch(e => { KACHELN.set(k, { st: "fehler", t: Date.now() }); HN.fehler++; setTimeout(fertig, 0); if (e === 503) setTimeout(fertig, 16000, true); else if (typeof e !== "number") console.error("Hauskachel", k, e); })
    .finally(() => HN.laedt--);
}
function aufraeumen(behalten) {
  if (KACHELN.size <= 50) return;
  for (const [k, v] of [...KACHELN.entries()].filter(([k, v]) => !behalten.has(k) && v.st !== "laedt").sort((a, b) => a[1].t - b[1].t).slice(0, KACHELN.size - 50)) { if (v.g) { v.g.dispose(); for (const f of v.f) if (f) f.dispose(); } KACHELN.delete(k); }
}

// ---- Material ----
// Fassade: c = Farbe, licht = Anteil brennendes Fenster. vW = (Lage auf der Mauer, Höhe über Boden, Mauerbreite, Traufhöhe),
// vE = (Fläche: 1 Mauer, 2 Schrägdach, 3 Flachdach, 4 Turmhelm; Stil: 0 Haus, 1 Geschäftshaus, 2 Kirche, 3 offen, 4 Holzhaus; Zufall; Laden 0 = keine)
const KOPF_V = "attribute vec4 farbe; attribute vec4 wa; attribute vec4 ex; varying vec4 vW; flat varying vec4 vE; varying vec3 vP; varying vec3 vC;";
const SETZ_V = "vW = wa; vE = ex; vP = position; vC = farbe.rgb * farbe.rgb;";
const FASSADE = `varying vec4 vW; flat varying vec4 vE; varying vec3 vP; varying vec3 vC; uniform vec3 uLad[6]; uniform float uAnteil;
float zf(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float kante(float d, float w){ return clamp(d / max(w, 1e-4) + .5, 0., 1.); }
float kasten(vec2 p, vec2 h, vec2 w){ return kante(h.x - abs(p.x), w.x) * kante(h.y - abs(p.y), w.y); }
vec3 fassade(out float licht){
  vec3 c = vC; licht = 0.; float art = vE.x, stil = vE.y, sam = vE.z; bool holz = stil > 3.5; if (holz) stil = 0.;
  if (art < 1.5) {
    float u = vW.x, h = vW.y, W = vW.z, H = vW.w; vec2 fw = vec2(max(fwidth(u), 1e-3), max(fwidth(h), 1e-3)); float nah = 1. - smoothstep(.35, 1.1, max(fw.x, fw.y));
    if (holz) {   // Holzhaus: verputztes Erdgeschoss, darüber Bretter
      float br = fract(h * 5.), bw = fwidth(h * 5.); vec3 hz = c * mix(1., .80 + .28 * smoothstep(0., .25, br), 1. - smoothstep(.3, .9, bw)) * (.93 + .14 * zf(vec3(floor(h * 5.), sam, 1.)) * (1. - smoothstep(.3, .9, bw)));
      c = mix(vec3(.80, .77, .70), hz, kante(h - 3.1, fw.y)); }
    c *= mix(.80, 1., smoothstep(-.5, 7., h));   // Mauerfuss dunkler
    if (stil < 1.5 && H > 2.4) {
      float EG = stil > .5 ? 4.2 : 3.4, ST = stil > .5 ? 3.5 : 2.95, zb = stil > .5 ? 2.5 : 2.75, n = max(1., floor((W - .5) / zb)), B = W / n, sp = floor(u / B), x = (fract(u / B) - .5) * B;
      float reihe = h < EG ? 0. : 1. + floor((h - EG) / ST), y0 = h < EG ? 0. : EG + (reihe - 1.) * ST, hh = h < EG ? EG : ST, y = h - y0; bool frei = y0 + hh <= H + .35 && h > 0.;
      c = mix(c, c * .72, kante(.75 - h, fw.y) * step(0., h) * .8);
      c = mix(c, c * 1.10 + .02, kante(.10 - abs(h - EG + .05), fw.y) * nah);
      if (frei && sp >= 0. && sp < n) {
        vec2 g = stil > .5 ? vec2(.86, 1.12) : vec2(.52, .78); float my = stil > .5 ? 1.85 : 1.72;
        if (reihe < .5) { g = stil > .5 ? vec2(B * .42, 1.45) : vec2(.62, .95); my = stil > .5 ? 1.95 : 1.75; }
        float z = zf(vec3(sp, reihe, sam)); vec2 q = vec2(x, y - my); bool tuer = reihe < .5 && sp == floor(n * .5) && stil < .5 && W > 6.; if (tuer) { g = vec2(.62, 1.25); q.y = y - 1.25; }
        float ra = kasten(q, g + .13, fw), gl = kasten(q, g, fw), spr = stil > .5 ? 0. : max(1. - kante(abs(q.x) - .035, fw.x), 1. - kante(abs(q.y - g.y * .35) - .03, fw.y)) * .9;
        vec3 glas = tuer ? vec3(.12, .07, .045) : mix(vec3(.055, .075, .10), vec3(.20, .27, .34), clamp((q.y + g.y) / (2. * g.y), 0., 1.) * .75 + .25 * z);
        if (vE.w > .5 && reihe > .5) { float l = kasten(vec2(abs(q.x) - (g.x + .42), q.y), vec2(.27, g.y + .04), fw); c = mix(c, uLad[int(vE.w - .5)] * (.88 + .12 * step(.5, fract(y * 7.))), l); }
        c = mix(c, vec3(.80, .78, .73), ra * (1. - gl)); c = mix(c, tuer ? glas : mix(glas, vec3(.72, .70, .66), spr * nah), gl);
        c = mix(c, c * .6, kasten(q - vec2(0., g.y - .09), vec2(g.x, .09), fw) * nah);
        if (z < uAnteil && !tuer) licht = gl * (.55 + .45 * zf(vec3(reihe, sp, 3.)));
      }
    } else if (stil > 1.5 && stil < 2.5 && H > 7.) {
      float n = max(1., floor(W / 4.6)), B = W / n, x = (fract(u / B) - .5) * B, y = h - min(H * .55, H - 3.2), hg = min(H * .26, 4.2), bog = hg - x * x * 1.1;
      float f = kante(.62 - abs(x), fw.x) * kante(bog - y, fw.y) * kante(y + hg, fw.y), r = kante(.85 - abs(x), fw.x) * kante(bog + .25 - y, fw.y) * kante(y + hg + .2, fw.y);
      c = mix(c, c * 1.13, r); c = mix(c, vec3(.07, .08, .11), f); licht = f * .5 * step(sam, 120.);
    }
  } else if (art < 2.5) { float t = vP.z * 2.6, w = fwidth(t); c *= mix(1., .93 + .10 * fract(t), 1. - smoothstep(.3, .9, w)); }
  return c;
}`;
let MAT = null;
function materialien() {
  const U = { uLad: { value: LADEN.map(h => new THREE.Color().fromArray(hexLin(h))) }, uAnteil: { value: 0 }, uSK: { value: null }, uSL: { value: new THREE.Matrix4() }, uSt: { value: 0 }, uTx: { value: 1 / 4096 }, uSX: { value: new THREE.Vector3() }, uSY: { value: new THREE.Vector3() }, uSZ: { value: new THREE.Vector3() }, uSM: { value: .4 }, uSo: { value: new THREE.Vector3(0, 0, 1) }, uLinie: { value: 99999 }, uUeb: { value: UEBERGANG } };
  
  const haus = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  haus.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + KOPF_V + "\nuniform mat4 uSL; varying vec4 vS;").replace("#include <begin_vertex>", "#include <begin_vertex>\n" + SETZ_V + " vS = uSL * modelMatrix * vec4(position, 1.0);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + FASSADE + "\nuniform sampler2D uSK; uniform float uSt; uniform float uTx; uniform vec3 uSX; uniform vec3 uSY; uniform vec3 uSZ; uniform float uSM; uniform vec3 uSo; uniform float uLinie; uniform float uUeb; varying vec4 vS;")
      .replace("#include <color_fragment>", "float licht; diffuseColor.rgb = fassade(licht);")
      // Dächer tragen keine Normale (0): aus der Fläche rechnen, nach oben gerichtet; Mauern haben ihre Normale nach aussen
      .replace("#include <normal_fragment_begin>", `vec3 nF = vNormal; if (vE.x > 1.5) { nF = normalize(cross(dFdx(vP), dFdy(vP))); if (nF.z < 0.) nF = -nF; } vec3 normal = normalize(nF); vec3 nonPerturbedNormal = normal;
if (vE.x > 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .89, .93), .92 * smoothstep(.35, .7, normal.z) * clamp((vP.z / 1.3 - uLinie + uUeb * .5) / uUeb + (vE.z / 255. - .5) * .5, 0., 1.));`)
      .replace("#include <opaque_fragment>", `if (uSt > .01) { vec3 p = vS.xyz * .5 + .5; float nl = dot(normal, uSo);
  if (p.x > 0. && p.y > 0. && p.x < 1. && p.y < 1. && nl > 0.) { float s = 0.;
    // Tiefe der Fläche an jedem Abfragepunkt aus ihrer Neigung zur Sonne rechnen (sonst beschattet sich die Fläche selbst → Streifen)
    vec3 ln = vec3(dot(uSX, normal), dot(uSY, normal), min(dot(uSZ, normal), -.06)); vec2 gr = -ln.xy / ln.z * uSM; float vs = (abs(gr.x) + abs(gr.y)) * .75 * uTx + .00012;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) { vec2 v = vec2(float(i), float(j)) * uTx; s += p.z + dot(gr, v) - vs > unpackRGBAToDepth(texture2D(uSK, p.xy + v)) ? 1. : 0.; }
    outgoingLight *= 1. - uSt * s / 9. * smoothstep(0., .3, nl) * (1. - smoothstep(.82, 1., max(abs(vS.x), abs(vS.y)))); } }
#include <opaque_fragment>`);
  };
  haus.customProgramCacheKey = () => "haeuser3";
  const nacht = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, uniforms: { uLad: U.uLad, uAnteil: U.uAnteil, uNacht: { value: 0 } },
    vertexShader: KOPF_V + "void main(){ " + SETZ_V + " gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: FASSADE + "\nuniform float uNacht; void main(){ if (vE.x > 1.5) discard; float l; fassade(l); if (l < .02) discard; gl_FragColor = vec4(1., .80, .50, l * uNacht); }" });
  const leer = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); leer.needsUpdate = true; U.uSK.value = leer;
  return { U, haus, nacht, leer };
}

function schicht() {
  return {
    id: "haeuser3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.cam = new THREE.Camera(); this.szene = szeneMitLicht(); this.r = gemeinsamerZeichner(m, gl); this.licht = new THREE.Scene(); this.lm = new THREE.Matrix4(); this.o = null; HN.sch.szene = new THREE.Scene();
      lichtAnmelden({ aktiv: () => HN.aktiv && !!this.o, szene: this.licht, matrix: this.lm, nacht: v => { MAT.nacht.uniforms.uNacht.value = v; MAT.U.uAnteil.value = fensterAnteil(); } });
    },
    setze(L) {
      for (const sz of [this.szene, this.licht, HN.sch.szene]) for (const c of [...sz.children]) if (c.isMesh) sz.remove(c);
      L = L.filter(p => p.e.g); if (!L.length) { this.o = null; HN.sch.anker = null; return; }
      const o = this.o = L[0].e.o, s = o.meterInMercatorCoordinateUnits(); HN.dreiecke = 0;
      for (const { e, felder } of L) { const k = e.ms / s, mm = new THREE.Matrix4().makeTranslation((e.o.x - o.x) / s, (e.o.y - o.y) / s, 0).multiply(new THREE.Matrix4().makeScale(k, k, 1)); 
        for (const i of felder) { const f = e.f[i]; if (!f) continue; HN.dreiecke += f.userData.n; for (const [sz, mat] of [[this.szene, MAT.haus], [this.licht, MAT.nacht], [HN.sch.szene, MAT.haus]]) { const x = new THREE.Mesh(f, mat); x.matrixAutoUpdate = false; x.matrix.copy(mm); x.frustumCulled = true; sz.add(x); } } }
      HN.sch.anker = o; HN.sch.ams = s;
    },
    render(gl, args) {
      if (!this.o || !HN.aktiv) return; const s = this.o.meterInMercatorCoordinateUnits(), lm = new THREE.Matrix4().makeTranslation(this.o.x, this.o.y, 0).scale(new THREE.Vector3(s, s, s)), S = SCHATTEN.schicht, U = MAT.U;
      if (S && S.bereit && S.rt) { U.uSK.value = S.rt.texture; U.uSL.value.multiplyMatrices(S.lvp, lm); U.uSt.value = S.uSt.value; const m = U.uSL.value.elements, a = U.uSX.value.set(m[0], m[4], m[8]), b = U.uSY.value.set(m[1], m[5], m[9]), c = U.uSZ.value.set(m[2], m[6], m[10]); U.uSM.value = c.length() / a.length(); a.normalize(); b.normalize(); c.normalize(); U.uTx.value = S.uT.value; U.uSo.value.set(...LICHT.dir).normalize(); } else { U.uSK.value = MAT.leer; U.uSt.value = 0; }
      this.lm.copy(lm); this.cam.projectionMatrix = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix).multiply(lm); this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert(); this.r.resetState(); this.r.render(this.szene, this.cam);
    },
  };
}

export function haeuserStarten() {
  if (!HN.an) return; const map = K.map; let ebene = null, noetig = [], wartet = false; window.__hn = HN;
  // alte Häuser aus-/einblenden (daecher.js, lichter und schatten.js fragen HN.aktiv)
  const schalten = a => { if (HN.aktiv === a) return; HN.aktiv = a; if (map.getLayer("gebaeude-3d")) map.setLayoutProperty("gebaeude-3d", "visibility", a ? "none" : "visible"); map.triggerRepaint(); };
  const schnee = () => { if (MAT) MAT.U.uLinie.value = SCHNEE.an ? SCHNEE.linie : 99999; };
  // Je Feld (~410 m) die feine Fassung, wenn es nah genug und geladen ist, sonst die einfache. Neue Kacheln kommen
  // nacheinander auf die Grafikkarte (je ~2 Bilder eine).
  const zeigen = () => {
    if (!ebene) return; const L = []; let neu = 0, fertig = true; const c = mc(map.getCenter()), ms = c.meterInMercatorCoordinateUnits(), ALLE = Array.from({ length: 16 }, (_, i) => i);
    const bereit = k => { if (!k || k.st !== "da") return null; if (k.g && !k.gezeigt) { if (neu) { wartetNoch(); return null; } k.gezeigt = true; neu++; } k.t = Date.now(); return k; };
    for (const e of noetig) {
      const f = bereit(KACHELN.get("haeuserfern/" + e.x + "/" + e.y)); if (!f) { fertig = false; continue; }
      const h = e.nah ? bereit(KACHELN.get("haeuser/" + e.x + "/" + e.y)) : null; if (!h || !h.g) { L.push({ e: f, felder: ALLE }); continue; }
      const nah = i => { const x0 = (e.x + (i & 3) / 4) / KN, y0 = (e.y + (i >> 2) / 4) / KN, q = 1 / KN / 4; return Math.hypot(Math.max(x0 - c.x, 0, c.x - x0 - q), Math.max(y0 - c.y, 0, c.y - y0 - q)) / ms <= R_NAH; };
      L.push({ e: h, felder: ALLE.filter(nah) }, { e: f, felder: ALLE.filter(i => !nah(i)) });
    }
    // Kachel in der Bildmitte nicht ladbar (Server weg) → frühere Häuser statt leerer Boden
    const weg = noetig.length > 0 && (KACHELN.get("haeuserfern/" + noetig[0].x + "/" + noetig[0].y) || {}).st === "fehler";
    ebene.setze(weg ? [] : L); schalten(!weg && noetig.length > 0 && (fertig || HN.aktiv)); map.triggerRepaint();
  };
  const wartetNoch = () => { if (wartet) return; wartet = true; setTimeout(() => { wartet = false; zeigen(); }, 60); };
  const N = neuBau(map, "haeuser", async () => {
    const m = mc(map.getCenter()), drin = map.getZoom() >= ZH;
    if (!drin) { noetig = []; if (ebene) ebene.setze([]); schalten(false); return; }
    await ladeThree(); if (!MAT) { MAT = materialien(); schnee(); } if (!ebene) { ebene = schicht(); map.addLayer(ebene, VOR_3D()); }
    const ms = m.meterInMercatorCoordinateUnits(), R = umkreis(map), r = R * ms, L = [];
    for (let x = Math.floor((m.x - r) * KN); x <= Math.floor((m.x + r) * KN); x++) for (let y = Math.floor((m.y - r) * KN); y <= Math.floor((m.y + r) * KN); y++) { const d = Math.hypot(Math.max(x / KN - m.x, 0, m.x - (x + 1) / KN), Math.max(y / KN - m.y, 0, m.y - (y + 1) / KN)) / ms; if (d <= R) L.push({ x, y, d, nah: d <= R_NAH && map.getZoom() >= Z_NAH }); }
    L.sort((a, b) => a.d - b.d); noetig = L; const fertig = nochmal => nochmal ? N.zwang() : zeigen();
    for (const e of L) holen("haeuserfern", e.x, e.y, fertig); for (const e of L) if (e.nah) holen("haeuser", e.x, e.y, fertig);
    aufraeumen(new Set(L.flatMap(e => ["haeuser/" + e.x + "/" + e.y, "haeuserfern/" + e.x + "/" + e.y]))); zeigen();
  }, 150, 0, { R: () => map.getZoom() >= Z_NAH ? 600 : 1000, grenzen: [ZH, Z_NAH, 16] });
  an("schnee", () => { schnee(); map.triggerRepaint(); }); beiRuhe(map, N.bewegt); map.on("terrain", N.zwang); N.zwang();
}
export const _pruef = { materialien: () => (MAT = materialien()), kachelBauen, schicht };   // nur für Prüfungen ohne Karte
