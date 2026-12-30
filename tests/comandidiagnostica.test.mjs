import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiComandoDiagnostica as L, riepilogoDiagnostica as R } from "../comandidiagnostica.js";

test("le frasi della diagnostica", () => {
  for (const f of ["esegui diagnostica", "Esegui diagnostica del sistema", "stato del sistema", "Jarvis, stato del sistema", "jarvis esegui diagnostica", "jarvis esegui diagnostica del sistema", "esegui la diagnostica.", "avvia diagnostica", "mostra la diagnostica", "come sta il sistema"])
    assert.ok(L(f), f);
});

test("non scambia altre frasi per la diagnostica", () => {
  for (const f of ["stato degli agenti", "a che punto sono gli agenti", "stato del cielo", "esegui il piano", "che ore sono", "diagnostica", "il sistema solare", "ieri ho eseguito la diagnostica del motore"]) assert.ok(!L(f), f);
});

test("riepilogo completo: dati del pannello, rete, cervello, voce, agenti, problemi", () => {
  const r = R({
    pannello: { stato: "IN ASCOLTO", mic: "42% (rms 0.012)", ascolto: "BROWSER", rec: "ATTIVO", voce: "AUDIO PRONTO", mente: "GROQ · LLAMA-3.3", rete: "CONNESSIONE INTERNET PRESENTE", sentito: "che ore sono", note: "—" },
    rete: { online: true, activeBrain: "free", ollamaOnline: true, ollamaModels: ["gemma3:1b"] },
    setup: { brain: "free", free: { online: true, keyOk: true, ready: 5 }, ollama: { online: true, models: ["gemma3:1b"] }, voiceEngine: "voicestudio", voiceStudioOnline: true, calendar: true, calendarEvents: 3 },
    voce: { ok: true, tts: true, whisper: true },
    agenti: { agenti: [{ nome: "Ugo", stato: "lavora" }, { nome: "Ada", stato: "errore", errore: { testo: "l'AI non risponde" } }] },
  }, "signore");
  assert.match(r.testo, /^Diagnostica del sistema, signore\./);
  assert.match(r.testo, /Stato: in ascolto/);
  assert.match(r.testo, /Internet è presente/);
  assert.match(r.testo, /Cervello attivo: gratuito, ultima AI usata groq · llama-3\.3/);
  assert.match(r.testo, /FreeLLMAPI funziona: 5 intelligenze pronte/);
  assert.match(r.testo, /Ollama è acceso con il modello gemma3:1b/);
  assert.match(r.testo, /Voce VoiceStudio collegata/);
  assert.match(r.testo, /livello 42 per cento/);
  assert.match(r.testo, /Calendario collegato, 3 impegni/);
  assert.match(r.testo, /Agenti: 2, 1 al lavoro, 1 fermi per errore/);
  assert.doesNotMatch(r.testo, /Ultima frase sentita/); // sarebbe il comando stesso
  assert.doesNotMatch(r.testo, /Ultima nota/); // «—» = vuoto
  assert.match(r.testo, /Da controllare: agente Ada: l'AI non risponde\./);
  assert.match(r.riga, /5 AI PRONTE/);
  assert.match(r.riga, /PROBLEMI: 1/);
});

test("riepilogo con servizi spenti o dati mancanti: lo dice, non inventa", () => {
  const r = R({
    pannello: { stato: "STANDBY" },
    rete: { online: false, activeBrain: "ollama", ollamaOnline: false },
    setup: { brain: "free", free: { online: false }, ollama: { online: false, models: [] }, voiceEngine: "voicestudio", voiceStudioOnline: false },
    voce: { ok: false, tts: false, whisper: false },
  });
  assert.match(r.testo, /Internet non è presente e Ollama non risponde/);
  assert.match(r.testo, /FreeLLMAPI non è raggiungibile/);
  assert.match(r.testo, /VoiceStudio non raggiungibile/);
  assert.match(r.testo, /Whisper non è disponibile/);
  assert.match(r.testo, /Da controllare: internet assente; FreeLLMAPI spento; VoiceStudio spento; servizio vocale spento/);
  assert.match(R({ pannello: { stato: "X" }, agenti: { agenti: [] } }).testo, /Agenti: non esistono\./);
  const nulla = R({});
  assert.match(nulla.testo, /Non sono riuscito a leggere i dati/); // senza dati non si inventa nulla
  assert.doesNotMatch(nulla.testo, /Non vedo problemi/);
  assert.equal(nulla.riga, "NESSUN DATO");
});
