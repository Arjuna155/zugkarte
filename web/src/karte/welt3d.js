// 3D-Welt, erste Fassung: Gebäude (Höhen aus den swisstopo-Vektorkacheln), Brücken und Tunnelportale.
// Alles kommt aus den Kacheln, die die Grundkarte ohnehin lädt – keine zusätzlichen Daten. Brücken und Portale baut
// three.js nach jedem Verschieben für den sichtbaren Ausschnitt neu (ab Zoom 14, nur mit Gelände).
import { K } from "./karte.js";
import { ladeThree, szeneMitLicht, gemeinsamerZeichner, ohneUmkehr, schattenWerfer } from "./drei.js";
import { STRASSENFARBE, STRASSENBREITE, MARKE, strassenBreite } from "./landschaft.js";
import { deckSetzen } from "./decks.js";
import { VOR_3D } from "./tageszeit.js";
import { ebene } from "../ui/ebenen.js";
import { FASSADE, ZD, H_MIN, H_MAX, DACH_ANTEIL, DACH_MIN, DACH_MAX } from "./daecher.js";
import { nachLaden, beiRuhe } from "../util.js";
import { decksAusNetz } from "../../../app/geteilt/bauwerke.mjs";
import { netzeLesen } from "../../../app/geteilt/netze.mjs";

export const W3 = { an: true, gebaeudeAn: true, gebaeude: false, bauwerke: 0, quelle: null };
const ZOOM_GEBAEUDE = 14, ZOOM_BAUWERKE = 14;

// Quelle und Ebenennamen der Grundkarte suchen (Namen hängen von der Stilversion ab)
function grundquelle(map) {
  const st = map.getStyle(); let quelle = null, gebaeude = null, verkehr = null;
  for (const l of st.layers) {
    if (l["source-layer"] === "building" && !gebaeude) { gebaeude = l; quelle = l.source; }
    if (l["source-layer"] === "transportation" && !verkehr) verkehr = l;
  }
  return { quelle: quelle || (verkehr && verkehr.source), gebaeude, verkehr: verkehr ? "transportation" : null };
}

// ---- Gebäude: Höhe «render_height» (Mittel), Unterkante «render_min_height» ----
const H_EXPR = ["to-number", ["coalesce", ["get", "render_height"], ["get", "height"], 8]];
function gebaeudeAn(map, g) {
  if (!g.gebaeude || map.getLayer("gebaeude-3d")) return;
  const vor = map.getLayer("nacht") ? "nacht" : map.getLayer("schiff") ? "schiff" : undefined;   // unter der Abdunkelung (tageszeit.js)
  map.addLayer({
    id: "gebaeude-3d", type: "fill-extrusion", source: g.quelle, "source-layer": "building", minzoom: ZOOM_GEBAEUDE,
    paint: {
      "fill-extrusion-color": ["case", [">", ["coalesce", ["get", "render_height"], 8], 22], ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 8], 22, "#dedad3", 80, "#d3d0ca"],
        ["to-color", ["at", ["%", ["abs", ["round", ["to-number", ["id"], 0]]], FASSADE.length], ["literal", FASSADE]]]],   // Fassaden wie die Giebel der Dächer (daecher.js)
      // ab Zoom ZD enden die Mauern der Häuser an der Traufe – das Dach (daecher.js) reicht bis zur Gesamthöhe
      "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], ZOOM_GEBAEUDE, 0, ZOOM_GEBAEUDE + .6, H_EXPR, ZD - .05, H_EXPR, ZD + .05,
        ["case", ["all", [">=", H_EXPR, H_MIN], ["<=", H_EXPR, H_MAX], ["<=", ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0], 0]],
          ["-", H_EXPR, ["max", DACH_MIN, ["min", DACH_MAX, ["*", DACH_ANTEIL, H_EXPR]]]], H_EXPR]],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0],
      "fill-extrusion-opacity": .93, "fill-extrusion-vertical-gradient": true
    }
  }, vor);
  W3.gebaeude = true;
}

// ---- Brücken und Tunnelportale ----
// Breite der Fahrbahn wie die Strassenbänder der Grundkarte (STRASSENBREITE); Fusswege, Feldwege usw. werden weggelassen
// Geometrie-Sammler mit Normale und Farbe (noch von fahrleitung.js benutzt)
export function Geo() { this.p = []; this.n = []; this.c = []; }
// Viereck; «nach» = Richtung, in die die Fläche zeigen soll (Normale wird danach gedreht)
Geo.prototype.quad = function (a, b, c, d, col, nach) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
  if (l < 1e-9) { const u2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]]; n = [u[1] * u2[2] - u[2] * u2[1], u[2] * u2[0] - u[0] * u2[2], u[0] * u2[1] - u[1] * u2[0]]; l = Math.hypot(...n); }   // Ecke a = d (auslaufende Brüstung): andere Ecke nehmen
  if (l < 1e-9) { n = nach ? [...nach] : [0, 0, 1]; l = Math.hypot(...n) || 1; }
  n = n.map(x => x / l);
  if (nach && n[0] * nach[0] + n[1] * nach[1] + n[2] * nach[2] < 0) n = n.map(x => -x);
  for (const q of [a, b, c, a, c, d]) { this.p.push(...q); this.n.push(...n); this.c.push(...col); }
};
Geo.prototype.balken = function (a, b, w, za0, za1, zb0, zb1, colOben, colSeite) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ex = -dy / L, ey = dx / L, nx = ex * w / 2, ny = ey * w / 2;
  const A0 = [a[0] + nx, a[1] + ny], A1 = [a[0] - nx, a[1] - ny], B0 = [b[0] + nx, b[1] + ny], B1 = [b[0] - nx, b[1] - ny];
  const P = (q, z) => [q[0], q[1], z];
  this.quad(P(A0, za1), P(B0, zb1), P(B1, zb1), P(A1, za1), colOben, [0, 0, 1]);
  this.quad(P(A0, za0), P(B0, zb0), P(B0, zb1), P(A0, za1), colSeite, [ex, ey, 0]);
  this.quad(P(A1, za1), P(B1, zb1), P(B1, zb0), P(A1, za0), colSeite, [-ex, -ey, 0]);
  this.quad(P(A1, za0), P(B1, zb0), P(B0, zb0), P(A0, za0), colSeite, [0, 0, -1]);
  this.quad(P(A0, za0), P(A1, za0), P(A1, za1), P(A0, za1), colSeite, [-dx / L, -dy / L, 0]);   // Stirnflächen
  this.quad(P(B0, zb0), P(B1, zb0), P(B1, zb1), P(B0, zb1), colSeite, [dx / L, dy / L, 0]);
};
Geo.prototype.streifen = function (P, N, qa, za, qb, zb, col, nach, von = 0, bis = P.length - 1) {
  const h = (z, i) => typeof z === "function" ? z(i) : z, pt = (i, q, z) => { const v = h(q, i); return [P[i][0] + N[i][0] * v, P[i][1] + N[i][1] * v, P[i][2] + h(z, i)]; };
  for (let i = von + 1; i <= bis; i++) this.quad(pt(i - 1, qa, za), pt(i, qa, za), pt(i, qb, zb), pt(i - 1, qb, zb), col,
    nach === "auf" ? [0, 0, 1] : nach === "ab" ? [0, 0, -1] : [N[i][0] * nach, N[i][1] * nach, 0]);
};

// ---- Brücken und Tunnelportale: seit 11.12.2026 fertig vom Server (/api/3d/bauwerke/14/x/y, gebaut mit
// app/geteilt/bauwerke.mjs aus 3 × 3 swisstopo-Kacheln und dem Gelände). Hier nur laden, zeigen und die Fahrbahnlinien
// an decks.js melden (Züge, Autos, Bäume nehmen deren Höhe).
const BAUWERKE_V = 1;   // = BAUWERKE_V in app/kacheln3d_werk.mjs
const KZ = 14, KN = 2 ** KZ, BW = new Map();   // "x/y" → {st, t, o, ms, beton, flach, decks, n}
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
const umkreis = map => { const z = map.getZoom(); return z >= 16 ? 1500 : z >= 15 ? 2500 : 3500; };
function bwKachel(x, y, d) {
  const o = new maplibregl.MercatorCoordinate(x / KN, y / KN, 0), ms = o.meterInMercatorCoordinateUnits(), T = d.kopf.tafel, e = { st: "da", t: Date.now(), o, ms, n: (d.kopf.zahl || {}).bauwerke || 0, decks: [] };
  const geo = (Nz, mitNormale) => { if (!Nz || !Nz.idx || !Nz.idx.length) return null; const g = new THREE.BufferGeometry(), col = new Float32Array(Nz.nv * 3);
    for (let i = 0; i < Nz.nv; i++) { const c = T[Nz.mk.c[i]] || T[0]; col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
    g.setAttribute("position", new THREE.BufferAttribute(Nz.pos, 3)); if (mitNormale) g.setAttribute("normal", new THREE.BufferAttribute(Nz.mk.n, 3, true)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(Nz.idx, 1)); return g; };
  e.beton = geo(d.netze.beton, true); e.flach = geo(d.netze.flach, false);
  for (const dk of decksAusNetz(d.netze.decks)) e.decks.push({ bahn: dk.bahn, w: dk.w, P: dk.P.map(q => [o.x + q[0] * ms, o.y + q[1] * ms, q[2]]) });
  return e;
}
function bwHolen(x, y, fertig) {
  const k = x + "/" + y, alt = BW.get(k); if (alt && (alt.st !== "fehler" || Date.now() - alt.t < 15000)) return;
  BW.set(k, { st: "laedt", t: Date.now() });
  fetch("/api/3d/bauwerke/" + KZ + "/" + x + "/" + y + "?v=" + BAUWERKE_V).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status))
    .then(buf => { BW.set(k, bwKachel(x, y, netzeLesen(buf))); fertig(); })
    .catch(e => { BW.set(k, { st: "fehler", t: Date.now() }); if (e === 503) setTimeout(fertig, 16000); });
}
function bwAufraeumen(behalten) {
  if (BW.size <= 80) return;
  const L = [...BW.entries()].filter(([k]) => !behalten.has(k)).sort((a, b) => a[1].t - b[1].t);
  for (const [k, v] of L.slice(0, BW.size - 80)) { if (v.beton) v.beton.dispose(); if (v.flach) v.flach.dispose(); BW.delete(k); }
}

function bauwerkEbene() {
  return {
    id: "bauwerke-3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.cam = new THREE.Camera(); this.szene = szeneMitLicht(); this.o = null;
      this.r = gemeinsamerZeichner(m, gl);
      this.mat = ohneUmkehr(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      this.matFlach = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    },
    // Kacheln [e] zeigen (gemeinsamer Ursprung = erste), Fahrbahnlinien aller an decks.js
    setze(L) {
      for (const c of [...this.szene.children]) if (c.isMesh) this.szene.remove(c);
      if (!L.length) { this.o = null; deckSetzen([], 1); return; }
      const o = this.o = L[0].o, s = o.meterInMercatorCoordinateUnits(), decks = [];
      for (const e of L) {
        const k = e.ms / s, mm = new THREE.Matrix4().makeTranslation((e.o.x - o.x) / s, (e.o.y - o.y) / s, 0).multiply(new THREE.Matrix4().makeScale(k, k, 1));
        for (const [g, mat] of [[e.beton, this.mat], [e.flach, this.matFlach]]) { if (!g) continue; const x = new THREE.Mesh(g, mat); x.matrixAutoUpdate = false; x.matrix.copy(mm); x.frustumCulled = false; this.szene.add(x); }
        decks.push(...e.decks);
      }
      deckSetzen(decks, s);
    },
    render(gl, args) {
      const map = K.map; if (!W3.an || !this.o || map.getZoom() < ZOOM_BAUWERKE || !map.getTerrain()) return;
      const s = this.o.meterInMercatorCoordinateUnits();
      const m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix), l = new THREE.Matrix4().makeTranslation(this.o.x, this.o.y, 0).scale(new THREE.Vector3(s, s, s));
      schattenWerfer(this.szene, l); this.cam.projectionMatrix = m.multiply(l); this.r.resetState(); this.r.render(this.szene, this.cam);
    }
  };
}

// Strassen- und Gleisbänder auf Brücken (Ebenen «…-bruecke» aus landschaft.js) nur zeigen, solange es keine 3D-Brücken gibt
function brueckenLinien(map) {
  const drei = W3.an && !!map.getTerrain();
  for (const id of ["ls-bahn-bruecke", "ls-tram-bruecke", "ls-strasse-klein-bruecke", "ls-strasse-bruecke", "ls-autobahn-bruecke"]) { const l = map.getLayer(id); if (!l) continue;
    const max = drei ? ZOOM_BAUWERKE + .3 : 24; if (l.maxzoom !== max) map.setLayerZoomRange(id, l.minzoom, max); }
}
export function welt3dStarten() {
  const map = K.map, g = grundquelle(map); W3.quelle = g.quelle;
  if (!g.quelle) return;
  gebaeudeAn(map, g);
  ebene({ id: "gebaeude", name: "Gebäude (3D)", an: true, setze: an => { W3.gebaeudeAn = an; if (map.getLayer("gebaeude-3d")) map.setLayoutProperty("gebaeude-3d", "visibility", an ? "visible" : "none"); } });
  let schicht = null, laedt = false, noetig = [], wartet = false;
  // neue Kacheln nacheinander einblenden (höchstens eine je ~2 Bilder, nächste zuerst) – wie die Dächer
  const zeigen = () => {
    if (!schicht) return; let neu = 0; const L = [];
    for (const e of noetig) { const k = BW.get(e.x + "/" + e.y); if (!k || k.st !== "da") continue; if (!k.gezeigt) { if (neu) continue; k.gezeigt = true; neu++; } L.push(k); }
    schicht.setze(L); W3.bauwerke = L.reduce((a, k) => a + k.n, 0); map.triggerRepaint();
    if (!wartet && noetig.some(e => { const k = BW.get(e.x + "/" + e.y); return k && k.st === "da" && !k.gezeigt; })) { wartet = true; map.once("render", () => setTimeout(() => { wartet = false; zeigen(); }, 30)); }
  };
  const neu = () => {
    nachLaden(map, "bauwerke", async () => {
      brueckenLinien(map);
      if (!W3.an || map.getZoom() < ZOOM_BAUWERKE || !map.getTerrain()) { if (schicht) { schicht.setze([]); map.triggerRepaint(); } return; }
      if (!schicht) { if (laedt) return; laedt = true; await ladeThree(); schicht = bauwerkEbene(); map.addLayer(schicht, VOR_3D()); }
      const c = mc(map.getCenter()), msC = c.meterInMercatorCoordinateUnits(), R = umkreis(map), r = R * msC, L = [];
      for (let x = Math.floor((c.x - r) * KN); x <= Math.floor((c.x + r) * KN); x++) for (let y = Math.floor((c.y - r) * KN); y <= Math.floor((c.y + r) * KN); y++) {
        const dx = Math.max(x / KN - c.x, 0, c.x - (x + 1) / KN), dy = Math.max(y / KN - c.y, 0, c.y - (y + 1) / KN), d = Math.hypot(dx, dy) / msC; if (d <= R) L.push({ x, y, d }); }
      L.sort((a, b) => a.d - b.d); noetig = L;
      for (const { x, y } of L) bwHolen(x, y, zeigen);
      bwAufraeumen(new Set(L.map(e => e.x + "/" + e.y))); zeigen(); brueckenLinien(map);
    }, 150, 0);
  };
  beiRuhe(map, neu); map.on("terrain", neu);
  ebene({ id: "bauwerke", name: "Brücken & Tunnelportale", an: true, setze: an => { W3.an = an; brueckenLinien(map); if (schicht) { if (!an) schicht.setze([]); else neu(); map.triggerRepaint(); } } });
  neu();
}
// zum Testen ohne echte Kacheln
export const _test = { grundquelle };
