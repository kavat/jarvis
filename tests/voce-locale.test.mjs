// Test di lib/voce-locale.mjs: scelta delle voci (parti pure, senza lanciare programmi).
import { test } from "node:test";
import assert from "node:assert/strict";
import { scegliVoceMac, scegliModelloPiper } from "../lib/voce-locale.mjs";

const ELENCO = [
  "Alice               it_IT    # Ciao! Mi chiamo Alice.",
  "Federica            it_IT    # Ciao! Mi chiamo Federica.",
  "Luca                it_IT    # Ciao! Mi chiamo Luca.",
  "Luca (Premium)      it_IT    # Ciao! Mi chiamo Luca.",
  "Samantha            en_US    # Hello! My name is Samantha.",
].join("\n");

test("say: preferisce Luca", () => assert.equal(scegliVoceMac(ELENCO), "Luca"));
test("say: senza Luca prende un nome non femminile", () => {
  assert.equal(scegliVoceMac("Alice  it_IT  # x\nMarco  it_IT  # y"), "Marco");
});
test("say: solo voci femminili o assenti → null", () => {
  assert.equal(scegliVoceMac("Alice  it_IT  # x\nPaola  it_IT  # y"), null);
  assert.equal(scegliVoceMac("Samantha  en_US  # x"), null);
  assert.equal(scegliVoceMac(""), null);
});

test("piper: preferisce riccardo, ignora i file non italiani e non .onnx", () => {
  const nomi = ["it_IT-paola-medium.onnx", "it_IT-riccardo-x_low.onnx", "it_IT-riccardo-x_low.onnx.json", "en_US-lessac.onnx"];
  assert.equal(scegliModelloPiper(nomi), "it_IT-riccardo-x_low.onnx");
});
test("piper: senza riccardo non sceglie una voce femminile nota; nessun modello → null", () => {
  assert.equal(scegliModelloPiper(["it_IT-paola-medium.onnx"]), null);
  assert.equal(scegliModelloPiper([]), null);
  assert.equal(scegliModelloPiper(undefined), null);
});

test("say: formati reali di macOS recente (nomi con parentesi, un solo spazio)", () => {
  const elenco = [
    "Eddy (Italiano (Italia)) it_IT    # Ciao! Mi chiamo Eddy.",
    "Flo (Italiano (Italia)) it_IT    # Ciao! Mi chiamo Flo.",
    "Luca (Enhanced) it_IT    # Ciao! Mi chiamo Luca.",
    "Grandpa (Italiano (Italia)) it_IT    # Ciao! Mi chiamo Grandpa.",
  ].join("\n");
  assert.equal(scegliVoceMac(elenco), "Luca (Enhanced)");
  assert.equal(scegliVoceMac(elenco.split("\n").filter((r) => !r.startsWith("Luca")).join("\n")), "Eddy (Italiano (Italia))");
});
