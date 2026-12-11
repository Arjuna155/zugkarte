// Gemalte Flächenmuster für die Landschaft (fill-pattern): Wald und Gebüsch mit Baumkronen, Rebzeilen, Obstbäume, Schilf.
// Im leicht verspielten Stil der Karte: runde Kronen mit Schatten, flache Farben, keine Fotos. Jedes Muster ist nahtlos
// (Elemente am Rand werden auf der Gegenseite wiederholt) und aus festem Zufall, also bei jedem Laden gleich.
// Die Karte holt ein Muster über «styleimagemissing», sobald eine Ebene es braucht.
const PR = 2;          // Bildpunkte je CSS-Pixel (scharf auf hochauflösenden Bildschirmen)
const GR = 64;         // Kantenlänge eines Musters in CSS-Pixeln

function zufall(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// zeichnet f(ctx, x, y) an der Stelle und – wo es über den Rand ragt – auf der Gegenseite nochmals (nahtlos)
function rund(g, x, y, r, f) { const S = GR * PR; for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) if (x + dx > -r && x + dx < S + r && y + dy > -r && y + dy < S + r) f(g, x + dx, y + dy); }
function leinwand(grund) { const c = document.createElement("canvas"); c.width = c.height = GR * PR; const g = c.getContext("2d"); g.fillStyle = grund; g.fillRect(0, 0, c.width, c.height); return { c, g }; }
const kreis = (g, x, y, r, farbe, a = 1) => { g.globalAlpha = a; g.fillStyle = farbe; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; };

// Baumkronen: Schatten nach unten rechts, Krone, Glanzpunkt oben links
function kronen(grund, n, rMin, rMax, farben, seed, schatten = "#2f4722", abstand = .62) {
  const { c, g } = leinwand(grund), z = zufall(seed), S = GR * PR, liste = [];
  for (let i = 0; i < n * 6 && liste.length < n; i++) {   // locker verteilt: kein zu enger Nachbar
    const x = z() * S, y = z() * S, r = (rMin + z() * (rMax - rMin)) * PR;
    if (liste.some(k => { let dx = Math.abs(k.x - x), dy = Math.abs(k.y - y); dx = Math.min(dx, S - dx); dy = Math.min(dy, S - dy); return Math.hypot(dx, dy) < (k.r + r) * abstand; })) continue;
    liste.push({ x, y, r, f: farben[Math.floor(z() * farben.length)] });
  }
  liste.sort((a, b) => a.y - b.y);   // hintere zuerst
  for (const k of liste) rund(g, k.x, k.y, k.r * 1.5, (g, x, y) => kreis(g, x + k.r * .3, y + k.r * .35, k.r * 1.02, schatten, .45));
  for (const k of liste) rund(g, k.x, k.y, k.r * 1.5, (g, x, y) => { kreis(g, x, y, k.r, k.f); kreis(g, x - k.r * .32, y - k.r * .34, k.r * .42, "#ffffff", .13); });
  return c;
}

const BAU = {
  "m-wald": () => kronen("#4f6c3a", 46, 3.4, 5.6, ["#5b7a43", "#557540", "#62834a", "#4e6d3a", "#66874c"], 11),
  "m-wald-licht": () => kronen("#7d9a5c", 30, 2.8, 4.6, ["#5f7f46", "#668749", "#5a7a43"], 23, "#2f4722", 1.6),   // licht: Bäume einzeln, gleichmässig verteilt
  "m-gebuesch": () => kronen("#86a362", 70, 1.6, 2.8, ["#76955a", "#7e9c5e", "#6f8e52", "#8aa866"], 37, "#4f6a3a"),
  "m-obst": () => {   // Obstgarten: Bäume in versetzten Reihen auf Wiese
    const { c, g } = leinwand("#a9c27f"), S = GR * PR, d = S / 6, z = zufall(51);
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { const x = (i + (j % 2) * .5 + .25) * d, y = (j + .5) * d, r = (2.4 + z() * .8) * PR;
      rund(g, x, y, r * 2, (g, x, y) => { kreis(g, x + r * .4, y + r * .45, r, "#4f6a3a", .4); kreis(g, x, y, r, ["#6f9150", "#789a56", "#68894a"][Math.floor(z() * 3)]); kreis(g, x - r * .3, y - r * .3, r * .4, "#ffffff", .15); }); }
    return c;
  },
  "m-rebe": () => {   // Rebberg: Zeilen mit Laub, dazwischen Erde/Gras
    const { c, g } = leinwand("#b9b48a"), S = GR * PR, n = 8, d = S / n, z = zufall(67);
    for (let j = 0; j < n; j++) { const y = (j + .5) * d;
      g.fillStyle = "#a6ad74"; g.fillRect(0, y - d * .5, S, d * .2);   // Grasstreifen
      for (let x = 0; x < S; x += 2.2 * PR) { const r = (1.3 + z() * .7) * PR; kreis(g, x, y + r * .4, r, "#55703c", .35); kreis(g, x, y, r, ["#6d8a46", "#77944c", "#667f40"][Math.floor(z() * 3)]); } }
    return c;
  },
  "m-fels": () => {   // Fels: Platten mit dunklen Rissen, hellen Kanten und Schattenflecken
    const { c, g } = leinwand("#a59e91"), S = GR * PR, z = zufall(97);
    for (let i = 0; i < 14; i++) { const x = z() * S, y = z() * S, r = (5 + z() * 9) * PR;   // hellere und dunklere Platten
      const f = z() < .5 ? "#b3ac9f" : "#958e81"; rund(g, x, y, r, (g, x, y) => kreis(g, x, y, r, f, .35)); }
    g.lineCap = "round";
    for (let i = 0; i < 16; i++) {   // Risse: kurze geknickte Linien, steil (Fels bricht senkrecht)
      let x = z() * S, y = z() * S; const pts = [[x, y]];
      for (let k = 0; k < 3; k++) { x += (z() - .5) * 6 * PR; y += (2 + z() * 5) * PR; pts.push([x, y]); }
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        g.strokeStyle = "#e2ddd3"; g.globalAlpha = .45; g.lineWidth = .9 * PR; g.beginPath(); pts.forEach(([a, b], k) => k ? g.lineTo(a + dx - PR * .8, b + dy) : g.moveTo(a + dx - PR * .8, b + dy)); g.stroke();
        g.strokeStyle = "#6e675c"; g.globalAlpha = .7; g.lineWidth = .8 * PR; g.beginPath(); pts.forEach(([a, b], k) => k ? g.lineTo(a + dx, b + dy) : g.moveTo(a + dx, b + dy)); g.stroke(); } }
    g.globalAlpha = 1; return c;
  },
  "m-geroell": () => {   // Geröll: viele kleine Steine mit Schatten
    const { c, g } = leinwand("#b6ae9f"), S = GR * PR, z = zufall(109);
    for (let i = 0; i < 160; i++) { const x = z() * S, y = z() * S, r = (.7 + z() * 1.6) * PR, f = ["#c9c2b5", "#a39b8d", "#bfb8aa", "#d3cdc2", "#9a9284"][Math.floor(z() * 5)];
      rund(g, x, y, r * 2, (g, x, y) => { kreis(g, x + r * .4, y + r * .5, r, "#6f685c", .35); kreis(g, x, y, r, f); }); }
    return c;
  },
  "m-gletscher": () => {   // Gletscher: Eis mit leichten Blautönen und Spalten (quer zur Fliessrichtung, hier waagrecht)
    const { c, g } = leinwand("#e9f0f4"), S = GR * PR, z = zufall(127);
    for (let i = 0; i < 10; i++) { const x = z() * S, y = z() * S, r = (6 + z() * 10) * PR; const f = z() < .5 ? "#dbe7ef" : "#f6f9fb"; rund(g, x, y, r, (g, x, y) => kreis(g, x, y, r, f, .4)); }
    g.lineCap = "round";
    for (let i = 0; i < 12; i++) { const x = z() * S, y = z() * S, L = (6 + z() * 12) * PR, b = (z() - .5) * 4 * PR;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        g.strokeStyle = "#8fb0c6"; g.globalAlpha = .55; g.lineWidth = 1.1 * PR; g.beginPath(); g.moveTo(x + dx, y + dy); g.quadraticCurveTo(x + dx + L / 2, y + dy + b, x + dx + L, y + dy); g.stroke();
        g.strokeStyle = "#ffffff"; g.globalAlpha = .7; g.lineWidth = .7 * PR; g.beginPath(); g.moveTo(x + dx, y + dy + 1.2 * PR); g.quadraticCurveTo(x + dx + L / 2, y + dy + b + 1.2 * PR, x + dx + L, y + dy + 1.2 * PR); g.stroke(); } }
    g.globalAlpha = 1; return c;
  },
  "m-pflaster": () => {   // Pflaster: Steine in versetzten Reihen, Fugen etwas dunkler, Töne leicht verschieden
    const { c, g } = leinwand("#a8a092"), S = GR * PR, n = 8, h = S / n, z = zufall(83);
    for (let j = 0; j < n; j++) { const w = S / 6, off = (j % 2) * w / 2;   // 6 Steine je Reihe → nahtlos
      for (let x = -w; x < S + w; x += w) { const f = ["#c4bbad", "#bdb4a5", "#c9c1b4", "#b8af9f", "#c0b8ab"][Math.floor(z() * 5)];
        g.fillStyle = f; for (const dx of [-S, 0]) { g.beginPath(); g.roundRect(x + off + dx + 1, j * h + 1, w - 2, h - 2, 2); g.fill(); } } }
    return c;
  },
  "m-sumpf": () => {   // Sumpf: Schilfbüschel und kleine Wasserstellen
    const { c, g } = leinwand("#93ab8c"), S = GR * PR, z = zufall(79);
    for (let i = 0; i < 7; i++) { const x = z() * S, y = z() * S, r = (2.5 + z() * 3) * PR; rund(g, x, y, r * 1.6, (g, x, y) => { g.globalAlpha = .55; g.fillStyle = "#6f9aa6"; g.beginPath(); g.ellipse(x, y, r * 1.5, r * .7, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }); }
    g.lineCap = "round";
    for (let i = 0; i < 70; i++) { const x = z() * S, y = z() * S, h = (2.5 + z() * 2) * PR;
      rund(g, x, y, h, (g, x, y) => { g.strokeStyle = ["#5e7a4c", "#6b8753", "#77905a"][Math.floor(z() * 3)]; g.lineWidth = .55 * PR; g.beginPath();
        for (const a of [-.45, -.15, .15, .45]) { g.moveTo(x, y); g.lineTo(x + Math.sin(a) * h, y - Math.cos(a) * h); } g.stroke(); }); }
    return c;
  },
};
const fertig = new Map();
function bild(id) { if (!fertig.has(id)) { const c = BAU[id](); fertig.set(id, c.getContext("2d").getImageData(0, 0, c.width, c.height)); } return fertig.get(id); }

export const MUSTER = Object.keys(BAU);
export function musterAnmelden(map) {
  const dazu = id => { if (BAU[id] && !map.hasImage(id)) try { map.addImage(id, bild(id), { pixelRatio: PR }); } catch (e) { console.error(id, e); } };
  map.on("styleimagemissing", e => dazu(e.id));
  map.on("style.load", () => MUSTER.forEach(dazu));
}
// zum Prüfen ohne Karte: ein Muster als Bild
export const musterBild = id => BAU[id] && BAU[id]();
