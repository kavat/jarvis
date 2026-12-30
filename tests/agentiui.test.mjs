import { test } from "node:test";
import assert from "node:assert/strict";

// Mini DOM finto: basta a verificare che la finestra si disegni senza errori e usi solo textContent.
function nodo(tag) {
  const n = {
    tag, children: [], _t: "", className: "", style: {}, listeners: {}, value: "", disabled: false,
    classList: { add(c) { n.className += ` ${c}`; } },
    set textContent(v) { n._t = String(v); n.children = []; },
    get textContent() { return n._t + n.children.map((c) => c.textContent).join(""); },
    append(...c) { n.children.push(...c); },
    appendChild(c) { n.children.push(c); },
    replaceChildren(...c) { n.children = c; n._t = ""; },
    addEventListener(e, f) { (n.listeners[e] ||= []).push(f); },
    contains(x) { return x === n || n.children.some((c) => c.contains?.(x)); },
  };
  Object.defineProperty(n, "innerHTML", { set() { throw new Error("innerHTML vietato"); } });
  return n;
}
globalThis.document = { createElement: nodo, activeElement: null };
globalThis.window = {};
const { preparaFinestraAgenti } = await import("../agentiui.js");

const trova = (n, pred, out = []) => { if (pred(n)) out.push(n); n.children.forEach((c) => trova(c, pred, out)); return out; };

test("la finestra AGENTI mostra squadra, domanda, bacheca e riepilogo; i pulsanti chiamano le azioni", async () => {
  const chiamate = [];
  const azioni = {
    nuovaMissione: async (...a) => chiamate.push(["nuova", ...a]),
    ferma: (id) => chiamate.push(["ferma", id]), riprendi: (id) => chiamate.push(["riprendi", id]), elimina: (id) => chiamate.push(["elimina", id]),
    annullaMissione: (id) => chiamate.push(["annulla", id]), rispondi: (d, t) => chiamate.push(["rispondi", d, t]),
  };
  const radice = nodo("div");
  const ui = preparaFinestraAgenti(radice, azioni);
  ui.aggiorna({ agenti: [], missioni: [] });
  assert.match(radice.textContent, /Nessun agente/);

  ui.aggiorna({
    missioni: [{ id: "m1", stato: "attiva", obiettivo: "fare il <b>piano</b>", riepilogo: "", bacheca: [{ da: "Ugo", testo: "dato 42" }] }],
    agenti: [
      { id: "a1", nome: "Ugo", ruolo: "ricercatore", stato: "lavora", brain: { model: "groq/llama-3.3-70b" }, compitoAttuale: "cercare", fatti: 0, totale: 2, compiti: [], log: [{ t: 0, testo: "Creato" }] },
      { id: "a2", nome: "Zoe", ruolo: "redattore", stato: "attesa-utente", brain: { model: "" }, compitoAttuale: "scrivere", fatti: 1, totale: 2, compiti: [{ stato: "fatto", titolo: "bozza", risultato: "ok" }], log: [], domanda: { id: "d1", testo: "Per quale città?" } },
    ],
  });
  const t = radice.textContent;
  assert.match(t, /AL LAVORO/);
  assert.match(t, /ASPETTA TE/);
  assert.match(t, /llama-3\.3-70b/);
  assert.match(t, /Per quale città\?/);
  assert.match(t, /fare il <b>piano<\/b>/); // il testo del server resta testo, non diventa HTML
  assert.match(t, /BACHECA \(1\)/);

  // Agente fermo per errore: il motivo è in evidenza nella finestra
  ui.aggiorna({ missioni: [], agenti: [{ id: "a3", nome: "Ada", ruolo: "x", stato: "errore", brain: { model: "" }, compitoAttuale: "scrivere", fatti: 0, totale: 1, compiti: [], log: [], errore: { testo: "l'AI non risponde (ECONNREFUSED)", tentativi: 3, t: 0, compito: "scrivere" } }] });
  assert.match(radice.textContent, /ERRORE · DOPO 3 TENTATIVI/);
  assert.match(radice.textContent, /ECONNREFUSED/);
  assert.match(radice.textContent, /Compito fermo: scrivere/);
  ui.aggiorna({ agenti: [], missioni: [] });
  ui.aggiorna({
    missioni: [{ id: "m1", stato: "attiva", obiettivo: "fare il <b>piano</b>", riepilogo: "", bacheca: [{ da: "Ugo", testo: "dato 42" }] }],
    agenti: [
      { id: "a1", nome: "Ugo", ruolo: "ricercatore", stato: "lavora", brain: { model: "groq/llama-3.3-70b" }, compitoAttuale: "cercare", fatti: 0, totale: 2, compiti: [], log: [{ t: 0, testo: "Creato" }] },
      { id: "a2", nome: "Zoe", ruolo: "redattore", stato: "attesa-utente", brain: { model: "" }, compitoAttuale: "scrivere", fatti: 1, totale: 2, compiti: [{ stato: "fatto", titolo: "bozza", risultato: "ok" }], log: [], domanda: { id: "d1", testo: "Per quale città?" } },
    ],
  });

  const bottoni = trova(radice, (n) => n.tag === "button");
  bottoni.find((b) => b.textContent === "PAUSA").listeners.click[0]();
  bottoni.filter((b) => b.textContent === "ELIMINA")[1].listeners.click[0]();
  bottoni.find((b) => b.textContent === "ANNULLA MISSIONE").listeners.click[0]();
  const form = trova(radice, (n) => n.className.includes("ag-domanda"))[0];
  trova(form, (n) => n.tag === "input")[0].value = "Roma";
  form.listeners.submit[0]({ preventDefault() {} });
  assert.deepEqual(chiamate, [["ferma", "a1"], ["elimina", "a2"], ["annulla", "m1"], ["rispondi", "d1", "Roma"]]);

  // Se si sta scrivendo in un campo, il ridisegno aspetta (non cancella quello che si digita)
  const campo = trova(form, (n) => n.tag === "input")[0];
  document.activeElement = Object.assign(campo, { tagName: "INPUT" });
  const prima = radice.children[2].children.length;
  ui.aggiorna({ agenti: [], missioni: [] });
  assert.equal(radice.children[2].children.length, prima);
});
