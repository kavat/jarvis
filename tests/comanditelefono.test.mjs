// Test di comanditelefono.js: «chiama …» e risposte di Jarvis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiComandoChiamata, capisciRisposta } from "../comanditelefono.js";

test("chiama CONTATTO", () => {
  assert.deepEqual(leggiComandoChiamata("chiama Mario Rossi"), { tipo: "chiama", contatto: "Mario Rossi", numero: null });
  assert.deepEqual(leggiComandoChiamata("Chiama mamma."), { tipo: "chiama", contatto: "mamma", numero: null });
  assert.deepEqual(leggiComandoChiamata("telefona a Luca Bianchi"), { tipo: "chiama", contatto: "Luca Bianchi", numero: null });
  assert.deepEqual(leggiComandoChiamata("chiama il dottor Verdi per favore"), { tipo: "chiama", contatto: "dottor Verdi", numero: null });
  assert.deepEqual(leggiComandoChiamata("fai una telefonata a Anna"), { tipo: "chiama", contatto: "Anna", numero: null });
});

test("chiama CONTATTO sul cellulare / a casa / in ufficio", () => {
  assert.deepEqual(leggiComandoChiamata("chiama Mario sul cellulare"), { tipo: "chiama", contatto: "Mario", numero: "cellulare" });
  assert.deepEqual(leggiComandoChiamata("chiama Mario Rossi a casa"), { tipo: "chiama", contatto: "Mario Rossi", numero: "casa" });
  assert.deepEqual(leggiComandoChiamata("chiama Anna in ufficio"), { tipo: "chiama", contatto: "Anna", numero: "lavoro" });
});

test("altre frasi non sono telefonate", () => {
  for (const f of ["chiama", "che ore sono", "riproduci Imagine", "chiudi la finestra", "", "come ti chiami"]) {
    assert.equal(leggiComandoChiamata(f), null, f);
  }
});

const MARIO = [["mario", "rossi"], ["mario", "bianchi"], ["marco", "rossetti"]];

test("capisciRisposta: sì / no", () => {
  assert.equal(capisciRisposta("sì").tipo, "si");
  assert.equal(capisciRisposta("Certo, chiamalo").tipo, "si");
  assert.equal(capisciRisposta("no").tipo, "no");
  assert.equal(capisciRisposta("lascia stare").tipo, "no");
  assert.equal(capisciRisposta("annulla").tipo, "no");
});

test("capisciRisposta: scelta tra più persone", () => {
  assert.deepEqual(capisciRisposta("quello rossi", MARIO), { tipo: "scelta", indice: 0 });
  assert.deepEqual(capisciRisposta("Bianchi", MARIO), { tipo: "scelta", indice: 1 });
  assert.deepEqual(capisciRisposta("il secondo", MARIO), { tipo: "scelta", indice: 1 });
  assert.deepEqual(capisciRisposta("marco", MARIO), { tipo: "scelta", indice: 2 });
  assert.equal(capisciRisposta("mario", MARIO).tipo, "altro"); // non distingue: meglio ripetere o cambiare discorso
});

test("capisciRisposta: tipo di numero", () => {
  const tipi = [["cellulare", "mobile"], ["casa", "fisso"]];
  assert.deepEqual(capisciRisposta("cellulare", tipi), { tipo: "scelta", indice: 0 });
  assert.deepEqual(capisciRisposta("a casa", tipi), { tipo: "scelta", indice: 1 });
  assert.deepEqual(capisciRisposta("il primo", tipi), { tipo: "scelta", indice: 0 });
});

test("capisciRisposta: un altro comando non è una risposta", () => {
  assert.equal(capisciRisposta("che ore sono", MARIO).tipo, "altro");
  assert.equal(capisciRisposta("che ore sono").tipo, "altro");
  assert.equal(capisciRisposta("").tipo, "altro");
});

test("capisciRisposta: con una sola opzione «sì» e il suo nome valgono", () => {
  assert.equal(capisciRisposta("sì", [["luca", "bianchi"]]).tipo, "si");
  assert.deepEqual(capisciRisposta("luca", [["luca", "bianchi"]]), { tipo: "scelta", indice: 0 });
});
