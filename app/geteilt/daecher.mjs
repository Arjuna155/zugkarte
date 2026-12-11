// Dächer, Fenster und Schattenklötze der Häuser – gemeinsame Rechnung (Server baut damit die 3D-Kacheln, der Browser
// nimmt die Formeln und Farben). Ursprung: web/src/karte/daecher.js (Fassung 13.11./21.11.2026), ohne three.js.
// Mauern zeichnet weiterhin die Grundkarte (fill-extrusion «gebaeude-3d», ab Zoom ZD bis zur Traufe, welt3d.js).
import { hexLin } from "./strassen.mjs";
import { Netz } from "./netze.mjs";

export const ZD = 15;
// Dachhöhe aus der Gesamthöhe (render_height = bis zum First): Mauern ab Zoom ZD nur bis zur Traufe (welt3d.js nutzt
// dieselbe Formel als Ausdruck), das Dach endet genau auf der Gesamthöhe. Gilt für Häuser H_MIN … H_MAX ohne Unterbau.
export const H_MIN = 3.5, H_MAX = 22, DACH_ANTEIL = .32, DACH_MIN = 1.8, DACH_MAX = 6;
export const dachH = H => Math.max(DACH_MIN, Math.min(DACH_MAX, DACH_ANTEIL * H));
// Fassadenfarben: gleiche Liste und Wahl (Kennung % Anzahl) wie die Gebäude-Ebene in welt3d.js
export const FASSADE = ["#ebe6dc", "#e3ddd0", "#efece6", "#e6dccb", "#dcd8d1", "#e9e1d3", "#e8dcbf", "#d8dcd5", "#ead8cf", "#f1efe9"];
const ZIEGEL = ["#c0644a", "#b0583d", "#c9775a", "#a1523b", "#b86d55"], GRAU = ["#7a7e83", "#86827d", "#6e6a66", "#8f8a83"];
const KIES = ["#c9c4b9", "#bfbab0", "#cfcbc3", "#b8b5ae"];
const GLAS = ["#3a4651", "#33404b", "#40505c", "#2e3a44", "#46525b"], RAHMEN = "#f6f4ef", LADEN = ["#4f6b4a", "#61744f", "#7d8b91", "#8a5a3c", "#5a6e7d", "#9a4a3a"];
export const FENSTERLICHT = ["#ffd58f", "#ffe3a8", "#ffcc7a", "#fff0cf", "#dfe7ff"];
export const SCHNEEWEISS = "#eef1f4";

// Farbtafel der Dachkacheln (lineare Farben). Reihenfolge nur hinten ergänzen (Kacheln speichern den Index)!
const TAFEL = [];   // [hex, Faktor]
const T = (hex, f = 1) => { let i = TAFEL.findIndex(e => e[0] === hex && e[1] === f); if (i < 0) { TAFEL.push([hex, f]); i = TAFEL.length - 1; } return i; };
for (const h of [...ZIEGEL, ...GRAU, ...KIES, ...FASSADE]) T(h);
for (const h of [...ZIEGEL, ...GRAU]) T(h, .93);
const KAMIN = T("#c4bcb7"), KAMIN_D = T("#7c7c7e"), LUEFT = T("#cecfd1");   // = lineare Farben {.55 .5 .47}, {.2 .2 .21}, {.62 .63 .64} der alten Fassung
for (const h of [...GLAS, RAHMEN, ...LADEN, ...FENSTERLICHT]) T(h);
export const DACH_TAFEL = TAFEL.map(([h, f]) => hexLin(h).map(v => v * f));
export const tafelIndex = T;

export function hash(n) { let h = (n | 0) * 2654435761 | 0; h = (h ^ (h >>> 15)) * 2246822519 | 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }
// konvexe Hülle (Monotone Chain) und kleinstes umschliessendes Rechteck (je Hüllkante als Richtung)
export function huelle(P) {
  const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), kr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const u = [], l = []; for (const q of p) { while (l.length > 1 && kr(l[l.length - 2], l[l.length - 1], q) <= 0) l.pop(); l.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (u.length > 1 && kr(u[u.length - 2], u[u.length - 1], q) <= 0) u.pop(); u.push(q); }
  return l.slice(0, -1).concat(u.slice(0, -1));
}
export function rechteck(H) {
  let best = null;
  for (let i = 0; i < H.length; i++) {
    const a = H[i], b = H[(i + 1) % H.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of H) { const s = q[0] * ux + q[1] * uy, t = -q[0] * uy + q[1] * ux; u0 = Math.min(u0, s); u1 = Math.max(u1, s); v0 = Math.min(v0, t); v1 = Math.max(v1, t); }
    const A = (u1 - u0) * (v1 - v0); if (!best || A < best.A) best = { A, ux, uy, u0, u1, v0, v1 };
  }
  if (!best) return null;
  const { ux, uy, u0, u1, v0, v1 } = best, cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  let a = (u1 - u0) / 2, b = (v1 - v0) / 2, ax = [ux, uy], bx = [-uy, ux];
  if (b > a) { [a, b] = [b, a]; [ax, bx] = [bx, ax]; }   // a = halbe Länge (First), b = halbe Breite
  return { A: best.A, a, b, ax, bx, cx: cu * ux - cv * uy, cy: cu * uy + cv * ux };
}
const sflaeche = P => { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
const drin = (q, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
// Umriss um d nach innen (d < 0: nach aussen) verschieben: jede Ecke entlang der Winkelhalbierenden
export function einruecken(P, d) {
  const n = P.length, sg = sflaeche(P) >= 0 ? 1 : -1, N = [];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; N.push([-sg * (b[1] - a[1]) / L, sg * (b[0] - a[0]) / L]); }
  return P.map((p, i) => { const n1 = N[(i - 1 + n) % n], n2 = N[i], k = Math.max(.25, 1 + n1[0] * n2[0] + n1[1] * n2[1]); return [p[0] + (n1[0] + n2[0]) / k * d, p[1] + (n1[1] + n2[1]) / k * d]; });
}
function einrueckenOk(P, Q) {
  const a0 = sflaeche(P), a1 = sflaeche(Q); if (Math.sign(a0) !== Math.sign(a1) || Math.abs(a1) < Math.abs(a0) * .04) return false;
  for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; if ((P[j][0] - P[i][0]) * (Q[j][0] - Q[i][0]) + (P[j][1] - P[i][1]) * (Q[j][1] - Q[i][1]) <= 0) return false; if (!drin(Q[i], P)) return false; }
  return true;
}
// Dreiecke eines einfachen Vielecks (Ohren abschneiden; Umrisse ≤ 60 Ecken) → [[i, j, k], …], leer, wenn es nicht aufgeht
export function dreiecke(P) {
  const n = P.length; if (n < 3) return []; const V = []; for (let i = 0; i < n; i++) V.push(i); if (sflaeche(P) < 0) V.reverse();
  const kr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const imDreieck = (p, a, b, c) => kr(a, b, p) >= 0 && kr(b, c, p) >= 0 && kr(c, a, p) >= 0;
  const aus = []; let schutz = 0;
  while (V.length > 3 && schutz++ < n * n) {
    let ok = false;
    for (let i = 0; i < V.length; i++) {
      const ia = V[(i - 1 + V.length) % V.length], ib = V[i], ic = V[(i + 1) % V.length], a = P[ia], b = P[ib], c = P[ic];
      if (kr(a, b, c) <= 1e-9) continue;
      let ohr = true; for (const j of V) { if (j === ia || j === ib || j === ic) continue; const q = P[j]; if ((q[0] === a[0] && q[1] === a[1]) || (q[0] === b[0] && q[1] === b[1]) || (q[0] === c[0] && q[1] === c[1])) continue; if (imDreieck(q, a, b, c)) { ohr = false; break; } }
      if (!ohr) continue; aus.push([ia, ib, ic]); V.splice(i, 1); ok = true; break;
    }
    if (!ok) return aus.length ? aus.concat(faecher(V)) : faecher(V);   // entartet: Rest als Fächer (wie three.js, das dann oft leer lässt)
  }
  if (V.length === 3) aus.push([V[0], V[1], V[2]]);
  return aus;
}
const faecher = V => { const o = []; for (let i = 1; i + 1 < V.length; i++) o.push([V[0], V[i], V[i + 1]]); return o; };

// ---- Häuser aufbereiten (wie bauen() in der alten daecher.js) ----
// g = {ring: [[x, y], …] lokale Meter (offen, ohne Wiederholung des ersten Punkts), H, H0, id, lng, lat}; hoehe(x, y) = Gelände (überhöht, wie die Karte)
export function haus(g, hoehe, ueberhoehung) {
  const H = g.H, H0 = g.H0; if (!(H >= 3)) return null; const nurFenster = !(H >= H_MIN && H <= H_MAX) || H0 > 0;
  const ring = g.ring, n = ring.length; if (n < 3 || n > 59) return null;
  let sx = 0, sy = 0; for (const q of ring) { sx += q[0]; sy += q[1]; } const x = sx / n, y = sy / n;
  const P = ring.map(q => [q[0] - x, q[1] - y]);
  const Hu = huelle(P); if (Hu.length < 3) return null; const r = rechteck(Hu); if (!r) return null;
  const A = Math.abs(sflaeche(P)), schraeg = !(r.A > 650 || r.A < 25 || A / r.A < .8 || r.a / r.b > 4.5);
  const fest = Math.round(g.lng * 2e5) * 31 + Math.round(g.lat * 2e5), h = hash(fest), klein = A < 900 && H <= 16;
  const z = hoehe(x, y); if (z == null || isNaN(z)) return null;
  return { x, y, H, H0, r, id: g.id, h, fest, z, meer: z / ueberhoehung, schraeg: schraeg && !nurFenster, walm: !schraeg && klein && hash(fest + 5) < .82, nurFenster, P, A };
}

const istGrau = b => b.meer > 1100 ? b.h < .75 : b.h < .18;
const dachIdx = (b, f = 1) => T(istGrau(b) ? GRAU[Math.floor(b.h * 40) % GRAU.length] : ZIEGEL[Math.floor(b.h * 50) % ZIEGEL.length], f);
const schneeZ = b => 1 + Math.round(((b.h * 17.3) % 1) * 254);   // Zufall der Übergangszone (schnee.js schneeAnteil)

// Dachnetz: Merkmale n (Normale, i8 × 3), c (Farbe), s (0 = kein Schnee, sonst 1 + Zufall · 254), m (Höhe ü. M. in m)
const neuesDach = () => new Netz("dach", [["n", "i8", 3], ["c", "u8", 1], ["s", "u8", 1], ["m", "u16", 1]]);
function flaeche(N, b, Q, c, schnee, nor) {   // Vieleck Q (3 oder 4 Ecken) mit gemeinsamer Normale
  const nn = [Math.round(nor[0] * 127), Math.round(nor[1] * 127), Math.round(nor[2] * 127)], s = schnee ? schneeZ(b) : 0, m = Math.max(0, Math.min(65535, Math.round(b.meer)));
  const I = Q.map(q => N.v(q[0], q[1], q[2], nn, c, s, m));
  N.t(I[0], I[1], I[2]); if (I.length === 4) N.t(I[0], I[2], I[3]);
}
function normale(A, B, C, aus) {
  const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
  let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l);
  if (aus ? n[0] * aus[0] + n[1] * aus[1] < 0 : n[2] < 0) n = n.map(q => -q);
  if (!(n[0] || n[1] || n[2])) n = [0, 0, 1];
  return n;
}
const tri = (N, b, A, B, C, c, schnee, aus) => flaeche(N, b, [A, B, C], c, schnee, normale(A, B, C, aus));
const quad = (N, b, A, B, C, D, c, schnee) => flaeche(N, b, [A, B, C, D], c, schnee, normale(A, B, C));
function kasten(N, b, cx, cy, ux, uy, la, lb, z0, z1, c, cd) {
  const vx = -uy, vy = ux, E = [[-la, -lb], [la, -lb], [la, lb], [-la, lb]].map(([s, t]) => [cx + ux * s + vx * t, cy + uy * s + vy * t]);
  for (let i = 0; i < 4; i++) { const a = E[i], q = E[(i + 1) % 4], mx = (a[0] + q[0]) / 2 - cx, my = (a[1] + q[1]) / 2 - cy, l = Math.hypot(mx, my) || 1;
    flaeche(N, b, [[a[0], a[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [a[0], a[1], z1]], c, false, [mx / l, my / l, 0]); }
  flaeche(N, b, E.map(e => [e[0], e[1], z1]), cd, false, [0, 0, 1]);
}
function dach(N, b) {
  const r = b.r, o = .45, a = r.a + o * .7, w = r.b + o, walm = r.a / r.b < 1.35 || b.h < .22;
  const z0 = b.z + b.H - dachH(b.H) - .05, rh = Math.min(b.z + b.H - z0, r.b * (b.meer > 1100 ? .75 : 1.1)), z1 = z0 + rh;
  const cx = b.x + r.cx, cy = b.y + r.cy, [ux, uy] = r.ax, [vx, vy] = r.bx;
  const P = (s, t, z) => [cx + ux * s + vx * t, cy + uy * s + vy * t, z];
  const C = dachIdx(b), CW = T(FASSADE[b.id % FASSADE.length]);
  const e = [P(-a, -w, z0), P(a, -w, z0), P(a, w, z0), P(-a, w, z0)];
  if (walm) { const f = Math.max(0, a - w * .9), F1 = P(-f, 0, z1), F2 = P(f, 0, z1);
    quad(N, b, e[0], e[1], F2, F1, C, true); quad(N, b, e[2], e[3], F1, F2, C, true); tri(N, b, e[1], e[2], F2, C, true); tri(N, b, e[3], e[0], F1, C, true);
  } else { const F1 = P(-a, 0, z1), F2 = P(a, 0, z1), G = [P(-r.a, -r.b, z0), P(r.a, -r.b, z0), P(r.a, r.b, z0), P(-r.a, r.b, z0)];
    quad(N, b, e[0], e[1], F2, F1, C, true); quad(N, b, e[2], e[3], F1, F2, C, true);
    tri(N, b, G[3], G[0], P(-r.a, 0, z1), CW, false, [-ux, -uy]); tri(N, b, G[1], G[2], P(r.a, 0, z1), CW, false, [ux, uy]); }
  if (hash(b.fest + 11) < .6) { const s = (hash(b.fest + 12) - .5) * 1.2 * r.a, t = (hash(b.fest + 13) < .5 ? -1 : 1) * w * .28, zf = z1 - (Math.abs(t) / w) * (z1 - z0), K = P(s, t, 0);
    kasten(N, b, K[0], K[1], ux, uy, .3, .3, zf - .8, zf + 1, KAMIN, KAMIN_D); }
}
function walmUmriss(N, b) {
  const P = b.P, z0 = b.z + b.H - dachH(b.H) - .05, hoch = b.z + b.H - z0, steil = b.meer > 1100 ? .6 : .8;
  let Q = null, d = Math.min(hoch / steil, b.r.b * .95);
  for (let v = 0; v < 4 && !Q; v++, d *= .6) { const q = einruecken(P, d); if (einrueckenOk(P, q)) Q = q; }
  if (!Q || d < .8) return false; d /= .6;
  const z1 = z0 + Math.min(hoch, d * steil), O = einruecken(P, -.4), C = dachIdx(b), zt = z0 - .4 * steil * .5;
  for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length, A = [b.x + O[i][0], b.y + O[i][1], zt], B = [b.x + O[j][0], b.y + O[j][1], zt], Cc = [b.x + Q[j][0], b.y + Q[j][1], z1], D = [b.x + Q[i][0], b.y + Q[i][1], z1];
    tri(N, b, A, B, Cc, C, true); tri(N, b, A, Cc, D, C, true); }
  const Cp = dachIdx(b, .93); for (const t of dreiecke(Q)) flaeche(N, b, t.map(i => [b.x + Q[i][0], b.y + Q[i][1], z1]), Cp, true, [0, 0, 1]);
  if (hash(b.fest + 11) < .55) { const k = Q[Math.floor(hash(b.fest + 12) * Q.length)], m = [Q.reduce((s, q) => s + q[0], 0) / Q.length, Q.reduce((s, q) => s + q[1], 0) / Q.length], t = .35;
    kasten(N, b, b.x + k[0] + (m[0] - k[0]) * t, b.y + k[1] + (m[1] - k[1]) * t, b.r.ax[0], b.r.ax[1], .3, .3, z1 - 1, z1 + .9, KAMIN, KAMIN_D); }
  return true;
}
function mauer(N, b, z0, z1) {
  const P = b.P, CW = T(FASSADE[b.id % FASSADE.length]), sg = sflaeche(P) >= 0 ? 1 : -1;
  for (let i = 0; i < P.length; i++) { const a = P[i], c = P[(i + 1) % P.length], ax = b.x + a[0], ay = b.y + a[1], cx = b.x + c[0], cy = b.y + c[1], L = Math.hypot(cx - ax, cy - ay) || 1;
    flaeche(N, b, [[ax, ay, z0], [cx, cy, z0], [cx, cy, z1], [ax, ay, z1]], CW, false, [sg * (cy - ay) / L, -sg * (cx - ax) / L, 0]); }
}
function aufstock(N, b) {
  if (b.walm && walmUmriss(N, b)) return;
  const z0 = b.z + b.H - dachH(b.H) - .05, z1 = b.z + b.H, P = b.P, CT = T(KIES[Math.floor(b.h * 30) % KIES.length]);
  mauer(N, b, z0, z1 + .45);
  const m = [P.reduce((s, q) => s + q[0], 0) / P.length, P.reduce((s, q) => s + q[1], 0) / P.length];
  if (b.A > 60 && drin(m, P) && hash(b.fest + 21) < .6) kasten(N, b, b.x + m[0], b.y + m[1], b.r.ax[0], b.r.ax[1], Math.min(2.2, b.r.a * .25), Math.min(1.4, b.r.b * .3), z1, z1 + 1.2, LUEFT, LUEFT);
  for (const t of dreiecke(P)) flaeche(N, b, t.map(i => [b.x + P[i][0], b.y + P[i][1], z1]), CT, true, [0, 0, 1]);
}

// ---- Fenster: je Mauer ein Eintrag (Lage = Anfang der Mauer, z = Unterkante der untersten Fenster); der Browser zieht
// daraus mit fensterAuspacken() die einzelnen Fenster (gleiche Zufallswerte wie die alte fensterTag/fensterBauen).
// Merkmale: u (Richtung, i16 × 2 · 32767), l (Länge in cm, u16), f (u8 × 4: Bits 1 gross, 2 Normale +, 4 Läden;
// Stockwerke; Ladenfarbe; Nummer der Mauer im Umriss), s (fester Zufall des Hauses, i32)
const neueWaende = () => new Netz("waende", [["u", "i16", 2], ["l", "u16", 1], ["f", "u8", 4], ["s", "i32", 1]]);
function waende(F, b) {
  const oben = b.nurFenster ? b.H : b.H - dachH(b.H), unten = b.nurFenster ? b.H0 : 0, gross = b.H > 22, P = b.P, sg = sflaeche(P) >= 0 ? 1 : -1;
  const laeden = (b.schraeg || b.walm) && hash(b.fest + 31) < .45 && b.meer < 1600, lf = Math.floor(hash(b.fest + 32) * LADEN.length);
  let st = 0; for (let z = unten + 1.0; z + 1.3 < oben - .3; z += 3) st++; if (!st) return;
  for (let k = 0; k < P.length && k < 256; k++) {
    const a = P[k], c = P[(k + 1) % P.length], Lk = Math.hypot(c[0] - a[0], c[1] - a[1]); if (Lk < 2.6) continue;
    const ux = (c[0] - a[0]) / Lk, uy = (c[1] - a[1]) / Lk;
    F.v(b.x + a[0], b.y + a[1], b.z + unten + 1.0, [Math.round(ux * 32767), Math.round(uy * 32767)], Math.min(65535, Math.round(Lk * 100)),
      [(gross ? 1 : 0) | (sg > 0 ? 2 : 0) | (laeden && !gross ? 4 : 0), Math.min(255, st), lf, k], b.fest | 0);
  }
}
// Fenster einer Kachel auspacken → {tag: Float32Array je Fenster [x, y, z, ux, uy, nx, ny, w, Glas, Laden (−1 = keine)],
// nacht: [x, y, z, ux, uy, nx, ny, w, r, Licht]} (lokale Meter der Kachel). Zählt ~1 Mio. Fenster in ~50 ms.
export function fensterAuspacken(W) {
  const n = W.nv, P = W.pos, U = W.mk.u, L = W.mk.l, F = W.mk.f, S = W.mk.s; let zt = 0;
  for (let i = 0; i < n; i++) { const gross = F[i * 4] & 1, ab = gross ? 2.6 : 3.2, nw = Math.floor((L[i] / 100 - .8) / ab); if (nw > 0) zt += nw * F[i * 4 + 1]; }
  const tag = new Float32Array(zt * 10), nacht = new Float32Array(zt * 10); let it = 0, inn = 0;
  for (let i = 0; i < n; i++) {
    const fl = F[i * 4], gross = fl & 1, sg = fl & 2 ? 1 : -1, laeden = fl & 4, st = F[i * 4 + 1], lf = F[i * 4 + 2], k = F[i * 4 + 3], fest = S[i];
    const Lk = L[i] / 100, ux = U[i * 2] / 32767, uy = U[i * 2 + 1] / 32767, nx = sg * uy, ny = -sg * ux, ab = gross ? 2.6 : 3.2, w = gross ? 1.6 : 1.3, nw = Math.floor((Lk - .8) / ab);
    for (let s = 0; s < st; s++) for (let j = 0; j < nw; j++) {
      const m = (Lk - nw * ab) / 2 + ab * (j + .5), x = P[i * 3] + ux * m, y = P[i * 3 + 1] + uy * m, z = P[i * 3 + 2] + s * 3;
      if (hash(fest * 7919 + k * 131 + s * 17 + j + 3) >= .08) { const o = it * 10; it++; tag[o] = x; tag[o + 1] = y; tag[o + 2] = z; tag[o + 3] = ux; tag[o + 4] = uy; tag[o + 5] = nx; tag[o + 6] = ny; tag[o + 7] = w;
        tag[o + 8] = Math.floor(hash(fest + s * 5 + j * 3 + k) * GLAS.length); tag[o + 9] = laeden && !gross ? lf : -1; }
      const r = hash(fest * 7919 + k * 131 + s * 17 + j); if (r <= .5) { const o = inn * 10; inn++; nacht[o] = x; nacht[o + 1] = y; nacht[o + 2] = z; nacht[o + 3] = ux; nacht[o + 4] = uy; nacht[o + 5] = nx; nacht[o + 6] = ny; nacht[o + 7] = w;
        nacht[o + 8] = r; nacht[o + 9] = Math.floor(hash(fest + s * 3 + j) * FENSTERLICHT.length); }
    }
  }
  return { tag: tag.subarray(0, it * 10), nacht: nacht.subarray(0, inn * 10), nTag: it, nNacht: inn };
}
// Fenstermasse für den Browser (gleich wie die alte fensterTag/fensterBauen)
export const FENSTER = { hoehe: 1.3, rahmen: .12, abRahmen: .04, abGlas: .07, abLaden: .05, abLicht: .12, laden: .14 };
export const FENSTER_TAFEL = { glas: GLAS.map(h => T(h)), rahmen: T(RAHMEN), laden: LADEN.map(h => T(h)), licht: FENSTERLICHT.map(h => T(h)) };

// ---- Schattenklötze (Grundriss × Höhe), nur Lage ----
function schatten(S, b) {
  const z0 = b.z - 1 + (b.H0 || 0), z1 = b.z + b.H, P = b.P, n = P.length, i0 = S.nv;
  for (const q of P) { S.v(b.x + q[0], b.y + q[1], z0); S.v(b.x + q[0], b.y + q[1], z1); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, a0 = i0 + 2 * i, c0 = i0 + 2 * j; S.t(a0, c0, c0 + 1); S.t(a0, c0 + 1, a0 + 1); }
  for (let i = 1; i + 1 < n; i++) S.t(i0 + 1, i0 + 2 * i + 1, i0 + 2 * i + 3);
}

// ---- alles für eine Kachel ----
// gebaeude: [{ring, H, H0, id, lng, lat}] (nur Häuser mit Mitte in der Kachel), hoehe(x, y) lokal → Geländehöhe (überhöht)
export function* bauDaecher({ gebaeude, hoehe, ueberhoehung }) {
  const D = neuesDach(), F = neueWaende(), S = new Netz("sch"); const zahl = { haeuser: 0, daecher: 0, flach: 0, waende: 0 };
  let k = 0;
  for (const g of gebaeude) {
    if ((++k & 63) === 0) yield;
    const b = haus(g, hoehe, ueberhoehung); if (!b) continue; zahl.haeuser++;
    if (!b.nurFenster) { if (b.schraeg) { dach(D, b); zahl.daecher++; } else { aufstock(D, b); zahl.flach++; } }
    waende(F, b); schatten(S, b);
  }
  zahl.waende = F.nv;
  return { netze: [D, F, S], zahl };
}
