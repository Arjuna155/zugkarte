// Geländehöhen auf dem Server – genau wie die Karte sie zeichnet: Mapterhorn-Kacheln (Terrarium, WebP, 512 px), Stufe 14
// (maxzoom der Quelle «dem»), bilinear zwischen den Bildpunkten wie MapLibre (DEMData.get + getDEMElevation), mal Überhöhung.
// Kacheln werden auf der Platte zwischengespeichert (DATA_DIR/dem/14) und dekodiert im Speicher gehalten (zuletzt benutzte).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import webpDec from "./vendor/webp/webp_dec.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const DEM_Z = 14, UEBERHOEHUNG = 1.3;   // wie karte.js: setTerrain({ source: "dem", exaggeration: 1.3 }), Quelle maxzoom 14
const URL_DEM = process.env.ZK_DEM_URL || "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp";
let modul = null;
async function dekoder() {
  if (!modul) {
    const wasm = await WebAssembly.compile(fs.readFileSync(path.join(HIER, "vendor/webp/webp_dec.wasm")));
    modul = await webpDec({ noInitialRun: true, instantiateWasm: (imp, ok) => { const inst = new WebAssembly.Instance(wasm, imp); ok(inst); return inst.exports; } });
  }
  return modul;
}
export function demQuelle(DATA_DIR, maxKacheln = 64) {
  const DIR = path.join(DATA_DIR, "dem", String(DEM_Z)); fs.mkdirSync(DIR, { recursive: true });
  const speicher = new Map();   // "x/y" → Float32Array(512×512) oder null (keine Kachel)
  async function holen(x, y) {
    const k = x + "/" + y; if (speicher.has(k)) { const v = speicher.get(k); speicher.delete(k); speicher.set(k, v); return v; }
    const f = path.join(DIR, x + "_" + y + ".webp"); let buf = null;
    try { const st = fs.statSync(f); if (Date.now() - st.mtimeMs < 180 * 86400e3) buf = st.size ? fs.readFileSync(f) : Buffer.alloc(0); } catch { }
    if (!buf) {
      const url = URL_DEM.replace("{z}", DEM_Z).replace("{x}", x).replace("{y}", y);
      for (let v = 0; v < 3 && !buf; v++) {
        try { const r = await fetch(url, { headers: { "User-Agent": "ZugKarte (3d-swiss.ch)" }, signal: AbortSignal.timeout(30000) });
          if (r.status === 404 || r.status === 204) buf = Buffer.alloc(0); else if (r.ok) buf = Buffer.from(await r.arrayBuffer()); else throw new Error("HTTP " + r.status); }
        catch (e) { if (v === 2) throw e; await new Promise(o => setTimeout(o, 1500 * (v + 1))); }
      }
      fs.writeFileSync(f, buf);
    }
    let H = null;
    if (buf.length) { const img = (await dekoder()).decode(buf); if (!img) throw new Error("DEM " + k + " nicht lesbar");
      const d = img.data, n = img.width * img.height; H = new Float32Array(n);
      for (let i = 0; i < n; i++) H[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; H.dim = img.width; }
    speicher.set(k, H); while (speicher.size > maxKacheln) speicher.delete(speicher.keys().next().value);
    return H;
  }
  // alle Kacheln laden, die ein Gebiet (Kachelnummern x0..x1, y0..y1) braucht – danach rechnet hoeheMerc() ohne Warten
  async function vorbereiten(x0, y0, x1, y1) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) await holen(x, y); }
  // Höhe (m, mit Überhöhung) an einer Mercator-Koordinate (0…1); null, wenn die Kachel fehlt
  function hoeheMerc(mx, my) {
    const n = 2 ** DEM_Z, tx = Math.floor(mx * n), ty = Math.floor(my * n), T = speicher.get(tx + "/" + ty); if (!T) return null;
    const dim = T.dim, lx = (mx * n - tx) * dim, ly = (my * n - ty) * dim, c = Math.floor(lx), h = Math.floor(ly), u = lx - c, p = ly - h;
    const get = (x, y) => {   // wie DEMData.get: Rand aus der Nachbarkachel (MapLibre füllt den Rand mit deren Pixeln)
      let kx = tx, ky = ty; if (x >= dim) { kx++; x -= dim; } if (y >= dim) { ky++; y -= dim; }
      const K = kx === tx && ky === ty ? T : speicher.get(kx + "/" + ky); if (!K) { x = Math.min(x, dim - 1); y = Math.min(y, dim - 1); return T[Math.min(y + (ky - ty) * dim, dim - 1) * dim + Math.min(x + (kx - tx) * dim, dim - 1)]; }
      return K[y * dim + x];
    };
    return (get(c, h) * (1 - u) * (1 - p) + get(c + 1, h) * u * (1 - p) + get(c, h + 1) * (1 - u) * p + get(c + 1, h + 1) * u * p) * UEBERHOEHUNG;
  }
  return { holen, vorbereiten, hoeheMerc };
}
