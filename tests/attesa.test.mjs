import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leggi = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("attesa del cervello: il server avvisa prima di interrogare ogni cervello", () => {
  const s = leggi("server.mjs");
  assert.match(s, /type: "waiting", provider: "GRATIS"/);
  assert.match(s, /type: "waiting", provider: "OLLAMA"/);
  assert.match(s, /type: "waiting", provider: "OPENAI"/);
  assert.match(leggi("cervello-gratis.mjs"), /opts\.onWait\?\./);
});

test("attesa del cervello: l'interfaccia la mostra e la aggiorna quando arriva la risposta", () => {
  const a = leggi("app.js");
  assert.match(a, /ev\.type === "waiting"/);
  assert.match(a, /function mostraAttesa/);
  assert.match(a, /RISPOSTA IN ARRIVO/);
  assert.match(a, /RIPROVO CON UN'ALTRA AI/);
});
