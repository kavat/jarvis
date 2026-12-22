// Test di lib/configurazione.mjs: regole per salvare la configurazione.
import { test } from "node:test";
import assert from "node:assert/strict";
import { urlValido, azioneCalendario, motoreVoce, applicaModifiche } from "../lib/configurazione.mjs";

test("urlValido: accetta http e https, rifiuta il resto", () => {
  assert.equal(urlValido("http://127.0.0.1:3001/v1"), true);
  assert.equal(urlValido("https://calendar.google.com/x.ics"), true);
  assert.equal(urlValido("  https://esempio.it/a  "), true);
  for (const v of ["ftp://x.it", "javascript:alert(1)", "file:///etc/passwd", "esempio.it", "", "http://", null, 5, undefined]) {
    assert.equal(urlValido(v), false, String(v));
  }
});

test("urlValido: gli schemi ammessi si possono scegliere (webcal per i calendari)", () => {
  assert.equal(urlValido("webcal://esempio.it/c.ics"), false);
  assert.equal(urlValido("webcal://esempio.it/c.ics", ["http:", "https:", "webcal:"]), true);
});

test("azioneCalendario: un campo vuoto NON cancella il calendario", () => {
  assert.deepEqual(azioneCalendario({ calendarUrl: "" }), { tipo: "nessuna" });
  assert.deepEqual(azioneCalendario({ calendarUrl: "   " }), { tipo: "nessuna" });
  assert.deepEqual(azioneCalendario({}), { tipo: "nessuna" });
  assert.deepEqual(azioneCalendario(undefined), { tipo: "nessuna" });
});

test("azioneCalendario: collegare e scollegare sono azioni esplicite", () => {
  assert.deepEqual(azioneCalendario({ calendarUrl: " https://x.it/c.ics " }), { tipo: "collega", url: "https://x.it/c.ics" });
  assert.deepEqual(azioneCalendario({ calendarUnlink: true }), { tipo: "scollega" });
  assert.deepEqual(azioneCalendario({ calendarUnlink: "true" }), { tipo: "nessuna" }); // solo il booleano vero conta
});

test("motoreVoce: legge la scelta, e se manca non cambia nulla", () => {
  assert.equal(motoreVoce({ voiceEngine: "eleven" }), "eleven");
  assert.equal(motoreVoce({ voice: "voicestudio" }), "voicestudio");
  assert.equal(motoreVoce({ useFreeVoice: true }), "free");
  assert.equal(motoreVoce({ voiceEngine: "boh" }), null);
  assert.equal(motoreVoce({}), null);
  assert.equal(motoreVoce(undefined), null);
});

test("applicaModifiche: scrive e toglie solo ciò che le viene dato", () => {
  const segreti = { A: "1", B: "2", C: "3" };
  applicaModifiche(segreti, { set: { B: "nuovo", D: "4" }, remove: ["C"] });
  assert.deepEqual(segreti, { A: "1", B: "nuovo", D: "4" });
});

test("applicaModifiche: senza modifiche non cambia niente", () => {
  const segreti = { A: "1" };
  applicaModifiche(segreti);
  applicaModifiche(segreti, {});
  assert.deepEqual(segreti, { A: "1" });
});
