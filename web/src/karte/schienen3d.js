// Schienen in 3D (21.12.2026, ersetzt die 1-Pixel-Linien aus bahnhoefe3d.js): entlang der Kartengleise (gleise.js), ohne
// Tunnel und Brücken (dort zeichnet welt3d.js Schotter und Schienen).
// - Bahn: Schotterbett mit Böschung, Schwellen (Shader: alle 60 cm ein Streifen, von weitem eine Mischfarbe), zwei
//   Schienen mit Kopf und Seitenflächen. Normalspur 1435 mm, Schmalspur (subclass narrow/rack/funicular/light) 1000 mm.
// - Tram (transit/tram): Rillenschienen in Meterspur bündig in der Fahrbahn (Stahlkopf + dunkle Rille, auf Höhe des
//   3D-Asphalts), gemalt bleibt darunter das Strassenband.
// Gleisstücke mit gemeinsamen Enden werden zu Linien verbunden – so laufen Schwellen und Kanten durch die Knicke durch.
// Ab Zoom Z_SCH, Umkreis nach Zoom, Aufbau in Häppchen.
import { K } from "./karte.js";
import { GL, gleisStuecke } from "./gleise.js";
import { ladeThree, gemeinsamerZeichner } from "./drei.js";
import { VOR_3D } from "./tageszeit.js";
import { STRASSENFARBE } from "./landschaft.js";
import { an, neuBau, beiRuhe, haeppchen, istHandy } from "../util.js";

export const Z_SCH = 15.5;
export const SCH = { stuecke: 0, linien: 0, ecken: 0, ms: 0 };
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
const umkreis = z => (z >= 17 ? 600 : z >= 16 ? 900 : 1100) * (istHandy() ? .7 : 1);
const SCHRITT = 8;   // Stützpunkte höchstens alle 8 m (Höhe folgt dem Gelände)

// Höhen über dem Gelände (m)
const Z_BETT = .10, Z_SCHW = .14, Z_KOPF = .29, Z_TRAM = .135;
const FARBE = { bett: STRASSENFARBE.schotter, boeschung: "#857e73", schwelle: "#a7a29a", kopf: "#c8cbce", steg: "#5b534c", tramKopf: "#b4b7ba", rille: "#2c2d2f" };

let anker = null, ams = 1, version = 0, geo = null, schicht = null;

// ---- Gleisstücke zu Linien verbinden ----
function linienBauen(stuecke, o, ms, R) {
  const key = (x, y) => Math.round(x * 5) + "," + Math.round(y * 5), knoten = new Map(), kanten = [];
  for (const s of stuecke) {
    if (s.tun || s.bru) continue;
    const ax = (s.ax - o.x) / ms, ay = (s.ay - o.y) / ms, bx = (s.bx - o.x) / ms, by = (s.by - o.y) / ms;
    if (Math.hypot(ax, ay) > R && Math.hypot(bx, by) > R) continue;
    if (Math.hypot(bx - ax, by - ay) < .05) continue;
    const ka = key(ax, ay) + "|" + s.art, kb = key(bx, by) + "|" + s.art, e = { a: [ax, ay], b: [bx, by], ka, kb, art: s.art, weg: false };
    kanten.push(e); for (const k of [ka, kb]) { let l = knoten.get(k); if (!l) knoten.set(k, l = []); l.push(e); }
  }
  const linien = [];
  const lauf = (e, vonK) => {   // ab Kante e, die bei Knoten vonK beginnt, so weit wie möglich (nur durch Knoten mit genau 2 Kanten)
    const P = []; let k = vonK, cur = e;
    P.push(cur.ka === k ? cur.a : cur.b);
    for (;;) {
      cur.weg = true; const nachK = cur.ka === k ? cur.kb : cur.ka; P.push(cur.ka === k ? cur.b : cur.a);
      const l = knoten.get(nachK); if (!l || l.length !== 2) break;
      const nx = l[0] === cur ? l[1] : l[0]; if (nx.weg) break; k = nachK; cur = nx;
    }
    return P;
  };
  for (const [k, l] of knoten) if (l.length !== 2) for (const e of l) if (!e.weg) linien.push({ art: e.art, P: lauf(e, k) });
  for (const e of kanten) if (!e.weg) linien.push({ art: e.art, P: lauf(e, e.ka) });   // Ringe
  return linien;
}

// ---- Geometrie (lokale Meter um den Anker, y nach Süden) ----
function* bauen(map) {
  const t0 = performance.now(), z = map.getZoom();
  if (z < Z_SCH || !GL.bereit) { geo = null; version++; return; }
  const o = mc(map.getCenter()), ms = o.meterInMercatorCoordinateUnits(), T = map.getTerrain(), ex = T ? T.exaggeration || 1 : 0;
  const hoehe = (x, y) => { if (!ex) return 0; const e = map.queryTerrainElevation(new maplibregl.MercatorCoordinate(o.x + x * ms, o.y + y * ms).toLngLat()); return e === null || e === undefined ? NaN : e; };
  const stuecke = gleisStuecke(), linien = linienBauen(stuecke, o, ms, umkreis(z));
  const pos = [], col = [], sch = [], du = [], idx = [], C = {};
  const farbe = h => C[h] || (C[h] = new THREE.Color(h));
  let nEcken = 0;
  for (const L of linien) {
    yield;
    // verdichten (≤ 8 m) und Höhen
    const P = [L.P[0]];
    for (let i = 1; i < L.P.length; i++) { const a = L.P[i - 1], b = L.P[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(d / SCHRITT)); for (let k = 1; k <= n; k++) P.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
    const n = P.length; if (n < 2) continue;
    const Z = P.map(p => hoehe(p[0], p[1]));
    for (let i = 0; i < n; i++) if (isNaN(Z[i])) { let j = i; while (j < n && isNaN(Z[j])) j++; const v = !isNaN(Z[i - 1]) ? Z[i - 1] : j < n ? Z[j] : NaN; for (let k = i; k < j; k++) Z[k] = v; i = j; }
    if (Z.some(isNaN)) continue;
    // Normalen mit Gehrung, Länge entlang der Linie
    const N = [], S = [0];
    for (let i = 0; i < n; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
      const d1 = i > 0 ? [P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]] : [b[0] - P[i][0], b[1] - P[i][1]], d2 = i < n - 1 ? [P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]] : d1;
      const l1 = Math.hypot(...d1) || 1, l2 = Math.hypot(...d2) || 1, n1 = [-d1[1] / l1, d1[0] / l1], n2 = [-d2[1] / l2, d2[0] / l2];
      let mx = n1[0] + n2[0], my = n1[1] + n2[1]; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
      const c = Math.max(.5, mx * n1[0] + my * n1[1]); N.push([mx / c, my / c]);
      if (i > 0) S.push(S[i - 1] + l1);
    }
    // Band zwischen den Querlagen q1, q2 (m) auf den Höhen h1, h2 über dem Gelände
    // duenn: schmale flache Bänder (Schienenkopf, Rille) werden im Shader nie schmaler als ~1 Bildpunkt (sonst zerfallen sie von weitem in Striche)
    const band = (q1, q2, h1, h2, f, schwellen, duenn) => {
      const c = farbe(f), b0 = pos.length / 3, hm = duenn ? (q1 - q2) / 2 : 0;
      for (let i = 0; i < n; i++) {
        pos.push(P[i][0] + N[i][0] * q1, P[i][1] + N[i][1] * q1, Z[i] + h1, P[i][0] + N[i][0] * q2, P[i][1] + N[i][1] * q2, Z[i] + h2);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b); const s = schwellen ? S[i] : -1; sch.push(s, s);
        du.push(N[i][0], N[i][1], hm, N[i][0], N[i][1], -hm);
      }
      for (let i = 0; i < n - 1; i++) { const a = b0 + 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      nEcken += 2 * n;
    };
    if (L.art === 2) {   // Tram: Rillenschienen bündig im Asphalt
      for (const sg of [-1, 1]) { const c = sg * .53; band(c - .03, c + .03, Z_TRAM, Z_TRAM, FARBE.tramKopf, false, true); band(c - sg * .03, c - sg * .07, Z_TRAM, Z_TRAM, FARBE.rille, false, true); }
    } else {
      const g = L.art === 1 ? 1.0 : 1.435, sl = L.art === 1 ? 1.9 : 2.6, bb = sl / 2 + .45;
      band(-bb - .55, -bb, 0, Z_BETT, FARBE.boeschung, false); band(-bb, bb, Z_BETT, Z_BETT, FARBE.bett, false); band(bb, bb + .55, Z_BETT, 0, FARBE.boeschung, false);
      band(-sl / 2, sl / 2, Z_SCHW, Z_SCHW, FARBE.schwelle, true);
      for (const sg of [-1, 1]) { const c = sg * (g / 2 + .035); band(c - .035, c + .035, Z_KOPF, Z_KOPF, FARBE.kopf, false, true); band(c - .035, c - .035, Z_SCHW, Z_KOPF, FARBE.steg, false); band(c + .035, c + .035, Z_SCHW, Z_KOPF, FARBE.steg, false); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setAttribute("schwelle", new THREE.Float32BufferAttribute(sch, 1)); g.setAttribute("duenn", new THREE.Float32BufferAttribute(du, 3));
  g.setIndex(nEcken > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  geo = g; anker = o; ams = ms; version++;
  SCH.stuecke = stuecke.length; SCH.linien = linien.length; SCH.ecken = nEcken; SCH.ms = Math.round(performance.now() - t0);
}

// ---- Zeichnen ----
function material() {
  const misch = new THREE.Color(FARBE.bett).lerp(new THREE.Color(FARBE.schwelle), .45);
  return new THREE.ShaderMaterial({
    uniforms: { uMisch: { value: misch }, uBild: { value: new THREE.Vector2(1000, 800) } }, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    vertexShader: `attribute vec3 color; attribute float schwelle; attribute vec3 duenn; uniform vec2 uBild; varying vec3 vC; varying float vS;
      void main() {
        vC = color; vS = schwelle; mat4 M = projectionMatrix * modelViewMatrix; vec4 p = M * vec4(position, 1.0);
        if (duenn.z != 0.0) {   // Halbbreite in Bildpunkten messen, bei < 0,6 px nach aussen verbreitern
          vec4 q = M * vec4(position + vec3(duenn.xy * 0.1, 0.0), 1.0);
          float pxm = length((q.xy / q.w - p.xy / p.w) * uBild * 0.5) / 0.1, h = abs(duenn.z);
          if (h * pxm < 0.6 && pxm > 0.0) p = M * vec4(position + vec3(duenn.xy * sign(duenn.z) * (0.6 / pxm - h), 0.0), 1.0);
        }
        gl_Position = p;
      }`,
    fragmentShader: `uniform vec3 uMisch; varying vec3 vC; varying float vS;
      void main() {
        vec3 c = vC;
        if (vS >= 0.0) {   // Schwellen: 26 cm breit alle 60 cm; von weitem (< ~3 Bildpunkte je Schwelle) eine Mischfarbe
          float k = vS / 0.6, w = fwidth(k);
          if (w < 0.3) { float f = fract(k); float m = smoothstep(0.0, w, f) * (1.0 - smoothstep(0.43 - w, 0.43, f)); if (m < 0.5) discard; }
          else c = uMisch;
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
function ebene3d() {
  return {
    id: "schienen3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) { this.cam = new THREE.Camera(); this.szene = new THREE.Scene(); this.r = gemeinsamerZeichner(m, gl); this.mat = material(); this.netz = null; this.v = -1; },
    render(gl, args) {
      const map = K.map;
      if (this.v !== version) { this.v = version; if (this.netz) { this.szene.remove(this.netz); this.netz.geometry.dispose(); this.netz = null; }
        if (geo) { this.netz = new THREE.Mesh(geo, this.mat); this.netz.frustumCulled = false; this.szene.add(this.netz); } }
      if (!this.netz || map.getZoom() < Z_SCH - .2) return;
      const mm = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix), lm = new THREE.Matrix4().makeTranslation(anker.x, anker.y, 0).scale(new THREE.Vector3(ams, ams, ams));
      this.mat.uniforms.uBild.value.set(gl.drawingBufferWidth, gl.drawingBufferHeight);
      this.cam.projectionMatrix = mm.multiply(lm); this.r.resetState(); this.r.render(this.szene, this.cam);
    },
  };
}
export function schienenStarten() {
  const map = K.map; let laedt = false;
  const N = neuBau(map, "schienen", async () => {
    if (map.getZoom() < Z_SCH) { if (geo) { geo = null; version++; map.triggerRepaint(); } return; }
    if (!schicht) { if (laedt) return; laedt = true; await ladeThree(); schicht = ebene3d(); try { map.addLayer(schicht, map.getLayer("zuege3d") ? "zuege3d" : VOR_3D()); } catch (e) { console.error(e); } }
    await haeppchen(map, bauen(map)); map.triggerRepaint();
  }, 300, 3, { R: () => umkreis(map.getZoom()), grenzen: [Z_SCH, 16, 17] });
  an("gleise", N.zwang);   // Kartengleise neu aufgebaut (Verschieben, neue Kacheln)
  map.on("terrain", N.zwang);
  beiRuhe(map, () => N.bewegt());
  window.__sch = SCH;
}
export const _pruef = { bauen, material, geo: () => geo, anker: () => [anker, ams] };   // für die Vorschau ohne Karte
