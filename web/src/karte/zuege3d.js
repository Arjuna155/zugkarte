// 3D-Züge: jeder Wagen folgt dem Gleis (three.js als eigene Ebene in MapLibre, three.js wird erst bei Bedarf geladen).
// Vorschau: nur mit ?zuege3d in der Adresse (bleibt gespeichert, ?zuege3d=aus schaltet ab)
import { legs } from "../kern/wege.js";
import { wagenVon, wagenJetzt } from "../kern/formation.js";
import { ZM } from "./modelle.js";
import { K } from "./karte.js";
import { wgs, X, Y } from "../util.js";
import { ladeThree, szeneMitLicht, gemeinsamerZeichner, schattenWerfer, ohneUmkehr } from "./drei.js";
import { VOR_3D } from "./tageszeit.js";
import { lichtAnmelden, fahrzeugLichtMaterial } from "./lichter.js";
import { einrasten, gleisFolgen, gleisNah, ebeneWaehlen } from "./gleise.js";
import { ringBauen } from "./auswahlring.js";
import { DECK, deckHoehe } from "./decks.js";
import { busAufBruecke } from "./strassen.js";
import { ebene } from "../ui/ebenen.js";
import { B, stOf } from "../kern/basis.js";
import { BB } from "../kern/bergbahnen.js";
import { gleiseLaden, gleisPunkt } from "../kern/gleislage.js";
import { sektorenLaden, sektorPunkt, gleisSektoren } from "../kern/sektoren.js";

// Ein-/ausschalten über die Ebenen in der Seitenleiste (alte Adresse ?zuege3d=aus schaltet weiterhin ab)
export let Z3D = 13.2;
try { if (new URLSearchParams(location.search).get("zuege3d") === "aus") localStorage.setItem("zk_ebenen", JSON.stringify({ ...JSON.parse(localStorage.getItem("zk_ebenen") || "{}"), zuege3d: false })); } catch (e) { }
export function zuege3dSchalter() { ebene({ id: "zuege3d", name: "Züge in 3D (beim Hineinzoomen)", an: true, setze: an => { Z3D = an ? 13.2 : 99; if (!an) { Z3.liste = []; K.map && K.map.triggerRepaint(); } } }); }
export const Z3 = { laden: false, bereit: false, liste: [], ursprung: null, ms: 1, hBudget: 0, wagenBei: () => null };

// Laufweg eines Zuges als Linienzüge mit Längen (Kartenkoordinaten). An Kopfbahnhöfen (Zug wendet, z. B. Zürich HB,
// Luzern) beginnt ein neuer Abschnitt – so steht der Zug am Bahnsteig, statt sich um den Bahnhof zu knicken.
function pfad(tr) {
  if (tr._pf !== undefined) return tr._pf; const LG = legs(tr); if (!LG.length || LG.some(x => !x)) return tr._pf = null;
  const teile = [], legSec = [], legS0 = [], legS1 = []; let T = null;
  // Trams biegen in der Stadt eng ab: kürzeres Stück für die Richtung und nur fast volle Umkehr gilt als Wende
  const tram = tr.cls === "tr" || tr.cls === "bus", schiff = tr.cls === "sch", wl = tram ? .3 : 2, wende = schiff ? -2 : tram ? -.85 : -.35;   // Schiffe: nie neuer Abschnitt; Busse wie Trams
  const richtung = (pts, vonEnde) => {
    const n = pts.length; let A = vonEnde ? pts[n - 1] : pts[0], Bq = A, acc = 0;
    for (let q = 1; q < n && acc < wl; q++) { const P = vonEnde ? pts[n - 1 - q] : pts[q]; acc += Math.hypot(P[0] - Bq[0], P[1] - Bq[1]); Bq = P; }
    const d = Math.hypot(Bq[0] - A[0], Bq[1] - A[1]) || 1; return vonEnde ? [(A[0] - Bq[0]) / d, (A[1] - Bq[1]) / d] : [(Bq[0] - A[0]) / d, (Bq[1] - A[1]) / d];
  };
  const i0 = [], i1 = [];
  LG.forEach(P => {
    let Q = P.pts;
    // Tram: Abstecher am Halt (Haltepunkt liegt hinter einer Abzweigung: Weg läuft bis dort und zurück) – bis 60 m kürzen
    if ((tram || schiff) && T && T.pts.length > 1 && Q.length > 1) {
      Q = Q.slice(); let weg = 0;
      while (T.pts.length > 1 && Q.length > 1 && weg < .6) {
        const e = T.pts[T.pts.length - 1], a = T.pts[T.pts.length - 2], ux = e[0] - a[0], uy = e[1] - a[1], wx = Q[1][0] - Q[0][0], wy = Q[1][1] - Q[0][1], lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
        if (Math.hypot(Q[0][0] - e[0], Q[0][1] - e[1]) > .05 || ux * wx + uy * wy > -.5 * lu * lw || Math.min(lu, lw) > .6) break;
        const m = Math.min(lu, lw), J = [e[0] - ux * m / lu, e[1] - uy * m / lu]; weg += m;
        if (lu - m < 1e-6) T.pts.pop(); else T.pts[T.pts.length - 1] = J;
        if (lw - m < 1e-6) Q.shift(); Q[0] = T.pts[T.pts.length - 1];
        const k = T.pts.length - 1; for (let j = 0; j < i1.length; j++) if (legSec[j] === teile.length - 1) { i0[j] = Math.min(i0[j], k); i1[j] = Math.min(i1[j], k); }
      }
    }
    P = { pts: Q };
    if (T && T.pts.length > 1) { const a = richtung(T.pts, true), b = richtung(P.pts, false); if (a[0] * b[0] + a[1] * b[1] < wende) T = null; }   // Wende
    if (!T) { T = { pts: [], cum: [], h: {} }; teile.push(T); }
    legSec.push(teile.length - 1); i0.push(Math.max(0, T.pts.length - 1));
    for (const p of P.pts) { if (T.pts.length) { const q = T.pts[T.pts.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-4) continue; } T.pts.push(p); }
    i1.push(T.pts.length - 1);
  });
  // Zacken entfernen (Haltepunkt neben dem Gleis: Weg läuft hin und zurück) – Spitze auf die Verbindung der Nachbarn legen
  for (const T of teile) { const q = T.pts;
    for (let i = 1; i < q.length - 1; i++) { const A = q[i - 1], P = q[i], C = q[i + 1], ax = P[0] - A[0], ay = P[1] - A[1], cx = C[0] - P[0], cy = C[1] - P[1], la = Math.hypot(ax, ay), lc = Math.hypot(cx, cy);
      if (Math.min(la, lc) < .3 && (ax * cx + ay * cy) < -.5 * la * lc) { const ex = C[0] - A[0], ey = C[1] - A[1], l2 = ex * ex + ey * ey; const t = l2 > 1e-10 ? Math.max(0, Math.min(1, ((P[0] - A[0]) * ex + (P[1] - A[1]) * ey) / l2)) : 0; q[i] = [A[0] + ex * t, A[1] + ey * t]; } }
    T.cum = [0]; for (let i = 1; i < q.length; i++) T.cum.push(T.cum[i - 1] + Math.max(1e-6, Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]))); }
  legSec.forEach((k, j) => { legS0.push(teile[k].cum[i0[j]]); legS1.push(teile[k].cum[i1[j]]); });
  if (teile.some(t => t.pts.length < 2)) return tr._pf = null; return tr._pf = { teile, legSec, legS0, legS1 };
}
function punkt(pf, s) {
  const c = pf.cum, n = c.length, E = c[n - 1];
  // ausserhalb des Laufwegs (Zug steht am Anfangs-/Endbahnhof): gerade weiter in der Richtung der letzten 100 m
  if (s < 0 || s > E) { const a = s < 0 ? 0 : E, b = s < 0 ? Math.min(E, 1) : Math.max(0, E - 1), A = punkt(pf, a), Bq = punkt(pf, b), d = Math.hypot(A[0] - Bq[0], A[1] - Bq[1]) || 1, k = (s < 0 ? -s : s - E) / d; return [A[0] + (A[0] - Bq[0]) * k, A[1] + (A[1] - Bq[1]) * k]; }
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
  const u = (s - c[lo]) / ((c[hi] - c[lo]) || 1), A = pf.pts[lo], Bq = pf.pts[hi]; return [A[0] + (Bq[0] - A[0]) * u, A[1] + (Bq[1] - A[1]) * u];
}
// Höhe des Gleises aus dem Gelände. Brücken (Senken bis 800 m) gerade überspannt, Tunnels gerade unterfahren, sonst auf dem
// Gelände. Abschnittsweise je 4 km, beim Hineinzoomen genauer neu berechnet.
// Bahnhöfe, in denen Tunnelgleise genau unter offenen Gleisen liegen: welche Gleise unterirdisch sind (sonst entscheidet das nächste Kartengleis)
const TIEF_GLEISE = { "Zürich HB": /^(3[1-4]|4[1-4])\b/ }, TIEFE = 6;   // TIEFE: so weit unter dem Boden fahren Züge im Tunnel mindestens (m)
const H_SCHRITT = .25, H_STUECK = 160, H_RAND = 40;
// Rechenzeit für Geländehöhen je Durchgang: 2 Stücke sicher, sonst bis 8 ms (Verfeinern beim Hineinzoomen nur bis 5 ms)
// Fahrzeuge nahe der Bildmitte zuerst (Z3.prio wird je Fahrzeug in z3Zug gesetzt)
function hZeit(dringend) { if (Z3.prio && Z3.hBudget > 0) { Z3.hBudget--; return true; } const t = performance.now(); return t < Z3.hBis - (dringend && Z3.prio ? 0 : dringend ? 4 : 5); }
function hoehe(pf, s, steil) {
  const map = K.map, T = map.getTerrain(), ex = T ? T.exaggeration || 1 : 0; if (!ex) return 0;
  const k = Math.floor(s / (H_SCHRITT * H_STUECK)), zs = Math.min(14, Math.floor(map.getZoom())); let h = pf.h[k];
  const fehlt = !h || h.ex !== ex;
  const teils = h && h.teil < .9 && performance.now() - h.t > 3000;   // nur teilweise bekanntes Gelände: alle 3 s neu versuchen
  if ((fehlt || h.z < zs || teils) && hZeit(fehlt)) { const neu = gleisHoehe(pf, k, steil, ex); if (neu) { neu.z = zs; neu.ex = ex; neu.t = performance.now(); pf.h[k] = h = neu; } else if (h) h.t = performance.now(); }
  if (!h) return null;
  const f = (s - h.s0) / H_SCHRITT, i = Math.max(0, Math.min(h.length - 2, Math.floor(f))), u = f - i; return h[i] * (1 - u) + h[i + 1] * u;
}
function gleisHoehe(pf, k, steil, ex) {
  const map = K.map, n = H_STUECK + 2 * H_RAND + 1, s0 = (k * H_STUECK - H_RAND) * H_SCHRITT, dem = new Float32Array(n);
  // Punkte ohne geladenes Gelände (ausserhalb des Bildes) mit dem nächsten bekannten Wert füllen – sonst scheitert das ganze Stück
  // (nur auf dem Laufweg und 50 m darüber hinaus abfragen; kurze Wege wie Standseilbahnen liegen sonst fast ganz «daneben»)
  const E = pf.cum[pf.cum.length - 1]; let gut = 0, im = 0;
  for (let i = 0; i < n; i++) { const s = s0 + i * H_SCHRITT; dem[i] = NaN; if (s < -.5 || s > E + .5) continue; im++;
    const p = punkt(pf, s), e = map.queryTerrainElevation(wgs(p[0], p[1])); if (e !== null && e !== undefined) { dem[i] = e; gut++; } }
  if (!gut || gut < Math.min(im * .25, 12)) return null;   // mindestens 300 m bekannt (hineingezoomt liegt nur ein kleiner Teil der 4 km im Bild)
  for (let i = 1; i < n; i++) if (isNaN(dem[i])) dem[i] = dem[i - 1]; for (let i = n - 2; i >= 0; i--) if (isNaN(dem[i])) dem[i] = dem[i + 1];
  if (steil === "bus") {   // Bus auf einer Brücke: geradlinig von Brückenende zu Brückenende statt hinunter ins Tal/Flussbett
    const br = new Uint8Array(n); for (let i = 0; i < n; i++) { const s = s0 + i * H_SCHRITT; if (s < -.5 || s > E + .5) continue; const p = punkt(pf, s); br[i] = busAufBruecke(p[0], p[1]) ? 1 : 0; }
    for (let i = 0; i < n;) { if (!br[i]) { i++; continue; } let j = i; while (j + 1 < n && br[j + 1]) j++;
      if (i > 0 && j < n - 1) { const a = dem[i - 1], b = dem[j + 1]; for (let q = i; q <= j; q++) dem[q] = Math.max(dem[q], a + (b - a) * (q - i + 1) / (j - i + 2)); }
      i = j + 1; }
  }
  if (steil === "fun") { const h = new Float32Array(n); for (let i = 0; i < n; i++) h[i] = dem[i] + .2; h.s0 = s0; h.teil = im ? gut / im : 1; return h; }   // Standseilbahn: auf dem Gelände
  if (steil === "wasser") {   // Schiff: Wasserspiegel = tiefster Punkt im Umkreis von ±300 m (Ufer und Landestege sind höher)
    const h = new Float32Array(n); for (let i = 0; i < n; i++) { let m = 1e9; for (let q = Math.max(0, i - 12); q <= Math.min(n - 1, i + 12); q++) m = Math.min(m, dem[q]); h[i] = m; } h.s0 = s0; h.teil = im ? gut / im : 1; return h;
  }
  const g = (steil ? .25 : .05) * ex * H_SCHRITT * 100, v = new Float32Array(n), r = new Float32Array(n), h = new Float32Array(n);
  v[0] = dem[0]; for (let i = 1; i < n; i++)v[i] = Math.min(Math.max(dem[i], v[i - 1] - g), v[i - 1] + g);
  r[n - 1] = dem[n - 1]; for (let i = n - 2; i >= 0; i--)r[i] = Math.min(Math.max(dem[i], r[i + 1] - g), r[i + 1] + g);
  const lage = new Int8Array(n); for (let i = 0; i < n; i++) { const d = dem[i]; lage[i] = v[i] > d + 1.5 && r[i] > d + 1.5 ? 1 : v[i] < d - 1.5 && r[i] < d - 1.5 ? -1 : 0; h[i] = d; }
  for (let i = 0; i < n;) {
    if (!lage[i]) { i++; continue; } const L = lage[i]; let j = i; while (j + 1 < n && lage[j + 1] === L) j++;
    const a = i > 0 ? dem[i - 1] : (v[i] + r[i]) / 2, b = j < n - 1 ? dem[j + 1] : (v[j] + r[j]) / 2, m = j - i + 2;
    if (L < 0 || (j - i + 1) * H_SCHRITT <= 8) for (let q = i; q <= j; q++) { const lin = a + (b - a) * (q - i + 1) / m; h[q] = L > 0 ? Math.max(lin, dem[q]) : Math.min(lin, dem[q]); }
    i = j + 1;
  }
  h.s0 = s0; h.teil = im ? gut / im : 1; return h;
}
// Unternehmen mit Normalspur (sonst: Schmal-/Zahnradbahn, steilere Strecken erlaubt)
const NORMALSPUR = new Set(["11", "33", "65", "82", "78", "351", "81____", "87_LEX", "06____", "800693", "L7____", "817000"]);

// Seilprofil einer Bergbahn-Kante: Seil 10 m über Grund, straff über alle Geländepunkte (obere konvexe Hülle) –
// so spannt es über Täler und liegt über Kuppen wie auf Masten. Zwischengespeichert je Kante und Zoomstufe.
const SEIL = new Map(), SEIL_UEBER = 10;
function seilProfil(A, Z) {
  const k = A < Z ? A + "|" + Z : Z + "|" + A, zs = Math.min(14, Math.floor(K.map.getZoom())); let P = SEIL.get(k);
  if (P && (P.z >= zs || !hZeit(false))) return P;
  const T = K.map.getTerrain(), ex = T ? T.exaggeration || 1 : 0, sa = B.STX[k.split("|")[0]], sz = B.STX[k.split("|")[1]]; if (!sa || !sz) return null;
  const xa = (sa.E - 2480000) / 100, ya = (1300000 - sa.N) / 100, xz = (sz.E - 2480000) / 100, yz = (1300000 - sz.N) / 100, len = Math.hypot(xz - xa, yz - ya);
  const n = Math.max(8, Math.min(240, Math.ceil(len * 100 / 20))), pt = [];
  if (!P && !hZeit(true)) return null;
  let gut = 0;
  for (let i = 0; i <= n; i++) { const u = i / n; let e = 0; if (ex) { e = K.map.queryTerrainElevation(wgs(xa + (xz - xa) * u, ya + (yz - ya) * u)); if (e === null || e === undefined) e = NaN; else gut++; } else gut++; pt.push([u, e + SEIL_UEBER * (ex || 1)]); }
  if (gut < (n + 1) * .5) return P || null;
  for (let i = 1; i <= n; i++) if (isNaN(pt[i][1])) pt[i][1] = pt[i - 1][1]; for (let i = n - 1; i >= 0; i--) if (isNaN(pt[i][1])) pt[i][1] = pt[i + 1][1];
  const H = [];   // obere Hülle (Monotone Chain)
  for (const q of pt) { while (H.length > 1) { const a = H[H.length - 2], b = H[H.length - 1]; if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0) H.pop(); else break; } H.push(q); }
  P = { z: zs, H, A: k.split("|")[0], len, xa, ya, xz, yz }; SEIL.set(k, P); return P;
}
function seilHoehe(A, Z, f) {
  const P = seilProfil(A, Z); if (!P) return null; const u = P.A === A ? f : 1 - f, H = P.H;
  for (let i = 1; i < H.length; i++) if (u <= H[i][0]) { const a = H[i - 1], b = H[i], w = (u - a[0]) / ((b[0] - a[0]) || 1); return a[1] + (b[1] - a[1]) * w; }
  return H[H.length - 1][1];
}
export function z3Laden() {
  if (Z3.laden) return; Z3.laden = true;
  ladeThree().then(() => { try { K.map.addLayer(z3Ebene(), VOR_3D()); Z3.bereit = true; } catch (e) { console.error(e); } });
}
const mc = ll => maplibregl.MercatorCoordinate.fromLngLat(ll);
// Detailmodell (Front, Fugen, Räder, Stromabnehmer, Bälge) ab Zoom 16 mit 0,3 Spielraum, damit es beim Zoomen um die Grenze nicht hin- und herspringt
const Z_FEIN = 16;
export function z3Beginn() { const zz = K.map.getZoom(); Z3.fein = Z3.fein ? zz >= Z_FEIN - .3 : zz >= Z_FEIN; Z3.liste = []; Z3.ursprung = mc(K.map.getCenter()); Z3.ms = Z3.ursprung.meterInMercatorCoordinateUnits(); Z3.hBudget = Z3.hMax || 2; Z3.hBis = performance.now() + (Z3.hMs || 8);   // hMax/hMs: in Tests (langsames Zeichnen) höher
  const c = K.map.getCanvas(), mpp = 40075016 * Math.cos(K.map.getCenter().lat * Math.PI / 180) / (512 * 2 ** K.map.getZoom()); Z3.prioR = .6 * Math.hypot(c.clientWidth, c.clientHeight) * mpp; }
export function z3Ende() { ringNachOben(K.map); }
// Wagen eines Zuges: Lage, Richtung und Neigung jedes Wagens
export function z3Zug(tr, o, p, isSel, rt) {
  const bus = tr.cls === "bus", tram = tr.cls === "tr" || bus, schiff = tr.cls === "sch", bb = tr.cls === "bb", zug = !tram && !schiff && !bb;   // Bus: wie Tram (Spitze an der Haltestelle), ohne Gleis
  const PF = pfad(tr); if (!PF || p.j === undefined) return false; const ZW = wagenVon(tr, o), Z = wagenJetzt(ZW, p);
  // fahrend: auf dem Abschnitt j→j+1; stehend: Zugmitte am Bahnsteig (Tram: Spitze an der Haltestelle) (Abschnitt der Weiterfahrt, am Ziel der Ankunft)
  const nL = PF.legSec.length, j = p.moving ? p.j : Math.min(p.j, nL - 1), amEnde = !p.moving && p.j >= nL;
  const pf = PF.teile[PF.legSec[j]], basis = amEnde ? PF.legS1[j] : PF.legS0[j] + (PF.legS1[j] - PF.legS0[j]) * (p.moving ? p.f : 0), E = pf.cum[pf.cum.length - 1];
  // Tram: Spitze an der Haltestelle; Zug: Mitte am Bahnsteig; Schiff und Standseilbahn: Mitte an der Station (legt längsseits an), am Anfang mit dem Heck, am Ziel mit dem Bug (sonst stünde es an Land)
  const kl = x => Math.max(0, Math.min(1, x)); let kopf = basis + (tram ? .01 : schiff || bb ? Z.L / 2 * (1 + kl(1 - basis / Z.L) - kl(1 - (E - basis) / Z.L)) : Z.L / 2);
  const os = Z3.ursprung, ms = Z3.ms, aus = [];
  // Halt am richtigen Gleis: in den letzten/ersten 600 m und im Bahnhof zur Kante des Gleises (Fahrplan oder Echtzeit) hin –
  // Zugmitte auf der Höhe der Kante, Einrasten auf das Gleis neben der Kante
  let glVers = null, PKg = null, wg = 0, unten = p.tunnel ? 1 : 0;
  if (zug) {
    gleiseLaden(); let sj, w = 0;
    if (!p.moving) { sj = p.j; w = 1; }
    else { const rest = PF.legS1[j] - basis, weg = basis - PF.legS0[j]; if (rest < 6) { sj = j + 1; w = 1 - rest / 6; } else if (weg < 6) { sj = j; w = 1 - weg / 6; } }
    // Längs: mit Sektorangabe (Formation-Dienst) und Sektortafeln Zugmitte in der Mitte der belegten Sektoren, sonst auf
    // Höhe der Kante. Seitlich (welches Gleis): immer nach der Kante – die Tafeln stehen auf dem Perron, oft zwischen zwei Gleisen.
    sektorenLaden(); const St = sj !== undefined ? tr.st[sj] : null, gl = St ? (rt && rt.G && rt.G[sj]) || St.gl : "";
    let PS = null; if (St && ZW.sek) for (const u of B.STUIC[St.i] || []) if (ZW.sek[u]) { PS = sektorPunkt(St.i, gl, ZW.sek[u], [u]); if (PS) break; }
    if (!PS && St) { const gs = gleisSektoren(gl); if (gs) PS = sektorPunkt(St.i, gs[0], gs[1]); }   // Sektoren aus der Gleisangabe des Fahrplans («7AB»)
    const PK = St ? gleisPunkt(St.i, gl) : null, P = PS || PK; PKg = PK; wg = w;
    if (PK && w > 0) { const T = TIEF_GLEISE[B.SN[St.i]], q = T ? null : gleisNah(mc(wgs(PK[0], PK[1])), 8); if (T) unten = T.test(gl) ? 1 : 0; else if (q) unten = q.tun ? 1 : 0; }
    if (P && w > 0) {
      const sS = sj === j && !amEnde ? PF.legS0[j] : PF.legS1[j], a = punkt(pf, sS), b2 = punkt(pf, sS + .05), tx = b2[0] - a[0], ty = b2[1] - a[1], tl = Math.hypot(tx, ty) || 1;
      const dx = P[0] - a[0], dy = P[1] - a[1], along = (dx * tx + dy * ty) / tl;
      if (Math.hypot(dx, dy) < 4) {   // höchstens 400 m vom Bahnhofspunkt, sonst passt etwas nicht
        kopf += along * w * w;   // weich in die Halteposition
        const Q = PK || P, qa = ((Q[0] - a[0]) * tx + (Q[1] - a[1]) * ty) / tl;   // seitlicher Versatz zur Kante
        const Pm = mc(wgs(Q[0], Q[1])), Am = mc(wgs(a[0] + qa * tx / tl, a[1] + qa * ty / tl)); glVers = { x: (Pm.x - Am.x) * w, y: (Pm.y - Am.y) * w };
      }
    }
  }
  // Schiff am Steg: die Fahrlinie (OSM) endet oft vor dem Landesteg (Zürich Bürkliplatz: 69 m) → in den letzten/ersten 300 m
  // längs und seitlich zur Lage der Station hin schieben (Bug bzw. Heck am Steg)
  let schVers = null;
  if (schiff) {
    let sj, w = 0; if (!p.moving) { sj = amEnde ? nL : p.j; w = 1; }
    else { const rest = PF.legS1[j] - basis, weg = basis - PF.legS0[j]; if (rest < 3) { sj = j + 1; w = 1 - rest / 3; } else if (weg < 3) { sj = j; w = 1 - weg / 3; } }
    const St = sj !== undefined ? tr.st[Math.min(sj, tr.st.length - 1)] : null, s0 = St && stOf(St.i), S = s0 && [X(s0), Y(s0)];
    if (S && w > 0) {
      const sS = sj === j && !amEnde ? PF.legS0[j] : PF.legS1[Math.min(j, nL - 1)], a = punkt(pf, sS), b2 = punkt(pf, sS + .05), tx = b2[0] - a[0], ty = b2[1] - a[1], tl = Math.hypot(tx, ty) || 1;
      const dx = S[0] - a[0], dy = S[1] - a[1], along = (dx * tx + dy * ty) / tl;
      if (Math.hypot(dx, dy) < 3) { kopf += along * w; const lx = dx - along * tx / tl, ly = dy - along * ty / tl, A0 = mc(wgs(a[0], a[1])), A1 = mc(wgs(a[0] + lx, a[1] + ly)); schVers = { x: (A1.x - A0.x) * w, y: (A1.y - A0.y) * w }; }
    }
  }
  { const q = mc(wgs(...punkt(pf, basis))); Z3.prio = Math.hypot(q.x - os.x, q.y - os.y) / ms < Z3.prioR || isSel; }
  if (bb && Z.teile[0].W.T.art !== "FUN") {   // Kabine/Sessel: am Seil, Höhe aus dem Seilprofil der Kante, immer waagrecht
    const t = Z.teile[0], lj = amEnde ? nL - 1 : j, f = amEnde ? 1 : p.moving ? p.f : 0, A = tr.st[lj], E2 = tr.st[lj + 1]; if (!E2) return false;
    const z = seilHoehe(B.SN[A.i], B.SN[E2.i], f); if (z === null) return false;
    const pm = punkt(pf, basis), pv = punkt(pf, basis + .05), ph = punkt(pf, basis - .05), llm = wgs(pm[0], pm[1]), mm = mc(llm), mv = mc(wgs(pv[0], pv[1])), mh = mc(wgs(ph[0], ph[1]));
    Z3.liste.push({ g: ZM.schluessel(t.W), geo: ZM.bauWagen(t.W), x: (mm.x - os.x) / ms, y: (mm.y - os.y) / ms, z, dreh: Math.atan2((mv.y - mh.y) / ms, (mv.x - mh.x) / ms), neig: 0, haengt: true, sel: isSel, ll: llm, tr, o });
    return true;
  }
  // Züge und Trams: einmal an der Spitze auf ein Kartengleis setzen und die Wagen diesem Gleis nach hinten folgen lassen
  // (statt jeden Wagen für sich auf das nächste Gleis – in Gleisfeldern sprangen die Wagen sonst zickzack über die Gleise).
  // Die Spitze bleibt von Bild zu Bild auf ihrem Gleis (vom letzten Bild aus vorwärts gefolgt); an Weichen entscheidet die Nähe zu unserer Strecke.
  let gp = null; ebeneWaehlen(zug ? unten : null);
  const fun = bb && Z.teile[0].W.T.art === "FUN";   // Standseilbahn: folgt ebenfalls dem Kartengleis (class rail, subclass funicular)
  if (!schiff && !bus && (!bb || fun)) {
    const hw = t => tram ? Math.max(t.L * .42, .05) : t.L * .42, t0 = Z.teile[0], sF = kopf - t0.s + hw(t0);
    const roh = sx => mc(wgs(...punkt(pf, sx))), sK = Math.min(sF, E - .05), r0 = roh(sK), r1 = roh(sK + .05), uF = { x: r1.x - r0.x, y: r1.y - r0.y };
    // seitlich zur Kante des Gleises: senkrecht zu unserer Strecke an der Spitze gemessen (nicht am Bahnhofspunkt – der liegt
    // z. B. in Zürich HB mitten in der Halle), höchstens 25 m
    let lat = null;
    if (PKg && wg > 0) { const Q = mc(wgs(PKg[0], PKg[1])), ul = Math.hypot(uF.x, uF.y) || 1, ux = uF.x / ul, uy = uF.y / ul, dx = Q.x - r0.x, dy = Q.y - r0.y, al = dx * ux + dy * uy, lx = dx - al * ux, ly = dy - al * uy;
      if (Math.hypot(lx, ly) / ms < (unten ? 80 : 25)) lat = { x: lx * wg, y: ly * wg }; }
    const vers = m => lat ? { x: m.x + lat.x, y: m.y + lat.y } : m, rp = sx => vers(roh(sx));
    const rz = sx => sx < 0 || sx > E ? null : rp(sx);   // Zielpunkte an Weichen nur auf unserer Strecke (nicht verlängert)
    const mF = rp(Math.min(sF, E));
    let kopfG = null; const g = tr._gk;
    if (sF > E - .01) {   // Spitze am Ende unserer Strecke (Kopfbahnhof, Endbahnhof): auf dem Gleis weiter bis höchstens zum Prellbock
      const sE = Math.max(0, E - .3), a = einrasten(rp(sE), uF.x, uF.y, tram, !!lat);
      const w = a && gleisFolgen(a, uF.x, uF.y, [(sF - sE) * 100], rz, .5, true); if (w) kopfG = w[0];
    } else if (g && g.pf === pf && sF >= g.s - .001 && sF - g.s < 3) {   // vom letzten Bild aus auf demselben Gleis vorwärts
      const ds = Math.max(0, (sF - g.s) * 100), w = gleisFolgen(g.m, g.u.x, g.u.y, [ds], d => rz(g.s + d / 100), .5);
      if (w && w.aufGleis && Math.hypot(w[0].x - mF.x, w[0].y - mF.y) / ms < 6) kopfG = w[0];
    }
    if (!kopfG && sF <= E - .01) {
      kopfG = einrasten(mF, uF.x, uF.y, tram, !!lat) || einrasten(mF, uF.x, uF.y, tram, !!lat, .5);
      // kein Gleis an der Spitze (unsere Strecke beginnt z. B. mitten in der Bahnhofshalle): nächsten Punkt voraus mit Gleis suchen und von dort zurück
      for (let sA = sF + .1; !kopfG && sA <= Math.min(E, sF + 1.5); sA += .1) {
        const mA = rp(sA), mA2 = rp(Math.min(E, sA + .05)), a = einrasten(mA, mA2.x - mA.x, mA2.y - mA.y, tram, !!lat);
        const w = a && gleisFolgen(a, -(mA2.x - mA.x), -(mA2.y - mA.y), [(sA - sF) * 100], d => rz(sA - d / 100), .5, true); if (w) kopfG = w[0];
      }
    }
    if (kopfG) kopfG = einrasten(kopfG, uF.x, uF.y, tram, true) || einrasten(kopfG, uF.x, uF.y, tram, true, .5);   // Spitze sicher auf einem Gleis (Wege über Lücken enden sonst daneben)
    if (kopfG) {
      const ab = []; for (const t of Z.teile) { const sc = kopf - t.s, h = hw(t); ab.push((sF - (sc + h)) * 100, (sF - (sc - h)) * 100); }
      gp = gleisFolgen(kopfG, -uF.x, -uF.y, ab, d => rz(sF - d / 100), 3, true);
      // hinten zu Ende (Prellbock hinter einem abfahrenden Zug): ganzen Zug um das Fehlende vorziehen
      if (gp && gp.fehlt > .5) { const v = gleisFolgen(kopfG, uF.x, uF.y, [gp.fehlt], d => rz(sF + d / 100), .5, true); if (v) { kopfG = v[0]; gp = gleisFolgen(kopfG, -uF.x, -uF.y, ab, d => rz(sF + (gp.fehlt - d) / 100), 3, true); } }
      // im Tunnel unter den Boden: auf den ersten 25 m nach dem Portal allmählich, danach ganz
      if (gp) gp.forEach((q, i) => { if (q.tun !== 1) return; let d = 25; gp.forEach((v, k) => { if (v.tun === 0) d = Math.min(d, Math.abs(ab[i] - ab[k])); }); q.tief = TIEFE * d / 25; });
      tr._gk = gp ? { pf, s: sF, m: kopfG, u: uF } : null;
    } else { tr._gk = null; }
  }
  ebeneWaehlen(null); if (zug && unten && wg > 0 && !gp) return false;   // unterirdischer Bahnhof ohne passendes Kartengleis: nur der Punkt
  let ti = 0;
  for (const t of Z.teile) {
    const sc = kopf - t.s, h = tram ? Math.max(t.L * .42, .05) : t.L * .42,   // Tram: kurze Glieder, Richtung über ±5 m (ruhiger)
      pv = punkt(pf, sc + h), ph = punkt(pf, sc - h), pm = punkt(pf, sc);
    const steil = schiff ? "wasser" : bb ? "fun" : bus ? "bus" : t.W.T.spur < 1.2 || !NORMALSPUR.has(tr.ag), zv0 = hoehe(pf, sc + h, steil), zh0 = hoehe(pf, sc - h, steil); if (zv0 === null || zh0 === null) return false; let zv = zv0, zh_ = zh0;
    let llm = wgs(pm[0], pm[1]), mv = mc(wgs(pv[0], pv[1])), mh = mc(wgs(ph[0], ph[1])), mm = mc(llm);
    // auf die Gleise der Karte einrasten (vorne und hinten getrennt, damit der Wagen der Kurve folgt)
    if (schVers) { mv = { x: mv.x + schVers.x, y: mv.y + schVers.y }; mh = { x: mh.x + schVers.x, y: mh.y + schVers.y }; mm = { x: mm.x + schVers.x, y: mm.y + schVers.y }; llm = new maplibregl.MercatorCoordinate(mm.x, mm.y).toLngLat().toArray(); }
    if (gp) { mv = gp[2 * ti]; mh = gp[2 * ti + 1]; mm = { x: (mv.x + mh.x) / 2, y: (mv.y + mh.y) / 2 }; llm = new maplibregl.MercatorCoordinate(mm.x, mm.y).toLngLat().toArray(); }
    ti++;
    const rx = mv.x - mh.x, ry = mv.y - mh.y, gv = !gp && !schiff && !bb && !bus && einrasten(glVers ? { x: mv.x + glVers.x, y: mv.y + glVers.y } : mv, rx, ry, tram, !!glVers), gh = !gp && !schiff && !bb && !bus && einrasten(glVers ? { x: mh.x + glVers.x, y: mh.y + glVers.y } : mh, rx, ry, tram, !!glVers);
    if (gv && gh && ((gv.x - gh.x) * rx + (gv.y - gh.y) * ry) > .9 * Math.hypot(gv.x - gh.x, gv.y - gh.y) * Math.hypot(rx, ry)) { mv = gv;   // nur wenn die Richtung passt (Kreuzungen, Weichen)
      mh = gh; mm = { x: (gv.x + gh.x) / 2, y: (gv.y + gh.y) / 2 }; llm = new maplibregl.MercatorCoordinate(mm.x, mm.y).toLngLat().toArray(); }
    // auf offenem Gleis (laut Karte kein Tunnel) nie unter dem Gelände an der wirklichen Lage des Wagens: das Höhenprofil entlang
    // unserer Strecke hält Steigungen gering und taucht an steilen Stellen (Hang, Einschnitt) sonst wie in einen Tunnel ab
    if (gp && !schiff && (!bb || fun)) { const T = K.map.getTerrain();
      if (T) { const auf = (q, z) => { if (q.tun == null) return z; const e = K.map.queryTerrainElevation(new maplibregl.MercatorCoordinate(q.x, q.y).toLngLat()); if (e === null || e === undefined) return z;
        // offen: auf dem Gelände (höher nur auf Brücken – das Profil nahm sonst über einer Talmulde wie in Zürich HB eine «Brücke» an, 55 m zu hoch)
        return q.tun === 1 ? Math.min(z, e - (q.tief || 0)) : q.bru ? Math.max(z, e) : Math.max(Math.min(z, e + 1.5), e); };
        zv = auf(mv, zv); zh_ = auf(mh, zh_); } }
    // auf einer gebauten 3D-Brücke: Höhe der Fahrbahn (sonst fuhr der Zug auf seinem eigenen Profil unter der Brücke durch)
    if (!schiff && (!bb || fun) && DECK.n) { const ri = [mv.x - mh.x, mv.y - mh.y], dv = mv.tun === 1 ? null : deckHoehe(mv.x, mv.y, !bus, 1.5, ri), dh = mh.tun === 1 ? null : deckHoehe(mh.x, mh.y, !bus, 1.5, ri), auf = bus || tram ? .05 : .27;
      if (dv != null) zv = dv + auf; if (dh != null) zh_ = dh + auf; }
    const dx = (mv.x - mh.x) / ms, dy = (mv.y - mh.y) / ms, len = Math.hypot(dx, dy) || 1;
    aus.push({ g: ZM.schluessel(t.W, Z3.fein), geo: ZM.bauWagen(t.W, Z3.fein), x: (mm.x - os.x) / ms, y: (mm.y - os.y) / ms, z: schiff ? Math.min(zv, zh_) : (zv + zh_) / 2, dreh: Math.atan2(dy, dx), neig: schiff ? 0 : Math.atan2(zv - zh_, len), scher: bb, sel: isSel, ll: llm, tr, o });
  }
  // Zug ohne Kartengleis, dessen Strecke am Bahnhof wendet: die Wagen lägen als «V» übereinander → nur der Punkt
  if (zug && !gp) for (let i = 1; i < aus.length; i++) if (Math.cos(aus[i].dreh - aus[i - 1].dreh) < .5) return false;
  if (zug && gp && gp.every(q => q.tun === 1 && q.tief >= TIEFE)) return false;   // ganz im Tunnel: blasser Punkt statt eines unsichtbaren Zugs
  for (const c of aus) Z3.liste.push(c); return true;
}
// Klick auf einen Wagen
Z3.wagenBei = pt => { let best = null, bd = 30 * 30; for (const c of Z3.liste) { const q = K.map.project(c.ll), d = (q.x - pt.x) ** 2 + (q.y - pt.y) ** 2; if (d < bd) { bd = d; best = c; } } return best; };

// Ring um das gewählte Fahrzeug: eigene Ebene, die bei jeder neuen Auswahl nach oben kommt (über Gleise und Schatten, unter der Nacht)
let ringFuer = null;
function ringNachOben(m) {
  const c = Z3.liste.find(c => c.sel), tr = c ? c.tr : null; if (tr === ringFuer) return; ringFuer = tr;
  if (tr) { const v = VOR_3D(); if (!m.getLayer("auswahlring")) m.addLayer(ringEbene(), v); else m.moveLayer("auswahlring", v); }
}
function ringEbene() {
  return {
    id: "auswahlring", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.r = gemeinsamerZeichner(m, gl); this.cam = new THREE.Camera(); this.ring = ringBauen(); this.l = new THREE.Matrix4();
      lichtAnmelden({ aktiv: () => this.ring.netz.visible, szene: this.ring.szene, matrix: this.l });   // auch nachts gut sichtbar
    },
    render(gl, args) {
      const o = Z3.ursprung, W = o ? Z3.liste.filter(c => c.sel) : [], s = o ? o.meterInMercatorCoordinateUnits() : 1, px = 78271.5 * Math.cos(K.map.getCenter().lat * Math.PI / 180) / 2 ** K.map.getZoom();
      // Kabinen und Sessel hängen am Seil → Ring auf dem Gelände darunter
      if (!this.ring.setzen(W, px, W.length && W[0].haengt ? c => K.map.queryTerrainElevation(c.ll) : null, W.length && W[0].tr.cls !== "sch" && K.map.getTerrain() ? (x, y) => K.map.queryTerrainElevation(new maplibregl.MercatorCoordinate(o.x + x * s, o.y + y * s).toLngLat()) : null)) return;
      this.l.makeTranslation(o.x, o.y, o.z).scale(new THREE.Vector3(s, s, s));
      this.cam.projectionMatrix = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix).multiply(this.l); this.ring.kamera(this.cam.projectionMatrix); this.r.resetState(); this.r.render(this.ring.szene, this.cam);
    }
  };
}

function z3Ebene() {
  return {
    id: "zuege3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      this.cam = new THREE.Camera(); this.szene = szeneMitLicht();
      this.r = gemeinsamerZeichner(m, gl);
      this.mat = ohneUmkehr(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); this.netze = new Map();
      this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.E = new THREE.Euler(0, 0, 0, "ZYX"); this.V = new THREE.Vector3(); this.S = new THREE.Vector3(1, 1, 1); this.SH = new THREE.Matrix4();
      this.seile = new Map(); this.seilMat = new THREE.LineBasicMaterial({ color: 0x2f353a });
      this.lichtM = new THREE.Matrix4(); lichtAnmelden({ aktiv: () => Z3.liste.length > 0, szene: this.szene, matrix: this.lichtM, ueber: fahrzeugLichtMaterial() });   // Fenster leuchten nachts
    },
    // Tragseile der Luftseilbahnen in der Nähe (Linien entlang des Seilprofils)
    seileZeichnen(o) {
      const an = K.map.getZoom() >= Z3D, ms = Z3.ms, da = new Set();
      if (an) for (const kt of BB.kanten) {
        if (kt[3] === "FUN") continue;
        const m = kt[4] || (kt[4] = mc(wgs((kt[2][0][0] + kt[2][1][0]) / 2, (kt[2][0][1] + kt[2][1][1]) / 2)));
        if (Math.hypot(m.x - o.x, m.y - o.y) / ms > 8000) continue;
        const P = seilProfil(kt[0], kt[1]); if (!P) continue;
        const key = kt[0] + "|" + kt[1]; let e = this.seile.get(key);
        if (!e || e.P !== P) {
          if (e) { this.szene.remove(e.l); e.l.geometry.dispose(); }
          const mA = mc(wgs(P.xa, P.ya)), pos = [];
          for (const [u, z] of P.H) { const q = mc(wgs(P.xa + (P.xz - P.xa) * u, P.ya + (P.yz - P.ya) * u)); pos.push((q.x - mA.x) / ms, (q.y - mA.y) / ms, z); }
          const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
          e = { P, l: new THREE.Line(g, this.seilMat), mA }; e.l.frustumCulled = false; this.seile.set(key, e); this.szene.add(e.l);
        }
        e.l.visible = true; e.l.position.set((e.mA.x - o.x) / ms, (e.mA.y - o.y) / ms, 0); da.add(key);
      }
      for (const [k, e] of this.seile) if (!da.has(k)) e.l.visible = false;
    },
    render(gl, args) {
      const L = Z3.liste, o = Z3.ursprung; if (!o) return;
      this.seileZeichnen(o);
      const zahl = new Map(); for (const c of L) zahl.set(c.g, (zahl.get(c.g) || 0) + 1);
      for (const [g, n] of this.netze) if (!zahl.has(g)) n.count = 0;
      const idx = new Map();
      for (const c of L) {
        let n = this.netze.get(c.g); const bedarf = zahl.get(c.g);
        if (!n || n.instanceMatrix.count < bedarf) {
          if (n) { this.szene.remove(n); n.dispose(); }
          n = new THREE.InstancedMesh(c.geo, this.mat, Math.max(8, bedarf * 2)); n.frustumCulled = false;
          this.netze.set(c.g, n); this.szene.add(n);
        }
        const i = idx.get(c.g) || 0; idx.set(c.g, i + 1); this.E.set(0, c.scher ? 0 : -c.neig, c.dreh); this.Q.setFromEuler(this.E); this.V.set(c.x, c.y, c.z); this.M.compose(this.V, this.Q, this.S);
        if (c.scher) { const k = Math.tan(c.neig); this.SH.set(1, 0, 0, 0, 0, 1, 0, 0, k, 0, 1, 0, 0, 0, 0, 1); this.M.multiply(this.SH); }   // Standseilbahn: Wände bleiben senkrecht
        n.setMatrixAt(i, this.M);
      }
      for (const [g, n] of this.netze) if (zahl.has(g)) { n.count = zahl.get(g); n.instanceMatrix.needsUpdate = true; }
      const s = o.meterInMercatorCoordinateUnits();
      const m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix), l = new THREE.Matrix4().makeTranslation(o.x, o.y, o.z).scale(new THREE.Vector3(s, s, s));   // lokal: x Ost, y Süd, z hoch (Meter)
      this.lichtM.copy(l); schattenWerfer(this.szene, l); this.cam.projectionMatrix = m.multiply(l); this.r.resetState(); this.r.render(this.szene, this.cam);
    }
  };
}
