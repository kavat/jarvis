// ============================================================================
// comandidiagnostica.js — «Jarvis, esegui diagnostica» / «stato del sistema»
// ============================================================================
// Funzioni pure (si provano con tests/comandidiagnostica.test.mjs):
//  - leggiComandoDiagnostica(testo)  → true se la frase chiede la diagnostica
//  - riepilogoDiagnostica(dati, chi) → { testo, riga }: la frase da dire a voce e la riga per il pannello
// ============================================================================

const norm = (t) =>
  String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

// «esegui diagnostica», «esegui la diagnostica del sistema», «stato del sistema», «avvia / lancia / fai / apri / mostra la diagnostica»…
const DIAGNOSTICA = /^(?:jarvis )?(?:(?:esegui|avvia|lancia|fai|fammi|apri|mostra|mostrami|visualizza)\s+(?:una\s+|la\s+|l\s+)?(?:diagnostica|diagnosi)(?:\s+(?:del|di)\s+(?:sistema|jarvis))?|(?:diagnostica|diagnosi)\s+del\s+sistema|stato\s+del\s+sistema|come\s+sta\s+il\s+sistema|come\s+va\s+il\s+sistema)$/;

/** @returns {boolean} */
export function leggiComandoDiagnostica(testo) {
  return DIAGNOSTICA.test(norm(testo));
}

const vuoto = (v) => !v || /^[—–-]+$/.test(String(v).trim());
const pulito = (v) => String(v || "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * @param {object} dati
 * @param {object} [dati.pannello]  testo delle righe del pannello: stato, mic, ascolto, rec, voce, mente, rete, sentito, note
 * @param {object|null} [dati.setup]  GET /api/setup
 * @param {object|null} [dati.rete]   GET /api/net/health
 * @param {object|null} [dati.voce]   GET /api/voice/health
 * @param {object|null} [dati.agenti] GET /api/agenti
 * @param {string} [chi]  come chiamare l'utente
 * @returns {{testo:string, riga:string}}
 */
export function riepilogoDiagnostica(dati = {}, chi = "") {
  const p = dati.pannello || {};
  const setup = dati.setup, rete = dati.rete, voce = dati.voce, agenti = dati.agenti;
  const frasi = [];
  const breve = [];
  const problemi = [];

  // Stato generale
  if (!vuoto(p.stato)) frasi.push(`Stato: ${pulito(p.stato)}.`);

  // Internet
  if (rete) {
    frasi.push(rete.online ? "Internet è presente." : `Internet non è presente${rete.ollamaOnline ? ", uso il cervello locale Ollama" : " e Ollama non risponde"}.`);
    breve.push(rete.online ? "INTERNET OK" : "INTERNET ASSENTE");
    if (!rete.online) problemi.push("internet assente");
  } else if (!vuoto(p.rete)) frasi.push(`Rete: ${pulito(p.rete)}.`);

  // Cervello
  const nomiCervello = { free: "gratuito", openai: "OpenAI", ollama: "locale Ollama" };
  const cervello = rete?.activeBrain || setup?.brain;
  if (cervello) {
    let f = `Cervello attivo: ${nomiCervello[cervello] || cervello}`;
    if (!vuoto(p.mente)) f += `, ultima AI usata ${pulito(p.mente)}`;
    frasi.push(`${f}.`);
    breve.push(`CERVELLO ${String(cervello).toUpperCase()}`);
  }
  if (setup?.free) {
    const f = setup.free;
    if (!f.online) { frasi.push("FreeLLMAPI non è raggiungibile."); problemi.push("FreeLLMAPI spento"); }
    else if (!f.keyOk) { frasi.push("FreeLLMAPI è acceso ma la chiave non è valida."); problemi.push("chiave FreeLLMAPI non valida"); }
    else { frasi.push(`FreeLLMAPI funziona: ${f.ready} ${f.ready === 1 ? "intelligenza pronta" : "intelligenze pronte"}.`); breve.push(`${f.ready} AI PRONTE`); if (!f.ready) problemi.push("nessuna AI gratuita pronta"); }
  }
  if (setup?.ollama || rete) {
    const on = setup?.ollama?.online ?? rete?.ollamaOnline;
    const modelli = setup?.ollama?.models || rete?.ollamaModels || [];
    frasi.push(on ? `Ollama è acceso${modelli.length ? ` con il modello ${modelli[0]}` : ", ma senza modelli installati"}.` : "Ollama non è raggiungibile.");
  }
  if (setup?.openai === false && cervello === "openai") problemi.push("manca la chiave OpenAI");

  // Voce
  if (setup?.voiceEngine) {
    const nomi = { voicestudio: "VoiceStudio", eleven: "ElevenLabs", free: "gratuita locale" };
    let f = `Voce ${nomi[setup.voiceEngine] || setup.voiceEngine}`;
    if (setup.voiceEngine === "voicestudio") { f += setup.voiceStudioOnline ? " collegata" : " non raggiungibile"; if (!setup.voiceStudioOnline) problemi.push("VoiceStudio spento"); }
    else if (voce) f += voce.tts || voce.ok ? " attiva" : " non attiva";
    frasi.push(`${f}.`);
  }
  if (voce) {
    frasi.push(voce.whisper ? "Il riconoscimento Whisper è disponibile." : "Whisper non è disponibile: si usa il riconoscimento del browser.");
    if (voce.ok === false && !voce.tts) problemi.push("servizio vocale spento");
  }
  if (!vuoto(p.voce)) frasi.push(`Uscita audio: ${pulito(p.voce)}.`);

  // Microfono
  if (!vuoto(p.mic)) {
    const liv = /(\d+)\s*%/.exec(p.mic);
    frasi.push(liv ? `Microfono attivo, livello ${liv[1]} per cento.` : `Microfono: ${pulito(p.mic)}.`);
  }
  if (!vuoto(p.ascolto)) frasi.push(`Motore di ascolto: ${pulito(p.ascolto)}.`);
  if (!vuoto(p.rec)) frasi.push(`Registrazione: ${pulito(p.rec)}.`);

  // Calendario
  if (setup) {
    if (setup.calendar) frasi.push(setup.calendarError ? "Il calendario collegato dà un errore." : `Calendario collegato, ${setup.calendarEvents} ${setup.calendarEvents === 1 ? "impegno" : "impegni"}.`);
    if (setup.calendar && setup.calendarError) problemi.push("calendario in errore");
  }

  // Agenti
  const ag = agenti?.agenti || [];
  if (agenti && !ag.length) frasi.push("Agenti: non esistono.");
  if (ag.length) {
    const lavorano = ag.filter((a) => a.stato === "lavora").length;
    const errori = ag.filter((a) => a.stato === "errore");
    frasi.push(`Agenti: ${ag.length}, ${lavorano} al lavoro${errori.length ? `, ${errori.length} fermi per errore` : ""}.`);
    for (const a of errori.slice(0, 2)) problemi.push(`agente ${a.nome}: ${a.errore?.testo || "errore"}`);
    breve.push(`${ag.length} AGENTI`);
  } else if (agenti) breve.push("NESSUN AGENTE");

  // Note (l'ultima frase sentita resta solo nel pannello: sarebbe il comando stesso)
  if (!vuoto(p.note)) frasi.push(`Ultima nota: ${pulito(p.note)}.`);

  if (!frasi.length) return { testo: `Non sono riuscito a leggere i dati del sistema${chi ? `, ${chi}` : ""}. Controlla che il server sia acceso.`, riga: "NESSUN DATO" };
  const chiusura = problemi.length ? `Da controllare: ${problemi.join("; ")}.` : "Non vedo problemi.";
  const testo = [`Diagnostica del sistema${chi ? `, ${chi}` : ""}.`, ...frasi, chiusura].join(" ");
  return { testo, riga: [...breve, problemi.length ? `PROBLEMI: ${problemi.length}` : "TUTTO OK"].join(" · ") };
}
