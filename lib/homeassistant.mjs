// ============================================================================
// lib/homeassistant.mjs — Jarvis parla con Home Assistant (e, tramite lui, con Alexa)
// ============================================================================
// Home Assistant gira sullo stesso server (vedi deploy/standalone/install.sh --homeassistant) con
// l'integrazione «Alexa Media Player»: ogni Echo diventa un `media_player.*` a cui si può
// mandare un comando di testo, come se lo avessi detto ad Alexa.
//
// Tutto passa da `fetchFn` (iniettabile) così si prova senza rete (tests/homeassistant.test.mjs).
// Accesso: o un token «di lunga durata» (HA_TOKEN) o il refresh token ottenuto dall'avvio automatico
// (HA_REFRESH_TOKEN + HA_CLIENT_ID). Il token non viene mai mostrato né mandato al browser.
// ============================================================================

const SCADENZA_MARGINE_MS = 60_000;

/** Il client «id» di Home Assistant deve essere un indirizzo web: va bene l'indirizzo del server. */
export function clientIdPer(url) {
  return `${String(url).replace(/\/+$/, "")}/`;
}

export function creaClienteHA({ url, token = "", refreshToken = "", clientId = "", fetchFn = fetch, ora = () => Date.now() } = {}) {
  const base = String(url || "").replace(/\/+$/, "");
  let accesso = token || "";
  let scade = token ? Infinity : 0;

  async function ottieniToken() {
    if (accesso && ora() < scade - SCADENZA_MARGINE_MS) return accesso;
    if (!refreshToken || !clientId) throw new Error("Home Assistant non è collegato (manca il token).");
    const r = await fetchFn(`${base}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId }).toString(),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Home Assistant ha rifiutato l'accesso (HTTP ${r.status}): rifai il collegamento.`);
    const d = await r.json();
    accesso = d.access_token;
    scade = ora() + Number(d.expires_in || 1800) * 1000;
    return accesso;
  }

  async function chiedi(percorso, { metodo = "GET", corpo } = {}) {
    const t = await ottieniToken();
    const r = await fetchFn(`${base}${percorso}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 401) {
      accesso = ""; scade = 0; // token scaduto: al prossimo giro se ne chiede uno nuovo
      throw new Error("Home Assistant ha rifiutato il token.");
    }
    if (!r.ok) throw new Error(`Home Assistant: errore ${r.status} su ${percorso}.`);
    return r.json().catch(() => ({}));
  }

  return {
    /** Home Assistant è acceso e il token vale? */
    async stato() {
      const d = await chiedi("/api/");
      return { ok: true, messaggio: d.message || "" };
    },
    /** Elenco degli altoparlanti Alexa (Echo) che Home Assistant conosce. */
    async altoparlanti() {
      const stati = await chiedi("/api/states");
      return (Array.isArray(stati) ? stati : [])
        .filter((s) => typeof s.entity_id === "string" && s.entity_id.startsWith("media_player."))
        .map((s) => ({ entity: s.entity_id, nome: s.attributes?.friendly_name || s.entity_id, stato: s.state }));
    },
    async chiamaServizio(dominio, servizio, dati) {
      if (!/^[a-z_]+$/.test(dominio) || !/^[a-z_]+$/.test(servizio)) throw new Error("Servizio non valido.");
      return chiedi(`/api/services/${dominio}/${servizio}`, { metodo: "POST", corpo: dati });
    },
    /** Manda ad Alexa una frase come se l'avessi detta ad alta voce («accendi le luci del salotto»). */
    async comandoAlexa(entity, testo) {
      if (!/^media_player\.[a-z0-9_]+$/.test(entity)) throw new Error("Altoparlante non valido.");
      const frase = String(testo || "").replace(/^\s*alexa[\s,]+/i, "").trim(); // senza la parola «Alexa»
      if (!frase) throw new Error("Frase vuota.");
      return this.chiamaServizio("media_player", "play_media", { entity_id: entity, media_content_type: "custom", media_content_id: frase });
    },
  };
}

// ----------------------------------------------------------------------------
// Primo avvio: crea l'utente di Home Assistant, completa la configurazione iniziale e ottiene
// l'accesso per Jarvis. Usato da deploy/ha-link.mjs.
// ----------------------------------------------------------------------------
/**
 * @returns {Promise<{fatto:boolean, giaConfigurato:boolean, refreshToken?:string, clientId:string, passi:string[]}>}
 */
export async function primoAvvio({ url, clientUrl = url, utente, password, nome = "Jarvis", fetchFn = fetch }) {
  // `url` = dove si parla con Home Assistant (indirizzo interno, senza certificati);
  // `clientUrl` = l'indirizzo con cui l'utente lo apre nel browser (serve solo come «identificativo» del client).
  const base = String(url).replace(/\/+$/, "");
  const clientId = clientIdPer(clientUrl);
  const passi = [];
  const json = (m, p, corpo, intestazioni = {}) =>
    fetchFn(`${base}${p}`, { method: m, headers: { "Content-Type": "application/json", ...intestazioni }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(15000) });

  const r0 = await json("GET", "/api/onboarding");
  if (r0.status === 404) return { fatto: false, giaConfigurato: true, clientId, passi: ["Home Assistant è già configurato (nessun avvio guidato)."] };
  if (!r0.ok) throw new Error(`Home Assistant non risponde (HTTP ${r0.status}).`);
  const passiHA = await r0.json();
  const daFare = (nomePasso) => Array.isArray(passiHA) && passiHA.some((p) => p.step === nomePasso && !p.done);
  if (!daFare("user")) return { fatto: false, giaConfigurato: true, clientId, passi: ["L'utente di Home Assistant esiste già."] };

  const ru = await json("POST", "/api/onboarding/users", { client_id: clientId, name: nome, username: utente, password, language: "it" });
  if (!ru.ok) throw new Error(`Creazione utente rifiutata (HTTP ${ru.status}).`);
  const { auth_code: codice } = await ru.json();
  passi.push("utente creato");

  const rt = await fetchFn(`${base}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: codice, client_id: clientId }).toString(),
    signal: AbortSignal.timeout(15000),
  });
  if (!rt.ok) throw new Error(`Scambio del codice rifiutato (HTTP ${rt.status}).`);
  const tok = await rt.json();
  const auth = { Authorization: `Bearer ${tok.access_token}` };
  passi.push("accesso ottenuto");

  // Gli altri passi dell'avvio guidato: se uno non riesce non è grave, si chiude dal browser.
  for (const [passo, corpo] of [
    ["core_config", {}],
    ["analytics", {}],
    ["integration", { client_id: clientId, redirect_uri: `${clientId}?auth_callback=1` }],
  ]) {
    try {
      const r = await json("POST", `/api/onboarding/${passo}`, corpo, auth);
      passi.push(r.ok ? `${passo}: ok` : `${passo}: HTTP ${r.status} (da finire dal browser)`);
    } catch (e) {
      passi.push(`${passo}: ${e.message}`);
    }
  }
  return { fatto: true, giaConfigurato: false, refreshToken: tok.refresh_token, clientId, passi };
}
