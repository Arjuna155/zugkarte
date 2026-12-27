// Markante Gebäude mit eigenen Farben (Formen kommen von swisstopo). Gesucht wird nach EGID oder nach Lage (lng, lat, Umkreis m).
// wand/dach/flach/spitz (Turmhelme) als Farbe; stil: 0 Haus, 1 Geschäftshaus, 2 Kirche, 3 ohne Fenster. Farben nach Augenmass.
export const WAHRZEICHEN = [
  { name: "Grossmünster", egid: [302040349], wand: "#d9cfb8", dach: "#8a5a45", spitz: "#6b7f78", stil: 2 },
  { name: "Fraumünster", egid: [302040792], wand: "#ddd6c6", dach: "#7d5a4a", spitz: "#6fa394", stil: 2 },
  { name: "St. Peter", egid: [302040601, 302040793], wand: "#e8e1d2", dach: "#8a4f3c", spitz: "#7a4638", stil: 2 },
  { name: "Landesmuseum", egid: [2372933], wand: "#d8c39a", dach: "#8f5a46", spitz: "#5d7f76", stil: 0 },
  { name: "Zürich HB", ort: [8.5398, 47.37773, 60], wand: "#dbcba6", dach: "#7f8c88", flach: "#a9aca8", stil: 1 },
];
