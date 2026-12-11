// Brücken und Tunnelportale – gemeinsame Rechnung (Server baut damit die 3D-Kacheln /api/3d/bauwerke). Übertragen aus
// web/src/karte/welt3d.js bauwerkeBauen (Stand 16.11.2026), ohne Karte: Linien kommen aus 3 × 3 Vektorkacheln, über die
// Kachelgrenzen verbunden (ganze Brücken), ausgegeben wird nur, was in der Kachel liegt (Vierecke mit Mitte darin;
// Portale und Fahrbahnlinien, deren Bezugspunkt darin liegt). Alles in lokalen Metern ab Kachelecke NW, y nach Süden.
import { STRASSENFARBE, STRASSENBREITE, MARKE, strassenBreite } from "./strassen.mjs";
import { Netz } from "./netze.mjs";

const BREITE = STRASSENBREITE, RAND = .7;   // Platte = Fahrbahn + 2 × RAND (Randstein und Brüstung)
const HOEHE_PORTAL = { rail: 7.5, transit: 6.5 };
const lin = c => c.map(v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
const hex = h => lin([1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
// Farbtafel (lineare Farben; Index in den Kacheln – nur hinten ergänzen!)
export const BW_TAFEL = [];
const T = c => { const i = BW_TAFEL.findIndex(e => e.every((v, k) => Math.abs(v - c[k]) < 1e-9)); if (i >= 0) return i; BW_TAFEL.push(c); return BW_TAFEL.length - 1; };
const FARBE = { seite: [.66, .65, .62], rand: [.74, .73, .70], bruestung: [.80, .79, .76], pfeiler: [.64, .63, .60], portal: [.69, .67, .63], loch: [.11, .12, .13] };
for (const k in FARBE) FARBE[k] = T(lin(FARBE[k]));
// Belag ohne Beleuchtung in genau den Farben der Strassenbänder (damit Strasse und Brücke gleich aussehen)
const BELAG = { rail: T(hex(STRASSENFARBE.schotter)), transit: T(hex(STRASSENFARBE.haupt)), minor: T(hex(STRASSENFARBE.klein)), primary: T(hex(STRASSENFARBE.haupt)), secondary: T(hex(STRASSENFARBE.haupt)), tertiary: T(hex(STRASSENFARBE.haupt)), motorway: T(hex(STRASSENFARBE.autobahn)), trunk: T(hex(STRASSENFARBE.autobahn)) };
const WEISS = T(hex(STRASSENFARBE.linie)), STAHL = T(lin([.36, .34, .33])), RILLE = T(lin([.45, .45, .46]));

// Geometrie: Vierecke mit Normale und Farbe; filter(x, y) = Mitte des Vierecks in der Kachel
function Geo(name, filter) { this.N = new Netz(name, [["n", "i8", 3], ["c", "u8", 1]]); this.f = filter; }
// Viereck; «nach» = Richtung, in die die Fläche zeigen soll (Normale wird danach gedreht)
Geo.prototype.quad = function (a, b, c, d, col, nach) {
  if (this.f && !this.f((a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4)) return;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
  if (l < 1e-9) { const u2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]]; n = [u[1] * u2[2] - u[2] * u2[1], u[2] * u2[0] - u[0] * u2[2], u[0] * u2[1] - u[1] * u2[0]]; l = Math.hypot(...n); }   // Ecke a = d (auslaufende Brüstung): andere Ecke nehmen
  if (l < 1e-9) { n = nach ? [...nach] : [0, 0, 1]; l = Math.hypot(...n) || 1; }
  n = n.map(x => x / l);
  if (nach && n[0] * nach[0] + n[1] * nach[1] + n[2] * nach[2] < 0) n = n.map(x => -x);
  const nn = n.map(x => Math.round(x * 127)), I = [a, b, c, d].map(q => this.N.v(q[0], q[1], q[2], nn, col));
  this.N.t(I[0], I[1], I[2]); this.N.t(I[0], I[2], I[3]);
};
// Quader zwischen zwei Punkten (Grundriss entlang a→b, Breite w), von z0 bis z1 an beiden Enden (za0/za1, zb0/zb1)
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
// Band entlang einer Linie: P = [[x, y, z], …], N = Normale je Punkt (auf Gehrung). nach: "auf", "ab", +1/−1 (quer)
Geo.prototype.streifen = function (P, N, qa, za, qb, zb, col, nach, von = 0, bis = P.length - 1) {
  const h = (z, i) => typeof z === "function" ? z(i) : z, pt = (i, q, z) => { const v = h(q, i); return [P[i][0] + N[i][0] * v, P[i][1] + N[i][1] * v, P[i][2] + h(z, i)]; };
  for (let i = von + 1; i <= bis; i++) this.quad(pt(i - 1, qa, za), pt(i, qa, za), pt(i, qb, zb), pt(i - 1, qb, zb), col,
    nach === "auf" ? [0, 0, 1] : nach === "ab" ? [0, 0, -1] : [N[i][0] * nach, N[i][1] * nach, 0]);
};

// linien: [{pts: [[x, y], …], p: {class, brunnel, oneway, ramp}}] (lokal, ganze Linien); hoehe([x, y]) → Gelände (überhöht);
// S = Kachelbreite (m). → {beton, flach (Netze), decks: [{bahn, w, P: [[x, y, z], …]}], zahl}
export function* bauBauwerke({ linien, hoehe, S }) {
  const drin = (x, y) => x >= 0 && x < S && y >= 0 && y < S;
  const hoeheXY = q => { const z = hoehe(q); return z == null || isNaN(z) ? null : z; };
  // normale (Nicht-Brücken-)Strecken je Art in einem Raster (für «echtes Ende?»)
  const raster = new Map(), R = 20, rk = (x, y) => Math.floor(x / R) + "," + Math.floor(y / R);
  const stuecke = [], punkte = [];
  for (const { pts, p } of linien) {
    const art = p.class; if (!BREITE[art] || pts.length < 2) continue;
    if (p.brunnel === "bridge" || p.brunnel === "tunnel") stuecke.push({ art, typ: p.brunnel, xy: pts, einweg: p.oneway === 1, rampe: p.ramp === 1 });
    else for (const q of pts) { const k = rk(q[0], q[1]); (raster.get(k) || raster.set(k, []).get(k)).push(art); punkte.push([q[0], q[1], art]); }
  }
  yield;
  // Portale brauchen genau am Ende eine offene Fortsetzung (≤ 3 m) und kein weiteres Tunnelstück dort
  const nahR = 4, nk = (x, y) => Math.floor(x / nahR) + "," + Math.floor(y / nahR), nahOffen = new Map(), nahTunnel = new Map();
  const eintragen = (M, x, y, w) => { const k = nk(x, y); (M.get(k) || M.set(k, []).get(k)).push(w); };
  for (const [x, y, art] of punkte) eintragen(nahOffen, x, y, [x, y, art]);
  stuecke.forEach((s, i) => { if (s.typ === "tunnel") for (const q of [s.xy[0], s.xy[s.xy.length - 1]]) eintragen(nahTunnel, q[0], q[1], [q[0], q[1], s.art, i]); });
  const beiPunkt = (M, q, r, ok) => { const cx = Math.floor(q[0] / nahR), cy = Math.floor(q[1] / nahR); for (let dx = -1; dx <= 1; dx++)for (let dy = -1; dy <= 1; dy++) for (const w of M.get((cx + dx) + "," + (cy + dy)) || []) if (Math.hypot(w[0] - q[0], w[1] - q[1]) <= r && ok(w)) return true; return false; };
  const gleichesStueck = (a, b) => a.xy.length === b.xy.length && Math.hypot(a.xy[0][0] - b.xy[0][0], a.xy[0][1] - b.xy[0][1]) < .5 && Math.hypot(a.xy[a.xy.length - 1][0] - b.xy[b.xy.length - 1][0], a.xy[a.xy.length - 1][1] - b.xy[b.xy.length - 1][1]) < .5;
  const portalEcht = (q, art, i) => beiPunkt(nahOffen, q, 3, w => w[2] === art) && !beiPunkt(nahTunnel, q, 2, w => w[2] === art && w[3] !== i && !gleichesStueck(stuecke[w[3]], stuecke[i]));
  const nahBruecke = new Map(); stuecke.forEach((s, i) => { if (s.typ === "bridge") for (const q of [s.xy[0], s.xy[s.xy.length - 1]]) eintragen(nahBruecke, q[0], q[1], [q[0], q[1], s.art, i]); });
  const bruEcht = (q, art, i) => beiPunkt(nahOffen, q, 3, w => w[2] === art) && !beiPunkt(nahBruecke, q, 2, w => w[2] === art && w[3] !== i && !gleichesStueck(stuecke[w[3]], stuecke[i]));
  const fortsetzung = (q, art) => { for (let dx = -1; dx <= 1; dx++)for (let dy = -1; dy <= 1; dy++) { const a = raster.get((Math.floor(q[0] / R) + dx) + "," + (Math.floor(q[1] / R) + dy)); if (a && a.includes(art)) return true; } return false; };
  const gesehen = new Set(); const G = new Geo("beton", drin), GF = new Geo("flach", drin); let n = 0; const decks = [], decksAlle = [], brl = [];
  // Portale: nur die mit Bezugspunkt in der Kachel (ganz gebaut, auch wenn sie über den Rand ragen)
  const GP = new Geo("beton", null); GP.N = G.N;
  for (const [si, s] of stuecke.entries()) { if ((si & 15) === 15) yield;
    const key = s.typ + s.art + s.xy.map(q => Math.round(q[0]) + ":" + Math.round(q[1])).join("|"); if (gesehen.has(key)) continue; gesehen.add(key);
    const w = strassenBreite(s.art, s.einweg, s.rampe);
    if (s.typ === "tunnel") {   // Portal an echten Enden: Rahmen quer zur Fahrrichtung, dunkle Öffnung
      if (!HOEHE_PORTAL[s.art] && !["motorway", "trunk", "primary"].includes(s.art)) continue;
      const hP = HOEHE_PORTAL[s.art] || 7;
      for (const [i, j] of [[0, 1], [s.xy.length - 1, s.xy.length - 2]]) {
        const a = s.xy[i], b = s.xy[j]; if (!drin(a[0], a[1]) || !portalEcht(a, s.art, si)) continue;
        const z = hoeheXY(a); if (z == null) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, nx = -uy, ny = ux, B = w / 2 + (HOEHE_PORTAL[s.art] ? 2.3 : 1.6);
        const P = (q, t) => [a[0] + ux * t + nx * q, a[1] + uy * t + ny * q];   // q quer, t längs (in den Berg)
        GP.balken(P(B - .1, -.4), P(B - .1, 2.5), 1.6, z - 1, z + hP + 1.2, z - 1, z + hP + 1.2, FARBE.portal, FARBE.portal);
        GP.balken(P(-B + .1, -.4), P(-B + .1, 2.5), 1.6, z - 1, z + hP + 1.2, z - 1, z + hP + 1.2, FARBE.portal, FARBE.portal);
        GP.balken(P(0, -.4), P(0, 2.5), 2 * B + 1.6, z + hP, z + hP + 1.2, z + hP, z + hP + 1.2, FARBE.portal, FARBE.portal);
        GP.balken(P(0, .2), P(0, 2.4), 2 * B - 1.6, z - .5, z + hP, z - .5, z + hP, FARBE.loch, FARBE.loch);   // Öffnung (dunkel)
        n++;
      }
      continue;
    }
    // Brücke: Linie verdichten (≤ 8 m), Höhe je Punkt = Gelände in der Mitte, an den Plattenrändern höchstens 1,5 m mehr;
    // Fahrbahn auf «Wasserstand» zwischen den Talseiten (± 150 m Verlängerung an unechten Enden)
    const roh = s.xy, pts = [roh[0]]; for (let i = 1; i < roh.length; i++) { const a = roh[i - 1], b = roh[i], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8)); for (let t = 1; t <= k; t++) pts.push([a[0] + (b[0] - a[0]) * t / k, a[1] + (b[1] - a[1]) * t / k]); }
    const m = pts.length; if (m < 2) continue;
    const ter = pts.map((q, i) => { const z = hoeheXY(q); if (z == null) return null; const a = pts[Math.max(0, i - 1)], b = pts[Math.min(m - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * w / 2, ny = (b[0] - a[0]) / l * w / 2;
      const zl = hoeheXY([q[0] + nx, q[1] + ny]), zr = hoeheXY([q[0] - nx, q[1] - ny]); return Math.max(z, Math.min(z + 1.5, Math.max(zl == null ? z : zl, zr == null ? z : zr))); });
    if (ter.some(z => z == null)) continue;
    const ext = (i0, i1, dist) => { const z = [], a = pts[i0], b = pts[i1], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; for (let t = 25; t <= dist; t += 25) { const f = t / d, e = hoeheXY([a[0] + (a[0] - b[0]) * f, a[1] + (a[1] - b[1]) * f]); if (e != null) z.push(e); } return z; };
    const anfangEcht = fortsetzung(pts[0], s.art), endeEcht = fortsetzung(pts[m - 1], s.art);
    const links = anfangEcht ? ter[0] : Math.max(ter[0], ...ext(0, 1, 150)), rechts = endeEcht ? ter[m - 1] : Math.max(ter[m - 1], ...ext(m - 1, m - 2, 150));
    const zf = []; let ml = links; for (let i = 0; i < m; i++) { ml = Math.max(ml, ter[i]); zf.push(ml); }
    let mr = rechts; for (let i = m - 1; i >= 0; i--) { mr = Math.max(mr, ter[i]); zf[i] = Math.min(zf[i], mr) + .3; }
    // An wirklichen Enden 6 m ins Land verlängert und knapp unter das Gelände geführt (Brüstung läuft aus)
    const wa = w, ws = wa + 2 * RAND, P = pts.map((q, i) => [q[0], q[1], zf[i]]), HB = pts.map(() => 1);
    const e0 = bruEcht(pts[0], s.art, si), e1 = bruEcht(pts[m - 1], s.art, si);
    const verl = (i, j) => { const a = pts[i], b = pts[j], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, q = [a[0] + (a[0] - b[0]) / l * 6, a[1] + (a[1] - b[1]) / l * 6], z = hoeheXY(q); return [q[0], q[1], (z == null ? zf[i] : Math.min(z, zf[i] + 1)) - .35]; };
    if (e0) { P.unshift(verl(0, 1)); HB.unshift(0); } if (e1) { P.push(verl(m - 1, m - 2)); HB.push(0); }
    brl.push({ s, si, P, HB, e0, e1, wa, ws });
  }
  yield;
  // Parallele Bahnbrücken (mehrspurige Strecke, jedes Gleis ein eigenes Stück) als EINE Brücke
  const nbR = new Map(), NBZ = 15;
  brl.forEach((b, k) => { b.nb = { 1: b.P.map(() => 0), "-1": b.P.map(() => 0) }; b.bahn = b.s.art === "rail" || b.s.art === "transit"; if (b.bahn) b.P.forEach((q, i) => { const key = Math.floor(q[0] / NBZ) + "," + Math.floor(q[1] / NBZ); if (!nbR.has(key)) nbR.set(key, []); nbR.get(key).push([k, i]); }); });
  const richt = (P, i) => { const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[0] - a[0]) / l, (c[1] - a[1]) / l]; };
  for (let runde = 0; runde < 3; runde++) for (const [k, b] of brl.entries()) { if (!b.bahn) continue;
    b.P.forEach((q, i) => { const u = richt(b.P, i), nx = -u[1], ny = u[0]; let bestL = 99, bestR = 99, zMax = q[2];
      const gx = Math.floor(q[0] / NBZ), gy = Math.floor(q[1] / NBZ);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const [k2, i2] of nbR.get((gx + dx) + "," + (gy + dy)) || []) {
        if (k2 === k) continue; const c = brl[k2], r = c.P[i2], ex = r[0] - q[0], ey = r[1] - q[1], laengs = ex * u[0] + ey * u[1]; if (Math.abs(laengs) > 6) continue;
        const v = richt(c.P, i2); if (Math.abs(u[0] * v[0] + u[1] * v[1]) < .9) continue;
        const quer = ex * nx + ey * ny, frei = Math.abs(quer) - (b.ws + c.ws) / 2; if (frei > 2.5 || Math.abs(quer) < 1) continue;
        if (Math.abs(r[2] - q[2]) > 3) continue;   // andere Ebene (Brücke über Brücke)
        if (quer > 0) bestL = Math.min(bestL, Math.abs(quer)); else bestR = Math.min(bestR, Math.abs(quer)); zMax = Math.max(zMax, r[2]); }
      b.nb[1][i] = bestL < 99 ? Math.max(b.wa / 2, bestL / 2 + .05) : 0; b.nb[-1][i] = bestR < 99 ? Math.max(b.wa / 2, bestR / 2 + .05) : 0; if (runde < 2 && b.HB[i]) q[2] = zMax; }); }
  for (const { s, P, HB, e0, e1, wa, ws, nb } of brl) { yield;
    const M = P.length, N = [], D = [0];
    let innen = false; for (const q of P) if (q[0] > -60 && q[0] < S + 60 && q[1] > -60 && q[1] < S + 60) { innen = true; break; }
    if (!innen) { decksAlle.push({ bahn: s.art === "rail" || s.art === "transit", w: ws, P: P.slice(e0 ? 1 : 0, e1 ? M - 1 : M) }); continue; }   // ganz ausserhalb: nichts davon fällt in die Kachel
    for (let i = 0; i < M; i++) {   // Normale je Punkt auf Gehrung
      const a = P[Math.max(0, i - 1)], b = P[i], c = P[Math.min(M - 1, i + 1)]; let u1 = [b[0] - a[0], b[1] - a[1]], u2 = [c[0] - b[0], c[1] - b[1]]; const l1 = Math.hypot(u1[0], u1[1]);
      if (i) D.push(D[i - 1] + l1); if (!l1) u1 = u2; if (!Math.hypot(u2[0], u2[1])) u2 = u1;
      const L1 = Math.hypot(u1[0], u1[1]) || 1, L2 = Math.hypot(u2[0], u2[1]) || 1, n1 = [-u1[1] / L1, u1[0] / L1], n2 = [-u2[1] / L2, u2[0] / L2];
      let mx = n1[0] + n2[0], my = n1[1] + n2[1]; const l = Math.hypot(mx, my) || 1; mx /= l; my /= l; const k = 1 / Math.max(.5, mx * n1[0] + my * n1[1]); N.push([mx * k, my * k]);
    }
    const bahn = s.art === "rail" || s.art === "transit", hb = i => .14 + HB[i] * (bahn ? .9 : 1.05);
    const X = sg => i => nb[sg][i] || ws / 2, frei = sg => i => !nb[sg][i];
    GF.streifen(P, N, i => -(nb[-1][i] || wa / 2), s.art === "transit" ? .03 : 0, i => nb[1][i] || wa / 2, s.art === "transit" ? .03 : 0, BELAG[s.art], "auf");   // Belag wie die Strasse / Schotter
    G.streifen(P, N, i => -X(-1)(i), -1.2, X(1), -1.2, FARBE.seite, "ab");                    // Unterseite
    for (const sg of [1, -1]) {
      const f = frei(sg), oben = i => f(i) ? .14 : 0;
      G.streifen(P, N, sg * wa / 2, 0, sg * wa / 2, oben, FARBE.rand, -sg);              // Randstein
      G.streifen(P, N, sg * wa / 2, oben, i => sg * (f(i) ? ws / 2 : wa / 2), oben, FARBE.rand, "auf");
      G.streifen(P, N, i => sg * X(sg)(i), i => f(i) ? .14 : -1.2, i => sg * X(sg)(i), -1.2, FARBE.seite, sg);   // Stirn der Platte
      const q1 = sg * (ws / 2 - .3), q2 = sg * (ws / 2 - .04), hbs = i => f(i) ? hb(i) : -1.3, fuss = i => f(i) ? .14 : -1.3;   // Brüstung
      G.streifen(P, N, q1, fuss, q1, hbs, FARBE.bruestung, -sg); G.streifen(P, N, q1, hbs, q2, hbs, FARBE.bruestung, "auf"); G.streifen(P, N, q2, hbs, q2, fuss, FARBE.bruestung, sg);
      if (s.art === "rail") { const q = sg * .7175;                                       // Schienen auf dem Schotter
        GF.streifen(P, N, q - .04, .1, q - .04, .27, STAHL, -sg); GF.streifen(P, N, q - .04, .27, q + .04, .27, STAHL, "auf"); GF.streifen(P, N, q + .04, .27, q + .04, .1, STAHL, sg); }
      else if (bahn) GF.streifen(P, N, sg * .5 - .05, .07, sg * .5 + .05, .07, RILLE, "auf");   // Tram: Rillenschienen bündig im Belag
      else if (s.art === "motorway" || s.art === "trunk") { const r = s.rampe ? MARKE.rampe : MARKE.rand; GF.streifen(P, N, sg * (r - .1), .06, sg * (r + .1), .06, WEISS, "auf"); }   // Randlinien
    }
    // gestrichelte Mittellinie (wie auf der Strasse)
    const strich = (an, takt) => { for (let i = 1; i < M; i++) { const a = P[i - 1], b = P[i], l = D[i] - D[i - 1]; if (l < .01) continue; const nx = -(b[1] - a[1]) / l * .09, ny = (b[0] - a[0]) / l * .09;
      for (let k = Math.floor(D[i - 1] / takt); k * takt < D[i]; k++) { const t0 = Math.max(D[i - 1], k * takt), t1 = Math.min(D[i], k * takt + an); if (t1 <= t0) continue;
        const at = t => { const u = (t - D[i - 1]) / l; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + .06]; }, A = at(t0), B = at(t1);
        GF.quad([A[0] + nx, A[1] + ny, A[2]], [B[0] + nx, B[1] + ny, B[2]], [B[0] - nx, B[1] - ny, B[2]], [A[0] - nx, A[1] - ny, A[2]], WEISS, [0, 0, 1]); } } };
    if ((s.art === "motorway" || s.art === "trunk") && !s.rampe) strich(6, 18); else if (["primary", "secondary", "tertiary"].includes(s.art) && !s.einweg) strich(3, 9);
    // Pfeiler mit Kopf etwa alle 35 m, wo die Fahrbahn mehr als 4 m über dem Gelände liegt
    for (let t = 17; t < D[M - 1] - 8; t += 35) {
      let i = 1; while (i < M - 1 && D[i] < t) i++; const u = (t - D[i - 1]) / ((D[i] - D[i - 1]) || 1);
      const q = [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u], zDeck = P[i - 1][2] + (P[i][2] - P[i - 1][2]) * u;
      const zg = hoeheXY(q); if (zg == null || zDeck - zg < 4) continue;
      const dx = P[i][0] - P[i - 1][0], dy = P[i][1] - P[i - 1][1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      G.balken([q[0] - ux * .8, q[1] - uy * .8], [q[0] + ux * .8, q[1] + uy * .8], ws * .42, zg - 2, zDeck - 2, zg - 2, zDeck - 2, FARBE.pfeiler, FARBE.pfeiler);
      G.balken([q[0] - ux * 1.1, q[1] - uy * 1.1], [q[0] + ux * 1.1, q[1] + uy * 1.1], ws * .8, zDeck - 2, zDeck - 1.2, zDeck - 2, zDeck - 1.2, FARBE.pfeiler, FARBE.pfeiler);
    }
    // Widerlager an wirklichen Enden: Block unter dem Plattenende und zwei Flügelmauern schräg ins Land
    const lager = (i, j) => { const a = P[i], b = P[j], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, nx = -uy, ny = ux, z = a[2];
      G.balken([a[0] - ux * 1.2, a[1] - uy * 1.2], [a[0] + ux * 1.3, a[1] + uy * 1.3], ws + .8, z - 7, z - 1.2, z - 7, z - 1.2, FARBE.pfeiler, FARBE.pfeiler);
      for (const sg of [1, -1]) { if (nb[sg][i]) continue; const c = [a[0] + nx * sg * (ws / 2 + .15), a[1] + ny * sg * (ws / 2 + .15)], e = [c[0] - ux * 3.2 + nx * sg * 1.3, c[1] - uy * 3.2 + ny * sg * 1.3]; G.balken(c, e, .45, z - 7, z + .14, z - 7, z - 1.6, FARBE.pfeiler, FARBE.pfeiler); } };
    if (e0) lager(1, 2); if (e1) lager(M - 2, M - 3);
    // Fahrbahnlinie (ohne die Verlängerung ins Land) nur von der Kachel, in der ihre Mitte liegt – sonst doppelt
    const Pd = P.slice(e0 ? 1 : 0, e1 ? M - 1 : M), mitte = Pd[Pd.length >> 1];
    if (mitte && drin(mitte[0], mitte[1])) decks.push({ bahn, w: ws, P: Pd });
    decksAlle.push({ bahn, w: ws, P: Pd });
    n++;
  }
  return { beton: G.N, flach: GF.N, decks, decksAlle, zahl: { bauwerke: n, decks: decks.length } };
}
// Fahrbahnlinien als Netz (Punkte; Merkmale l = Nummer der Linie, b = Bahn 0/1, w = Plattenbreite in dm)
export function decksNetz(decks) {
  const N = new Netz("decks", [["l", "u16", 1], ["b", "u8", 1], ["w", "u8", 1]]);
  decks.forEach((d, i) => { for (const q of d.P) N.v(q[0], q[1], q[2], i, d.bahn ? 1 : 0, Math.min(255, Math.round(d.w * 10))); });
  return N;
}
export function decksAusNetz(D) {   // → [{bahn, w, P: [[x, y, z], …]}] (lokal)
  const L = []; if (!D) return L;
  for (let i = 0; i < D.nv; i++) { const k = D.mk.l[i]; if (!L[k]) L[k] = { bahn: D.mk.b[i] === 1, w: D.mk.w[i] / 10, P: [] }; L[k].P.push([D.pos[i * 3], D.pos[i * 3 + 1], D.pos[i * 3 + 2]]); }
  return L.filter(Boolean);
}

// Fahrbahnhöhe an (x, y) aus einer Liste von Fahrbahnlinien (lokal) – wie deckHoehe in web/src/karte/decks.js
export function deckIndex(decks) {
  const Z = 40, R = new Map(), key = (a, b) => a + "," + b;
  decks.forEach((s, si) => { for (let i = 1; i < s.P.length; i++) { const a = s.P[i - 1], b = s.P[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Z));
    for (let k = 0; k <= n; k++) { const q = key(Math.floor((a[0] + (b[0] - a[0]) * k / n) / Z), Math.floor((a[1] + (b[1] - a[1]) * k / n) / Z)); let L = R.get(q); if (!L) R.set(q, L = []); if (!L.length || L[L.length - 1][0] !== si || L[L.length - 1][1] !== i) L.push([si, i]); } } });
  return (x, y, bahn, rand = 1.5, richtung) => {
    if (!decks.length) return null; const cx = Math.floor(x / Z), cy = Math.floor(y / Z); let bd = Infinity, bz = null;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const [si, i] of R.get(key(cx + dx, cy + dy)) || []) { const s = decks[si]; if (bahn != null && s.bahn !== bahn) continue;
      const a = s.P[i - 1], b = s.P[i], ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey; if (!l2) continue;
      let t = ((x - a[0]) * ex + (y - a[1]) * ey) / l2; if (t < -.02 || t > 1.02) continue; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(a[0] + ex * t - x, a[1] + ey * t - y); if (d > s.w / 2 + rand || d >= bd) continue;
      if (richtung) { const rl = Math.hypot(richtung[0], richtung[1]) || 1; if (Math.abs(ex * richtung[0] + ey * richtung[1]) / (Math.sqrt(l2) * rl) < .75) continue; }
      bd = d; bz = a[2] + (b[2] - a[2]) * t; }
    return bz;
  };
}
