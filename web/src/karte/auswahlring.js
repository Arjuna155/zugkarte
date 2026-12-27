// Dezenter Ring am Boden um das gewählte Fahrzeug (27.12.2026, Arjuna): das Fahrzeug behält seine echten Farben.
// Ein Band entlang der Wagenmitten; der Shader zeichnet daraus eine Linie im festen Abstand (Kapselform, folgt den Kurven)
// und innen einen schwachen Schimmer. Von weitem bleibt die Linie mindestens 2 Bildpunkte breit und der Ring ≥ 7 Bildpunkte gross.
const N = 260;   // höchstens so viele Stützpunkte (Wagen × 2 + Enden)

export function ringBauen() {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(N * 2 * 3), sv = new Float32Array(N * 2 * 2), ix = [];
  for (let i = 0; i < N - 1; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("sv", new THREE.BufferAttribute(sv, 2)); g.setIndex(ix);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    uniforms: { uR: { value: 3 }, uL: { value: 1 } },
    vertexShader: "attribute vec2 sv; varying vec2 v; void main() { v = sv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec2 v; uniform float uR, uL;
      void main() {
        float d = length(vec2(max(max(-v.x, v.x - uL), 0.0), v.y)), px = max(fwidth(d), 1e-4), w = max(0.3, px);
        float linie = 1.0 - smoothstep(w, w + px, abs(d - uR)), innen = (1.0 - smoothstep(uR - px, uR, d)) * (0.16 + 0.24 * smoothstep(uR * 0.35, uR, d));
        float a = max(linie * 0.95, innen); if (a < 0.01) discard;
        gl_FragColor = vec4(1.0, 0.80, 0.30, a);
      }` });
  const netz = new THREE.Mesh(g, mat); netz.frustumCulled = false; netz.visible = false;
  const szene = new THREE.Scene(); szene.add(netz);
  // wagen: Einträge aus Z3.liste in Fahrtreihenfolge (Spitze zuerst); px: Meter je Bildpunkt; boden(c): Höhe des Bodens oder null
  function setzen(wagen, px, boden) {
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
    const Q = [vor(P[0], P[1]), ...P, vor(P[P.length - 1], P[P.length - 2])], n = Q.length; let s = -A;
    for (let i = 0; i < n; i++) {
      const a = Q[Math.max(0, i - 1)], b = Q[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, q = Q[i];
      if (i) s += Math.hypot(q[0] - Q[i - 1][0], q[1] - Q[i - 1][1]);
      for (const sg of [0, 1]) { const f = sg ? A : -A, j = (i * 2 + sg) * 3; pos[j] = q[0] + nx * f; pos[j + 1] = q[1] + ny * f; pos[j + 2] = q[2]; sv[(i * 2 + sg) * 2] = s; sv[(i * 2 + sg) * 2 + 1] = f; }
    }
    g.attributes.position.needsUpdate = g.attributes.sv.needsUpdate = true; g.setDrawRange(0, (n - 1) * 6);
    mat.uniforms.uR.value = R; mat.uniforms.uL.value = s - A; netz.visible = true; return true;
  }
  return { szene, setzen, netz };
}
