// Brunnen aus OpenStreetMap (amenity=fountain) an ihrer echten Stelle: Steinbecken mit Wasser, Säule und Röhren – ein
// gezeichneter Dorfbrunnen, nicht die Form des jeweiligen Brunnens (die ist nirgends erfasst). Ab Zoom 16, Umkreis 1 km.
import { K } from "./karte.js";
import { ladeThree, szeneMitLicht, gemeinsamerZeichner, ohneUmkehr, schattenWerfer } from "./drei.js";
import { VOR_3D } from "./tageszeit.js";
import { AU, ausstattungLaden, ausstattungHoeren } from "./strassen3d.js";
import { kachelnUm, mercLV } from "./stadtdaten.js";
import { neuBau, beiRuhe } from "../util.js";
const Z_AB = 16, R = 1000, MAX = 600; export const BRU = { n: 0 };
let liste = [], anker = null, ams = 1, version = 0;
function bauen() {
  const map = K.map; liste = []; if (map.getZoom() >= Z_AB) {
    const o = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter()), ms = o.meterInMercatorCoordinateUnits(), ks = kachelnUm(map, R); ausstattungLaden(ks);
    for (const k of ks) { const a = AU.get(k); if (!a || !a.w) continue; for (const [E, N] of a.w) { const m = mercLV(E, N), x = (m.x - o.x) / ms, y = (m.y - o.y) / ms, d = Math.hypot(x, y); if (d > R) continue; const z = map.queryTerrainElevation(m.toLngLat()); if (z != null) liste.push({ x, y, z, d, w: (E * 7 + N * 3) % 6.28 }); } }
    liste.sort((a, b) => a.d - b.d); liste.length = Math.min(liste.length, MAX); anker = o; ams = ms; }
  BRU.n = liste.length; version++; map.triggerRepaint();
}
export function brunnenGeo() {
  const p = [], n = [], c = [], zu = (g, farbe) => { const q = g.index ? g.toNonIndexed() : g, P = q.attributes.position.array, N = q.attributes.normal.array, C = new THREE.Color(farbe); for (let i = 0; i < P.length; i++) { p.push(P[i]); n.push(N[i]); } for (let i = 0; i < P.length / 3; i++) c.push(C.r, C.g, C.b); };
  const zyl = (ro, ru, h, z, s) => { const g = new THREE.CylinderGeometry(ro, ru, h, s); g.rotateX(Math.PI / 2); g.translate(0, 0, z + h / 2); return g; };
  zu(zyl(1.35, 1.25, .75, -.1, 8), "#bdb6a8"); zu(zyl(1.18, 1.18, .02, .645, 8), "#5f97b8"); zu(zyl(.2, .26, 1.5, .6, 8), "#c9c2b4"); zu(zyl(.3, .22, .16, 2.05, 8), "#bdb6a8"); zu(new THREE.SphereGeometry(.2, 8, 6).translate(0, 0, 2.35), "#c9c2b4");
  for (const s of [1, -1]) { const g = new THREE.CylinderGeometry(.03, .03, .5, 5); g.rotateZ(Math.PI / 2); g.translate(s * .42, 0, 1.55); zu(g, "#6b5a3c"); const w = new THREE.CylinderGeometry(.025, .045, .9, 5); w.rotateX(Math.PI / 2); w.translate(s * .68, 0, 1.1); zu(w, "#a9cfe2"); }
  const g = new THREE.BufferGeometry(); for (const [k, a] of [["position", p], ["normal", n], ["color", c]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); return g;
}
function schicht() {
  return { id: "brunnen3d", type: "custom", renderingMode: "3d",
    onAdd(m, gl) { this.cam = new THREE.Camera(); this.szene = szeneMitLicht(); this.r = gemeinsamerZeichner(m, gl); this.netz = new THREE.InstancedMesh(brunnenGeo(), ohneUmkehr(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), MAX); this.netz.frustumCulled = false; this.netz.count = 0; this.szene.add(this.netz); this.v = -1; },
    render(gl, args) {
      if (this.v !== version) { this.v = version; const M = new THREE.Matrix4(); liste.forEach((b, i) => { M.makeRotationZ(b.w).setPosition(b.x, b.y, b.z); this.netz.setMatrixAt(i, M); }); this.netz.count = liste.length; this.netz.instanceMatrix.needsUpdate = true; }
      if (!liste.length || K.map.getZoom() < Z_AB - .2) return;
      const lm = new THREE.Matrix4().makeTranslation(anker.x, anker.y, 0).scale(new THREE.Vector3(ams, ams, ams)); schattenWerfer(this.szene, lm);
      this.cam.projectionMatrix = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix).multiply(lm); this.r.resetState(); this.r.render(this.szene, this.cam);
    } };
}
export function brunnenStarten() {
  const map = K.map; let geladen = false; const N = neuBau(map, "brunnen", bauen, 400, 6, { R: () => R, grenzen: [Z_AB] });
  const laden = () => { if (geladen || map.getZoom() < Z_AB - .3) return; geladen = true; ladeThree().then(() => { try { map.addLayer(schicht(), VOR_3D()); } catch (e) { console.error(e); } N.zwang(); }); };
  beiRuhe(map, () => { laden(); N.bewegt(); }); ausstattungHoeren(() => { if (geladen) N.zwang(); }); map.on("terrain", N.zwang); laden();
}
