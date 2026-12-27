// Hilfen für Ebenen, die OSM-Punkte aus der Strassenausstattung (/api/ausstattung, 10-km-Kacheln, LV95) nahe der Bildmitte zeichnen
import { lv95, wgs } from "../util.js";
export function kachelnUm(map, R) {
  const c = map.getCenter(), [E, N] = lv95(c.lng, c.lat), ks = [];
  for (const dx of [-R, 0, R]) for (const dy of [-R, 0, R]) { const k = Math.floor((E + dx - 2480000) / 10000) + "_" + Math.floor((1300000 - N - dy) / 10000); if (!ks.includes(k)) ks.push(k); }
  return ks;
}
export const mercLV = (E, N) => maplibregl.MercatorCoordinate.fromLngLat(wgs((E - 2480000) / 100, (1300000 - N) / 100));
