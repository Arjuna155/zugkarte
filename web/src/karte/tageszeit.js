// Tageszeit in Echtzeit: Sonnenstand für die Schweiz → Himmel, Licht (Gebäude, 3D-Ebenen, Wasserglanz) und eine
// Abdunkelung der ganzen Landschaft (Ebene «nacht», Multiplikation mit einer Tönung: Tag 1, Abendrot warm, Nacht blau).
// Die Karteninformationen (Linien, Bahnhöfe, Fahrzeugpunkte, Beschriftungen) liegen darüber und bleiben hell.
// Nachts leuchten nur Fenster und Fahrzeuglichter (lichter.js) – kein flächiger Schein über Dörfern und Strassen (Arjuna: gefällt nicht).
// Vorschau: ?uhr=21:30 zeigt die Beleuchtung dieser Uhrzeit (heute), der Fahrplan bleibt Echtzeit.
import { K } from "./karte.js";
import { S } from "../zustand.js";
import { LICHT } from "./drei.js";

export const TZ = { hoehe: 45, azimut: 180, nacht: 0, toenung: [1, 1, 1], hell: [0, 0, 0], kontrast: 0, uhr: null, };
const BREITE = 46.8, LAENGE = 8.2, RAD = Math.PI / 180;

// Sonnenstand (NOAA-Näherung, genau auf ~0,5°): Höhe über dem Horizont und Azimut (0 = Nord, im Uhrzeigersinn) in Grad
export function sonne(ms, lat = BREITE, lng = LAENGE) {
  const d = ms / 864e5 + 2440587.5 - 2451545.0, g = (357.529 + .98560028 * d) * RAD, q = 280.459 + .98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, e = (23.439 - .00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dek = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24, lha = ((gmst * 15 + lng) * RAD - ra), phi = lat * RAD;
  const h = Math.asin(Math.sin(phi) * Math.sin(dek) + Math.cos(phi) * Math.cos(dek) * Math.cos(lha));
  const az = Math.atan2(-Math.sin(lha), Math.tan(dek) * Math.cos(phi) - Math.sin(phi) * Math.cos(lha));
  return { hoehe: h / RAD, azimut: ((az / RAD) + 360) % 360 };
}

// Werte nach Sonnenhöhe (Grad), dazwischen linear
const STUFEN = [   // h, Tönung, Aufhellung (blauer Grundton der Nacht, statt schwarz), Himmel, Horizont, Dunst (Zielfarben auf dem Bildschirm), Sonnen- bzw. Mondlicht, dessen Stärke, Himmelslicht, Bodenlicht, Stärke
  [-18, [.36, .45, .70], [.012, .024, .060], "#0c1a3c", "#2c4272", "#22345c", "#cfdcff", 1.9, "#b9ccff", "#6a6f90", 1.05],
  [-8, [.38, .46, .71], [.014, .025, .060], "#13234a", "#3a4c7c", "#2b3c66", "#cfdaff", 1.5, "#b9ccff", "#6a6f90", 1.1],
  [-4, [.50, .50, .70], [.010, .012, .030], "#2f4a86", "#d08d78", "#7a6c84", "#ffc0a0", .6, "#b0bdf0", "#80707e", 1.3],
  [0, [.86, .74, .72], [0, 0, 0], "#5577b4", "#ffa96a", "#e0a98c", "#ff9a50", 2.5, "#aebcee", "#b08a7c", 1.6],
  [5, [1, .91, .83], [0, 0, 0], "#5f8ecb", "#ffcb94", "#eccdae", "#ffb566", 3.0, "#bccbf2", "#b8947c", 1.65],
  [12, [1, .98, .94], [0, 0, 0], "#5d9edb", "#e4e9ea", "#d8e2e6", "#ffe0b0", 2.8, "#c8dcff", "#ae9a80", 1.45],
  [25, [1, 1, 1], [0, 0, 0], "#559bdc", "#dcebf4", "#d3e2ec", "#fff0d6", 2.6, "#d2e4ff", "#a8997f", 1.4],
];
const KONTRAST = .05;
const hex = s => [parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255];
const zuHex = c => "#" + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
const mische = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
function stufe(h) {
  let i = 0; while (i < STUFEN.length - 2 && h > STUFEN[i + 1][0]) i++;
  const A = STUFEN[i], B = STUFEN[i + 1], u = Math.max(0, Math.min(1, (h - A[0]) / (B[0] - A[0])));
  const f = k => mische(hex(A[k]), hex(B[k]), u), z = k => A[k] + (B[k] - A[k]) * u;
  return { toenung: mische(A[1], B[1], u), hell: mische(A[2], B[2], u), himmel: f(3), horizont: f(4), dunst: f(5), licht: f(6), si: z(7), hl: f(8), bl: f(9), hi: z(10) };
}
const GRAU = { himmel: hex("#a3adb6"), horizont: hex("#cfd5da"), dunst: hex("#cfd5da") };

// Uhrzeit für die Vorschau (?uhr=HH:MM)
try { const m = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get("uhr") || ""); if (m) TZ.uhr = +m[1] * 60 + +m[2]; } catch (e) { }
function zeitFuerSonne() {
  const jetzt = S.simMs || Date.now(); if (TZ.uhr === null) return jetzt;
  const d = new Date(jetzt), z = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Zurich" })), versatz = z - d;   // Schweizer Zeit
  const mitternacht = new Date(z.getFullYear(), z.getMonth(), z.getDate()).getTime() - versatz;
  return mitternacht + TZ.uhr * 60000;
}

export function tageszeitAktualisieren() {
  const map = K.map; if (!map || !K.bereit) return;
  const { hoehe, azimut } = sonne(zeitFuerSonne()); TZ.hoehe = hoehe; TZ.azimut = azimut;
  const st = stufe(hoehe); TZ.toenung = st.toenung; TZ.hell = st.hell; TZ.kontrast = KONTRAST * Math.max(0, Math.min(1, (hoehe - 1) / 9)); TZ.nacht = Math.max(0, Math.min(1, (2 - hoehe) / 8));
  // Himmel: Zielfarbe ÷ Tönung (die Abdunkelung multipliziert den Himmel mit), bei grauem Wetter Richtung Grau
  const g = K.himmelGrau ? .75 * Math.max(0, Math.min(1, (hoehe + 4) / 10)) : 0, T = st.toenung;
  const vor = c => zuHex(c.map((v, i) => (v - TZ.hell[i]) / T[i] * (1 - TZ.kontrast) + TZ.kontrast));   // Umkehrung der Ebene «nacht»
  // Dunst am Tag leicht bläulich (Luftperspektive), bei grauem Wetter grau
  const dunst = K.dunst == null ? .4 : K.dunst, blau = hex("#bcd2e6");
  st.dunst = mische(st.dunst, blau, .45 * Math.max(0, Math.min(1, (hoehe + 2) / 10)) * (1 - g));
  try {
    map.setSky({ "sky-color": vor(mische(st.himmel, GRAU.himmel, g)), "horizon-color": vor(mische(st.horizont, GRAU.horizont, g)), "fog-color": vor(mische(st.dunst, GRAU.dunst, g)),
      // Fernsicht: der Dunst beginnt je nach Luft (K.dunst aus Feuchte/Wetter, 0 klar … 1 trüb) näher oder weiter weg
      "sky-horizon-blend": .75, "horizon-fog-blend": .3 + .35 * dunst, "fog-ground-blend": .72 - .42 * dunst, "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 12, .6, 14, 0] });
  } catch (e) { }
  // Licht der Gebäude (fill-extrusion): aus Richtung der Sonne, flach am Abend
  // nachts (Sonne > 5° unter dem Horizont) kommt das Licht vom Mond: fest aus Südwesten, 45° hoch – Häuser und Berge behalten ihre Form
  const mond = hoehe < -5, hl = mond ? 45 : Math.max(10, hoehe), az = mond ? 215 : azimut;
  try { map.setLight({ anchor: "map", position: [1.4, az, Math.max(20, Math.min(80, 90 - hl))], color: zuHex(st.licht), intensity: .5 }); } catch (e) { }
  // 3D-Ebenen (three.js): Richtung (x Ost, y Süd, z oben) und Farbe des Sonnenlichts; Wasserglanz
  const a = az * RAD, h = hl * RAD, dx = Math.sin(a) * Math.cos(h), dy = -Math.cos(a) * Math.cos(h), dz = Math.sin(h);
  LICHT.dir = [dx, dy, dz]; LICHT.farbe = st.licht;
  // bedeckt: weniger Sonne, mehr gleichmässiges Himmelslicht
  LICHT.si = st.si * (1 - .75 * g); LICHT.hi = st.hi * (1 + .45 * g); const hell = mische(st.hl, [.93, .95, .98], g);
  for (const d of LICHT.lichter) { d.position.set(dx, dy, dz); d.color.set(zuHex(st.licht)); d.intensity = LICHT.si * d.userData.f; }
  for (const d of LICHT.himmel) { d.color.set(zuHex(hell)); d.groundColor.set(zuHex(st.bl)); d.intensity = LICHT.hi * d.userData.f; }
  for (const w of LICHT.spiegel) { w.himmel.value.set(vor(mische(st.himmel, GRAU.himmel, g))); w.horizont.value.set(vor(mische(st.horizont, GRAU.horizont, g))); }
  for (const u of LICHT.wasser) u.value.set(dx, dy, dz).normalize();
  map.triggerRepaint();
}

// Abdunkelung als eigene Ebene (renderingMode «3d»: als «2d» würde sie mit Gelände nur auf das Gelände gelegt und die
// 3D-Ebenen davor – Wasser, Häuser, Züge – blieben hell): ein Dreieck über das ganze Bild, multipliziert mit der Tönung (eigenes kleines WebGL-Programm)
function nachtEbene() {
  // Drei Schritte, jeweils ein Dreieck übers Bild: Kontrast (Tag: dunkle Töne tiefer), Tönung (× T, bis 2), Aufhellung (Nacht: + A)
  let prog = null, buf = null, uT = null, aP = 0;
  return {
    id: "nacht", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      const sh = (t, q) => { const s = gl.createShader(t); gl.shaderSource(s, q); gl.compileShader(s); return s; };
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }"));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, "precision mediump float; uniform vec3 t; void main(){ gl_FragColor = vec4(t, 1.0); }"));
      gl.linkProgram(prog); uT = gl.getUniformLocation(prog, "t"); aP = gl.getAttribLocation(prog, "p");
      buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    },
    render(gl) {
      const k = TZ.kontrast, T = TZ.toenung.map(v => v / (1 - k)), A = TZ.hell;
      gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.depthMask(false);
      gl.enable(gl.BLEND); const malen = c => { gl.uniform3f(uT, c[0], c[1], c[2]); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      if (k > .002) { gl.blendEquationSeparate(gl.FUNC_REVERSE_SUBTRACT, gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); malen([k, k, k]); }   // Farbe − k
      gl.blendEquation(gl.FUNC_ADD);
      if (T.some(v => Math.abs(v - 1) > .004)) { const H = T.map(v => v / 2); gl.blendColor(H[0], H[1], H[2], 1); gl.blendFuncSeparate(gl.DST_COLOR, gl.CONSTANT_COLOR, gl.ZERO, gl.ONE); malen(H); }   // Farbe × (T/2 + T/2)
      if (A.some(v => v > .002)) { gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); malen(A); }   // Farbe + A
    },
  };
}

// Vor dieser Ebene werden die 3D-Ebenen eingefügt (damit sie abgedunkelt werden); die Kartenlinien und Punkte liegen darüber
export const VOR_3D = () => K.map && K.map.getLayer("nacht") ? "nacht" : K.map && K.map.getLayer("fz") ? "fz" : undefined;

export function tageszeitStarten() {
  const map = K.map;
  // Abdunkelung direkt nach den Gebäuden, vor den Kartenlinien
  const naechste = map.getStyle().layers.map(l => l.id), i = naechste.indexOf("gebaeude-3d"), danach = i >= 0 ? naechste[i + 1] : naechste.find(id => !id.startsWith("ls-"));
  map.addLayer(nachtEbene(), danach);
  TZ.danach = danach;   // Ebene direkt nach der Abdunkelung (dort setzt lichter.js die Lichter ein)
  K.himmelNeu = tageszeitAktualisieren; let t = 0; LICHT.neu = () => { if (!t) t = setTimeout(() => { t = 0; tageszeitAktualisieren(); }, 0); };   // neue 3D-Ebene: Farben gleich setzen
  tageszeitAktualisieren();
  setInterval(tageszeitAktualisieren, 20000);   // die Sonne bewegt sich ~1° in 4 Minuten
  window.__tz = { TZ, setze: hhmm => { TZ.uhr = hhmm === null ? null : (([h, m]) => +h * 60 + +m)(String(hhmm).split(":")); tageszeitAktualisieren(); } };
}
