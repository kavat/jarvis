// ============================================================================
// lib/alexa.mjs — Controllo del file data/alexa.json (le frasi che Jarvis può girare ad Alexa)
// ============================================================================
// Il file lo scrive l'utente a mano: qui si controlla che sia fatto bene e si ripulisce
// (lunghezze massime, niente caratteri di controllo), così la pagina riceve solo dati sicuri.
// ============================================================================

const MAX_COMANDI = 200;
const MAX_TESTO = 120;

const pulisci = (v, max = MAX_TESTO) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * @param {string} testoJson - contenuto di data/alexa.json
 * @returns {{libero:boolean, comandi:Array<{quando:string[], alexa:string, risposta:string}>, errori:string[]}}
 */
export function leggiConfigurazioneAlexa(testoJson) {
  const out = { libero: false, metodo: "homeassistant", echo: "", comandi: [], errori: [] };
  let dati;
  try {
    dati = JSON.parse(String(testoJson || "").replace(/^\uFEFF/, ""));
  } catch (e) {
    out.errori.push(`data/alexa.json non è un JSON valido: ${e.message}`);
    return out;
  }
  if (!dati || typeof dati !== "object" || Array.isArray(dati)) {
    out.errori.push("data/alexa.json deve contenere un oggetto { \"comandi\": [...] }.");
    return out;
  }
  out.libero = dati.libero === true;
  // metodo: «homeassistant» (di serie: Home Assistant manda il comando ad Alexa dietro le quinte)
  //         «voce» (Jarvis dice ad alta voce «Alexa, …» vicino a un Echo)
  if (dati.metodo === "voce") out.metodo = "voce";
  else if (dati.metodo !== undefined && dati.metodo !== "homeassistant") out.errori.push('"metodo" deve essere "homeassistant" o "voce".');
  if (typeof dati.echo === "string" && dati.echo) {
    if (/^media_player\.[a-z0-9_]+$/.test(dati.echo)) out.echo = dati.echo;
    else out.errori.push('"echo" deve avere la forma media_player.nome_dell_echo.');
  }
  const lista = Array.isArray(dati.comandi) ? dati.comandi : [];
  if (!Array.isArray(dati.comandi)) out.errori.push('Manca l\'elenco "comandi".');
  lista.slice(0, MAX_COMANDI).forEach((c, i) => {
    const alexa = pulisci(c?.alexa);
    const quandoGrezzo = Array.isArray(c?.quando) ? c.quando : typeof c?.quando === "string" ? [c.quando] : [];
    const quando = quandoGrezzo.map((q) => pulisci(q)).filter(Boolean).slice(0, 20);
    if (!alexa) return out.errori.push(`Comando ${i + 1}: manca "alexa" (la frase da dire ad Alexa).`);
    out.comandi.push({ quando, alexa, risposta: pulisci(c?.risposta, 200) });
  });
  if (lista.length > MAX_COMANDI) out.errori.push(`Troppi comandi: uso i primi ${MAX_COMANDI}.`);
  return out;
}
