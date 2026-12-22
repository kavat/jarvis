// Test di phrases.js: risposte rapide "di carattere" (oggi non collegate ad app.js,
// ma le teniamo provate per quando verranno ricollegate).
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchPhrase, linesFor, staticLines, PHRASES } from "../phrases.js";

test("matchPhrase: riconosce le frasi ignorando maiuscole, accenti e punteggiatura", () => {
  assert.equal(matchPhrase("Chi sei?").id, "chi-sei");
  assert.equal(matchPhrase("COME STAI Jarvis").id, "come-stai");
  assert.equal(matchPhrase("Che ore sono?").id, "ora");
});

test("matchPhrase: 'grazie' deve essere l'intera frase", () => {
  assert.equal(matchPhrase("grazie").id, "grazie");
  assert.equal(matchPhrase("grazie per averlo fatto ieri sera"), null);
});

test("matchPhrase: frasi sconosciute → null", () => {
  assert.equal(matchPhrase("segna dentista domani"), null);
  assert.equal(matchPhrase(""), null);
});

test("linesFor: le risposte dinamiche usano il contesto", () => {
  const frase = PHRASES.find((p) => p.id === "ora");
  assert.deepEqual(linesFor(frase, { time: "10:30" }), [{ text: "Sono le 10:30, signore." }]);
});

test("linesFor: le risposte fisse diventano oggetti { text }", () => {
  const frase = PHRASES.find((p) => p.id === "chi-sei");
  const righe = linesFor(frase, {});
  assert.ok(righe.length >= 2);
  assert.ok(righe.every((r) => typeof r.text === "string" && r.text.length > 0));
});

test("staticLines: elenca solo i testi fissi", () => {
  const testi = staticLines();
  assert.ok(testi.length > 0);
  assert.ok(testi.every((t) => typeof t === "string"));
});
