// Test di lib/dataora.mjs: data e ora risposte senza AI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rispostaDataOra, direOra } from "../lib/dataora.mjs";

const quando = new Date(2026, 11, 1, 10, 21); // martedì 1 dicembre 2026, 10:21

test("la data di oggi", () => {
  for (const f of ["quanti ne abbiamo oggi", "Quanti ne abbiamo?", "che giorno è oggi", "che giorno è", "che data è oggi", "in che giorno siamo"]) {
    assert.equal(rispostaDataOra(f, quando), "Oggi è martedì 1 dicembre 2026.", f);
  }
});

test("domani, dopodomani, ieri", () => {
  assert.equal(rispostaDataOra("che giorno è domani", quando), "Domani sarà mercoledì 2 dicembre 2026.");
  assert.equal(rispostaDataOra("che giorno sarà dopodomani", quando), "Dopodomani sarà giovedì 3 dicembre 2026.");
  assert.equal(rispostaDataOra("che giorno era ieri", quando), "Era lunedì 30 novembre 2026.");
});

test("l'ora", () => {
  assert.equal(rispostaDataOra("che ore sono", quando), "Sono le 10 e 21.");
  assert.equal(rispostaDataOra("Mi dici l'ora?", quando), "Sono le 10 e 21.");
});

test("direOra: casi particolari", () => {
  assert.equal(direOra(new Date(2026, 0, 1, 13, 5)), "È l'una e 05");
  assert.equal(direOra(new Date(2026, 0, 1, 15, 0)), "Sono le 15 in punto");
  assert.equal(direOra(new Date(2026, 0, 1, 0, 0)), "È mezzanotte");
  assert.equal(direOra(new Date(2026, 0, 1, 12, 0)), "È mezzogiorno");
});

test("altre domande vanno all'AI", () => {
  for (const f of ["che tempo fa oggi", "ho impegni oggi", "quanti impegni ho oggi", "che giorno è il mio compleanno secondo il calendario e quanti giorni mancano", "ciao", ""]) {
    assert.equal(rispostaDataOra(f, quando), null, f);
  }
});
