// Test di calcolo.mjs: la calcolatrice istantanea (rete di sicurezza prima di toccare il resto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tryCalc, sayNumber } from "../calcolo.mjs";

test("riconosce i conti detti a voce", () => {
  assert.equal(tryCalc("quanto fa 12 per 75"), 900);
  assert.equal(tryCalc("Jarvis quanto fa 100 diviso 4?"), 25);
  assert.equal(tryCalc("il 20% di 150"), 30);
  assert.equal(tryCalc("radice di 144"), 12);
  assert.equal(tryCalc("3 più 4 meno 2"), 5);
});

test("rispetta la precedenza delle operazioni e le parentesi", () => {
  assert.equal(tryCalc("2+3*4"), 14);
  assert.equal(tryCalc("(2+3)*4"), 20);
  assert.equal(tryCalc("2^3"), 8);
});

test("numeri decimali all'italiana", () => {
  assert.equal(tryCalc("3,5 per 2"), 7);
});

test("frasi che non sono conti → null (vanno all'AI)", () => {
  for (const f of ["che tempo fa domani", "ciao jarvis", "", "segna dentista alle 10", "12"]) {
    assert.equal(tryCalc(f), null, f);
  }
});

test("risultati non finiti (divisione per zero) → null", () => {
  assert.equal(tryCalc("10 diviso 0"), null);
});

test("testi lunghissimi vengono ignorati", () => {
  assert.equal(tryCalc("1+".repeat(100) + "1"), null);
});

test("sayNumber: formato italiano", () => {
  assert.equal(sayNumber(12345.5), "12.345,5"); // in italiano 1234 si scrive senza punto, da 5 cifre in su sì
  assert.equal(sayNumber(7), "7");
});
