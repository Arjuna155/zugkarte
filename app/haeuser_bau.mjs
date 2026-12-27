// Echte Gebäude von swisstopo (swissBUILDINGS3D als 3D Tiles, frei mit Quellenangabe) für eine z14-Kachel aufbereiten.
// Quelle: b3dm mit Draco (tools/probe_haeuser/LIESMICH.md beschreibt die Eigenheiten). Ergebnis: ein Netz (netze.mjs) mit
// Mauern und Dächern; Fenster, Sockel und Läden malt der Shader (web/src/karte/haeuser.js) aus Lage, Höhe, Breite, Traufe.
// Zwei Fassungen: nah (Fehler 20 cm) und fern (Fehler 1 m, kleine Teile weg).
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { MeshoptSimplifier as MS } from "./vendor/meshopt/meshopt_simplifier.mjs";
import { Netz } from "./geteilt/netze.mjs";
import { hexLin } from "./geteilt/strassen.mjs";
import { WAHRZEICHEN, GEGENDEN } from "./geteilt/wahrzeichen.mjs";
const require = createRequire(import.meta.url);
const WURZEL = process.env.ZK_HAEUSER_URL || "https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json";
const R = Math.PI / 180, TAG = 86400e3, UA = { "User-Agent": "ZugKarte (3d-swiss.ch)" };

// ---- Farben (linear, im Kopf der Kachel; nur hinten ergänzen nicht nötig, jede Kachel trägt ihre Tafel) ----
const TAFEL = [], IX = new Map(), T = h => { if (!IX.has(h)) { IX.set(h, TAFEL.length); TAFEL.push(hexLin(h).map(v => +v.toFixed(5))); } return IX.get(h); };
const FASSADEN = ["#efe7d6", "#e8d9bd", "#f3eee3", "#e3cfae", "#dcd6c8", "#ecdcc4", "#e9d3a8", "#cfd6c9", "#e6c7b2", "#f5f2ea", "#d9c3a0", "#c9d2d6", "#e2b99b", "#dfe0d8"].map(T);
const ZIEGEL = ["#a5664f", "#976050", "#b0745a", "#87584a", "#a3705a", "#7b5a4e", "#926453", "#8a6a5c"].map(T), GRAU = ["#6d7177", "#7d7a76", "#5f6468"].map(T);
const KIES = ["#c3beb2", "#b5b0a5", "#cdc8bd", "#a9aaa4"].map(T), KIRCHE = T("#ddd5c4"), OFFEN = T("#cfccc4"), METALL = T("#8e9493");
const WZ = WAHRZEICHEN.map(w => ({ ...w, wand: T(w.wand), dach: T(w.dach), spitz: T(w.spitz || w.dach), flach: w.flach ? T(w.flach) : null }));
const HOLZ = ["#8a6242", "#7a5236", "#95704d", "#6b4a33", "#a07c58"].map(T), BERGDACH = ["#5f5a55", "#6b655f", "#574f49", "#736a60"].map(T);
const STEIN = ["#c9c0ae", "#b9b09f", "#d5cbb6", "#aaa294"].map(T), PLATTEN = ["#8b8a86", "#7d7c79", "#96948e"].map(T), ENGADIN = ["#f1ece0", "#ece3d0", "#f4f0e8", "#e6d9c0", "#e9ddc9"].map(T);
const GEG = GEGENDEN.map(g => ({ g: g.g, fassaden: g.fassaden.map(T) }));
export const HAUS_TAFEL = TAFEL;
const zufall = (n, k) => { let h = (n ^ (k * 2654435761)) | 0; h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---- Dateien holen (auf der Platte zwischengespeichert), gebremst: höchstens 30 Abfragen/s, damit swisstopo nicht überlastet wird ----
const TAKT = 1000 / (+process.env.ZK_HAEUSER_PRO_S || 30); let naechsterStart = 0;
const bremsen = () => { const j = Date.now(), t = Math.max(j, naechsterStart); naechsterStart = t + TAKT; return t > j ? new Promise(o => setTimeout(o, t - j)) : null; };
async function holen(url, datei, tage) {
  try { const st = fs.statSync(datei); if (Date.now() - st.mtimeMs < tage * TAG) return fs.readFileSync(datei); } catch { }
  for (let v = 0; v < 3; v++) {
    try { await bremsen(); const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) }); if (r.status === 404) return null; if (!r.ok) throw new Error("HTTP " + r.status + " (Gebäude)");
      const b = Buffer.from(await r.arrayBuffer()); fs.mkdirSync(path.dirname(datei), { recursive: true }); fs.writeFileSync(datei + ".tmp", b); fs.renameSync(datei + ".tmp", datei); return b; }
    catch (e) { if (v === 2) throw e; await new Promise(o => setTimeout(o, 1500 * (v + 1))); }
  }
}
// Verzeichnisse (tileset.json, verschachtelt): je Datei eine flache Liste [{r: [w, s, o, n] in Radiant oder null, u, json}]
const VERZ = new Map();
const lokalName = u => new URL(u).pathname.replace(/[^\w.]+/g, "_").slice(-150);
async function verzeichnis(u, DIR) {
  const da = VERZ.get(u); if (da && Date.now() - da.t < 7 * TAG) return da.L;
  const b = await holen(u, path.join(DIR, "verzeichnis", lokalName(u)), 7); if (!b) return [];
  const L = []; const geh = (n, r) => { const bv = n.boundingVolume || {}; if (bv.region) r = bv.region.slice(0, 4);
    for (const c of n.contents || (n.content ? [n.content] : [])) { const z = new URL(c.uri || c.url, u).href; if (new URL(z).origin === new URL(WURZEL).origin) L.push({ r, u: z, json: /\.json(\?|$)/.test(z) }); }
    for (const k of n.children || []) geh(k, r); };
  geh(JSON.parse(b.toString("utf8")).root, null); VERZ.set(u, { t: Date.now(), L }); return L;
}
async function kachelnIm(g, DIR, u = WURZEL, aus = []) {
  for (const e of await verzeichnis(u, DIR)) { if (e.r && (e.r[2] < g[0] || e.r[0] > g[2] || e.r[3] < g[1] || e.r[1] > g[3])) continue; if (e.json) await kachelnIm(g, DIR, e.u, aus); else aus.push(e.u); }
  return aus;
}

// ---- b3dm / Draco lesen ----
let D = null;
async function bereit() {
  await MS.ready;
  if (!D) { const wasmBinary = fs.readFileSync(new URL("./vendor/draco/draco_decoder.wasm", import.meta.url)); D = await require("./vendor/draco/draco_decoder_nodejs.cjs")({ wasmBinary }); }
}
function b3dm(b) {
  if (b.toString("latin1", 0, 4) !== "b3dm") throw new Error("kein b3dm");
  const u = i => b.readUInt32LE(i), fj = u(12), fb = u(16), bj = u(20), bb = u(24); let o = 28;
  const F = JSON.parse(b.toString("utf8", o, o + fj)); o += fj + fb; const B = bj ? JSON.parse(b.toString("utf8", o, o + bj)) : {}; o += bj + bb;
  const g = b.subarray(o), jl = g.readUInt32LE(12), J = JSON.parse(g.toString("utf8", 20, 20 + jl)); return { F, B, J, bin: g.subarray(20 + jl + 8) };
}
function dracoNetz(J, bin, p) {
  const e = p.extensions.KHR_draco_mesh_compression, v = J.bufferViews[e.bufferView], d = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
  const dec = new D.Decoder(), buf = new D.DecoderBuffer(), m = new D.Mesh(); buf.Init(new Int8Array(d.buffer, d.byteOffset, d.length), d.length);
  try {
    const st = dec.DecodeBufferToMesh(buf, m); if (!st.ok()) throw new Error("Draco: " + st.error_msg());
    const feld = (name, k) => { const a = dec.GetAttributeByUniqueId(m, e.attributes[name]), n = m.num_points() * k, ptr = D._malloc(n * 4); dec.GetAttributeDataArrayForAllPoints(m, a, D.DT_FLOAT32, n * 4, ptr); const o = new Float32Array(D.HEAPF32.buffer, ptr, n).slice(); D._free(ptr); return o; };
    const P = feld("POSITION", 3), I = feld("_BATCHID", 1), ni = m.num_faces() * 3, ptr = D._malloc(ni * 4); dec.GetTrianglesUInt32Array(m, ni * 4, ptr); const idx = new Uint32Array(D.HEAPU32.buffer, ptr, ni).slice(); D._free(ptr);
    return { P, I, idx };
  } finally { D.destroy(m); D.destroy(buf); D.destroy(dec); }
}
const drehen = ([x, y, z, w], [a, b, c]) => { const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; };
function geodaetisch(X, Y, Z) { const a = 6378137, e2 = .00669437999014, b = a * Math.sqrt(1 - e2), ep = (a * a - b * b) / (b * b), p = Math.hypot(X, Y), th = Math.atan2(Z * a, p * b), la = Math.atan2(Z + ep * b * Math.sin(th) ** 3, p - e2 * a * Math.cos(th) ** 3), N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2); return [Math.atan2(Y, X) / R, la / R, p / Math.cos(la) - N]; }

// eine b3dm-Kachel → Häuser {P: [x, y, z …] (lokale Meter, z LN02), I: [Dreiecke], art, egid, boden}; doppelte Dreiecke weg
function haeuserLesen(b, lokal) {
  const { F, B, J, bin } = b3dm(b), C = F.RTC_CENTER || [0, 0, 0], H = []; for (let i = 0; i < F.BATCH_LENGTH; i++) H.push({ P: [], M: new Map(), I: [], D: new Set() });
  const spalte = k => Array.isArray(B[k]) ? B[k] : [];
  for (const nd of J.nodes) {
    if (nd.mesh == null) continue; const q = nd.rotation || [0, 0, 0, 1], t = nd.translation || [0, 0, 0];
    // Achsen: glTF y nach oben → (x, −z, y) + RTC_CENTER = ECEF; je Kachel (~120 m) als affine Abbildung in lokale Meter
    const genau = v => { const w = drehen(q, v), X = w[0] + t[0], Y = w[1] + t[1], Z = w[2] + t[2], g = geodaetisch(X + C[0], -Z + C[1], Y + C[2]), l = lokal(g[0], g[1]); return [l[0], l[1], g[2]]; };
    const A = genau([0, 0, 0]), [U, V, W] = [[100, 0, 0], [0, 100, 0], [0, 0, 100]].map(v => genau(v).map((w, k) => (w - A[k]) / 100));
    for (const p of J.meshes[nd.mesh].primitives) {
      const n = dracoNetz(J, bin, p), Q = new Array(n.P.length / 3), punkt = i => Q[i] || (Q[i] = [0, 1, 2].map(k => A[k] + U[k] * n.P[i * 3] + V[k] * n.P[i * 3 + 1] + W[k] * n.P[i * 3 + 2]));
      for (let i = 0; i < n.idx.length; i += 3) {
        const h = H[Math.round(n.I[n.idx[i]])]; if (!h) continue; const ii = [0, 0, 0];   // Nummern sind durch Draco leicht gerundet
        for (let k = 0; k < 3; k++) { const c = punkt(n.idx[i + k]), s = Math.round(c[0] * 30) + "," + Math.round(c[1] * 30) + "," + Math.round(c[2] * 30); let j = h.M.get(s); if (j == null) { j = h.P.length / 3; h.P.push(c[0], c[1], c[2]); h.M.set(s, j); } ii[k] = j; }
        if (ii[0] === ii[1] || ii[1] === ii[2] || ii[0] === ii[2]) continue; const s = [...ii].sort((a, b) => a - b).join(); if (h.D.has(s)) continue; h.D.add(s); h.I.push(...ii);
      }
    }
  }
  return H.map((h, i) => ({ P: h.P, I: h.I, art: String(spalte("OBJEKTART")[i] || ""), egid: +spalte("EGID")[i] || 0, boden: +spalte("GELAENDEPUNKT")[i] || 0, uuid: String(spalte("UUID")[i] || i) })).filter(h => h.I.length);
}

// ---- ein Haus ins Netz ----
function hausBauen(h, N, fern, gelaende) {
  const P = new Float32Array(h.P); let I = new Uint32Array(h.I), mx = 0, my = 0, zu = 1e9, zo = -1e9; const n = P.length / 3;
  for (let i = 0; i < P.length; i += 3) { mx += P[i] / n; my += P[i + 1] / n; if (P[i + 2] < zu) zu = P[i + 2]; if (P[i + 2] > zo) zo = P[i + 2]; }
  const boden = h.boden > 100 ? h.boden : zu, hoehe = zo - boden;
  if (fern && hoehe < 3.2 && !/Flug/.test(h.art)) return 0;
  // Gelände ist überhöht gezeichnet: Haus als Ganzes um (gezeichnet − wirklich) an seiner Mitte heben, Mauerfüsse bis unter den Boden
  const g0 = gelaende(mx, my); if (g0) { const d = g0.zeigt - g0.echt; for (let i = 0; i < P.length; i += 3) { const g = P[i + 2] < boden + 2.5 ? gelaende(P[i], P[i + 1]) : null, fuss = g && P[i + 2] < g.echt + .8; P[i + 2] += d; if (fuss) P[i + 2] = Math.min(P[i + 2], g.zeigt - .4); } }
  const zb = boden + (g0 ? g0.zeigt - g0.echt : 0);
  I = MS.simplify(I, P, 3, 3, fern ? 1 : .2, ["ErrorAbsolute", "Prune"])[0]; if (!I.length) return 0;
  // Aussehen
  let key = 0; for (const c of h.uuid) key = Math.imul(key, 31) + c.charCodeAt(0) | 0; const zf = k => zufall(key, k);
  const w = WZ.find(e => e.egid && e.egid.includes(h.egid)) || WZ.find(e => { if (!e.ort || hoehe < (e.hoch || 8) || (e.sakral && !/Sakral/.test(h.art))) return false; const q = h.lokal(e.ort); return Math.hypot(mx - q[0], my - q[1]) < e.ort[2]; });
  // Bauweise der Gegend: Holzhäuser in den Bergen (ab ~850 m immer mehr), Tessin und Südtäler Stein mit Plattendächern, Engadin verputzt
  const [lng, lat] = h.ort, sued = lat < 46.5 && lng > 8.35 && lng < 9.35, engadin = lng > 9.62 && lat > 46.3 && lat < 46.95 && boden > 1000, berg = Math.max(0, Math.min(1, (boden - 850) / 450)), geg = GEG.find(e => lng > e.g[0] && lng < e.g[2] && lat > e.g[1] && lat < e.g[3]);
  const kirche = /Sakral|Turm/.test(h.art), offen = /Offen|Flug|Mauer/.test(h.art), holz = !w && !kirche && !offen && hoehe < 17 && !sued && zf(10) < berg * (engadin ? .12 : .72), stil = w ? w.stil : kirche ? 2 : offen ? 3 : holz ? 4 : (hoehe > 19 || zf(9) > .93) && zf(5) > .45 ? 1 : 0;
  const wahl = (L, k) => L[Math.floor(zf(k) * L.length)], fw = w ? w.wand : kirche ? KIRCHE : offen ? OFFEN : holz ? wahl(HOLZ, 1) : wahl(geg ? geg.fassaden : engadin ? ENGADIN : sued && boden > 420 && zf(11) < .6 ? STEIN : FASSADEN, 1), fd = w ? w.dach : offen ? METALL : sued && boden > 420 && zf(12) < .65 ? wahl(PLATTEN, 3) : zf(12) < berg * .8 ? wahl(BERGDACH, 3) : zf(2) < .86 ? wahl(ZIEGEL, 3) : wahl(GRAU, 3), fk = w && w.flach != null ? w.flach : offen ? METALL : wahl(KIES, 4), fs_ = w ? w.spitz : fd;
  const s = stil | ((stil === 0 || stil === 4) && zf(8) < .5 ? (1 + Math.floor(zf(6) * 6)) << 3 : 0), r = Math.floor(zf(7) * 255);
  // Dreiecke gleicher Ebene zu Flächen (Breite, Traufe je Mauer)
  const E = new Map(), WL = [];
  for (let i = 0; i < I.length; i += 3) {
    const q = [0, 1, 2].map(k => [P[I[i + k] * 3], P[I[i + k] * 3 + 1], P[I[i + k] * 3 + 2]]), u = [0, 1, 2].map(k => q[1][k] - q[0][k]), v = [0, 1, 2].map(k => q[2][k] - q[0][k]);
    let m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...m); if (l < 1e-3) continue; m = m.map(a => -a / l);   // − : y nach Süden
    const helm = m[2] > .04 && m[2] < .3 && (q[0][2] + q[1][2] + q[2][2]) / 3 - zb > hoehe * .5 && hoehe > 14, wand = !helm && Math.abs(m[2]) < .2;   // steile Turmhelme sind Dach, nicht Mauer
    if (wand) { WL.push({ q, m, l }); continue; }
    const key2 = "d" + (helm ? "h" : "") + m.map(a => Math.round(a * 12)) + ":" + Math.round((m[0] * q[0][0] + m[1] * q[0][1] + m[2] * q[0][2]) / .5); let e = E.get(key2); if (!e) E.set(key2, e = { wand: false, helm, m: [0, 0, 0], T: [] }); for (let k = 0; k < 3; k++) e.m[k] += m[k] * l; e.T.push(q);
  }
  // Mauern: grösste Dreiecke zuerst, jedes weitere kommt zur Mauer, in deren Ebene es liegt (≤ 8°, ≤ 45 cm). Feste Winkel-
  // Schubladen zerlegten Mauern in zwei Teile mit verschobenen, schräg angeschnittenen Fenstern.
  const MAUERN = []; WL.sort((a, b) => b.l - a.l);
  for (const { q, m, l } of WL) {
    let e = null; for (const w of MAUERN) if (w.n[0] * m[0] + w.n[1] * m[1] > .985 && q.every(p => Math.abs(p[0] * w.n[0] + p[1] * w.n[1] - w.d) < .45)) { e = w; break; }
    if (!e) { const hl = Math.hypot(m[0], m[1]), n = [m[0] / hl, m[1] / hl]; e = { wand: true, helm: false, m: [0, 0, 0], T: [], n, d: q.reduce((s, p) => s + p[0] * n[0] + p[1] * n[1], 0) / 3 }; MAUERN.push(e); E.set("w" + MAUERN.length, e); }
    for (let k = 0; k < 3; k++) e.m[k] += m[k] * l; e.T.push(q);
  }
  // Hallen, Perrondächer, Industrie- und Bürobauten: überwiegend flaches, grosses Dach → schräge Dachteile (Oberlichter, Ränder,
  // Aufbauten) in Metall- oder Blechgrau statt in Ziegelrot (Zürich HB hatte rote Streifen auf dem Perrondach)
  let flach = 0, schraeg = 0; for (const e of E.values()) if (!e.wand && !e.helm) { const l = Math.hypot(...e.m) / 2, nz = Math.abs(e.m[2]) / (2 * l || 1); if (nz > .985) flach += l; else schraeg += l; }
  const grau = !w && !kirche && stil !== 4 && (flach > 2 * schraeg || (flach + schraeg > 2500 && flach > .35 * schraeg) || flach + schraeg > 6000 || (hoehe < 9 && flach + schraeg > 300 && flach > .3 * schraeg)), fdd = grau ? (flach + schraeg > 1500 ? METALL : wahl(GRAU, 3)) : fd;
  const GETEILT = new Map();   // Dach-Ecken je Haus gemeinsam (Normale 0 = der Shader rechnet sie aus der Fläche) → halb so viele Ecken
  for (const e of E.values()) {
    const l = Math.hypot(...e.m) || 1, m = e.m.map(a => a / l); let U = null, u0 = 1e9, W = 0, Hm = 0;
    if (e.wand) {
      const hl = Math.hypot(m[0], m[1]) || 1, tx = -m[1] / hl, ty = m[0] / hl; U = q => q[0] * tx + q[1] * ty; let u1 = -1e9; for (const t of e.T) for (const q of t) { const a = U(q); if (a < u0) u0 = a; if (a > u1) u1 = a; } W = u1 - u0;
      const O = [], F = []; for (let k = 0; k < 9; k++) { const u = u0 + W * (.04 + .92 * k / 8); let hi = -1e9, lo = 1e9;
        for (const t of e.T) for (let j = 0; j < 3; j++) { const a = t[j], b = t[(j + 1) % 3], ua = U(a), ub = U(b); if ((ua <= u) !== (ub <= u)) { const z = a[2] + (b[2] - a[2]) * (u - ua) / (ub - ua); if (z > hi) hi = z; if (z < lo) lo = z; } } if (hi > -1e8) { O.push(hi); F.push(lo); } }
      if (O.length && W > 2.2) { O.sort((a, b) => a - b); F.sort((a, b) => a - b); const oben = O[Math.min(2, O.length - 1)]; if (oben - Math.max(F[F.length >> 1], zb) > 2.4) Hm = oben - zb; }
    }
    const a = e.wand ? 1 : e.helm ? 4 : Math.abs(m[2]) > .985 ? 3 : 2, c = a === 1 ? fw : a === 3 ? fk : a === 4 ? fs_ : fdd, nn = e.wand ? m.map(v => Math.round(v * 127)) : [0, 0, 0], wc = Math.min(65535, Math.round(W * 100)), hc = Math.max(0, Math.min(65535, Math.round(Hm * 100))), M = e.wand ? new Map() : GETEILT;
    for (const t of e.T) N.t(...t.map(q => { const k = (e.wand ? "" : c + ":" + a + ":") + Math.round(q[0] * 50) + "," + Math.round(q[1] * 50) + "," + Math.round(q[2] * 50); let j = M.get(k); if (j == null) { j = N.v(q[0], q[1], q[2], nn, U ? Math.max(0, Math.min(65535, Math.round((U(q) - u0) * 100))) : 0, wc, hc, Math.round(zb * 100), c, a, s, r); M.set(k, j); } return j; }));
  }
  return 1;
}

// Häuser mit Mitte in der Kachel (S × S Meter); lokal(lng, lat) → lokale Meter, gelaende(x, y) → {zeigt, echt}
// Beide Fassungen (nah, fern) in einem Durchgang: die Quelldateien werden nur einmal geholt und gelesen
export async function bauHaeuser({ grenzen, lokal, ortVon, S, gelaende, DATA_DIR }) {
  await bereit(); const DIR = path.join(DATA_DIR, "haeuser_quelle"), L = await kachelnIm(grenzen.map(v => v * R), DIR);
  const roh = new Array(L.length); let naechste = 0, fehlt = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (naechste < L.length) { const i = naechste++; roh[i] = await holen(L[i], path.join(DIR, "b3dm", lokalName(L[i])), 180); if (!roh[i]) fehlt++; } }));
  let kaputt = 0; const FELDER = Array.from({ length: 16 }, () => []), gesehen = new Set(), lk = ([a, b]) => lokal(a, b);
  for (const b of roh) { if (!b) continue; let H; try { H = haeuserLesen(b, lokal); } catch { kaputt++; continue; }
    for (const h of H) { let x = 0, y = 0; const k = h.P.length / 3; for (let i = 0; i < h.P.length; i += 3) { x += h.P[i] / k; y += h.P[i + 1] / k; } if (!(x >= 0 && x < S && y >= 0 && y < S) || gesehen.has(h.uuid)) continue; gesehen.add(h.uuid); h.lokal = lk; h.ort = ortVon(x, y); FELDER[Math.min(3, Math.floor(y / S * 4)) * 4 + Math.min(3, Math.floor(x / S * 4))].push(h); } }
  // Häuser nach 4 × 4 Feldern (~410 m) geordnet: die Seite zeichnet je Feld fein oder einfach und lässt Felder ausserhalb des Bildes weg
  const bauen = fern => { const N = new Netz("haus", [["n", "i8", 3], ["u", "u16", 1], ["w", "u16", 1], ["h", "u16", 1], ["b", "i32", 1], ["c", "u8", 1], ["a", "u8", 1], ["s", "u8", 1], ["r", "u8", 1]]), felder = []; let n = 0;
    for (const F of FELDER) { const von = N.i.length; for (const h of F) n += hausBauen(h, N, fern, gelaende); felder.push([von, N.i.length - von]); }
    return { netz: N, felder, zahl: { haeuser: n, dreiecke: N.i.length / 3, quellen: L.length, fehlt, kaputt } }; };
  return { haeuser: bauen(false), haeuserfern: bauen(true) };
}
