// Test di interfaccia.js: le liste si disegnano solo con testo semplice (niente XSS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { disegnaAgenda, riempiModelli } from "../interfaccia.js";

// Un "finto documento": registra gli elementi creati, senza bisogno di un browser.
// Non ha la proprietà `innerHTML`: se il codice provasse a usarla, il test se ne accorgerebbe.
class Elemento {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.textContent = "";
    this.className = "";
    this.value = "";
    this.selected = false;
  }
  append(...figli) {
    this.children.push(...figli);
  }
  replaceChildren(...figli) {
    this.children = [...figli];
  }
}
const doc = { createElement: (tag) => new Elemento(tag) };
const contenitore = () => new Elemento("ol");

const MALEVOLO = '<img src=x onerror="alert(1)">';

test("disegnaAgenda: un titolo con HTML resta testo semplice", () => {
  const lista = contenitore();
  disegnaAgenda(lista, [{ time: "10:00", title: MALEVOLO }], doc);
  const [riga] = lista.children;
  const [ora, titolo] = riga.children;
  assert.equal(titolo.tag, "span");
  assert.equal(titolo.textContent, MALEVOLO); // identico, non interpretato
  assert.equal(titolo.children.length, 0); // nessun elemento nascosto dentro
  assert.equal("innerHTML" in titolo, false);
  assert.equal(ora.tag, "time");
  assert.equal(ora.textContent, "10:00");
});

test("disegnaAgenda: ora mancante diventa 'Giorno'", () => {
  const lista = contenitore();
  disegnaAgenda(lista, [{ title: "Festa" }, { time: "", title: "Altro" }], doc);
  assert.equal(lista.children.length, 2);
  assert.equal(lista.children[0].children[0].textContent, "Giorno");
  assert.equal(lista.children[1].children[0].textContent, "Giorno");
});

test("disegnaAgenda: lista vuota → messaggio 'nessun impegno'", () => {
  const lista = contenitore();
  disegnaAgenda(lista, [], doc);
  assert.equal(lista.children.length, 1);
  assert.equal(lista.children[0].className, "empty");
  assert.match(lista.children[0].textContent, /Nessun impegno/);
});

test("disegnaAgenda: sostituisce il contenuto precedente invece di accodare", () => {
  const lista = contenitore();
  disegnaAgenda(lista, [{ time: "1", title: "a" }, { time: "2", title: "b" }], doc);
  disegnaAgenda(lista, [{ time: "3", title: "c" }], doc);
  assert.equal(lista.children.length, 1);
});

test("disegnaAgenda: valori strani non fanno esplodere nulla", () => {
  const lista = contenitore();
  assert.doesNotThrow(() => disegnaAgenda(lista, [null, { title: null }, {}], doc));
  assert.doesNotThrow(() => disegnaAgenda(null, [], doc));
  assert.doesNotThrow(() => disegnaAgenda(lista, undefined, doc));
});

test("riempiModelli: un nome di modello con HTML resta testo semplice", () => {
  const menu = contenitore();
  riempiModelli(menu, [MALEVOLO, "llama3:8b"], "llama3:8b", doc);
  const [primo, secondo] = menu.children;
  assert.equal(primo.textContent, MALEVOLO);
  assert.equal(primo.value, MALEVOLO);
  assert.equal(primo.selected, false);
  assert.equal(secondo.selected, true);
  assert.equal("innerHTML" in primo, false);
});

test("riempiModelli: nessun modello → voce informativa", () => {
  const menu = contenitore();
  riempiModelli(menu, [], "", doc);
  assert.equal(menu.children.length, 1);
  assert.equal(menu.children[0].value, "");
  assert.match(menu.children[0].textContent, /Nessun modello/);
});

test("configurazione: i blocchi stanno in una griglia a due colonne e la scheda non taglia la parte alta", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(css, /\.steps \{[^}]*grid-template-columns: repeat\(2/);
  assert.match(css, /\.setup-card \{[^}]*margin: auto/);
  assert.equal((html.match(/<div class="steps">/g) || []).length, 1);
  assert.equal((html.match(/<section class="step/g) || []).length, 4);
});

test("nessuna traccia del vecchio tema alternativo nel codice dell'interfaccia", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["app.js", "scene.js", "audio.js", "server.mjs", "window.js", "hand.js", "styles.css", "index.html"]) {
    const t = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(t, /sauron|data-theme|jarvis_theme|__jarvisTheme/i, f);
  }
});
