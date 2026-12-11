// Bäume – gemeinsame Regeln für Server (app/kacheln3d_werk.mjs baut die Kacheln) und Browser (web/src/karte/baeume.js).
// Raster fest im Raum: Zellen zu 7 m (in Merkator-Einheiten mit festem Bezugspunkt Mitte Schweiz), je Zelle höchstens ein
// Baum an fester, zufälliger Stelle. Lage, Grösse, Drehung und Auswahlwert hängen nur von der Zelle ab (hash), darum
// schickt der Server je Baum nur Zelle, Art und Geländehöhe; der Browser rechnet den Rest gleich wie früher.
export const RASTER = 7;
const ERDUMFANG = 2 * Math.PI * 6371008.8;   // wie MapLibre
// = maplibregl.MercatorCoordinate.fromLngLat([8.23, 46.8]).meterInMercatorCoordinateUnits()
export const MS_FEST = 1 / ERDUMFANG / Math.cos(46.8 * Math.PI / 180);
export const ZELLE = RASTER * MS_FEST;
// fester Zufall je Rasterzelle (0 … 1)
export function hash(a, b, s) { let h = (a * 374761393 + b * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
// Arten (Index wird in den Kacheln gespeichert – nur hinten ergänzen!)
export const ARTEN = [
  { dichte: 1, typ: "wald" },      // 0 forest, wood
  { dichte: .35, typ: "wald" },    // 1 loose_forest
  { dichte: .5, typ: "busch" },    // 2 scrub, woody_plant
  { dichte: .22, typ: "obst" },    // 3 orchard
  { dichte: .06, typ: "laub" },    // 4 park, recreation_ground
];
export function artIndex(p) {
  const s = p.subclass, c = p.class;
  if (s === "forest" || s === "wood" || c === "wood") return 0;
  if (s === "loose_forest") return 1;
  if (s === "scrub" || s === "woody_plant") return 2;
  if (s === "orchard") return 3;
  if (s === "park" || s === "recreation_ground") return 4;
  return -1;
}
// Lage des Baums einer Zelle (Merkator)
export const baumLage = (ix, iy) => [(ix + .15 + .7 * hash(ix, iy, 2)) * ZELLE, (iy + .15 + .7 * hash(ix, iy, 3)) * ZELLE];

// Server: alle Bäume (Zellen mit Lage in der Kachel) aus den Landbedeckungs-Flächen einer Kachel.
// flaechen: [{art, ringe: [[[mx, my], …], …]}] in Merkator; X0, Y0, X1, Y1 = Kachelrand. → [{ix, iy, art}] nach Zeilen sortiert
export function baeumeInKachel(flaechen, X0, Y0, X1, Y1) {
  const aus = new Map();
  for (const { art, ringe } of flaechen) {
    const a = ARTEN[art];
    let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity; for (const r of ringe[0]) { y0 = Math.min(y0, r[1]); y1 = Math.max(y1, r[1]); x0 = Math.min(x0, r[0]); x1 = Math.max(x1, r[0]); }
    if (x1 < X0 || x0 > X1 || y1 < Y0 || y0 > Y1) continue;
    // Zeilen-Füllung (gerade/ungerade, Löcher inklusive) wie früher im Browser
    for (let iy = Math.floor(Math.max(y0, Y0 - ZELLE) / ZELLE); iy * ZELLE <= Math.min(y1, Y1); iy++) {
      const yc = (iy + .5) * ZELLE, xs = [];
      for (const r of ringe) for (let k = 0, n = r.length; k < n; k++) { const A = r[k], B = r[(k + 1) % n]; if ((A[1] <= yc) !== (B[1] <= yc)) xs.push(A[0] + (yc - A[1]) / (B[1] - A[1]) * (B[0] - A[0])); }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let ix = Math.ceil(Math.max(xs[k], X0 - ZELLE) / ZELLE - .5); (ix + .5) * ZELLE <= Math.min(xs[k + 1], X1); ix++) {
        if (hash(ix, iy, 1) >= a.dichte) continue;
        const key = iy * 1e8 + ix; if (aus.has(key)) continue;
        const [mx, my] = baumLage(ix, iy); if (mx < X0 || mx >= X1 || my < Y0 || my >= Y1) continue;
        aus.set(key, { ix, iy, art });
      }
    }
  }
  return [...aus.values()].sort((a, b) => a.iy - b.iy || a.ix - b.ix);
}
