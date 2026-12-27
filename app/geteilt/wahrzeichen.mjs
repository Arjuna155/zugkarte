// Markante Gebäude mit eigenen Farben (Formen kommen von swisstopo). Gesucht wird nach EGID oder nach Lage: ort [lng, lat,
// Umkreis m]; sakral: nur Kirchen im Umkreis; hoch: Mindesthöhe in m (sonst 8). wand/dach/flach/spitz (Turmhelme) als Farbe;
// stil: 0 Haus, 1 Geschäftshaus, 2 Kirche, 3 ohne Fenster. Farben nach Augenmass, Lagen ausserhalb von Zürich aus der Karte abgelesen.
export const WAHRZEICHEN = [
  { name: "Grossmünster", egid: [302040349], wand: "#d9cfb8", dach: "#8a5a45", spitz: "#6b7f78", stil: 2 },
  { name: "Fraumünster", egid: [302040792], wand: "#ddd6c6", dach: "#7d5a4a", spitz: "#6fa394", stil: 2 },
  { name: "St. Peter", egid: [302040601, 302040793], wand: "#e8e1d2", dach: "#8a4f3c", spitz: "#7a4638", stil: 2 },
  { name: "Landesmuseum", egid: [2372933], wand: "#d8c39a", dach: "#8f5a46", spitz: "#5d7f76", stil: 0 },
  { name: "Zürich HB", ort: [8.5398, 47.37773, 60], wand: "#dbcba6", dach: "#7f8c88", flach: "#a9aca8", stil: 1 },
  { name: "Prime Tower", ort: [8.5171, 47.3862, 45], hoch: 90, wand: "#6f8f8b", dach: "#7f8c88", flach: "#8b9693", stil: 1 },
  { name: "Bundeshaus", ort: [7.4443, 46.9466, 75], hoch: 18, wand: "#bdb89d", dach: "#7fa394", flach: "#8fa79c", spitz: "#6fa08c", stil: 1 },
  { name: "Berner Münster", ort: [7.4514, 46.9472, 60], sakral: true, wand: "#bfb393", dach: "#8a5a45", spitz: "#b3a888", stil: 2 },
  { name: "Basler Münster", ort: [7.5925, 47.5564, 60], sakral: true, wand: "#b9745e", dach: "#7f8a5a", spitz: "#b06a55", stil: 2 },
  { name: "Roche-Türme", ort: [7.608, 47.559, 260], hoch: 120, wand: "#eceeee", dach: "#d9dcdc", flach: "#d9dcdc", stil: 1 },
  { name: "KKL Luzern", ort: [8.312, 47.0503, 75], hoch: 15, wand: "#4f6470", dach: "#66737a", flach: "#66737a", stil: 1 },
  { name: "Hofkirche Luzern", ort: [8.3148, 47.0556, 70], sakral: true, wand: "#d6d0c2", dach: "#8a4f3c", spitz: "#5f6a6a", stil: 2 },
  { name: "Jesuitenkirche Luzern", ort: [8.307, 47.0503, 60], sakral: true, wand: "#f1eee6", dach: "#9a5a46", spitz: "#6fa08c", stil: 2 },
  { name: "Cathédrale St-Pierre", ort: [6.1486, 46.2011, 60], sakral: true, wand: "#cfc8b6", dach: "#7d6a5c", spitz: "#6f9f8e", stil: 2 },
  { name: "Cathédrale de Lausanne", ort: [6.6353, 46.5227, 60], sakral: true, wand: "#cdbf9d", dach: "#8a5a45", spitz: "#8a5a45", stil: 2 },
  { name: "Stiftskirche St. Gallen", ort: [9.3769, 47.4233, 70], sakral: true, wand: "#e9e2cd", dach: "#8a5140", spitz: "#6b9a88", stil: 2 },
];
// Gegenden mit eigener Bauweise [w, s, o, n]: Fassadenfarben (alle anderen bekommen die allgemeine Mischung)
export const GEGENDEN = [
  { name: "Berner Altstadt", g: [7.4385, 46.9462, 7.461, 46.9502], fassaden: ["#bdb698", "#c4bc9f", "#b6af93", "#c9c1a6"] },   // grünlicher Sandstein
];
