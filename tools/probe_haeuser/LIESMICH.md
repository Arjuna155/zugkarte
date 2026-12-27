# Probe: echte Gebäude von swisstopo (27.12.2026)
Quelle: 3D Tiles `https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json` (frei mit Quellenangabe). Kachel = b3dm, glTF mit Draco.
- `boundingVolume.region` ist in Radiant; 415 513 Kacheln, Stufe `sb3_0/11`.
- Achsen: Punkt = Knotendrehung + -verschiebung, dann (x, −z, y) + RTC_CENTER = ECEF. Höhe ist danach schon LN02 (= DACH_MAX, auf 0,0 m geprüft).
- `_BATCHID` ist durch Draco gerundet (22,9978) → `Math.round`. Spalten der Batch-Tabelle können fehlen.
- Die Hälfte der Dreiecke ist doppelt; danach meshoptimizer (Fehler 15–20 cm). Altstadt/HB: 1659 Häuser, 1,43 Mio. → ~0,32 Mio. Dreiecke, ~5 MB gzip, ~4 s Rechenzeit.
- Fenster, Sockel, Läden rechnet der Shader aus (Lage auf der Mauer, Höhe über Boden, Mauerbreite, Traufhöhe) → keine Fenster-Instanzen.
- Boden und Limmat in szene.js sind nur Vorschau. Braucht npm draco3d, meshoptimizer; Ordner `roh/` mit den Kacheln.
