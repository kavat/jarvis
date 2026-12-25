import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiComandoTV, ignoraPerTV } from "../comanditv.js";

test("modalità TV: frasi che la accendono", () => {
  for (const f of ["Jarvis modalità televisione", "attiva la modalità TV", "metti modalità tv", "sto guardando la tv", "c'è la tv accesa", "ho acceso la televisione"])
    assert.equal(leggiComandoTV(f), "on", f);
});
test("modalità TV: frasi che la spengono (hanno la precedenza)", () => {
  for (const f of ["disattiva la modalità televisione", "Jarvis fine modalità tv", "esci dalla modalità TV", "ho spento la tv", "spegni la modalità tv"])
    assert.equal(leggiComandoTV(f), "off", f);
});
test("modalità TV: frasi normali non c'entrano", () => {
  for (const f of ["che ore sono", "accendi la luce", "riproduci musica", "", "cosa danno in tv stasera"])
    assert.equal(leggiComandoTV(f), null, f);
});
test("modalità TV: senza il nome si ignora, col nome no", () => {
  assert.equal(ignoraPerTV(true, false), true);
  assert.equal(ignoraPerTV(true, true), false);
  assert.equal(ignoraPerTV(false, false), false);
});
