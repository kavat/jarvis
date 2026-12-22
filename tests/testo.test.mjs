// Test di testo.js: funzioni pure sul testo usate dal browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripThinkTags, extractSpeakableSentences, isGreetingOnly } from "../testo.js";

// ----------------------------------------------------------------- stripThinkTags
test("stripThinkTags: toglie i blocchi di ragionamento", () => {
  assert.equal(stripThinkTags("Ciao <think>ragiono</think>mondo"), "Ciao mondo");
  assert.equal(stripThinkTags("<thinking>x</thinking>Risposta"), "Risposta");
});

test("stripThinkTags: un blocco aperto e non chiuso toglie tutto il resto", () => {
  assert.equal(stripThinkTags("Inizio <think>ancora in corso"), "Inizio");
});

test("stripThinkTags: testo normale e valori strani", () => {
  assert.equal(stripThinkTags("Tutto  normale."), "Tutto  normale.");
  assert.equal(stripThinkTags(undefined), "");
  assert.equal(stripThinkTags(null), "");
});

// -------------------------------------------------------- extractSpeakableSentences
test("extractSpeakableSentences: separa le frasi complete e tiene l'avanzo", () => {
  const r = extractSpeakableSentences("Ciao signore. Come stai? Bene");
  assert.deepEqual(r.chunks, ["Ciao signore.", "Come stai?"]);
  assert.equal(r.rest, "Bene");
});

test("extractSpeakableSentences: con flush anche l'avanzo viene pronunciato", () => {
  const r = extractSpeakableSentences("Ciao signore. Come stai? Bene", true);
  assert.deepEqual(r.chunks, ["Ciao signore.", "Come stai?", "Bene"]);
  assert.equal(r.rest, "");
});

test("extractSpeakableSentences: un decimale o un'abbreviazione senza spazio non spezza", () => {
  const r = extractSpeakableSentences("Costa 3.50 euro. Fine.");
  assert.deepEqual(r.chunks, ["Costa 3.50 euro.", "Fine."]);
});

test("extractSpeakableSentences: periodo lunghissimo senza punteggiatura, mai tagliato dentro una parola", () => {
  const parole = Array.from({ length: 200 }, (_, i) => `parola${i}`);
  const r = extractSpeakableSentences(parole.join(" "), true);
  assert.ok(r.chunks.length > 1, "doveva spezzare");
  assert.ok(r.chunks.every((c) => c.length <= 330));
  assert.deepEqual(r.chunks.join(" ").split(" "), parole); // nessuna parola persa né tagliata
});

test("extractSpeakableSentences: testo vuoto", () => {
  assert.deepEqual(extractSpeakableSentences(""), { chunks: [], rest: "" });
  assert.deepEqual(extractSpeakableSentences(undefined, true), { chunks: [], rest: "" });
});

// ----------------------------------------------------------------- isGreetingOnly
test("isGreetingOnly: solo saluti", () => {
  for (const f of ["ciao jarvis", "Ehi Jarvis!", "jarvis", "buongiorno", "ciao", "Ciao, Jarvis."]) {
    assert.equal(isGreetingOnly(f), true, f);
  }
});

test("isGreetingOnly: una vera richiesta non è un saluto", () => {
  for (const f of ["jarvis che ore sono", "ciao jarvis apri una finestra", "quanto fa 2 più 2"]) {
    assert.equal(isGreetingOnly(f), false, f);
  }
});

test("isGreetingOnly: wake word personalizzata, anche con simboli speciali", () => {
  assert.equal(isGreetingOnly("ciao computer", "computer"), true);
  assert.doesNotThrow(() => isGreetingOnly("ciao", "a(b"));
  assert.equal(isGreetingOnly("ciao"), true);
});

// ---------------------------------------------------------------- isOnlineCheck
import { isOnlineCheck } from "../testo.js";

test("isOnlineCheck: riconosce «Jarvis sei in linea?»", () => {
  for (const f of ["Jarvis sei in linea?", "jarvis, sei in linea", "Ehi Jarvis sei online!", "sei in linea"]) {
    assert.equal(isOnlineCheck(f), true, f);
  }
});

test("isOnlineCheck: altre frasi no", () => {
  for (const f of ["jarvis", "ciao jarvis", "sei in linea con il bilancio?", "jarvis apri la finestra", ""]) {
    assert.equal(isOnlineCheck(f), false, f);
  }
});

test("isOnlineCheck: tollera le trascrizioni imprecise", () => {
  for (const f of ["Giarvis sei in linea", "J.A.R.V.I.S. sei in linea?", "jarvis sei inline", "Jarvis ci sei in linea", "sei online jarvis"]) {
    assert.equal(isOnlineCheck(f), true, f);
  }
});

import { hasWakeWord } from "../testo.js";
test("hasWakeWord: nome e varianti", () => {
  for (const f of ["jarvis", "Ehi Giarvis", "J.A.R.V.I.S. ci sei"]) assert.equal(hasWakeWord(f), true, f);
  for (const f of ["sei in linea", "che ore sono"]) assert.equal(hasWakeWord(f), false, f);
  assert.equal(hasWakeWord("computer ci sei", "computer"), true);
});

test("extractSpeakableSentences: la prima frase lunga parte alla prima virgola", () => {
  const t = "Certamente signore, ho controllato la sua agenda e domani non ha impegni";
  const r = extractSpeakableSentences(t, false, true);
  assert.deepEqual(r.chunks, ["Certamente signore, ho controllato la sua agenda e domani non ha impegni".split(",")[0] + ","].filter((c) => c.length >= 36));
});

test("extractSpeakableSentences: primoPezzo non spezza frasi corte né dopo la prima frase", () => {
  assert.deepEqual(extractSpeakableSentences("Sì, certo signore", false, true).chunks, []);
  const lunga = "Questa è una frase abbastanza lunga, che continua ancora.";
  assert.deepEqual(extractSpeakableSentences(lunga, false, true).chunks, [lunga]); // c'è già un punto: nessun taglio
  assert.deepEqual(extractSpeakableSentences("Una frase lunga abbastanza per tagliare, e poi il resto", false, false).chunks, []);
});

import { rimuoviWakeWord, sembraEco } from "../testo.js";

test("rimuoviWakeWord: il nome in fondo non cancella la domanda", () => {
  assert.equal(rimuoviWakeWord("quanti ne abbiamo oggi jarvis"), "quanti ne abbiamo oggi");
  assert.equal(rimuoviWakeWord("Jarvis, che ore sono?"), "che ore sono?");
  assert.equal(rimuoviWakeWord("dimmi jarvis che tempo fa"), "dimmi che tempo fa");
  assert.equal(rimuoviWakeWord("Ciao Jarvis!"), "Ciao!");
  assert.equal(rimuoviWakeWord("Giarvis apri una finestra"), "apri una finestra");
  assert.equal(rimuoviWakeWord("jarvis"), "");
});

test("sembraEco: riconosce la voce di Jarvis ricapita dal microfono", () => {
  const dette = ["Ciao signore, tutti i sistemi sono attivi.", "Dimmi pure quello che ti serve, signore."];
  assert.equal(sembraEco("dimmi pure quello che ti serve signore", dette), true);
  assert.equal(sembraEco("tutti i sistemi sono attivi", dette), true);
  assert.equal(sembraEco("quanti ne abbiamo oggi", dette), false);
  assert.equal(sembraEco("stop", dette), false);
  assert.equal(sembraEco("sì grazie", dette), false);
  assert.equal(sembraEco("dimmi pure quello che ti serve", []), false);
});

import { frammentoDaIgnorare } from "../testo.js";
test("frammentoDaIgnorare: parole sole e riempitivi sì, richieste vere no", () => {
  for (const t of ["avvia", "Avvia.", "ok", "ok allora", "vai", "", "  "]) assert.equal(frammentoDaIgnorare(t), true, t);
  for (const t of ["meteo", "grazie", "che tempo fa a Roma", "avvia il timer", "quanti ne abbiamo oggi", "dimmi una barzelletta"]) assert.equal(frammentoDaIgnorare(t), false, t);
});
