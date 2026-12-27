// Dezenter Ring am Boden um das gewählte Fahrzeug (27.12.2026, Arjuna): das Fahrzeug behält seine echten Farben.
// Ein Band entlang der Wagenmitten; der Shader zeichnet daraus eine Linie im festen Abstand (Kapselform, folgt den Kurven)
// und innen einen schwachen Schimmer. Von weitem bleibt die Linie mindestens 2 Bildpunkte breit und der Ring ≥ 7 Bildpunkte gross.
const N = 260;   // höchstens so viele Stützpunkte (Wagen × 2 + Enden)

export function ringBauen() {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(N * 3 * 3), sv = new Float32Array(N * 3 * 2), ix = [];
  for (let i = 0; i < N - 1; i++) for (const k of [0, 1]) { const a = i * 3 + k; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }   // links – Mitte – rechts
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("sv", new THREE.BufferAttribute(sv, 2)); g.setIndex(ix);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    uniforms: { uR: { value: 3 }, uL: { value: 1 }, uKam: { value: new THREE.Vector3() } },
    // Tiefe wie 1,2 m näher an der Kamera: Asphalt, Randsteine und Bodenwellen schneiden den Ring nicht an, Häuser und Fahrzeug verdecken ihn weiterhin
    vertexShader: "attribute vec2 sv; varying vec2 v; uniform vec3 uKam; void main() { v = sv; gl_Position = projectionMatrix * vec4(position, 1.0); vec4 n = projectionMatrix * vec4(position + normalize(uKam - position) * 1.2, 1.0); gl_Position.z = n.z / n.w * gl_Position.w; }",
    fragmentShader: `varying vec2 v; uniform float uR, uL;
      void main() {
        float d = length(vec2(max(max(-v.x, v.x - uL), 0.0), v.y)), px = max(fwidth(d), 1e-4), w = max(0.3, px);
        float linie = 1.0 - smoothstep(w, w + px, abs(d - uR)), innen = (1.0 - smoothstep(uR - px, uR, d)) * (0.16 + 0.24 * smoothstep(uR * 0.35, uR, d));
        float a = max(linie * 0.95, innen); if (a < 0.01) discard;
        gl_FragColor = vec4(1.0, 0.80, 0.30, a);
      }` });
  const netz = new THREE.Mesh(g, mat); netz.frustumCulled = false; netz.visible = false;
  const szene = new THREE.Scene(); szene.add(netz);
  // wagen: Einträge aus Z3.liste in Fahrtreihenfolge (Spitze zuerst); px: Meter je Bildpunkt; boden(c): Höhe des Bodens oder null;
  // gelaende(x, y): Geländehöhe an einer Stelle – am Hang liegt so jede Seite des Rings für sich auf dem Boden
  function setzen(wagen, px, boden, gelaende) {
    netz.visible = false; if (!wagen.length) return false;
    const P = []; let halb = 0;
    for (const c of wagen) {
      if (!c.geo.boundingBox) c.geo.computeBoundingBox(); const b = c.geo.boundingBox, cs = Math.cos(c.dreh), sn = Math.sin(c.dreh), t = Math.tan(c.neig || 0);
      halb = Math.max(halb, b.max.y, -b.min.y); const z = boden ? boden(c) : c.z; if (z === null || z === undefined) return false;
      for (const l of [b.max.x, b.min.x]) { const q = [c.x + cs * l, c.y + sn * l, z + (boden ? 0 : t * l) + .55], v = P[P.length - 1]; if (!v || Math.hypot(q[0] - v[0], q[1] - v[1]) > .8) P.push(q); }
    }
    if (P.length < 2) return false; if (P.length > N - 2) P.length = N - 2;
    const R = Math.max(halb + 1.9, px * 7), A = R + Math.max(1, px * 3);
    // Enden um den Radius verlängern (Platz für die Rundungen)
    const vor = (a, b) => { const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / l * A, a[1] + (a[1] - b[1]) / l * A, a[2]]; };
    // dazwischen alle ~8 m ein Punkt (der Boden ist zwischen zwei Wagenenden selten gerade)
    const F = [P[0]]; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], m = Math.min(12, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8)); for (let k = 1; k <= m; k++) F.push(a.map((v, j) => v + (b[j] - v) * k / m)); }
    if (F.length > N - 2) F.length = N - 2;
    const Q = [vor(F[0], F[1]), ...F, vor(F[F.length - 1], F[F.length - 2])], n = Q.length; let s = -A;
    for (let i = 0; i < n; i++) {
      const a = Q[Math.max(0, i - 1)], b = Q[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, q = Q[i];
      if (i) s += Math.hypot(q[0] - Q[i - 1][0], q[1] - Q[i - 1][1]);
      for (const k of [0, 1, 2]) {
        const f = (k - 1) * A, x = q[0] + nx * f, y = q[1] + ny * f, e = i * 3 + k; let z = q[2];
        if (gelaende && k !== 1) { const t = gelaende(q[0] + nx * (k - 1) * R, q[1] + ny * (k - 1) * R); if (t != null && t + .45 > z && t < z + 3) z = t + .45; }   // viel höher = Tunnel/Einschnitt unter einer Brücke → nicht hinauf
        pos[e * 3] = x; pos[e * 3 + 1] = y; pos[e * 3 + 2] = z; sv[e * 2] = s; sv[e * 2 + 1] = f;
      }
    }
    g.attributes.position.needsUpdate = g.attributes.sv.needsUpdate = true; g.setDrawRange(0, (n - 1) * 12);
    mat.uniforms.uR.value = R; mat.uniforms.uL.value = s - A; netz.visible = true; return true;
  }
  // Lage der Kamera aus der Projektionsmatrix (Punkt mit x = y = w = 0)
  const I = new THREE.Matrix4(), V = new THREE.Vector4();
  function kamera(M) { I.copy(M).invert(); V.set(0, 0, 1, 0).applyMatrix4(I); mat.uniforms.uKam.value.set(V.x / V.w, V.y / V.w, V.z / V.w); }
  return { szene, setzen, netz, kamera };
}
