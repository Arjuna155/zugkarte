// Ebenen-Schalter: jede Ebene (Gebäude, Brücken, 3D-Züge, Busse, Wetter …) meldet sich hier an. Seit 12.12.2026
// (Arjuna-Entscheid) sind alle Ebenen immer an; umschaltbar in der Seitenleiste bleibt nur, was in SCHALTBAR steht.
// Die Wahl bleibt im Browser gespeichert.
import { $ } from "../util.js";
const EBENEN = [];
export const SCHALTBAR = new Set(["wetter"]);
let gespeichert = {}; try { gespeichert = JSON.parse(localStorage.getItem("zk_ebenen") || "{}"); } catch (e) { }
// e: {id, name, an (Standard), setze(an)}
export function ebene(e) {
  const an = !SCHALTBAR.has(e.id) ? true : e.id in gespeichert ? !!gespeichert[e.id] : e.an; e.an = an; EBENEN.push(e); zeige(); e.setze(an); return e;
}
export const ebeneAn = id => { const e = EBENEN.find(x => x.id === id); return !!(e && e.an); };
function zeige() {
  const box = $("ebenen"); if (!box) return; box.innerHTML = "";
  for (const e of EBENEN) {
    if (!SCHALTBAR.has(e.id)) continue;
    const b = document.createElement("button"); b.setAttribute("aria-pressed", e.an);
    b.innerHTML = `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 11a3 3 0 0 1 .3-6 4 4 0 0 1 7.600.8A2.600 2.600 0 0 1 13 11zM6 13.500l-.700 1.700M9.200 13.500l-.700 1.700M12.400 13.500l-.700 1.700"/></svg><b>${e.name}</b><span class="n"></span><i class="schalter"></i>`;
    b.onclick = () => { e.an = !e.an; gespeichert[e.id] = e.an; try { localStorage.setItem("zk_ebenen", JSON.stringify(gespeichert)); } catch (x) { } e.setze(e.an); zeige(); };
    box.appendChild(b);
  }
}
