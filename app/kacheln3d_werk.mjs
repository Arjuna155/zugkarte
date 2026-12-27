// Arbeits-Thread: baut 3D-Kacheln (Stufe 14 = swisstopo-Vektorkacheln, ~1,7 km) für die Karte: Strassen und Dächer.
// Eingaben: swisstopo-Vektorkacheln (3 × 3 um die Kachel, Linien an den Kachelgrenzen wieder zusammengesetzt), Gelände
// (Mapterhorn, wie die Karte es zeichnet, app/dem.mjs), Strassenausstattung aus OSM (DATA_DIR/ausstattung.json).
// Rechnung: app/geteilt/strassen.mjs (dieselbe wie im Browser). Ausgabe: DATA_DIR/3d/strassen/v<KACHEL_V>/14/x_y.bin.gz
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { createRequire } from "module";
import { parentPort, workerData } from "worker_threads";
import { bauStrassen, kachelSchreiben, KACHEL_V } from "./geteilt/strassen.mjs";
import { bauDaecher, DACH_TAFEL } from "./geteilt/daecher.mjs";
import { netzeSchreiben, Netz } from "./geteilt/netze.mjs";
import { baeumeInKachel, artIndex, ZELLE, hash as hashB } from "./geteilt/baeume.mjs";
import { bauBauwerke, decksNetz, BW_TAFEL, deckIndex } from "./geteilt/bauwerke.mjs";
import { bauFahrleitung, FL_TAFEL } from "./geteilt/fahrleitung.mjs";
import { bauNetz, hoehenSetzen, netzSchreibbar, MS as MS_AB, ARTEN_AB } from "./geteilt/autobahn.mjs";
export const DAECHER_V = 1;   // auch in app/kacheln3d.js
export const BAEUME_V = 1;    // auch in app/kacheln3d.js und web/src/karte/baeume.js
export const BAUWERKE_V = 1;  // auch in app/kacheln3d.js und web/src/karte/welt3d.js
export const FAHRLEITUNG_V = 1;   // auch in app/kacheln3d.js und web/src/karte/fahrleitung.js
export const AUTOBAHN_V = 1;      // auch in app/kacheln3d.js und web/src/karte/verkehr.js
import { bauHaeuser, HAUS_TAFEL } from "./haeuser_bau.mjs";
export const HAEUSER_V = 3;        // auch in app/kacheln3d.js und web/src/karte/haeuser.js
import { demQuelle } from "./dem.mjs";

const require = createRequire(import.meta.url);
const { mvt } = require("./tunnel.js");
const { DATA_DIR } = workerData;
const Z = 14, N = 2 ** Z, EXT_RAND = 90;   // Arbeitsbereich: Kachel + 90 m (Bänder, Scheiben, Ausstattung am Rand)
const TILEJSON = process.env.ZK_TILEJSON || "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/tiles.json";
const VT_DIR = path.join(DATA_DIR, "kacheln", String(Z)); fs.mkdirSync(VT_DIR, { recursive: true });
export const ZIEL = path.join(DATA_DIR, "3d", "strassen", "v" + KACHEL_V, String(Z)); fs.mkdirSync(ZIEL, { recursive: true });
const ZIEL_D = path.join(DATA_DIR, "3d", "daecher", "v" + DAECHER_V, String(Z)); fs.mkdirSync(ZIEL_D, { recursive: true });
const ZIEL_B = path.join(DATA_DIR, "3d", "baeume", "v" + BAEUME_V, String(Z)); fs.mkdirSync(ZIEL_B, { recursive: true });
const ZIEL_W = path.join(DATA_DIR, "3d", "bauwerke", "v" + BAUWERKE_V, String(Z)); fs.mkdirSync(ZIEL_W, { recursive: true });
const ZIEL_F = path.join(DATA_DIR, "3d", "fahrleitung", "v" + FAHRLEITUNG_V, String(Z)); fs.mkdirSync(ZIEL_F, { recursive: true });
const UEBERHOEHUNG = 1.3;   // wie setTerrain in karte.js und app/dem.mjs
const DEM = demQuelle(DATA_DIR, 48);

// ---- swisstopo-Vektorkacheln (zwischengespeichert 60 Tage) ----
let vorlage = null;
async function vektorKachel(x, y) {
  const f = path.join(VT_DIR, x + "_" + y + ".pbf");
  try { const st = fs.statSync(f); if (Date.now() - st.mtimeMs < 60 * 86400e3) return fs.readFileSync(f); } catch { }
  if (!vorlage) vorlage = (await (await fetch(TILEJSON, { signal: AbortSignal.timeout(30000) })).json()).tiles[0];
  const url = vorlage.replace("{z}", Z).replace("{x}", x).replace("{y}", y);
  for (let v = 0; v < 3; v++) {
    try { const r = await fetch(url, { headers: { "User-Agent": "ZugKarte (3d-swiss.ch)" }, signal: AbortSignal.timeout(30000) });
      if (r.status === 204 || r.status === 404) { fs.writeFileSync(f, ""); return Buffer.alloc(0); } if (!r.ok) throw new Error("HTTP " + r.status);
      let b = Buffer.from(await r.arrayBuffer()); if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b); fs.writeFileSync(f, b); return b; }
    catch (e) { if (v === 2) throw e; await new Promise(o => setTimeout(o, 1500 * (v + 1))); }
  }
}

// ---- Koordinaten ----
const ERDUMFANG = 2 * Math.PI * 6371008.8;
const latAusY = my => 360 / Math.PI * Math.atan(Math.exp((180 - my * 360) * Math.PI / 180)) - 90;
const merc = (lng, lat) => [(lng + 180) / 360, (180 - 180 / Math.PI * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))) / 360];
function wgsAusLV(E, N_) {   // LV95 → WGS84 (Näherung swisstopo, wie util.js wgs)
  const yy = (E - 2600000) / 1e6, xx = (N_ - 1200000) / 1e6;
  const l = 2.6779094 + 4.728982 * yy + 0.791484 * yy * xx + 0.1306 * yy * xx * xx - 0.0436 * yy * yy * yy;
  const p = 16.9023892 + 3.238272 * xx - 0.270978 * yy * yy - 0.002528 * xx * xx - 0.0447 * yy * yy * xx - 0.0140 * xx * xx * xx;
  return [l * 100 / 36, p * 100 / 36];
}
function lvAusWgs(lng, lat) {
  const p = (lat * 3600 - 169028.66) / 10000, l = (lng * 3600 - 26782.5) / 10000;
  return [2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3, 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3];
}

// ---- Strassenausstattung (wie /api/ausstattung, Kacheln 10 km LV95) ----
let AUS_D = null, AUS_M = 0;
function ausstattung() {
  const f = path.join(DATA_DIR, "ausstattung.json");
  try { const st = fs.statSync(f); if (st.mtimeMs !== AUS_M) { AUS_D = JSON.parse(fs.readFileSync(f, "utf8")); AUS_M = st.mtimeMs; } } catch { }
  return AUS_D;
}

// ---- eine Kachel bauen ----
async function bauen(x, y) {
  const t0 = Date.now(), X0 = x / N, Y0 = y / N, ms = 1 / ERDUMFANG / Math.cos(latAusY(Y0) * Math.PI / 180), S = 1 / N / ms;   // Kachelbreite in m
  const lokal = (mx, my) => [(mx - X0) / ms, (my - Y0) / ms];
  // 1. Strassen aus 3 × 3 Vektorkacheln, jede auf ihre eigene Fläche geschnitten (ohne Puffer), dann an den Grenzen verbunden
  const stuecke = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tx = x + dx, ty = y + dy, buf = await vektorKachel(tx, ty); if (!buf || !buf.length) continue;
    for (const L of mvt(buf)) { if (L.name !== "transportation") continue; const E = L.extent;
      for (const F of L.features) { const p = F.props; if (F.typ !== 2 || !p.class || p.class === "rail" || p.class === "transit") continue;
        const sig = p.class + "|" + (p.oneway === 1 ? 1 : 0) + "|" + (p.ramp === 1 ? 1 : 0) + "|" + (p.brunnel || "");
        for (const lin of F.linien) for (const teil of schneiden(lin, E))
          stuecke.push({ sig, p: { class: p.class, oneway: p.oneway, ramp: p.ramp, brunnel: p.brunnel }, pts: teil.pts.map(([px, py]) => lokal((tx + px / E) / N, (ty + py / E) / N)), randA: teil.randA, randB: teil.randB });
      }
    }
  }
  const linien = verbinden(stuecke);
  // 2. Gelände 3 × 3 (Ränder der Bänder reichen in die Nachbarn)
  await DEM.vorbereiten(x - 1, y - 1, x + 1, y + 1);
  const hoehe = q => DEM.hoeheMerc(X0 + q[0] * ms, Y0 + q[1] * ms);
  // 3. Ausstattung aus den 10-km-Kacheln, die den Arbeitsbereich berühren
  const AUS = { l: [], s: [], t: [], g: [], b: [] }, D = ausstattung();
  if (D) {
    const ecken = [[-EXT_RAND, -EXT_RAND], [S + EXT_RAND, -EXT_RAND], [-EXT_RAND, S + EXT_RAND], [S + EXT_RAND, S + EXT_RAND]].map(([a, b]) => { const mx = X0 + a * ms, my = Y0 + b * ms, lng = mx * 360 - 180; return lvAusWgs(lng, latAusY(my)); });
    const kx = ecken.map(e => Math.floor((e[0] - 2480000) / 10000)), ky = ecken.map(e => Math.floor((1300000 - e[1]) / 10000));
    const lv = (E, N_) => { const [lng, lat] = wgsAusLV(E, N_), [mx, my] = merc(lng, lat); return lokal(mx, my); };
    const punkte = A => { const o = []; for (let i = 0; i + 1 < (A || []).length; i += 2) o.push(lv(A[i] / 10, A[i + 1] / 10)); return o; };
    const linienA = L => (L || []).map(f => { let E = f[1] / 10, N_ = f[2] / 10; const P = [lv(E, N_)]; for (let i = 3; i + 1 < f.length; i += 2) { E += f[i] / 10; N_ += f[i + 1] / 10; P.push(lv(E, N_)); } return { c: f[0], P }; });
    for (let a = Math.min(...kx); a <= Math.max(...kx); a++) for (let b = Math.min(...ky); b <= Math.max(...ky); b++) {
      const d = D.k[a + "_" + b]; if (!d) continue;
      AUS.l.push(...punkte(d.l)); AUS.s.push(...punkte(d.s)); AUS.t.push(...linienA(d.t)); AUS.g.push(...linienA(d.g)); AUS.b.push(...linienA(d.b));
    }
  }
  // 4. bauen: Arbeitsbereich = Kachel + Rand, ausgegeben werden nur Flächen mit Mitte in der Kachel
  const nah = (q, r = 0) => q[0] > -EXT_RAND - r && q[0] < S + EXT_RAND + r && q[1] > -EXT_RAND - r && q[1] < S + EXT_RAND + r;
  const drin = (px, py) => px >= 0 && px < S && py >= 0 && py < S;
  const it = bauStrassen({ linien, AUS, hoehe, nah, drin }); let r; while (!(r = it.next()).done); const { G, GR, lampen, zahl } = r.value;
  // 5. Kachel schreiben
  const roh = Buffer.from(kachelSchreiben({ v: KACHEL_V, z: Z, x, y, aus: D ? D.zeit : null, zahl, ms: Date.now() - t0, zeit: Date.now() }, [G, GR], lampen));
  const gz = zlib.gzipSync(roh, { level: 6 }), f = path.join(ZIEL, x + "_" + y + ".bin.gz");
  fs.writeFileSync(f + ".tmp", gz); fs.renameSync(f + ".tmp", f);
  return { groesse: gz.length, roh: roh.length, ms: Date.now() - t0, zahl, ecken: G.nv + GR.nv };
}

// ---- Dächer, Fenster, Schattenklötze einer Kachel (nur Häuser mit Mitte in der Kachel; die Nachbarn haben den Rest) ----
const flaecheMvt = r => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s; };
async function bauenDaecher(x, y) {
  const t0 = Date.now(), X0 = x / N, Y0 = y / N, ms = 1 / ERDUMFANG / Math.cos(latAusY(Y0) * Math.PI / 180), S = 1 / N / ms;
  const lokal = (mx, my) => [(mx - X0) / ms, (my - Y0) / ms];
  const buf = await vektorKachel(x, y), gebaeude = [];
  if (buf && buf.length) for (const L of mvt(buf)) { if (L.name !== "building") continue; const E = L.extent;
    for (const F of L.features) { if (F.typ !== 3) continue; const p = F.props;
      // wie MapLibre: nur einfache Polygone (genau ein Aussenring; Aussenringe haben in Kachelkoordinaten positive Fläche)
      let aussen = null, n = 0; for (const r of F.linien) if (flaecheMvt(r) > 0) { n++; aussen = r; } if (n !== 1 || !aussen) continue;
      let ring = aussen; if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring = ring.slice(0, -1);
      let sx = 0, sy = 0; for (const q of ring) { sx += q[0]; sy += q[1]; } const cx = sx / ring.length / E, cy = sy / ring.length / E;
      if (!(cx >= 0 && cx < 1 && cy >= 0 && cy < 1)) continue;   // Mitte in einer Nachbarkachel → dort
      const mx = (x + cx) / N, my = (y + cy) / N;
      gebaeude.push({ ring: ring.map(([px, py]) => lokal((x + px / E) / N, (y + py / E) / N)), H: +(p.render_height ?? p.height ?? 8), H0: +(p.render_min_height ?? p.min_height ?? 0),
        id: F.id != null ? Math.abs(+F.id || 0) : 0, lng: mx * 360 - 180, lat: latAusY(my) });
    }
  }
  let netze = [], zahl = { haeuser: 0 };
  if (gebaeude.length) {
    await DEM.vorbereiten(x - 1, y - 1, x + 1, y + 1);
    const it = bauDaecher({ gebaeude, hoehe: (qx, qy) => DEM.hoeheMerc(X0 + qx * ms, Y0 + qy * ms), ueberhoehung: UEBERHOEHUNG }); let r; while (!(r = it.next()).done);
    netze = r.value.netze; zahl = r.value.zahl;
  }
  const roh = Buffer.from(netzeSchreiben({ v: DAECHER_V, z: Z, x, y, S, zahl, tafel: DACH_TAFEL.map(c => c.map(v => +v.toFixed(5))), ms: Date.now() - t0, zeit: Date.now() }, netze));
  const gz = zlib.gzipSync(roh, { level: 6 }), f = path.join(ZIEL_D, x + "_" + y + ".bin.gz");
  fs.writeFileSync(f + ".tmp", gz); fs.renameSync(f + ".tmp", f);
  return { groesse: gz.length, roh: roh.length, ms: Date.now() - t0, zahl };
}

// ---- Echte Gebäude von swisstopo (seit 27.12.2026, ?haeuser=neu); ein Durchgang schreibt beide Fassungen: «haeuser» nah, «haeuserfern» einfach ----
async function bauenHaeuser(x, y, art) {
  const t0 = Date.now(), X0 = x / N, Y0 = y / N, ms = 1 / ERDUMFANG / Math.cos(latAusY(Y0) * Math.PI / 180), S = 1 / N / ms;
  await DEM.vorbereiten(x - 1, y - 1, x + 1, y + 1);
  const E = await bauHaeuser({ DATA_DIR, S, grenzen: [X0 * 360 - 180, latAusY((y + 1) / N), (x + 1) / N * 360 - 180, latAusY(Y0)],
    lokal: (lng, lat) => { const [mx, my] = merc(lng, lat); return [(mx - X0) / ms, (my - Y0) / ms]; }, ortVon: (qx, qy) => [(X0 + qx * ms) * 360 - 180, latAusY(Y0 + qy * ms)],
    gelaende: (qx, qy) => { const h = DEM.hoeheMerc(X0 + qx * ms, Y0 + qy * ms); return h == null || isNaN(h) ? null : { zeigt: h, echt: h / UEBERHOEHUNG }; } });
  let erg = null;
  for (const a of ["haeuser", "haeuserfern"]) {
    const { netz, felder, zahl } = E[a], roh = Buffer.from(netzeSchreiben({ v: HAEUSER_V, z: Z, x, y, S, zahl, felder, tafel: HAUS_TAFEL, ms: Date.now() - t0, zeit: Date.now() }, [netz]));
    const gz = zlib.gzipSync(roh, { level: 6 }), dir = path.join(DATA_DIR, "3d", a, "v" + HAEUSER_V, String(Z)), f = path.join(dir, x + "_" + y + ".bin.gz"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f + ".tmp", gz); fs.renameSync(f + ".tmp", f); if (a === art) erg = { groesse: gz.length, roh: roh.length, zahl };
  }
  return { ...erg, ms: Date.now() - t0 };
}

// ---- Bäume einer Kachel: je Baum Rasterzelle (relativ zur ersten Zelle der Kachel), Art und Geländehöhe ----
async function bauenBaeume(x, y) {
  const t0 = Date.now(), X0 = x / N, Y0 = y / N, X1 = (x + 1) / N, Y1 = (y + 1) / N;
  const buf = await vektorKachel(x, y), flaechen = [];
  if (buf && buf.length) for (const L of mvt(buf)) { if (L.name !== "landcover") continue; const E = L.extent;
    for (const F of L.features) { if (F.typ !== 3) continue; const art = artIndex(F.props); if (art < 0) continue;
      // Ringe in Polygone teilen (Aussenring = positive Fläche in Kachelkoordinaten, danach seine Löcher)
      let poly = null; for (const r of F.linien) { if (r.length < 3) continue; const ring = r.map(([px, py]) => [(x + px / E) / N, (y + py / E) / N]);
        if (flaecheMvt(r) > 0) { poly = { art, ringe: [ring] }; flaechen.push(poly); } else if (poly) poly.ringe.push(ring); }
    }
  }
  const B = baeumeInKachel(flaechen, X0, Y0, X1, Y1), ix0 = Math.floor(X0 / ZELLE), iy0 = Math.floor(Y0 / ZELLE);
  const netz = new Netz("baeume", [["a", "u8", 1]]);
  if (B.length) {
    await DEM.vorbereiten(x - 1, y - 1, x + 1, y + 1);
    for (const b of B) { const mx = (b.ix + .15 + .7 * hashB(b.ix, b.iy, 2)) * ZELLE, my = (b.iy + .15 + .7 * hashB(b.ix, b.iy, 3)) * ZELLE, z = DEM.hoeheMerc(mx, my);
      netz.v(b.ix - ix0, b.iy - iy0, z == null || isNaN(z) ? 0 : z, b.art); }
  }
  const roh = Buffer.from(netzeSchreiben({ v: BAEUME_V, z: Z, x, y, ix0, iy0, n: B.length, ms: Date.now() - t0, zeit: Date.now() }, [netz]));
  const gz = zlib.gzipSync(roh, { level: 6 }), f = path.join(ZIEL_B, x + "_" + y + ".bin.gz");
  fs.writeFileSync(f + ".tmp", gz); fs.renameSync(f + ".tmp", f);
  return { groesse: gz.length, roh: roh.length, ms: Date.now() - t0, zahl: { baeume: B.length } };
}

// ---- Brücken und Tunnelportale einer Kachel (Linien aus 3 × 3 Kacheln, über die Grenzen verbunden = ganze Brücken) ----
const BW_ARTEN = new Set(["rail", "transit", "minor", "primary", "secondary", "tertiary", "motorway", "trunk"]);
async function bauenBauwerke(x, y) {
  const t0 = Date.now(), X0 = x / N, Y0 = y / N, ms = 1 / ERDUMFANG / Math.cos(latAusY(Y0) * Math.PI / 180), S = 1 / N / ms;
  const lokal = (mx, my) => [(mx - X0) / ms, (my - Y0) / ms];
  const stuecke = []; let bruecken = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tx = x + dx, ty = y + dy, buf = await vektorKachel(tx, ty); if (!buf || !buf.length) continue;
    for (const L of mvt(buf)) { if (L.name !== "transportation") continue; const E = L.extent;
      for (const F of L.features) { const p = F.props; if (F.typ !== 2 || !BW_ARTEN.has(p.class)) continue;
        if (p.brunnel === "bridge" || p.brunnel === "tunnel") bruecken++;
        const sig = p.class + "|" + (p.oneway === 1 ? 1 : 0) + "|" + (p.ramp === 1 ? 1 : 0) + "|" + (p.brunnel || "");
        for (const lin of F.linien) for (const teil of schneiden(lin, E))
          stuecke.push({ sig, p: { class: p.class, oneway: p.oneway, ramp: p.ramp, brunnel: p.brunnel }, pts: teil.pts.map(([px, py]) => lokal((tx + px / E) / N, (ty + py / E) / N)), randA: teil.randA, randB: teil.randB });
      }
    }
  }
  let netze = [], zahl = { bauwerke: 0, decks: 0 };
  if (bruecken) {
    const linien = verbinden(stuecke);
    await DEM.vorbereiten(x - 1, y - 1, x + 1, y + 1);
    const it = bauBauwerke({ linien, hoehe: q => DEM.hoeheMerc(X0 + q[0] * ms, Y0 + q[1] * ms), S }); let r; while (!(r = it.next()).done);
    netze = [r.value.beton, r.value.flach, decksNetz(r.value.decks)]; zahl = r.value.zahl;
  }
  const roh = Buffer.from(netzeSchreiben({ v: BAUWERKE_V, z: Z, x, y, S, zahl, tafel: BW_TAFEL.map(c => c.map(v => +v.toFixed(5))), ms: Date.now() - t0, zeit: Date.now() }, netze));
  const gz = zlib.gzipSync(roh, { level: 6 }), f = path.join(ZIEL_W, x + "_" + y + ".bin.gz");
  fs.writeFileSync(f + ".tmp", gz); fs.renameSync(f + ".tmp", f);
  return { groesse: gz.length, roh: roh.length, ms: Date.now() - t0, zahl };
}

// ---- Fahrleitungen einer Kachel (Kartengleise aus 3 × 3 Kacheln, elektrifiziert nach OSM, Brückenhöhen wie /api/3d/bauwerke) ----
async function bauenFahrleitung(x, y) {
  const t0 = Date.now(), X0 = x / N, Y0 = y / N, ms = 1 / ERDUMFANG / Math.cos(latAusY(Y0) * Math.PI / 180), S = 1 / N / ms;
  const lokal = (mx, my) => [(mx - X0) / ms, (my - Y0) / ms];
  // elektrifizierte OSM-Gleise (Ausstattung Art e, 10-km-Kacheln LV95) im Bereich Kachel ± 1 Kachel
  const elektro = [], D = ausstattung();
  if (D) {
    const ecken = [[-S, -S], [2 * S, -S], [-S, 2 * S], [2 * S, 2 * S]].map(([a, b]) => { const mx = X0 + a * ms, my = Y0 + b * ms; return lvAusWgs(mx * 360 - 180, latAusY(my)); });
    const kx = ecken.map(e => Math.floor((e[0] - 2480000) / 10000)), ky = ecken.map(e => Math.floor((1300000 - e[1]) / 10000));
    const lv = (E, N_) => { const [lng, lat] = wgsAusLV(E, N_), [mx, my] = merc(lng, lat); return lokal(mx, my); };
    for (let a = Math.min(...kx); a <= Math.max(...kx); a++) for (let b = Math.min(...ky); b <= Math.max(...ky); b++) {
      const d = D.k[a + "_" + b]; if (!d || !d.e) continue;
      for (const f of d.e) { let E = f[1] / 10, N_ = f[2] / 10; const P = [lv(E, N_)]; for (let i = 3; i + 1 < f.length; i += 2) { E += f[i] / 10; N_ += f[i + 1] / 10; P.push(lv(E, N_)); } elektro.push(P); }
    }
  }
  let netze = [], zahl = { gleise: 0, elektrisch: 0, masten: 0, joche: 0 };
  if (elektro.length) {
    const stuecke = []; let gleis = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const tx = x + dx, ty = y + dy, buf = await vektorKachel(tx, ty); if (!buf || !buf.length) continue;
      for (const L of mvt(buf)) { if (L.name !== "transportation") continue; const E = L.extent;
        for (const F of L.features) { const p = F.props; if (F.typ !== 2 || !BW_ARTEN.has(p.class)) continue;
          if (p.class === "rail" || p.class === "transit") gleis++;
          const sig = p.class + "|" + (p.oneway === 1 ? 1 : 0) + "|" + (p.ramp === 1 ? 1 : 0) + "|" + (p.brunnel || "") + "|" + (p.subclass || "");
          for (const lin of F.linien) for (const teil of schneiden(lin, E))
            stuecke.push({ sig, p: { class: p.class, subclass: p.subclass, oneway: p.oneway, ramp: p.ramp, brunnel: p.brunnel }, pts: teil.pts.map(([px, py]) => lokal((tx + px / E) / N, (ty + py / E) / N)), randA: teil.randA, randB: teil.randB });
        }
      }
    }
    if (gleis) {
      const linien = verbinden(stuecke);
      await DEM.vorbereiten(x - 1, y - 1, x + 1, y + 1);
      const hoehe = q => DEM.hoeheMerc(X0 + q[0] * ms, Y0 + q[1] * ms);
      // Brückenhöhen wie in den Bauwerk-Kacheln (gleiche Rechnung, alle Brücken im Bereich)
      let decks = []; if (linien.some(l => l.p.brunnel === "bridge" && (l.p.class === "rail" || l.p.class === "transit"))) { const it = bauBauwerke({ linien, hoehe, S }); let r; while (!(r = it.next()).done); decks = r.value.decksAlle; }
      const it = bauFahrleitung({ linien, elektro, hoehe, deck: deckIndex(decks), S }); let r; while (!(r = it.next()).done);
      netze = r.value.netze; zahl = r.value.zahl;
    }
  }
  const roh = Buffer.from(netzeSchreiben({ v: FAHRLEITUNG_V, z: Z, x, y, S, zahl, tafel: FL_TAFEL.map(c => c.map(v => +v.toFixed(5))), aus: D ? D.zeit : null, ms: Date.now() - t0, zeit: Date.now() }, netze));
  const gz = zlib.gzipSync(roh, { level: 6 }), f = path.join(ZIEL_F, x + "_" + y + ".bin.gz");
  fs.writeFileSync(f + ".tmp", gz); fs.renameSync(f + ".tmp", f);
  return { groesse: gz.length, roh: roh.length, ms: Date.now() - t0, zahl };
}

// ---- Autobahnnetz der ganzen Schweiz (eine Datei): Linien aus allen Kacheln der Schweiz, über die Grenzen verbunden ----
async function bauenAutobahn() {
  const t0 = Date.now(), ZEILEN = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "geteilt", "ch_kacheln14.json"), "utf8")).zeilen;
  let kacheln = []; for (const [y, R] of Object.entries(ZEILEN)) for (const [a, b] of R) for (let x = a; x <= b; x++) kacheln.push([x, +y]);
  if (process.env.ZK_AB_KACHELN) { const [x0, y0, x1, y1] = process.env.ZK_AB_KACHELN.split(",").map(Number); kacheln = kacheln.filter(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1); }   // nur zum Testen
  const stuecke = []; let fehlt = 0;
  for (const [tx, ty] of kacheln) {
    let buf; try { buf = await vektorKachel(tx, ty); } catch { fehlt++; continue; } if (!buf || !buf.length) continue;
    for (const L of mvt(buf)) { if (L.name !== "transportation") continue; const E = L.extent;
      for (const F of L.features) { const p = F.props; if (F.typ !== 2 || !ARTEN_AB.includes(p.class)) continue;
        const sig = p.class + "|" + (p.oneway === 1 ? 1 : 0) + "|" + (p.ramp === 1 ? 1 : 0) + "|" + (p.brunnel || "");
        for (const lin of F.linien) for (const teil of schneiden(lin, E))
          stuecke.push({ sig, p: { class: p.class, oneway: p.oneway, ramp: p.ramp, brunnel: p.brunnel }, pts: teil.pts.map(([px, py]) => [(tx + px / E) / N / MS_AB, (ty + py / E) / N / MS_AB]), randA: teil.randA, randB: teil.randB });
      }
    }
  }
  const linien = verbinden(stuecke);
  const it = bauNetz(linien); let r; while (!(r = it.next()).done); const ketten = r.value;
  // Gelände: Punkte nach z14-Kachel geordnet abarbeiten (der DEM-Speicher hält nur 48 Kacheln), dann Lücken und Brücken
  const nachKachel = new Map();
  for (const k of ketten) for (const o of k.P) { const key = Math.floor(o.x * MS_AB * N) + "/" + Math.floor(o.y * MS_AB * N); (nachKachel.get(key) || nachKachel.set(key, []).get(key)).push(o); }
  const liste = [...nachKachel.keys()].map(k => k.split("/").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  for (const [tx, ty] of liste) { try { await DEM.vorbereiten(tx, ty, tx, ty); } catch { } for (const o of nachKachel.get(tx + "/" + ty)) o.h = DEM.hoeheMerc(o.x * MS_AB, o.y * MS_AB); }
  hoehenSetzen(ketten, o => o.h);
  let X0 = Infinity, Y0 = Infinity; for (const k of ketten) for (const o of k.P) { if (o.x < X0) X0 = o.x; if (o.y < Y0) Y0 = o.y; } X0 = Math.floor(X0); Y0 = Math.floor(Y0);
  const { netz, tab } = netzSchreibbar(ketten, X0, Y0), punkte = tab.reduce((a, t) => a + t[0], 0);
  const roh = Buffer.from(netzeSchreiben({ v: AUTOBAHN_V, MS: MS_AB, X0, Y0, ketten: tab, zahl: { ketten: ketten.length, punkte, fehlendeKacheln: fehlt }, ms: Date.now() - t0, zeit: Date.now() }, [netz]));
  const gz = zlib.gzipSync(roh, { level: 9 }), dir = path.join(DATA_DIR, "3d", "autobahn", "v" + AUTOBAHN_V); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, "netz.bin.gz"); fs.writeFileSync(f + ".tmp", gz); fs.renameSync(f + ".tmp", f);
  return { groesse: gz.length, roh: roh.length, ms: Date.now() - t0, zahl: { ketten: ketten.length, punkte, fehlendeKacheln: fehlt } };
}

// Linie auf die Kachelfläche [0, E]² schneiden; Teile mit Kennzeichen, ob ein Ende auf dem Kachelrand liegt
function schneiden(lin, E) {
  const aussen = q => q[0] < 0 || q[0] > E || q[1] < 0 || q[1] > E, teile = []; let cur = null;
  const kante = (a, b) => {   // Liang-Barsky
    let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
    for (const [p, q] of [[-dx, a[0]], [dx, E - a[0]], [-dy, a[1]], [dy, E - a[1]]]) { if (p === 0) { if (q < 0) return null; continue; } const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; } }
    return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1], t0 > 0, t1 < 1];
  };
  for (let i = 1; i < lin.length; i++) {
    const k = kante(lin[i - 1], lin[i]); if (!k) { if (cur) { teile.push(cur); cur = null; } continue; }
    const [A, B, rein, raus] = k;
    if (!cur || rein) { if (cur) teile.push(cur); cur = { pts: [A], randA: rein || (aussen(lin[i - 1]) ? true : A[0] === 0 || A[0] === E || A[1] === 0 || A[1] === E), randB: false }; }
    cur.pts.push(B);
    if (raus) { cur.randB = true; teile.push(cur); cur = null; }
  }
  if (cur) { const B = cur.pts[cur.pts.length - 1]; cur.randB = B[0] === 0 || B[0] === E || B[1] === 0 || B[1] === E; teile.push(cur); }
  return teile.filter(t => t.pts.length > 1);
}
// Teile mit gleicher Art, deren Enden auf einem Kachelrand zusammenfallen (≤ 0,6 m), zu einer Linie verbinden
function verbinden(stuecke) {
  const R = .6, zelle = q => Math.floor(q[0] / R) + "," + Math.floor(q[1] / R), M = new Map();
  stuecke.forEach((s, i) => { for (const e of [0, 1]) { if (!(e ? s.randB : s.randA)) continue; const q = e ? s.pts[s.pts.length - 1] : s.pts[0], k = zelle(q); if (!M.has(k)) M.set(k, []); M.get(k).push({ i, e, q }); } });
  const partner = (i, e) => { const s = stuecke[i], q = e ? s.pts[s.pts.length - 1] : s.pts[0], [cx, cy] = [Math.floor(q[0] / R), Math.floor(q[1] / R)], kand = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of M.get((cx + a) + "," + (cy + b)) || []) if (o.i !== i && stuecke[o.i].sig === s.sig && Math.hypot(o.q[0] - q[0], o.q[1] - q[1]) <= R) kand.push(o);
    return kand.length === 1 ? kand[0] : null; };
  const benutzt = new Uint8Array(stuecke.length), aus = [];
  for (let i = 0; i < stuecke.length; i++) { if (benutzt[i]) continue;
    // zum Anfang der Kette zurücklaufen
    let a = i, ea = 0, schutz = 0; for (;;) { const p = partner(a, ea); if (!p || p.i === i || benutzt[p.i] || ++schutz > 500) break; a = p.i; ea = 1 - p.e; }
    // von dort vorwärts zusammensetzen
    let pts = [], cur = a, rueck = ea === 1; schutz = 0;
    for (;;) { benutzt[cur] = 1; const s = stuecke[cur], P = rueck ? [...s.pts].reverse() : s.pts; pts = pts.length ? pts.concat(P.slice(1)) : P.slice();
      const p = partner(cur, rueck ? 0 : 1); if (!p || benutzt[p.i] || ++schutz > 500) break; cur = p.i; rueck = p.e === 1; }
    aus.push({ pts, p: stuecke[a].p });
  }
  return aus;
}

parentPort.on("message", async ({ id, art, x, y }) => {
  try { parentPort.postMessage({ id, ok: true, ...(await (art === "haeuser" || art === "haeuserfern" ? bauenHaeuser : art === "daecher" ? bauenDaecher : art === "baeume" ? bauenBaeume : art === "bauwerke" ? bauenBauwerke : art === "fahrleitung" ? bauenFahrleitung : art === "autobahn" ? bauenAutobahn : bauen)(x, y, art)) }); }
  catch (e) { parentPort.postMessage({ id, ok: false, fehler: e.message }); }
});
