// Fahrleitungen – gemeinsame Rechnung (Server baut damit die 3D-Kacheln /api/3d/fahrleitung). Übertragen aus
// web/src/karte/fahrleitung.js (Stand 20.11.2026): nur wo OSM das Gleis als elektrifiziert führt, gezeichnet entlang der
// swisstopo-Kartengleise. Masten nur von Gleispunkten in der Kachel; Drähte (Liniensegmente) mit Mitte in der Kachel.
// Lokale Meter ab Kachelecke NW, y nach Süden.
import { Netz } from "./netze.mjs";

const SCHRITT = 4;
const lin = c => c.map(v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)), hex = h => lin([1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
export const FL_TAFEL = [hex("#7d848a"), hex("#5f666c"), hex("#8a9197")];   // Mast, Mast dunkel, Joch – nur hinten ergänzen!
const MAST = 0, MAST_D = 1, JOCH = 2;

// Quader mit Normalen (wie Geo.balken in welt3d.js) direkt in ein Netz
function balken(N, a, b, w, za0, za1, zb0, zb1, colOben, colSeite) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ex = -dy / L, ey = dx / L, nx = ex * w / 2, ny = ey * w / 2;
  const A0 = [a[0] + nx, a[1] + ny], A1 = [a[0] - nx, a[1] - ny], B0 = [b[0] + nx, b[1] + ny], B1 = [b[0] - nx, b[1] - ny];
  const quad = (p, q, r, s, col, n) => { const nn = n.map(v => Math.round(v * 127)), I = [p, q, r, s].map(c => N.v(c[0], c[1], c[2], nn, col)); N.t(I[0], I[1], I[2]); N.t(I[0], I[2], I[3]); };
  const P = (q, z) => [q[0], q[1], z];
  quad(P(A0, za1), P(B0, zb1), P(B1, zb1), P(A1, za1), colOben, [0, 0, 1]);
  quad(P(A0, za0), P(B0, zb0), P(B0, zb1), P(A0, za1), colSeite, [ex, ey, 0]);
  quad(P(A1, za1), P(B1, zb1), P(B1, zb0), P(A1, za0), colSeite, [-ex, -ey, 0]);
  quad(P(A1, za0), P(B1, zb0), P(B0, zb0), P(A0, za0), colSeite, [0, 0, -1]);
  quad(P(A0, za0), P(A1, za0), P(A1, za1), P(A0, za1), colSeite, [-dx / L, -dy / L, 0]);
  quad(P(B0, zb0), P(B1, zb0), P(B1, zb1), P(B0, zb1), colSeite, [dx / L, dy / L, 0]);
}

// linien: Kartengleise [{pts, p}] (lokal, ganze Linien aus 3 × 3 Kacheln); elektro: OSM-Gleise mit Fahrleitung [[[x, y], …], …];
// hoehe(q) Gelände (überhöht); deck(x, y, bahn, rand, richtung) Fahrbahnhöhe der Brücken; S Kachelbreite
export function* bauFahrleitung({ linien, elektro, hoehe, deck, S }) {
  const drin = (x, y) => x >= 0 && x < S && y >= 0 && y < S, R = 120;   // Arbeitsbereich: Kachel + 120 m (Querschnitte, Joche)
  const nah = q => q[0] > -R && q[0] < S + R && q[1] > -R && q[1] < S + R;
  const gelaende = q => { const z = hoehe(q); return z == null || isNaN(z) ? null : z; };
  const ER = new Map(), EZ = 20, ek = (x, y) => Math.floor(x / EZ) + "," + Math.floor(y / EZ); let nE = 0;
  for (const P of elektro) { if (!P.some(nah)) continue; nE++;
    for (let i = 1; i < P.length; i++) { const a2 = P[i - 1], b = P[i], l = Math.hypot(b[0] - a2[0], b[1] - a2[1]); if (l < .3) continue; const e = { a: a2, l, ux: (b[0] - a2[0]) / l, uy: (b[1] - a2[1]) / l };
      for (let s0 = 0; s0 <= l + 9; s0 += 10) { const u = Math.min(l, s0), kk = ek(a2[0] + e.ux * u, a2[1] + e.uy * u); let L = ER.get(kk); if (!L) ER.set(kk, L = []); if (L[L.length - 1] !== e) L.push(e); } } }
  const leer = { netze: [], zahl: { gleise: 0, elektrisch: 0, masten: 0, joche: 0 } };
  if (!nE) return leer;
  const elektrisch = (x, y, ux, uy) => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const e of ER.get(Math.floor(x / EZ + dx) + "," + Math.floor(y / EZ + dy)) || []) {
    if (Math.abs(ux * e.ux + uy * e.uy) < .85) continue; const t = Math.max(0, Math.min(e.l, (x - e.a[0]) * e.ux + (y - e.a[1]) * e.uy)); if (Math.hypot(e.a[0] + e.ux * t - x, e.a[1] + e.uy * t - y) <= 5) return true; } return false; };
  // Kartengleise (ohne Tunnel, Zahnrad/Standseilbahn), alle 4 m, mit Höhe (Brücke: Fahrbahn der 3D-Brücke)
  const gleise = [];
  for (const { pts: roh, p } of linien) { yield;
    if ((p.class !== "rail" && p.class !== "transit") || p.brunnel === "tunnel") continue;
    if (/funicular|rack|cable/.test(p.subclass || "")) continue;
    if (roh.length < 2 || !roh.some(nah)) continue;
    const P = []; for (let i = 1; i < roh.length; i++) { const a = roh[i - 1], b = roh[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / SCHRITT)); if (l < .2) continue;
      for (let j = P.length ? 1 : 0; j <= n; j++) P.push({ x: a[0] + (b[0] - a[0]) * j / n, y: a[1] + (b[1] - a[1]) * j / n, ux: (b[0] - a[0]) / l, uy: (b[1] - a[1]) / l }); }
    if (P.length < 2) continue;
    const tram = p.class === "transit" && /tram/.test(p.subclass || "tram"), bru = p.brunnel === "bridge";
    for (const q of P) { q.nah = nah([q.x, q.y]); q.in = drin(q.x, q.y); q.el = q.nah && elektrisch(q.x, q.y, q.ux, q.uy);
      let zz = null; if (bru && q.nah) zz = deck(q.x, q.y, true, 1.5, [q.ux, q.uy]);
      q.z = q.nah ? (zz != null ? zz : gelaende([q.x, q.y])) : null; }
    // Lage entlang des Gleises (für die Mastabstände) – ab dem Anfang der ganzen Linie, damit Nachbarkacheln gleich zählen
    let s = 0; P[0].s = 0; for (let i = 1; i < P.length; i++) { s += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y); P[i].s = s; }
    const g = { P, tram, id: gleise.length }; for (const q of P) q.g = g; gleise.push(g);
  }
  const GR = new Map(), GZ = 15, gk = (x, y) => Math.floor(x / GZ) + "," + Math.floor(y / GZ); let nEl = 0;
  for (const g of gleise) for (const q of g.P) if (q.el && q.z != null) { nEl++; const k = gk(q.x, q.y); let L = GR.get(k); if (!L) GR.set(k, L = []); L.push({ g, q }); }
  const querschnitt = (q) => {   // Gleise quer zu q (±30 m), je Gleis der Punkt nächst der Querlinie: [{off, q, g}]
    const nx = -q.uy, ny = q.ux, best = new Map();
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (const e of GR.get(Math.floor(q.x / GZ + dx) + "," + Math.floor(q.y / GZ + dy)) || []) {
      const ex = e.q.x - q.x, ey = e.q.y - q.y, laengs = ex * q.ux + ey * q.uy, quer = ex * nx + ey * ny; if (Math.abs(laengs) > 2.5 || Math.abs(quer) > 30) continue;
      if (Math.abs(e.q.ux * q.ux + e.q.uy * q.uy) < .92) continue;
      const alt = best.get(e.g.id); if (!alt || Math.abs(laengs) < alt.l) best.set(e.g.id, { off: quer, l: Math.abs(laengs), q: e.q, g: e.g }); }
    // dasselbe Gleis aus zwei Stücken (z. B. Brücke und offenes Gleis treffen sich hier) nur einmal zählen
    const L = [...best.values()].sort((a, b) => a.off - b.off), o = [];
    for (const e of L) { const v = o[o.length - 1]; if (v && e.off - v.off < 1.2) { if (e.g === q.g || e.l < v.l) o[o.length - 1] = e; continue; } o.push(e); }
    return o;
  };
  const G = new Netz("masten", [["n", "i8", 3], ["c", "u8", 1]]), D = new Netz("draht");
  const linie = (a, b) => { if (!drin((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) return; D.v(a[0], a[1], a[2]); D.v(b[0], b[1], b[2]); };
  const mast = (x, y, z0, h, ux, uy) => { const w = .14; balken(G, [x - ux * w, y - uy * w], [x + ux * w, y + uy * w], .28, z0 - .3, z0 + h, z0 - .3, z0 + h, MAST, MAST_D); };
  let masten = 0, joche = 0;
  for (const g of gleise) { yield;
    const P = g.P, SP = g.tram ? 35 : 55, hD = g.tram ? 5.8 : 5.5;
    // Fahrdraht (Zickzack ±20 cm zwischen den Masten) und Tragseil
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i]; if (!a.el || !b.el || a.z == null || b.z == null) continue;
      const zz = s => { const t = (s / SP) % 2; return (t < 1 ? t : 2 - t) * .4 - .2; }, nx = -a.uy, ny = a.ux;
      linie([a.x + nx * zz(a.s), a.y + ny * zz(a.s), a.z + hD], [b.x + nx * zz(b.s), b.y + ny * zz(b.s), b.z + hD]);
      if (!g.tram) linie([a.x, a.y, a.z + 6.8], [b.x, b.y, b.z + 6.8]); }
    // Masten: an Vielfachen von SP entlang des Gleises; erzeugt nur vom äussersten Gleis links im Querschnitt, nur in der Kachel
    for (let i = 1; i < P.length; i++) {
      const q = P[i]; if (!q.el || q.z == null || !q.in || Math.floor(q.s / SP) === Math.floor(P[i - 1].s / SP)) continue;
      const Q = querschnitt(q); if (!Q.length || Q[0].g !== g) continue;
      const grp = [Q[0]]; for (let k = 1; k < Q.length; k++) { if (Q[k].off - grp[grp.length - 1].off > 12) break; grp.push(Q[k]); }
      const nx = -q.uy, ny = q.ux, at = (off, z) => [q.x + nx * off, q.y + ny * off, z];
      const z0 = Math.min(...grp.map(e => e.q.z)), lo = grp[0].off, hi = grp[grp.length - 1].off;
      const boden = off => { const p = at(off, 0), e = gelaende(p); return e == null || e < z0 - 3 ? z0 : Math.min(e, z0 + 2); };
      // Drähte am Mast dürfen über den Kachelrand reichen: direkt eintragen (der Mast gehört dieser Kachel)
      const dl = (a, b) => { D.v(a[0], a[1], a[2]); D.v(b[0], b[1], b[2]); };
      if (g.tram) {
        const a = lo - 4, b = hi + 4, za = boden(a), zb = boden(b), h = 7.2;
        mast(...at(a).slice(0, 2), za, h, q.ux, q.uy); mast(...at(b).slice(0, 2), zb, h, q.ux, q.uy); masten += 2;
        dl(at(a, za + h - .4), at(b, zb + h - .4));
        for (const e of grp) dl(at(e.off, z0 + 6.55), at(e.off, e.q.z + 5.8));
        continue;
      }
      if (grp.length >= 3) {
        const a = lo - 3.4, b = hi + 3.4, za = boden(a), zb = boden(b), zt = z0 + 7.6;
        mast(...at(a).slice(0, 2), za, zt + .5 - za, q.ux, q.uy); mast(...at(b).slice(0, 2), zb, zt + .5 - zb, q.ux, q.uy); masten += 2; joche++;
        const A = at(a), B = at(b); balken(G, [A[0], A[1]], [B[0], B[1]], .35, zt, zt + .45, zt, zt + .45, JOCH, MAST_D);
        for (const e of grp) { dl(at(e.off, zt), at(e.off, e.q.z + 6.8)); dl(at(e.off, e.q.z + 6.8), at(e.off, e.q.z + 5.5)); }
        continue;
      }
      const seiten = grp.length === 1 ? [[lo - 3.2, grp[0]]] : [[lo - 3.2, grp[0]], [hi + 3.2, grp[grp.length - 1]]];
      for (const [mo, e] of seiten) {
        const zb = boden(mo), h = Math.max(7.6, e.q.z + 7.4 - zb); mast(...at(mo).slice(0, 2), zb, h, q.ux, q.uy); masten++;
        const M = at(mo), W = at(e.off), dx = W[0] - M[0], dy = W[1] - M[1], l = Math.hypot(dx, dy) || 1, ex = W[0] + dx / l * .4, ey = W[1] + dy / l * .4;
        balken(G, [M[0], M[1]], [ex, ey], .07, e.q.z + 6.0, e.q.z + 6.08, e.q.z + 5.7, e.q.z + 5.78, MAST_D, MAST_D);   // Ausleger (Rohr)
        dl([M[0], M[1], zb + h - .1], [ex, ey, e.q.z + 6.85]);   // Abspannung zum Tragseil
        dl([W[0], W[1], e.q.z + 5.74], [W[0], W[1], e.q.z + 5.5]);
      }
    }
  }
  return { netze: [G, D], zahl: { gleise: gleise.length, elektrisch: nEl, masten, joche } };
}
