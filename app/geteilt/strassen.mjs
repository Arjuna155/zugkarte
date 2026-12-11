// Strassen in 3D – gemeinsamer Baustein für den Server (fertige Kacheln, app/kacheln3d_werk.mjs) und die Seite
// (Rückfall ?s3=lokal, web/src/karte/strassen3d.js). Reine Rechnung ohne Karte: Linien und Ausstattung in lokalen Metern
// (x nach Osten, y nach Süden), Höhe über eine Funktion. Ergebnis: Dreiecke mit Farbe (Geo) und Strassenlampen.
// Gleiche Regeln wie bisher im Browser (Stand 20.11.2026, Feedback Nr. 7/8): Kehren weg, Markierungen enden vor Knoten,
// Rand in eigenem Netz, Scheiben an den Enden, Trottoir/Lampen/Fussgängerstreifen/Leitplanken nur aus OSM.

// ---- Farben und Breiten (auch für den Landschaftsstil und die Brücken) ----
export const STRASSENFARBE = { klein: "#85888b", haupt: "#85888b", autobahn: "#85888b", schotter: "#988f84", rand: "#b9b6ae", bankett: "#a9a79f", linie: "#edebe5" };
export const STRASSENBREITE = { rail: 4.5, transit: 4.5, minor: 5.5, primary: 8, secondary: 8, tertiary: 8, motorway: 12, trunk: 12 };
export const MARKE = { rand: 3.9, rampe: 2.5 };
// Rampen (Ein-/Ausfahrten) haben einen Fahrstreifen, getrennte Richtungsfahrbahnen und Abbiegespuren von Hauptstrassen
// ebenfalls: schmaler als die volle Strasse – sonst wird ein Anschluss zu einem Knäuel aus überbreiten Bändern
export const RAMPE_BREITE = 6.5, EINBAHN_BREITE = 5;
export const strassenBreite = (art, einweg, rampe) => (art === "motorway" || art === "trunk") ? (rampe ? RAMPE_BREITE : STRASSENBREITE[art]) : (["primary", "secondary", "tertiary"].includes(art) && einweg ? EINBAHN_BREITE : STRASSENBREITE[art]);

const lin = c => c.map(v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
export const hexLin = h => lin([1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
// feste Farbtafel (Index im Kachelformat des Servers) – neue Farben nur hinten anhängen (sonst KACHEL_V erhöhen)
export const FARBTAFEL = [STRASSENFARBE.haupt, STRASSENFARBE.rand, STRASSENFARBE.bankett, STRASSENFARBE.linie,
  "#f0c22e", "#bdbab3", "#9a978f", "#c3c0b8", "#9c9992", "#b6b3ab", "#b4b9bd", "#7f858a", "#6f757a", "#dcdad2"];
const F = FARBTAFEL.map(hexLin);
const [ASPHALT, KANTE, BANKETT, WEISS, GELB, BETON, BETON_D, STEIN, STEIN_SEITE, TROTTOIR, METALL, METALL_D, MAST, LEUCHTE] = F;
export const farbIndex = col => F.indexOf(col);

// ---- Geometrie: Streifen (zusammenhängende Vierecke) und einzelne Vierecke, je mit Farbe ----
// Streifen speichern jede Ecke nur einmal (Paare links/rechts je Stützpunkt) – das macht die Serverkacheln ~3× kleiner.
// filter(x, y): Kachel – nur Vierecke mit Mitte in der Kachel (die Nachbarkacheln liefern den Rest).
export function Geo(filter) { this.S = []; this.Q = []; this.f = filter || null; this.nv = 0; }
Geo.prototype.quad = function (a, b, c, d, col) {
  if (this.f && !this.f((a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4)) return;
  this.Q.push({ col, v: [a, b, c, d] }); this.nv += 4;
};
// Quader zwischen zwei Punkten (Grundriss entlang a→b, Breite w), von z0 bis z1 an beiden Enden (za0/za1, zb0/zb1)
Geo.prototype.balken = function (a, b, w, za0, za1, zb0, zb1, colOben, colSeite) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ex = -dy / L, ey = dx / L, nx = ex * w / 2, ny = ey * w / 2;
  const A0 = [a[0] + nx, a[1] + ny], A1 = [a[0] - nx, a[1] - ny], B0 = [b[0] + nx, b[1] + ny], B1 = [b[0] - nx, b[1] - ny];
  const P = (q, z) => [q[0], q[1], z];
  this.quad(P(A0, za1), P(B0, zb1), P(B1, zb1), P(A1, za1), colOben);
  this.quad(P(A0, za0), P(B0, zb0), P(B0, zb1), P(A0, za1), colSeite);
  this.quad(P(A1, za1), P(B1, zb1), P(B1, zb0), P(A1, za0), colSeite);
  this.quad(P(A1, za0), P(B1, zb0), P(B0, zb0), P(A0, za0), colSeite);
  this.quad(P(A0, za0), P(A1, za0), P(A1, za1), P(A0, za1), colSeite);   // Stirnflächen
  this.quad(P(B0, zb0), P(B1, zb0), P(B1, zb1), P(B0, zb1), colSeite);
};
// Band entlang einer Linie: P = [[x, y, z], …], N = Normale je Punkt (auf Gehrung, damit Knicke geschlossen sind).
// Von (qa quer, za über der Fahrbahn) nach (qb, zb); za/zb als Zahl oder Funktion des Punktes.
Geo.prototype.streifen = function (P, N, qa, za, qb, zb, col, nach, von = 0, bis = P.length - 1) {
  const h = (z, i) => typeof z === "function" ? z(i) : z, pt = (i, q, z) => { const v = h(q, i); return [P[i][0] + N[i][0] * v, P[i][1] + N[i][1] * v, P[i][2] + h(z, i)]; };
  let lauf = null; const schluss = () => { if (lauf && lauf.length >= 4) { this.S.push({ col, v: lauf }); this.nv += lauf.length; } lauf = null; };
  let A = pt(von, qa, za), B = pt(von, qb, zb);
  for (let i = von + 1; i <= bis; i++) {
    const A2 = pt(i, qa, za), B2 = pt(i, qb, zb);
    if (!this.f || this.f((A[0] + A2[0] + B2[0] + B[0]) / 4, (A[1] + A2[1] + B2[1] + B[1]) / 4)) { if (!lauf) lauf = [A, B]; lauf.push(A2, B2); } else schluss();
    A = A2; B = B2;
  }
  schluss();
};
// als Dreiecksliste (für den Browser-Rückfall): Positionen und Farben (linear) flach
Geo.prototype.dreiecke = function () {
  const p = [], c = [], drei = (a, b, cc, d, col) => { for (const q of [a, b, cc, a, cc, d]) { p.push(q[0], q[1], q[2]); c.push(col[0], col[1], col[2]); } };
  for (const s of this.S) for (let k = 2; k + 1 < s.v.length; k += 2) drei(s.v[k - 2], s.v[k], s.v[k + 1], s.v[k - 1], s.col);
  for (const q of this.Q) drei(q.v[0], q.v[1], q.v[2], q.v[3], q.col);
  return { p, c };
};

// ---- Strassen bauen ----
export const SCHRITT = 5, ZR_ = .03, ZA = .12, ZM = .17;   // Höhe über dem Gelände: Rand, Asphalt, Markierung
const RAND = { motorway: .8, trunk: .8, primary: 1.2, secondary: 1.2, tertiary: 1.2, minor: 1.1 };   // Rand neben dem Asphalt (m) je Klasse; Zufahrten ohne
const BREIT = { service: 3.6 };
const STADT = ["primary", "secondary", "tertiary", "minor", "service"];   // Klassen, die ein Trottoir haben können (Seiten aus OSM)
const KUERZ = 14;   // Randlinien/Mittelstriche enden so weit vor Verzweigungen, Einmündungen, offenen Enden

// linien: [{pts: [[x, y], …], p: {class, oneway, ramp, brunnel}}]; AUS: {l, s: [[x, y]], t, g, b: [{c, P: [[x, y], …]}]} (lokal, Meter)
// hoehe(q) → Geländehöhe (m, wie die Karte sie zeichnet) oder null; nah(q, rand) → Punkt im Arbeitsbereich?
// drin(x, y) → Fläche ausgeben? (Kachel: nur Flächen mit Mitte in der Kachel, Nachbarn liefern den Rest)
// Generator (yield = Häppchen für den Browser); Ergebnis {G, GR, lampen [x, y, zKopf, zBoden, …], zahl}
export function* bauStrassen({ linien, AUS, hoehe, nah, drin = null, lampenMax = 2500 }) {
  const G = new Geo(drin), GR = new Geo(drin), gesehen = new Set(), stuecke = [], enden = new Map(); let n = 0;
  const ek = q => Math.round(q[0]) + "," + Math.round(q[1]);
  for (const f of linien) { yield;
    const p = f.p, art = p.class; if (art === "rail" || art === "transit") continue;   // Gleise nicht als Asphalt
    const w = BREIT[art] || strassenBreite(art, p.oneway === 1, p.ramp === 1); if (!w || p.brunnel === "tunnel" || p.brunnel === "bridge") continue;
    const roh0 = f.pts; if (roh0.length < 2) continue; const roh = [roh0[0]];
    // fast gleiche Punkte weg (sonst kippt die Querrichtung am Ende → Striche quer über die Strasse)
    for (let i = 1; i < roh0.length; i++) { const a = roh[roh.length - 1], b = roh0[i]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= .8) roh.push(b); else if (i === roh0.length - 1 && roh.length > 1) roh[roh.length - 1] = b; }
    // Kehrtwenden auf kurzem Stück weg (Daten enden oft mit einem Rücksprung um ~1 m, z. B. Zufahrt auf einen Kreisel):
    // an einer Kehre schiesst die Gehrung als Spitze aus (Keil in der Kreiselinsel, Feedback Nr. 8). Endpunkte bleiben (Knoten).
    for (let weg = true; weg && roh.length > 2;) { weg = false;
      for (let i = 1; i < roh.length - 1; i++) { const a = roh[i - 1], b = roh[i], c = roh[i + 1], ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1], l1 = Math.hypot(ux, uy), l2 = Math.hypot(vx, vy);
        if ((ux * vx + uy * vy) / (l1 * l2 || 1) < -.5 && Math.min(l1, l2) < 4) { roh.splice(i, 1); weg = true; break; } } }
    if (roh.length < 2 || !roh.some(q => nah(q, 60))) continue;
    const key = art + "|" + ek(roh[0]) + "|" + ek(roh[roh.length - 1]) + "|" + roh.length; if (gesehen.has(key)) continue; gesehen.add(key);
    stuecke.push({ roh, art, w, einweg: p.oneway === 1, rampe: p.ramp === 1 });
    for (const q of [roh[0], roh[roh.length - 1]]) { const k = ek(q); enden.set(k, (enden.get(k) || 0) + 1); }
  }
  // doppelte Punkte/Linien (aus mehreren Kacheln) weg
  const einmal = (L, sig) => { const g = new Set(); return L.filter(x => { const k = sig(x); if (g.has(k)) return false; g.add(k); return true; }); };
  const A = { l: [], s: [], t: [], g: [], b: [] };
  for (const art of ["l", "s"]) A[art] = einmal((AUS[art] || []).filter(q => nah(q, 30)), p => Math.round(p[0] * 2) + "," + Math.round(p[1] * 2));
  for (const art of ["t", "g", "b"]) A[art] = einmal((AUS[art] || []).filter(f => f.P.some(q => nah(q, 30))), f => f.c + ":" + f.P.length + ":" + Math.round(f.P[0][0]) + "," + Math.round(f.P[0][1]));
  // Raster der OSM-Strassen mit Trottoir-Merkmal (Abschnitte mit Seite) für die Zuordnung zu unseren Strassen
  const TR = new Map(), TZ_ = 20, tk = (x, y) => Math.floor(x / TZ_) + "," + Math.floor(y / TZ_);
  for (const f of A.t) for (let i = 1; i < f.P.length; i++) { const a = f.P[i - 1], b = f.P[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .5) continue;
    for (let s0 = 0; s0 <= l; s0 += 10) { const u = Math.min(1, s0 / l), k = tk(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u); if (!TR.has(k)) TR.set(k, []); const L = TR.get(k); if (!L.length || L[L.length - 1].a !== a) L.push({ a, b, l, c: f.c }); } }
  // Trottoir-Seiten an einem Punkt unserer Strasse (Richtung ux, uy): [rechts (sg = +1), links (sg = −1)]
  const trottoirBei = (x, y, ux, uy) => { let best = null, bd = 7;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const e of TR.get(Math.floor(x / TZ_ + dx) + "," + Math.floor(y / TZ_ + dy)) || []) {
      const vx = (e.b[0] - e.a[0]) / e.l, vy = (e.b[1] - e.a[1]) / e.l, cs = ux * vx + uy * vy; if (Math.abs(cs) < .85) continue;
      const t = Math.max(0, Math.min(e.l, (x - e.a[0]) * vx + (y - e.a[1]) * vy)), d = Math.hypot(e.a[0] + vx * t - x, e.a[1] + vy * t - y); if (d < bd) { bd = d; best = { c: e.c, gleich: cs > 0 }; } }
    if (!best) return [false, false];
    const l = (best.c & 1) > 0, r = (best.c & 2) > 0; return best.gleich ? [r, l] : [l, r];   // OSM links/rechts in Richtung des OSM-Wegs; y zeigt nach Süden → sg = +1 ist rechts
  };
  // Raster unserer Strassenpunkte (für Lampen-Ausleger und Fussgängerstreifen)
  const SP = new Map(), sk = (x, y) => Math.floor(x / 20) + "," + Math.floor(y / 20);
  const strasseNah = (x, y, max) => { let best = null, bd = max; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const e of SP.get(Math.floor(x / 20 + dx) + "," + Math.floor(y / 20 + dy)) || []) {
    const t = Math.max(0, Math.min(e.l, (x - e.a[0]) * e.ux + (y - e.a[1]) * e.uy)), px = e.a[0] + e.ux * t, py = e.a[1] + e.uy * t, d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = { x: px, y: py, ux: e.ux, uy: e.uy, w: e.w, d }; } } return best; };
  const lampen = []; const zahl = { strassen: 0, lampen: 0, trottoir: 0, streifen: 0, leitplanken: 0, gehwege: 0 };
  for (const s of stuecke) { yield;
    const { roh, art, w } = s;
    // Unterteilung je Originalstück (nicht ab Linienanfang): so rechnen benachbarte Kacheln an ihrer Grenze dieselben Punkte
    const pts = [roh[0]], D = [0]; for (let i = 1; i < roh.length; i++) { const a = roh[i - 1], b = roh[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(l / SCHRITT)); for (let j = 1; j <= k; j++) { pts.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); D.push(D[D.length - 1] + l / k); } }
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .1 || !nah(a, 40)) continue; const k = sk((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); if (!SP.has(k)) SP.set(k, []); SP.get(k).push({ a, l, ux: (b[0] - a[0]) / l, uy: (b[1] - a[1]) / l, w }); }
    const L = D[D.length - 1], t0 = enden.get(ek(roh[0])) === 2 ? 0 : KUERZ, t1 = enden.get(ek(roh[roh.length - 1])) === 2 ? L : L - KUERZ;
    let lauf = [], ls = []; const fertig = () => { if (lauf.length > 1) { band(lauf, ls, t0, t1, w, art, s.einweg, s.rampe); n++; } lauf = []; ls = []; };
    for (let i = 0; i < pts.length; i++) { const q = pts[i]; if (!nah(q, 0)) { fertig(); continue; } const zc = hoehe(q); if (zc == null) { fertig(); continue; } lauf.push([q[0], q[1], zc]); ls.push(D[i]); }
    fertig();
  }
  function band(P, S, t0, t1, w, art, einweg, rampe) {
    const M = P.length, N = [], D = [0], ZL = [], ZR = [], rb = RAND[art] || 0, auto = art === "motorway" || art === "trunk";
    for (let i = 0; i < M; i++) {
      const a = P[Math.max(0, i - 1)], b = P[i], c = P[Math.min(M - 1, i + 1)]; let u1 = [b[0] - a[0], b[1] - a[1]], u2 = [c[0] - b[0], c[1] - b[1]]; const l1 = Math.hypot(u1[0], u1[1]);
      if (i) D.push(D[i - 1] + l1); if (!l1) u1 = u2; if (!Math.hypot(u2[0], u2[1])) u2 = u1;
      const L1 = Math.hypot(u1[0], u1[1]) || 1, L2 = Math.hypot(u2[0], u2[1]) || 1, n1 = [-u1[1] / L1, u1[0] / L1], n2 = [-u2[1] / L2, u2[0] / L2];
      let mx = n1[0] + n2[0], my = n1[1] + n2[1]; const l = Math.hypot(mx, my) || 1; mx /= l; my /= l; const k = 1 / Math.max(.5, mx * n1[0] + my * n1[1]); N.push([mx * k, my * k]);
      // Gelände an den Rändern (inkl. Randstreifen), höchstens 1,2 m anders als in der Mitte (Mauern, Böschungskanten im Höhenmodell)
      const q = w / 2 + rb, zl = hoehe([b[0] + mx * q, b[1] + my * q]), zr = hoehe([b[0] - mx * q, b[1] - my * q]), kl = v => v == null ? 0 : Math.max(-1.2, Math.min(1.2, v - b[2]));
      ZL.push(kl(zl)); ZR.push(kl(zr));
    }
    // Höhe über der Mitte an der Querlage q (linear zwischen Mitte und Rand), plus Abstand über dem Gelände
    const Q = w / 2 + rb, zq = (q, plus) => i => (q >= 0 ? ZL[i] : ZR[i]) * Math.abs(q) / Q + plus;
    // Rand in eigenem Netz (GR), gezeichnet vor dem Asphalt und ohne Tiefe zu schreiben: so deckt der Asphalt jeder Strasse
    // den Rand der anderen an Kreuzungen, auch wenn die beiden auf leicht verschiedener Geländehöhe liegen
    if (rb) for (const sg of [1, -1]) GR.streifen(P, N, sg * Q, zq(sg * Q, ZR_), sg * w / 2, zq(sg * w / 2, ZR_), auto ? BANKETT : KANTE, "auf");
    G.streifen(P, N, -w / 2, zq(-w / 2, ZA), 0, ZA, ASPHALT, "auf"); G.streifen(P, N, 0, ZA, w / 2, zq(w / 2, ZA), ASPHALT, "auf");
    // ganze Scheibe um jeden Endpunkt (Radius = halbe Breite): füllt Kerben und Ecken an Kreuzungen und Einmündungen, reicht aber
    // nirgends weiter als das Band selbst – ein Halbkreis nach vorne stand z. B. in die Mittelinsel eines Kreisels (Feedback Nr. 8)
    for (const [i, j] of [[0, 1], [M - 1, M - 2]]) { if (j < 0 || j >= M) continue;
      const c = P[i], ux0 = c[0] - P[j][0], uy0 = c[1] - P[j][1], ul = Math.hypot(ux0, uy0); if (ul < .01) continue;
      const ux = ux0 / ul, uy = uy0 / ul, nx = -uy, ny = ux, rad = w / 2, K_ = 20; let a = null;
      for (let k = 0; k <= K_; k++) { const t = 2 * Math.PI * k / K_, cx = Math.cos(t), sx = Math.sin(t), seit = (cx >= 0) === (i === M - 1) ? ZL[i] : ZR[i],
          b = [c[0] + (nx * cx + ux * sx) * rad, c[1] + (ny * cx + uy * sx) * rad, c[2] + ZA + seit * Math.abs(cx) * rad / Q];   // seitlich wie das Band geneigt
        if (a) G.quad([c[0], c[1], c[2] + ZA], a, b, [c[0], c[1], c[2] + ZA], ASPHALT, [0, 0, 1]); a = b; } }   // nur Asphalt (eine Randscheibe stünde 1,2 m in die Kreiselinsel)
    // Markierungen nur im Bereich [t0, t1] des ganzen Stücks (mindestens 15 m lang)
    let i0 = 0, i1 = M - 1; while (i0 < M - 1 && S[i0] < t0) i0++; while (i1 > 0 && S[i1] > t1) i1--;
    const mark = t1 - t0 >= 15 && i1 > i0;
    if (auto && mark) { const r = rampe ? MARKE.rampe : MARKE.rand; for (const sg of [1, -1]) G.streifen(P, N, sg * (r - .1), zq(sg * (r - .1), ZM), sg * (r + .1), zq(sg * (r + .1), ZM), WEISS, "auf", i0, i1); }
    const strich = (an, takt) => { if (!mark) return; for (let i = i0 + 1; i <= i1; i++) { const a = P[i - 1], b = P[i], l = D[i] - D[i - 1]; if (l < .01) continue; const o = S[i - 1] - D[i - 1]; const nx = -(b[1] - a[1]) / l * .09, ny = (b[0] - a[0]) / l * .09;
      for (let k = Math.floor((D[i - 1] + o) / takt); k * takt < D[i] + o; k++) { const s0 = Math.max(D[i - 1], k * takt - o), s1 = Math.min(D[i], k * takt + an - o); if (s1 <= s0) continue;
        const at = s => { const u = (s - D[i - 1]) / l; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + ZM]; }, A0 = at(s0), B0 = at(s1);
        G.quad([A0[0] + nx, A0[1] + ny, A0[2]], [B0[0] + nx, B0[1] + ny, B0[2]], [B0[0] - nx, B0[1] - ny, B0[2]], [A0[0] - nx, A0[1] - ny, A0[2]], WEISS, [0, 0, 1]); } } };
    if (auto && !rampe) strich(6, 18); else if (["primary", "secondary", "tertiary"].includes(art) && !einweg) strich(3, 9);
    // Trottoir mit Randstein (12 cm) nur auf den Seiten, die in OSM ein Trottoir haben (sidewalk=both|left|right)
    if (STADT.includes(art) && TR.size) {
      const T = P.map((q, i) => { const a = P[Math.max(0, i - 1)], c = P[Math.min(M - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return trottoirBei(q[0], q[1], (c[0] - a[0]) / l, (c[1] - a[1]) / l); });
      const TB = art === "minor" ? 1.6 : 2;
      for (const [si, sg] of [[0, 1], [1, -1]]) for (let a = 0; a < M; a++) { if (!T[a][si]) continue; let b = a; while (b + 1 < M && T[b + 1][si]) b++;
        if (b > a) { zahl.trottoir++; const q0 = sg * w / 2, q1 = sg * (w / 2 + TB);
          G.streifen(P, N, q0, zq(q0, ZA), q0, zq(q0, .22), STEIN_SEITE, sg, a, b);                 // Randstein (zur Fahrbahn)
          G.streifen(P, N, q0, zq(q0, .22), sg * (w / 2 + .15), zq(q0, .22), STEIN, "auf", a, b);   // Randstein oben
          G.streifen(P, N, sg * (w / 2 + .15), zq(q0, .22), q1, zq(q1, .22), TROTTOIR, "auf", a, b);
          G.streifen(P, N, q1, zq(q1, .22), q1, zq(q1, 0), STEIN_SEITE, sg, a, b); }
        a = b; }
    }
  }
  // ---- Ausstattung an ihrer wirklichen Lage (OSM) ----
  const linieBand = (P0, schritt) => { const P = []; for (let i = 1; i < P0.length; i++) { const a = P0[i - 1], b = P0[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(l / schritt)); for (let j = i === 1 ? 0 : 1; j <= k; j++) P.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    const Q = []; for (const q of P) { if (!nah(q, 0)) { Q.push(null); continue; } const z = hoehe(q); Q.push(z == null ? null : [q[0], q[1], z]); } return Q; };
  const laeufe = (Q, fn) => { let L = []; for (const q of Q.concat([null])) { if (q) { L.push(q); continue; } if (L.length > 1) { const N = L.map((b, i) => { const a = L[Math.max(0, i - 1)], c = L[Math.min(L.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [-(c[1] - a[1]) / l, (c[0] - a[0]) / l]; }); fn(L, N); } L = []; } };
  // eigene Trottoir-Linien (footway=sidewalk): 1,8 m breit, 12 cm hoch, Randsteine beidseits
  for (const f of A.g) { yield; laeufe(linieBand(f.P, 4), (L, N) => { zahl.gehwege++;
    G.streifen(L, N, -.9, .12, .9, .12, TROTTOIR, "auf");
    for (const sg of [1, -1]) G.streifen(L, N, sg * .9, .12, sg * .9, -.05, STEIN_SEITE, sg); }); }
  // Leitplanken (barrier=guard_rail) und Betonelemente (jersey_barrier)
  for (const f of A.b) { yield; laeufe(linieBand(f.P, 4), (L, N) => { zahl.leitplanken++;
    if (f.c === 2) { for (let i = 1; i < L.length; i++) G.balken(L[i - 1], L[i], .5, L[i - 1][2], L[i - 1][2] + .8, L[i][2], L[i][2] + .8, BETON, BETON_D); return; }
    for (const sg of [1, -1]) G.streifen(L, N, sg * .04, .48, sg * .04, .8, METALL, sg);
    G.streifen(L, N, -.04, .8, .04, .8, METALL_D, "auf");
    let s0 = -99, sl = 0; for (let i = 0; i < L.length; i++) { if (i) sl += Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]); if (sl - s0 < 4) continue; s0 = sl;
      const n0 = N[i], px = L[i][0] - n0[0] * .1, py = L[i][1] - n0[1] * .1, z0 = L[i][2]; G.balken([px - .05 * n0[1], py + .05 * n0[0]], [px + .05 * n0[1], py - .05 * n0[0]], .1, z0, z0 + .74, z0, z0 + .74, METALL_D, METALL_D); } }); }
  // Fussgängerstreifen (gelb, wie in der Schweiz): Balken 0,5 m breit, 4 m lang, längs zur Strasse, quer über die Fahrbahn verteilt
  for (const q of A.s) { yield;
    const r = strasseNah(q[0], q[1], 6); if (!r) continue; zahl.streifen++;
    const ux = r.ux, uy = r.uy, nx = -uy, ny = ux, k_ = Math.max(2, Math.floor((r.w - .6) / 1)), start = -(k_ - 1) / 2;
    for (let k = 0; k < k_; k++) { const o = (start + k) * 1, cx = r.x + nx * o, cy = r.y + ny * o, z = hoehe([cx, cy]); if (z == null) continue;
      const P_ = (lx, qx) => [cx + ux * lx + nx * qx, cy + uy * lx + ny * qx, z + ZM - .01];
      G.quad(P_(-2, -.25), P_(2, -.25), P_(2, .25), P_(-2, .25), GELB, [0, 0, 1]); }
  }
  // Strassenlampen an ihrer OSM-Lage: Ausleger zur nächsten Strasse (≤ 15 m), sonst Mastleuchte
  for (const q of A.l) { yield;
    if (lampen.length >= lampenMax * 4) break;
    const z0 = hoehe(q); if (z0 == null) continue; const r = strasseNah(q[0], q[1], 15), h = r ? 7 : 4.5;
    G.balken([q[0] - .07, q[1]], [q[0] + .07, q[1]], .14, z0, z0 + h, z0, z0 + h, MAST, MAST);
    let ax = q[0], ay = q[1];
    if (r && r.d > .5) { const dx = (r.x - q[0]) / r.d, dy = (r.y - q[1]) / r.d, al = Math.min(2.2, r.d - .3); ax = q[0] + dx * al; ay = q[1] + dy * al;
      G.balken([q[0], q[1]], [ax, ay], .09, z0 + h - .12, z0 + h, z0 + h - .12, z0 + h, MAST, MAST);
      G.balken([ax + dx * .35, ay + dy * .35], [ax - dx * .25, ay - dy * .25], .3, z0 + h - .3, z0 + h - .08, z0 + h - .3, z0 + h - .08, MAST, LEUCHTE); }
    else G.balken([q[0] - .2, q[1]], [q[0] + .2, q[1]], .4, z0 + h, z0 + h + .5, z0 + h, z0 + h + .5, LEUCHTE, LEUCHTE);   // Mastaufsatzleuchte
    if (drin && !drin(q[0], q[1])) continue;   // Licht nur einmal (in der Kachel, in der die Lampe steht)
    const zb = hoehe([ax, ay]); lampen.push(ax, ay, z0 + h - .35 + (r ? 0 : .6), (zb == null ? z0 : zb) + .25);
  }
  zahl.strassen = n; zahl.lampen = lampen.length / 4;
  return { G, GR, lampen, zahl };
}

// ---- Kachelformat des Servers (Strassen), Little Endian ----
// [u32 Kopflänge][Kopf-JSON][Padding auf 4] dann je Netz (G, GR): nv Ecken als drei Spalten Int32 x (cm), Int32 y (cm),
// Uint16 z ((z − zb) / zs, Kopf: zb, zs), dann Streifen: ns × (Uint8 Farbe, Uint16 Ecken) und Vierecke: nq × Uint8 Farbe
// (Ecken der Streifen zuerst, dann je Viereck 4). Am Schluss Lampen Float32 × 4 (x, y, zKopf, zBoden).
export const KACHEL_V = 3;
export function kachelSchreiben(kopf, netze, lampen) {
  let zmin = Infinity, zmax = -Infinity;
  for (const g of netze) { for (const s of g.S) for (const q of s.v) { if (q[2] < zmin) zmin = q[2]; if (q[2] > zmax) zmax = q[2]; } for (const s of g.Q) for (const q of s.v) { if (q[2] < zmin) zmin = q[2]; if (q[2] > zmax) zmax = q[2]; } }
  if (!isFinite(zmin)) { zmin = 0; zmax = 0; }
  const zb = Math.floor(zmin * 100) / 100, zs = Math.max(.01, Math.ceil((zmax - zb) / 65000 * 100) / 100);   // 1 cm, bei > 650 m Höhenunterschied gröber
  const K = { ...kopf, zb, zs, netze: netze.map(g => ({ nv: g.nv, ns: g.S.length, nq: g.Q.length })), nl: lampen.length / 4 };
  const kj = new TextEncoder().encode(JSON.stringify(K)), teile = [], u32 = new Uint8Array(4); new DataView(u32.buffer).setUint32(0, kj.length, true);
  teile.push(u32, kj, new Uint8Array(((4 + kj.length + 3) & ~3) - 4 - kj.length));
  const pad = a => { const r = (4 - (a.byteLength % 4)) % 4; teile.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); if (r) teile.push(new Uint8Array(r)); };
  const qcm = v => Math.round(v * 100);
  for (const g of netze) {
    const X = new Int32Array(g.nv), Y = new Int32Array(g.nv), Zc = new Uint16Array(g.nv); let i = 0;
    const ecke = q => { X[i] = qcm(q[0]); Y[i] = qcm(q[1]); Zc[i] = Math.max(0, Math.min(65535, Math.round((q[2] - zb) / zs))); i++; };
    for (const s of g.S) for (const q of s.v) ecke(q); for (const s of g.Q) for (const q of s.v) ecke(q);
    // Spalten als Differenzen (Nachbarecken liegen nah beisammen → viele kleine Zahlen, die gzip gut packt)
    for (const A of [X, Y, Zc]) { for (let k = A.length - 1; k > 0; k--) A[k] = A[k] - A[k - 1]; pad(A); }
    const SF = new Uint8Array(g.S.length), SN = new Uint16Array(g.S.length), QF = new Uint8Array(g.Q.length);
    g.S.forEach((s, k) => { SF[k] = farbIndex(s.col); SN[k] = s.v.length; }); g.Q.forEach((s, k) => QF[k] = farbIndex(s.col));
    pad(SF); pad(SN); pad(QF);
  }
  pad(new Float32Array(lampen));
  let n = 0; for (const t of teile) n += t.byteLength; const out = new Uint8Array(n); let o = 0; for (const t of teile) { out.set(t, o); o += t.byteLength; }
  return out;
}
// Lesen (Browser): Positionen (m, relativ zur Kachelecke NW), Farbindex je Ecke, Dreiecksindizes
export function kachelLesen(buf) {
  const dv = new DataView(buf), kl = dv.getUint32(0, true), K = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, kl)));
  let o = (4 + kl + 3) & ~3; const nimm = (Typ, n) => { const a = new Typ(buf.slice(o, o + n * Typ.BYTES_PER_ELEMENT)); o += (n * Typ.BYTES_PER_ELEMENT + 3) & ~3; return a; };
  const netze = K.netze.map(({ nv, ns, nq }) => {
    const X = nimm(Int32Array, nv), Y = nimm(Int32Array, nv), Zc = nimm(Uint16Array, nv), SF = nimm(Uint8Array, ns), SN = nimm(Uint16Array, ns), QF = nimm(Uint8Array, nq);
    const pos = new Float32Array(nv * 3), farbe = new Uint8Array(nv); let x = 0, y = 0, z = 0;
    for (let i = 0; i < nv; i++) { x += X[i]; y += Y[i]; z = (z + Zc[i]) & 65535; pos[i * 3] = x / 100; pos[i * 3 + 1] = y / 100; pos[i * 3 + 2] = K.zb + z * K.zs; }
    let ni = 0; for (let k = 0; k < ns; k++) ni += (SN[k] / 2 - 1) * 6; ni += nq * 6;
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let e = 0, j = 0;
    for (let k = 0; k < ns; k++) { const m = SN[k]; farbe.fill(SF[k], e, e + m); for (let p = 2; p + 1 < m; p += 2) { const a = e + p - 2, b = e + p, c = e + p + 1, d = e + p - 1; idx[j++] = a; idx[j++] = b; idx[j++] = c; idx[j++] = a; idx[j++] = c; idx[j++] = d; } e += m; }
    for (let k = 0; k < nq; k++) { farbe.fill(QF[k], e, e + 4); idx[j++] = e; idx[j++] = e + 1; idx[j++] = e + 2; idx[j++] = e; idx[j++] = e + 2; idx[j++] = e + 3; e += 4; }
    return { pos, farbe, idx };
  });
  const lampen = nimm(Float32Array, K.nl * 4);
  return { kopf: K, G: netze[0], GR: netze[1], lampen };
}
