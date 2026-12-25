import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiComandoAlexa } from "../comandialexa.js";
import { leggiConfigurazioneAlexa } from "../lib/alexa.mjs";

const config = {
  libero: false,
  comandi: [
    { quando: ["luci salotto", "accendi il salotto"], alexa: "accendi le luci del salotto", risposta: "Accendo il salotto." },
    { quando: ["spegni tutto"], alexa: "spegni tutte le luci", risposta: "" },
    { quando: ["buonanotte"], alexa: "avvia la routine buonanotte", risposta: "" },
  ],
};

test("«dì ad Alexa …» con una frase dell'elenco", () => {
  const r = leggiComandoAlexa("dì ad Alexa di accendere le luci del salotto", { ...config, comandi: [{ quando: ["accendere le luci del salotto"], alexa: "accendi le luci del salotto", risposta: "" }] });
  assert.equal(r.tipo, "alexa");
  assert.equal(r.comando, "accendi le luci del salotto");
  assert.equal(r.origine, "elenco");
});

test("riconosce anche una parte della frase dell'elenco", () => {
  const r = leggiComandoAlexa("chiedi ad Alexa luci salotto per favore", config);
  assert.equal(r?.comando, "accendi le luci del salotto");
  assert.equal(r.risposta, "Accendo il salotto.");
});

test("senza nominare Alexa vale solo la frase identica", () => {
  assert.equal(leggiComandoAlexa("buonanotte", config)?.comando, "avvia la routine buonanotte");
  assert.equal(leggiComandoAlexa("buonanotte a tutti quanti voi", config), null);
  assert.equal(leggiComandoAlexa("che ore sono", config), null);
});

test("frase non in elenco: rifiutata, salvo modalità libera", () => {
  const r = leggiComandoAlexa("dì ad Alexa di aprire il portone", config);
  assert.equal(r.tipo, "alexa-sconosciuta");
  assert.equal(r.richiesta, "aprire il portone");
  const libero = leggiComandoAlexa("dì ad Alexa di aprire il portone", { ...config, libero: true });
  assert.equal(libero.tipo, "alexa");
  assert.equal(libero.origine, "libero");
  assert.equal(libero.comando, "aprire il portone");
});

test("se parli direttamente ad Alexa Jarvis non ripete il comando", () => {
  assert.equal(leggiComandoAlexa("Alexa, accendi le luci del salotto", config).tipo, "per-alexa");
  assert.equal(leggiComandoAlexa("ehi alexa che tempo fa", config).tipo, "per-alexa");
  assert.equal(leggiComandoAlexa("Alexander ha chiamato", config), null);
});

test("accenti e punteggiatura non contano", () => {
  assert.equal(leggiComandoAlexa("Dì ad Alexa: spegni tutto!", config)?.comando, "spegni tutte le luci");
});

test("configurazione: controlli e pulizia", () => {
  const ok = leggiConfigurazioneAlexa(JSON.stringify({ libero: true, comandi: [{ quando: "luci", alexa: "accendi\nle luci", risposta: "ok" }, { quando: ["x"] }] }));
  assert.equal(ok.libero, true);
  assert.equal(ok.comandi.length, 1);
  assert.deepEqual(ok.comandi[0].quando, ["luci"]);
  assert.equal(ok.comandi[0].alexa, "accendi le luci");
  assert.equal(ok.errori.length, 1);
  assert.match(leggiConfigurazioneAlexa("{rotto").errori[0], /JSON/);
  assert.equal(leggiConfigurazioneAlexa('{"libero":"si","comandi":[]}').libero, false); // solo true vero
});
