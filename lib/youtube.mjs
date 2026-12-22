// ============================================================================
// lib/youtube.mjs — Cerca un video su YouTube e restituisce i risultati migliori
// ============================================================================
// YouTube permette di incorporare un video in una pagina (iframe) ma NON di cercarlo
// senza una chiave. Qui ci sono due strade, scelte dal server:
//
//   1. con la chiave gratuita `YOUTUBE_API_KEY` (data/secrets.json o variabile d'ambiente):
//      l'API ufficiale, stabile, che sceglie solo video INCORPORABILI;
//   2. senza chiave: si legge la pagina dei risultati di YouTube e se ne estraggono i
//      video. Funziona, ma YouTube può cambiare la pagina senza avviso: in quel caso la
//      riproduzione smette di trovare risultati e va aggiornato `estraiRisultati`.
//
// Le funzioni "pure" (estrazione, ordinamento) si provano con tests/youtube.test.mjs.
// ============================================================================

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/** Estrae l'oggetto JSON che segue `marker =` dentro la pagina (conta le graffe, ignora le stringhe). */
function estraiJson(html, marker) {
  const i = html.indexOf(marker);
  if (i < 0) return null;
  const inizio = html.indexOf("{", i);
  if (inizio < 0) return null;
  let livello = 0;
  let inStringa = false;
  let escape = false;
  for (let k = inizio; k < html.length; k++) {
    const c = html[k];
    if (inStringa) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inStringa = false;
      continue;
    }
    if (c === '"') inStringa = true;
    else if (c === "{") livello++;
    else if (c === "}" && --livello === 0) {
      try {
        return JSON.parse(html.slice(inizio, k + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

const testoDi = (x) => (x?.simpleText ?? x?.runs?.map((r) => r.text).join("") ?? "").toString();

/** "3:45" → 225, "1:02:10" → 3730, vuoto → null. */
export function secondiDa(testo) {
  const m = /^(\d+)(?::(\d{1,2}))?(?::(\d{1,2}))?$/.exec(String(testo || "").trim());
  if (!m) return null;
  const parti = [m[1], m[2], m[3]].filter((x) => x !== undefined).map(Number);
  return parti.reduce((tot, n) => tot * 60 + n, 0);
}

/**
 * Cerca in tutto l'albero JSON i "videoRenderer" (i risultati video) e li riduce a
 * { id, title, channel, secondi }. Salta le dirette (non hanno durata) e i duplicati.
 * @param {string} html - La pagina dei risultati di YouTube.
 * @returns {{id:string,title:string,channel:string,secondi:number|null}[]}
 */
export function estraiRisultati(html) {
  const dati = estraiJson(String(html || ""), "ytInitialData");
  if (!dati) return [];
  const visti = new Set();
  const out = [];
  const visita = (nodo, profondita = 0) => {
    if (!nodo || typeof nodo !== "object" || profondita > 40) return;
    if (Array.isArray(nodo)) return nodo.forEach((x) => visita(x, profondita + 1));
    const v = nodo.videoRenderer;
    if (v?.videoId && !visti.has(v.videoId)) {
      const secondi = secondiDa(testoDi(v.lengthText));
      const diretta = secondi === null || /LIVE/i.test(JSON.stringify(v.badges || ""));
      if (!diretta && /^[\w-]{11}$/.test(v.videoId)) {
        visti.add(v.videoId);
        out.push({
          id: v.videoId,
          title: testoDi(v.title).trim() || "Senza titolo",
          channel: testoDi(v.ownerText || v.longBylineText).trim(),
          secondi,
        });
      }
    }
    for (const k of Object.keys(nodo)) if (k !== "videoRenderer") visita(nodo[k], profondita + 1);
  };
  visita(dati);
  return out;
}

const PAROLE_SCARTO = /karaoke|\bcover\b|reaction|tutorial|nightcore|slowed|sped up|8d audio|piano version|instrumental version/i;

/**
 * Riordina i risultati mettendo davanti il più "giusto" per una richiesta musicale:
 * l'ordine di YouTube resta la base, ma si scartano in coda cover, karaoke, reaction,
 * video troppo brevi o lunghissimi, e si premiano i canali ufficiali e i titoli che
 * contengono tutte le parole chieste.
 * @param {string} richiesta
 * @param {{id:string,title:string,channel:string,secondi:number|null}[]} lista
 * @returns {typeof lista} Al massimo 6 risultati.
 */
export function ordinaCandidati(richiesta, lista) {
  const parole = String(richiesta || "").toLowerCase().split(/\s+/).filter((p) => p.length > 2);
  const vuoleLungo = /live|concerto|ore\b|hour|mix|documentario|film|podcast|intervista|lezione|audiolibro|playlist/i.test(richiesta);
  return (lista || [])
    .map((v, indice) => {
      const testo = `${v.title} ${v.channel}`.toLowerCase();
      let punti = indice;
      if (PAROLE_SCARTO.test(v.title) && !PAROLE_SCARTO.test(richiesta)) punti += 6;
      if (v.secondi !== null && v.secondi < 45) punti += 4;
      if (v.secondi !== null && v.secondi > 25 * 60 && !vuoleLungo) punti += 3;
      if (/vevo|- topic|official|ufficiale/i.test(v.channel)) punti -= 1.5;
      if (parole.length && parole.every((p) => testo.includes(p))) punti -= 2;
      return { v, punti };
    })
    .sort((a, b) => a.punti - b.punti)
    .map((x) => x.v)
    .slice(0, 6);
}

const entita = (t) =>
  String(t || "").replace(/&(#39|quot|amp|lt|gt);/g, (_, e) => ({ "#39": "'", quot: '"', amp: "&", lt: "<", gt: ">" })[e]);

/**
 * Cerca i video per una richiesta.
 * @param {string} richiesta - Es. "Bohemian Rhapsody Queen".
 * @param {{ apiKey?: string, fetchFn?: typeof fetch }} [opz] - `fetchFn` si può sostituire nei test.
 * @returns {Promise<{id:string,title:string,channel:string,secondi:number|null}[]>}
 */
export async function cercaVideo(richiesta, { apiKey = "", fetchFn = fetch } = {}) {
  const q = String(richiesta || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!q) return [];

  if (apiKey) {
    try {
      const url =
        "https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=8" +
        `&q=${encodeURIComponent(q)}&key=${encodeURIComponent(apiKey)}`;
      const r = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const d = await r.json();
        const lista = (d.items || [])
          .filter((x) => x?.id?.videoId && x.snippet?.liveBroadcastContent !== "live")
          .map((x) => ({ id: x.id.videoId, title: entita(x.snippet?.title), channel: entita(x.snippet?.channelTitle), secondi: null }));
        if (lista.length) return ordinaCandidati(q, lista);
      }
    } catch {
      // se l'API ufficiale non risponde si prova la strada senza chiave
    }
  }

  const r = await fetchFn(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=it&gl=IT`, {
    headers: { "User-Agent": UA, "Accept-Language": "it-IT,it;q=0.9", Cookie: "CONSENT=YES+cb; SOCS=CAI" },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`YouTube ${r.status}`);
  return ordinaCandidati(q, estraiRisultati(await r.text()));
}
