// Test del filtro dei tag <think> (server: lib/think.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createThinkStripper } from "../lib/think.mjs";

// Passa i pezzi al filtro e restituisce tutto il testo pulito concatenato.
function filtra(pezzi) {
  let fuori = "";
  const f = createThinkStripper((t) => (fuori += t));
  for (const p of pezzi) f.push(p);
  f.flush();
  return fuori;
}

test("testo normale: passa invariato", () => {
  assert.equal(filtra(["Ciao signore, ", "tutto bene."]), "Ciao signore, tutto bene.");
});

test("toglie un blocco <think> intero", () => {
  assert.equal(filtra(["Prima <think>ragiono qui</think>dopo"]), "Prima dopo");
});

test("funziona anche con <thinking>", () => {
  assert.equal(filtra(["<thinking>segreto</thinking>Risposta"]), "Risposta");
});

test("tag spezzati su più pezzi", () => {
  assert.equal(filtra(["Ciao <thi", "nk>segreto</th", "ink> mondo"]), "Ciao  mondo");
});

test("un carattere alla volta", () => {
  const testo = "A<think>nascosto</think>B";
  assert.equal(filtra(testo.split("")), "AB");
});

test("il simbolo < che non è un tag passa", () => {
  assert.equal(filtra(["3 < 5 e 7 > 2"]), "3 < 5 e 7 > 2");
  assert.equal(filtra(["a < b"]), "a < b");
});

test("altri tag HTML passano", () => {
  assert.equal(filtra(["Un <b>testo</b>"]), "Un <b>testo</b>");
});

test("un <think> mai chiuso scarta tutto il resto", () => {
  assert.equal(filtra(["Ok <think>non finisce mai"]), "Ok ");
});

test("a fine risposta un tag iniziale troncato viene restituito", () => {
  assert.equal(filtra(["Fine <thi"]), "Fine <thi");
});

test("pezzi vuoti o assenti non fanno danni", () => {
  const f = createThinkStripper(() => assert.fail("non doveva emettere nulla"));
  f.push("");
  f.push(undefined);
  f.flush();
});

import { creaFiltroEtichetta } from "../lib/think.mjs";

function conEtichetta(pezzi) {
  let fuori = "";
  const f = creaFiltroEtichetta((t) => (fuori += t));
  for (const p of pezzi) f.push(p);
  f.flush();
  return fuori;
}

test("etichetta «Jarvis:» all'inizio viene tolta, anche spezzata", () => {
  assert.equal(conEtichetta(["Jarvis: Abbiamo ", "il primo."]), "Abbiamo il primo.");
  assert.equal(conEtichetta(["Jar", "vis", ":", " Va bene."]), "Va bene.");
  assert.equal(conEtichetta(["Assistente: ok"]), "ok");
});

test("senza etichetta il testo passa intero", () => {
  assert.equal(conEtichetta(["Certo, ", "signore."]), "Certo, signore.");
  assert.equal(conEtichetta(["Ok"]), "Ok");
  assert.equal(conEtichetta(["Ho trovato: due impegni oggi, signore."]), "Ho trovato: due impegni oggi, signore.");
});
