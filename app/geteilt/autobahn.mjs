// Autobahnen und Autostrassen der ganzen Schweiz als durchgehende Fahrbahn-Ketten – der Server rechnet das einmal
// (app/kacheln3d_werk.mjs, Art «autobahn»), der Browser (web/src/karte/verkehr.js) lässt darauf die Fahrzeuge fahren.
// Übertragen aus verkehr.js bauen() (Stand 29.10.2026): Punkte alle 10 m, doppelte weg, Ketten ≤ 400 Punkte (4 km)
// von Punkt zu Punkt in Fahrtrichtung, Nachfolger am Kettenende. Koordinaten: Meter in einem festen Merkator-Massstab
// (X = mx / MS, Y = my / MS; y nach Süden).
import { Netz } from "./netze.mjs";
export const MS = 1 / (2 * Math.PI * 6371008.8) / Math.cos(46.8 * Math.PI / 180);   // Merkator-Einheiten je Meter bei 46.8° N
export const ARTEN_AB = ["motorway", "trunk"];

// linien: [{pts: [[X, Y], …], p: {class, oneway, ramp, brunnel}}] (ganze Linien, über Kachelgrenzen verbunden)
export function* bauNetz(linien) {
  const stuecke = [];
  for (const { pts, p } of linien) { if (pts.length < 2 || !ARTEN_AB.includes(p.class)) continue;
    stuecke.push({ pts, einweg: p.oneway === 1, rampe: p.ramp === 1, tun: p.brunnel === "tunnel", bru: p.brunnel === "bridge", art: p.class }); }
  // Punktwolke alle 10 m, doppelte Punkte (≤ 6 m, gleiche Richtung) weglassen
  const ZE = 6, P = [], gitter = new Map(), gk = (x, y) => Math.floor(x / ZE) * 1e6 + Math.floor(y / ZE);
  const nahe = (x, y, r, fn) => { const a = Math.floor((x - r) / ZE), b = Math.floor((x + r) / ZE), c = Math.floor((y - r) / ZE), d = Math.floor((y + r) / ZE);
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) for (const q of gitter.get(i * 1e6 + j) || []) fn(q); };
  let n = 0;
  for (const st of stuecke) { if ((++n & 255) === 0) yield;
    const q = st.pts;
    for (let i = 1; i < q.length; i++) {
      const ax = q[i - 1][0], ay = q[i - 1][1], ex = q[i][0] - ax, ey = q[i][1] - ay, l = Math.hypot(ex, ey); if (l < .01) continue;
      const dx = ex / l, dy = ey / l;
      for (let t = 0; t < l; t += 10) {
        const x = ax + dx * t, y = ay + dy * t; let doppelt = false;
        nahe(x, y, 6, o => { if (!doppelt && Math.hypot(o.x - x, o.y - y) < 6 && Math.abs(o.dx * dx + o.dy * dy) > .8 && (!st.einweg || o.dx * dx + o.dy * dy > 0)) doppelt = true; });
        if (doppelt) continue;
        const o = { x, y, dx, dy, st, frei: true }; P.push(o); const key = gk(x, y); (gitter.get(key) || gitter.set(key, []).get(key)).push(o);
      }
    }
  }
  // nächster Punkt in Richtung (dx, dy): 4–16 m voraus, höchstens 3.5 m seitlich, gleiche Art
  const naechster = (o, dx, dy, nurFrei) => { let best = null, bw = 1e9;
    nahe(o.x + dx * 10, o.y + dy * 10, 9, q => { if (q === o || (nurFrei && !q.frei) || q.st.einweg !== o.st.einweg || q.st.rampe !== o.st.rampe) return;
      const vx = q.x - o.x, vy = q.y - o.y, vor = vx * dx + vy * dy, seit = Math.abs(-vx * dy + vy * dx); if (vor < 4 || vor > 16 || seit > 3.5) return;
      const ausr = q.dx * dx + q.dy * dy; if (o.st.einweg ? ausr < .7 : Math.abs(ausr) < .7) return;
      const w = vor + seit * 3; if (w < bw) { bw = w; best = q; } });
    return best; };
  const ketten = []; n = 0;
  for (const start of P) {
    if ((++n & 4095) === 0) yield;
    if (!start.frei) continue; start.frei = false;
    let vorw = [start], d = [start.dx, start.dy], cur = start;
    for (let g = 0; g < 400; g++) { const m = naechster(cur, d[0], d[1], true); if (!m) break; m.frei = false; const s2 = m.dx * d[0] + m.dy * d[1] < 0 ? -1 : 1; d = [m.dx * s2, m.dy * s2]; vorw.push(m); cur = m; }
    let rueckw = []; d = [-start.dx, -start.dy]; cur = start;
    if (vorw.length < 400) for (let g = 0; g < 400 - vorw.length; g++) { const m = naechster(cur, d[0], d[1], true); if (!m) break; m.frei = false; const s2 = m.dx * d[0] + m.dy * d[1] < 0 ? -1 : 1; d = [m.dx * s2, m.dy * s2]; rueckw.push(m); cur = m; }
    const kette = rueckw.reverse().concat(vorw); if (kette.length < 4) continue;
    const st = start.st, k = { i: ketten.length, P: kette, einweg: st.einweg, rampe: st.rampe, art: st.art, erst: kette[0], letzt: kette[kette.length - 1] };
    for (const o of kette) o.k = k;
    ketten.push(k);
  }
  // Nachfolger: am Kettenende den nächsten Punkt in Fahrtrichtung suchen (auch auf bereits vergebenen Punkten)
  for (const k of ketten) {
    const m = k.P.length, A = k.P;
    const ende = (o, dx, dy) => { const l = Math.hypot(dx, dy) || 1, q = naechster(o, dx / l, dy / l, false); return q && q.k && q.k !== k ? q : null; };
    const qv = ende(k.letzt, A[m - 1].x - A[m - 2].x, A[m - 1].y - A[m - 2].y); k.vor = qv ? qv.k.i : -1; k.vorR = qv && qv === qv.k.erst ? 1 : qv && qv === qv.k.letzt ? -1 : 0; if (!k.vorR) k.vor = -1;
    const qr = !k.einweg ? ende(k.erst, A[0].x - A[1].x, A[0].y - A[1].y) : null; k.rueck = qr ? qr.k.i : -1; k.rueckR = qr && qr === qr.k.letzt ? -1 : qr && qr === qr.k.erst ? 1 : 0; if (!k.rueckR) k.rueck = -1;
  }
  return ketten;
}
// Höhen je Punkt (hoehe(o) = Gelände, überhöht wie die Karte) und Brücken gerade zwischen ihren Enden (nie unter dem Gelände)
export function hoehenSetzen(ketten, hoehe) {
  for (const k of ketten) {
    const n = k.P.length, z = new Float32Array(n);
    for (let i = 0; i < n; i++) { const e = hoehe(k.P[i]); z[i] = e == null || isNaN(e) ? NaN : e; }
    for (let i = 0; i < n; i++) if (isNaN(z[i])) z[i] = i ? z[i - 1] : NaN;
    for (let i = n - 2; i >= 0; i--) if (isNaN(z[i])) z[i] = z[i + 1];
    for (let i = 0; i < n; i++) if (isNaN(z[i])) z[i] = 0;
    for (let i = 0; i < n;) { if (!k.P[i].st.bru) { i++; continue; } let j = i; while (j + 1 < n && k.P[j + 1].st.bru) j++; const a = z[Math.max(0, i - 1)], b = z[Math.min(n - 1, j + 1)];
      for (let q = i; q <= j; q++) z[q] = Math.max(z[q], a + (b - a) * (q - i + 1) / (j - i + 2)); i = j + 1; }
    k.z = z;
  }
}
// Netz für die Datei: alle Punkte hintereinander (pos = X − X0, Y − Y0, z), Merkmal f = Bits (1 Tunnel, 2 Brücke);
// Ketten als Tabelle im Kopf: [Anzahl Punkte, Bits (1 Einweg, 2 Rampe, 4 Autostrasse), vor, vorR, rueck, rueckR]
export function netzSchreibbar(ketten, X0, Y0) {
  const N = new Netz("punkte", [["f", "u8", 1]]), tab = [];
  for (const k of ketten) { k.P.forEach((o, i) => N.v(o.x - X0, o.y - Y0, k.z[i], (o.st.tun ? 1 : 0) | (o.st.bru ? 2 : 0)));
    tab.push([k.P.length, (k.einweg ? 1 : 0) | (k.rampe ? 2 : 0) | (k.art === "trunk" ? 4 : 0), k.vor, k.vorR, k.rueck, k.rueckR]); }
  return { netz: N, tab };
}
