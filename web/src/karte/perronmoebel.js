// Ausstattung der Perrons (Paket «Städte und Bahnhöfe», 27.12.2026): blaue Namensschilder, Gleisnummern, Uhren mit der echten
// Zeit, Bänke und Lampen. Echt sind Bahnhofsname, Gleisnummern und Uhrzeit (Fahrplan, OSM); wo auf dem Perron ein Schild
// oder eine Bank genau steht, ist in keiner Quelle erfasst → regelmässig verteilt entlang der Mittellinie.
// Nachts leuchten Schilder, Uhren und Lampen selbst (lichter.js), ohne Lichtschein darum herum.
// Hier nur die Geometrie (prüfbar ohne Karte); gezeichnet wird in bahnhoefe3d.js.
export const MOEBEL_R = 1500;   // m um die Bildmitte beim Aufbau
const BLAU = "#1d3f8f", HOEHE = .55;
const HOLZ = "#9a6b43", STAHL = "#7d858b", DUNKEL = "#3f464c";

// Querschnitt des Perrons bei s (m entlang der Achse r.ax durch r.cx/r.cy): Mitte, Breite, Höhe – folgt auch gebogenen Perrons
function schnitt(p, r, s) {
  const ax = r.ax, nx = -ax[1], ny = ax[0], qx = r.cx + ax[0] * s, qy = r.cy + ax[1] * s, T = [];
  for (let i = 0, n = p.P.length; i < n; i++) { const a = p.P[i], b = p.P[(i + 1) % n], sa = (a[0] - qx) * ax[0] + (a[1] - qy) * ax[1], sb = (b[0] - qx) * ax[0] + (b[1] - qy) * ax[1]; if ((sa <= 0) === (sb <= 0)) continue;
    const u = sa / (sa - sb), x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u; T.push({ t: (x - qx) * nx + (y - qy) * ny, z: p.z[i] + (p.z[(i + 1) % n] - p.z[i]) * u, gleis: p.kanten[i] }); }
  T.sort((a, b) => a.t - b.t); let best = null; for (let i = 0; i + 1 < T.length; i += 2) if (!best || T[i + 1].t - T[i].t > best.w) best = { w: T[i + 1].t - T[i].t, a: T[i], b: T[i + 1] };
  if (!best) return null; const t = (best.a.t + best.b.t) / 2; return { x: qx + nx * t, y: qy + ny * t, z: (best.a.z + best.b.z) / 2 + HOEHE, w: best.w, t, ta: best.a.t, tb: best.b.t, ga: best.a.gleis, gb: best.b.gleis };
}

// Bilder für Schilder und Zifferblatt: Namen in Zeilen, rechts Gleisnummern und das Zifferblatt
export function tafelBild(namen) {
  const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 1024; const g = cv.getContext("2d"), uv = {};
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 1024, 1024); g.textAlign = "center"; g.textBaseline = "middle";
  namen.slice(0, 15).forEach((n, i) => { const y = i * 64; g.fillStyle = BLAU; g.fillRect(0, y, 512, 64); g.fillStyle = "#ffffff"; let f = 40; do { g.font = "600 " + f + "px 'Helvetica Neue', Arial, sans-serif"; f -= 2; } while (g.measureText(n).width > 470 && f > 14); g.fillText(n, 256, y + 34); uv["n:" + n] = [2, y + 2, 508, 60]; });
  for (let i = 1; i <= 44; i++) { const x = 512 + ((i - 1) % 7) * 72, y = Math.floor((i - 1) / 7) * 72; g.fillStyle = BLAU; g.fillRect(x, y, 72, 72); g.fillStyle = "#ffffff"; g.font = "700 " + (i > 9 ? 46 : 54) + "px 'Helvetica Neue', Arial, sans-serif"; g.fillText(String(i), x + 36, y + 39); uv["g:" + i] = [x + 2, y + 2, 68, 68]; }
  // Zifferblatt: weiss mit Stunden- und Minutenstrichen
  const cx = 640, cy = 660, R = 120; g.clearRect(cx - R - 4, cy - R - 4, 2 * R + 8, 2 * R + 8); g.fillStyle = "#2c3136"; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill(); g.fillStyle = "#fbfbf8"; g.beginPath(); g.arc(cx, cy, R * .93, 0, 7); g.fill(); g.strokeStyle = "#1a1d20";
  for (let i = 0; i < 60; i++) { const w = i * Math.PI / 30, h = i % 5 === 0; g.lineWidth = h ? 9 : 3; g.beginPath(); g.moveTo(cx + Math.sin(w) * R * .87, cy - Math.cos(w) * R * .87); g.lineTo(cx + Math.sin(w) * R * (h ? .68 : .81), cy - Math.cos(w) * R * (h ? .68 : .81)); g.stroke(); }
  uv.uhr = [cx - R, cy - R, 2 * R, 2 * R]; uv.weiss = [900, 900, 8, 8];
  for (const k in uv) { const [x, y, w, h] = uv[k]; uv[k] = [x / 1024, 1 - (y + h) / 1024, (x + w) / 1024, 1 - y / 1024]; }
  return { cv, uv };
}

// perrons: [{P, z, sg, kanten, dach, name, seiten: [[Gleisnummer, x, y], …]}] in lokalen Metern (y nach Süden), rechteck(P) → {cx, cy, a, b, ax}
// → { fest: {pos, nor, col}, tafeln: {pos, nor, uv}, licht: {pos, col}, uhren: [{x, y, z, nx, ny}], namen }
export function moebel(perrons, rechteck, uvVon) {
  const F = { pos: [], nor: [], col: [] }, T = { pos: [], nor: [], uv: [] }, L = { pos: [], col: [] }, uhren = [], C = {}, zahl = { schilder: 0, nummern: 0, uhren: 0, baenke: 0, lampen: 0 };
  const farbe = h => C[h] || (C[h] = new THREE.Color(h));
  const viereck = (a, b, c, d, n, h) => { const f = farbe(h); for (const q of [a, b, c, a, c, d]) { F.pos.push(...q); F.nor.push(...n); F.col.push(f.r, f.g, f.b); } };
  // Quader: Mitte (x, y), Unterkante z, halbe Masse entlang u (Perron) und quer, Höhe h
  const kasten = (x, y, z, u, lu, lq, h, f) => { const v = [-u[1], u[0]], e = (a, b, c) => [x + u[0] * a * lu + v[0] * b * lq, y + u[1] * a * lu + v[1] * b * lq, z + c * h];
    viereck(e(-1, -1, 1), e(1, -1, 1), e(1, 1, 1), e(-1, 1, 1), [0, 0, 1], f); viereck(e(-1, -1, 0), e(1, -1, 0), e(1, 1, 0), e(-1, 1, 0), [0, 0, -1], f);
    viereck(e(1, -1, 0), e(1, 1, 0), e(1, 1, 1), e(1, -1, 1), [u[0], u[1], 0], f); viereck(e(-1, -1, 0), e(-1, 1, 0), e(-1, 1, 1), e(-1, -1, 1), [-u[0], -u[1], 0], f);
    viereck(e(-1, 1, 0), e(1, 1, 0), e(1, 1, 1), e(-1, 1, 1), [v[0], v[1], 0], f); viereck(e(-1, -1, 0), e(1, -1, 0), e(1, -1, 1), e(-1, -1, 1), [-v[0], -v[1], 0], f); };
  // Bildtafel, von Seite n lesbar: rechts vom Betrachter aus = (ny, −nx) (y nach Süden)
  const tafel = (x, y, z, n, b, h, bild) => { const q = uvVon[bild]; if (!q) return false; const r = [n[1], -n[0]], e = (s, t) => [x + r[0] * s * b, y + r[1] * s * b, z + t * h], P4 = [[-1, 0, q[0], q[1]], [1, 0, q[2], q[1]], [1, 1, q[2], q[3]], [-1, 0, q[0], q[1]], [1, 1, q[2], q[3]], [-1, 1, q[0], q[3]]];
    for (const [s, t, u, v] of P4) { T.pos.push(...e(s, t)); T.nor.push(n[0], n[1], 0); T.uv.push(u, v); } return true; };
  const leuchte = (x, y, z, u, lu, lq) => { const v = [-u[1], u[0]], f = farbe("#fff3d6"), e = (a, b) => [x + u[0] * a * lu + v[0] * b * lq, y + u[1] * a * lu + v[1] * b * lq, z]; for (const q of [e(-1, -1), e(1, -1), e(1, 1), e(-1, -1), e(1, 1), e(-1, 1)]) { L.pos.push(...q); L.col.push(f.r, f.g, f.b); } };
  // leuchtender Rand unter dem Lampenkopf (auch schräg von oben sichtbar)
  const rand = (x, y, z, u, lu, lq, h) => { const v = [-u[1], u[0]], f = farbe("#fff3d6"), e = (a, b, c) => [x + u[0] * a * lu + v[0] * b * lq, y + u[1] * a * lu + v[1] * b * lq, z + c * h], K4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) { const [a, b] = K4[i], [c, d] = K4[(i + 1) % 4]; for (const q of [e(a, b, 0), e(c, d, 0), e(c, d, 1), e(a, b, 0), e(c, d, 1), e(a, b, 1)]) { L.pos.push(...q); L.col.push(f.r, f.g, f.b); } } };
  for (const p of perrons) {
    const r = rechteck(p.P); if (!r || r.a * 2 < 40) continue; const A = r.a - 4, zm = p.dach ? p.z.reduce((s, v) => s + v, 0) / p.z.length + HOEHE + 3.5 : null;
    const bei = s => { const m = schnitt(p, r, s); if (!m || m.w < 2) return null; const a = schnitt(p, r, s - 4) || m, b = schnitt(p, r, s + 4) || m; let ux = b.x - a.x, uy = b.y - a.y; const l = Math.hypot(ux, uy); if (l < 1) { ux = r.ax[0]; uy = r.ax[1]; } else { ux /= l; uy /= l; } return { ...m, u: [ux, uy], v: [-uy, ux] }; };
    // halten: unter dem Dach an zwei Stangen, sonst an Pfosten auf dem Perron
    const halter = (x, y, z0, zu, zo, u, l) => { for (const s of [-l, l]) zm != null && zm > zo ? kasten(x + u[0] * s, y + u[1] * s, zo, u, .03, .03, zm - zo, STAHL) : kasten(x + u[0] * s, y + u[1] * s, z0, u, .05, .05, zu - z0, STAHL); };
    // Gleisnummer je Seite: Bahnsteigkante aus dem Fahrplan, die am nächsten an dieser Seite liegt
    const nr = {}; for (const [g, x, y] of p.seiten || []) { const s = (x - r.cx) * r.ax[0] + (y - r.cy) * r.ax[1]; if (Math.abs(s) > r.a + 40) continue; const m = schnitt(p, r, Math.max(-A, Math.min(A, s))); if (!m) continue;
      const t = (x - r.cx) * -r.ax[1] + (y - r.cy) * r.ax[0]; for (const [k, tk, hat] of [["a", m.ta, m.ga], ["b", m.tb, m.gb]]) { const d = Math.abs(t - tk); if (hat && d < Math.min(4, m.w * .6) && (!nr[k] || d < nr[k].d)) nr[k] = { g, d }; } }
    if (nr.a && nr.b && nr.a.g === nr.b.g) { if (nr.a.d < nr.b.d) delete nr.b; else delete nr.a; }
    const reihe = (abst, fn) => { const n = Math.max(1, Math.floor(2 * A / abst)), d = 2 * A / n; for (let i = 0; i < n; i++) { const s = -A + d * (i + .5), m = bei(s); if (m) fn(m, i, s); } };
    // Namensschilder: längs zum Gleis, beidseitig lesbar
    if (p.name && uvVon["n:" + p.name]) reihe(60, m => { const z = m.z + 2.55; kasten(m.x, m.y, z, m.u, 1.7, .05, .43, BLAU); for (const s of [1, -1]) tafel(m.x + m.v[0] * .06 * s, m.y + m.v[1] * .06 * s, z, [m.v[0] * s, m.v[1] * s], 1.7, .43, "n:" + p.name); halter(m.x, m.y, m.z, z, z + .43, m.u, 1.45); zahl.schilder++; });
    // Gleisnummern: quer zum Gleis, 1,3 m von der Kante
    reihe(60, m => { const q = bei(0) && { x: m.x + m.u[0] * 9, y: m.y + m.u[1] * 9 }; for (const [k, vz] of [["a", -1], ["b", 1]]) { if (!nr[k]) continue; const o = Math.max(0, m.w / 2 - 1.3) * vz, x = q.x + m.v[0] * o, y = q.y + m.v[1] * o, z = m.z + 2.5, bild = "g:" + nr[k].g; if (!uvVon[bild]) continue;
      kasten(x, y, z, m.v, .33, .06, .66, BLAU); for (const s of [1, -1]) tafel(x + m.u[0] * .07 * s, y + m.u[1] * .07 * s, z, [m.u[0] * s, m.u[1] * s], .33, .66, bild); zm != null && zm > z + .66 ? kasten(x, y, z + .66, m.u, .03, .03, zm - z - .66, STAHL) : kasten(x, y, m.z, m.u, .05, .05, z - m.z, STAHL); zahl.nummern++; } });
    // Uhren: quer, in der Mitte des Perrons
    reihe(140, m => { const x = m.x - m.u[0] * 10, y = m.y - m.u[1] * 10, z = m.z + 2.45; kasten(x, y, z + .13, m.v, .3, .09, .64, DUNKEL); kasten(x, y, z + .03, m.v, .12, .09, .84, DUNKEL); for (const s of [1, -1]) { const n = [m.u[0] * s, m.u[1] * s]; if (tafel(x + n[0] * .1, y + n[1] * .1, z, n, .45, .9, "uhr")) uhren.push({ x: x + n[0] * .115, y: y + n[1] * .115, z: z + .45, n }); }
      zm != null && zm > z + .9 ? kasten(x, y, z + .84, m.u, .03, .03, zm - z - .84, STAHL) : kasten(x, y, m.z, m.u, .05, .05, z + .06 - m.z, STAHL); zahl.uhren++; });
    // Bänke: Holzlatten auf Stahlfüssen mit Lehne, abwechselnd zu beiden Seiten gewandt
    reihe(24, (m, i) => { if (m.w < 2.6) return; const s = i % 2 ? 1 : -1, x = m.x + m.u[0] * 4, y = m.y + m.u[1] * 4, w = [m.v[0] * s, m.v[1] * s];
      for (const k of [-.7, .7]) kasten(x + m.u[0] * k, y + m.u[1] * k, m.z, m.u, .04, .2, .42, DUNKEL); kasten(x, y, m.z + .42, m.u, 1, .24, .06, HOLZ); kasten(x - w[0] * .25, y - w[1] * .25, m.z + .58, m.u, 1, .03, .32, HOLZ); zahl.baenke++; });
    // Lampen: unter einem Dach von swisstopo (p.fremd oder p.unter an dieser Stelle) niedrig, sonst ragen sie oben heraus; unter dem Dach Leuchtbänder, sonst Kandelaber mit zwei Köpfen
    if (zm != null) reihe(12, m => { leuchte(m.x, m.y, zm - .06, m.u, 1.2, .1); zahl.lampen++; });
    else reihe(26, m => { const x = m.x - m.u[0] * 5, y = m.y - m.u[1] * 5, h = p.fremd || p.unter && p.unter(x, y) ? 2.75 : 4.6; kasten(x, y, m.z, m.u, .06, .06, h, STAHL); const b = Math.min(1.2, m.w / 2 - .4); kasten(x, y, m.z + h, m.v, b, .05, .06, STAHL); for (const s of [1, -1]) { const lx = x + m.v[0] * b * s, ly = y + m.v[1] * b * s; kasten(lx, ly, m.z + h - .02, m.u, .12, .3, .1, DUNKEL); leuchte(lx, ly, m.z + h - .1, m.u, .14, .32); rand(lx, ly, m.z + h - .1, m.u, .14, .32, .08); } zahl.lampen++; });
  }
  return { fest: F, tafeln: T, licht: L, uhren, zahl };
}
// Zeiger aller Uhren für eine Uhrzeit (Minuten seit Mitternacht): zwei schmale Balken je Zifferblatt
export function zeiger(uhren, minuten) {
  const pos = []; for (const { x, y, z, n } of uhren) { const r = [n[1], -n[0]];
    for (const [w, l, b, v] of [[(minuten % 720) / 720 * 2 * Math.PI, .24, .028, 0], [(minuten % 60) / 60 * 2 * Math.PI, .37, .02, .006]]) { const s = Math.sin(w), c = Math.cos(w), e = (a, q) => { const h = s * a + c * q, k = c * a - s * q; return [x + n[0] * v + r[0] * h, y + n[1] * v + r[1] * h, z + k]; };
      const A = e(-.07, -b), B = e(l, -b), D = e(l, b), E = e(-.07, b); pos.push(...A, ...B, ...D, ...A, ...D, ...E); } }
  return pos;
}
