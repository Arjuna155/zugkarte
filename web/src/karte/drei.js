// three.js erst bei Bedarf laden (≈ 150 KB komprimiert); alle 3D-Ebenen teilen sich die Bibliothek
let laden = null;
export function ladeThree() {
  if (!laden) laden = new Promise((ok, fehler) => { const s = document.createElement("script"); s.src = "lib/three.min.js"; s.onload = () => ok(window.THREE); s.onerror = fehler; document.head.appendChild(s); });
  return laden;
}
// gemeinsames Licht und Material für die 3D-Ebenen
// LICHT: Sonnenrichtung (x Ost, y Süd, z oben) und -farbe, gesetzt von tageszeit.js; alle Sonnenlichter und Wasser-Uniforms
// melden sich hier an und werden mitgeführt
export const LICHT = { dir: [-.5, -.4, .9], farbe: [1, 1, 1], si: 2.6, hi: 1.4, lichter: [], himmel: [], wasser: [], spiegel: [] };   // si/hi: Stärke von Sonne und Himmel (tageszeit.js)
export function sonnenLicht(staerke) { const d = new THREE.DirectionalLight(0xffffff, staerke); d.position.set(...LICHT.dir); d.color.setRGB(...LICHT.farbe, THREE.SRGBColorSpace); d.userData.f = staerke / 1.5; d.intensity = LICHT.si * d.userData.f; LICHT.lichter.push(d); return d; }
// Himmelslicht von oben: three.js nimmt +y als «oben», unsere Szenen haben z nach oben (y nach Süden) – vorher kam der
// Himmel von Süden, Flachdächer und Baumkronen bekamen nur halbes Himmelslicht und wirkten grau
export function himmelLicht(staerke) { const h = new THREE.HemisphereLight(0xffffff, 0x7d8a96, staerke); h.position.set(0, 0, 1); h.userData.f = staerke / 1.7; h.intensity = LICHT.hi * h.userData.f; LICHT.himmel.push(h); if (LICHT.neu) LICHT.neu(); return h; }
// Material mit eigenen Normalen (nach aussen/oben gerechnet): three.js dreht bei DoubleSide die Normale von Rückseiten um –
// mit y nach Süden gilt aber oft die Vorderseite als Rückseite, und Flächen werden dunkel. Die Shader-Bausteine sind in
// onBeforeCompile noch nicht eingesetzt, deshalb den Baustein selbst ersetzen.
export function ohneUmkehr(mat) { mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0")); }; return mat; }
export function szeneMitLicht() {
  const sz = new THREE.Scene();
  sz.add(himmelLicht(1.7)); sz.add(sonnenLicht(1.5));
  return sz;
}
// ein einziger three.js-Zeichner für alle 3D-Ebenen (gemeinsamer Zwischenspeicher für Shader und Grafikzustand statt acht
// getrennter, die jeder für sich kompilieren); jede Ebene ruft vor dem Zeichnen resetState() auf
let zeichner = null;
export function gemeinsamerZeichner(m, gl) {
  if (!zeichner || zeichner.getContext() !== gl) { zeichner = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); zeichner.autoClear = false; zeichner.outputColorSpace = THREE.SRGBColorSpace; }
  return zeichner;
}
// Schattenwerfer für schatten.js: jede 3D-Ebene meldet beim Zeichnen ihre Szene und die Matrix lokal → Mercator.
// schatten.js zeichnet daraus die Schattenkarte (aus Sicht der Sonne); Einträge älter als 1 s gelten als verschwunden.
export const SCHATTEN = { werfer: new Map(), an: false, bild: 0 };
// Werfer zählen nach Kartenbildern, nicht nach Zeit: SCHATTEN.bild zählt schatten.js je Bild hoch. Gültig ist, wer im
// letzten oder in diesem Bild gezeichnet hat. (Bis 12.12.2026 nach Zeit, «älter als 1 s → weg»: stand die Karte länger als
// 1 s still, warf das erste Bild danach die Ebenen hinter der Schattenebene – Züge, Brücken, Fahrleitungen – hinaus → flackernde Schatten.)
export function schattenWerfer(szene, l) { if (!SCHATTEN.an) return; let e = SCHATTEN.werfer.get(szene); if (!e) SCHATTEN.werfer.set(szene, e = { l: new THREE.Matrix4(), f: 0 }); e.l.copy(l); e.f = SCHATTEN.bild || 0; }
