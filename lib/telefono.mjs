// ============================================================================
// lib/telefono.mjs — Telefonare con il TUO telefono (iPhone o Android)
// ============================================================================
// Jarvis non ha una linea telefonica: dice al tuo telefono di chiamare, e il telefono
// resta il vero apparecchio (SIM, numero, rubrica). Come si arriva al telefono dipende
// dal computer, quindi ci sono più "collegamenti" (backend) con la stessa forma:
//
//   mac       iPhone → il Mac inoltra le chiamate tramite l'iPhone (funzione Apple
//             «Chiamate su altri dispositivi»). Si avvia con un indirizzo `tel:`.
//   ofono     Linux → il telefono è collegato via Bluetooth come "vivavoce auto"
//             (profilo HFP) e si comanda con oFono, tramite il programma `busctl`.
//   simulato  Nessun telefono: serve a provare tutto il resto (finestra, silenzio dei
//             comandi, fine chiamata) senza chiamare davvero.
//   nessuno   Niente collegamento: Jarvis lo dice a voce.
//
// Ogni backend offre: `disponibile()`, `chiama(numero)`, `termina()`, `stato()`.
// `stato()` risponde "composizione", "attiva", "terminata" oppure `null` se non si può sapere
// (succede sul Mac: in quel caso la chiamata si chiude dal pulsante TERMINA).
//
// ATTENZIONE: i backend `mac` e `ofono` NON sono stati provati su un telefono vero (chi li
// ha scritti non aveva un Mac, un iPhone né un adattatore Bluetooth sotto mano). Per
// controllare cosa manca sul tuo computer: `npm run telefono:diagnosi`.
// ============================================================================
import { execFile } from "node:child_process";

/** Esegue un programma senza shell e restituisce {ok, out, err}. Non lancia mai errori. */
export function esegui(cmd, args = [], { timeout = 10000 } = {}) {
  return new Promise((risolvi) => {
    try {
      execFile(cmd, args, { timeout, maxBuffer: 5 * 1024 * 1024 }, (errore, out, err) =>
        risolvi({ ok: !errore, out: String(out || ""), err: String(err || errore?.message || "") })
      );
    } catch (e) {
      risolvi({ ok: false, out: "", err: String(e.message || e) });
    }
  });
}

const numeroSicuro = (n) => /^\+?\d{6,15}$/.test(String(n || ""));

// ---------------------------------------------------------------- oFono (Linux)
/** busctl --json=short stampa i valori D-Bus come {"type":"s","data":"x"}: qui si tolgono gli involucri. */
function sviluppa(v) {
  if (v && typeof v === "object" && !Array.isArray(v) && "type" in v && "data" in v && Object.keys(v).length === 2) return sviluppa(v.data);
  if (Array.isArray(v)) return v.map(sviluppa);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sviluppa(x)]));
  return v;
}

/** Legge la risposta di `GetModems` o `GetCalls`: elenco di { percorso, proprieta }. */
export function leggiOggettiOfono(testoJson) {
  try {
    const dati = sviluppa(JSON.parse(testoJson)); // il primo livello {type, data} si toglie da solo
    const lista = Array.isArray(dati?.[0]) ? dati[0] : [];
    return lista
      .filter((x) => Array.isArray(x) && typeof x[0] === "string" && x[0].startsWith("/"))
      .map(([percorso, proprieta]) => ({ percorso, proprieta: proprieta && typeof proprieta === "object" ? proprieta : {} }));
  } catch {
    return [];
  }
}

/** Sceglie il modem oFono che rappresenta il telefono Bluetooth collegato (tipo "hfp", acceso). */
export function scegliModem(modem) {
  const hfp = modem.filter((m) => /^hfp$/i.test(String(m.proprieta.Type || "")) || /\/hfp\//.test(m.percorso));
  return hfp.find((m) => m.proprieta.Online === true) || hfp.find((m) => m.proprieta.Powered === true) || hfp[0] || null;
}

/** Traduce gli stati di una chiamata oFono nei nostri tre. */
export function statoDaChiamate(chiamate) {
  if (!chiamate.length) return "terminata";
  const stati = chiamate.map((c) => String(c.proprieta.State || "").toLowerCase());
  if (stati.includes("active")) return "attiva";
  if (stati.every((s) => s === "disconnected")) return "terminata";
  return "composizione"; // dialing, alerting, incoming, waiting, held…
}

export function creaBackendOfono({ eseguiFn = esegui } = {}) {
  const busctl = (...a) => eseguiFn("busctl", ["--system", "--json=short", ...a]);
  const modemCorrente = async () => {
    const r = await busctl("call", "org.ofono", "/", "org.ofono.Manager", "GetModems");
    return r.ok ? scegliModem(leggiOggettiOfono(r.out)) : null;
  };
  return {
    nome: "ofono",
    async disponibile() {
      const r = await eseguiFn("busctl", ["--version"]);
      if (!r.ok) return { ok: false, motivo: "Manca il programma busctl (fa parte di systemd)." };
      const m = await modemCorrente();
      if (!m) return { ok: false, motivo: "Il telefono non risulta collegato via Bluetooth a oFono." };
      if (m.proprieta.Online === false) return { ok: false, motivo: "Il telefono è associato ma non connesso." };
      return { ok: true };
    },
    async chiama(numero) {
      if (!numeroSicuro(numero)) throw new Error("numero non valido");
      const m = await modemCorrente();
      if (!m) throw new Error("telefono non collegato");
      const r = await busctl("call", "org.ofono", m.percorso, "org.ofono.VoiceCallManager", "Dial", "ss", numero, "");
      if (!r.ok) throw new Error(`oFono: ${r.err.trim().slice(0, 160)}`);
    },
    async termina() {
      const m = await modemCorrente();
      if (!m) return;
      await busctl("call", "org.ofono", m.percorso, "org.ofono.VoiceCallManager", "HangupAll");
    },
    async stato() {
      const m = await modemCorrente();
      if (!m) return "terminata";
      const r = await busctl("call", "org.ofono", m.percorso, "org.ofono.VoiceCallManager", "GetCalls");
      return r.ok ? statoDaChiamate(leggiOggettiOfono(r.out)) : null;
    },
  };
}

// ---------------------------------------------------------------- Mac + iPhone
// Script per premere il pulsante di fine chiamata nell'app Telefono/FaceTime del Mac.
// Richiede il permesso «Accessibilità» per il programma da cui parte Jarvis (Terminale).
const SCRIPT_TERMINA_MAC = `
tell application "System Events"
  repeat with nomeApp in {"Phone", "Telefono", "FaceTime"}
    if exists process nomeApp then
      tell process nomeApp
        repeat with f in windows
          try
            repeat with b in (every button of f)
              set etichetta to ""
              try
                set etichetta to (description of b) & " " & (title of b) & " " & (name of b)
              end try
              if etichetta contains "End" or etichetta contains "Termina" or etichetta contains "Fine" or etichetta contains "Riaggancia" or etichetta contains "Hang" then
                click b
                return "ok"
              end if
            end repeat
          end try
        end repeat
      end tell
    end if
  end repeat
  return "non trovato"
end tell`;

export function creaBackendMac({ eseguiFn = esegui, piattaforma = process.platform, confermaInvio = process.env.JARVIS_PHONE_CONFERMA === "1" } = {}) {
  return {
    nome: "mac",
    async disponibile() {
      if (piattaforma !== "darwin") return { ok: false, motivo: "Questo collegamento funziona solo su un Mac." };
      return { ok: true }; // il Mac non permette di sapere se l'iPhone è raggiungibile prima di chiamare
    },
    async chiama(numero) {
      if (!numeroSicuro(numero)) throw new Error("numero non valido");
      const r = await eseguiFn("open", [`tel:${numero}`]);
      if (!r.ok) throw new Error(`open: ${r.err.trim().slice(0, 160)}`);
      // Alcune versioni di macOS mostrano il numero e aspettano un clic su «Chiama».
      // Con JARVIS_PHONE_CONFERMA=1 si preme Invio al posto tuo (serve il permesso Accessibilità).
      if (confermaInvio) {
        await new Promise((ok) => setTimeout(ok, 1500));
        await eseguiFn("osascript", ["-e", 'tell application "System Events" to key code 36']);
      }
    },
    async termina() {
      const r = await eseguiFn("osascript", ["-e", SCRIPT_TERMINA_MAC], { timeout: 8000 });
      if (!r.ok || !/ok/.test(r.out)) throw new Error("non riesco a premere «Termina»: chiudi la chiamata dal Mac o dall'iPhone");
    },
    async stato() {
      return null; // macOS non offre un modo semplice per saperlo: si chiude con il pulsante TERMINA
    },
  };
}

// ---------------------------------------------------------------- simulato
export function creaBackendSimulato({ ora = Date.now, secondiPrimaDiRisposta = 2 } = {}) {
  let inizio = 0;
  let terminata = true;
  return {
    nome: "simulato",
    async disponibile() {
      return { ok: true };
    },
    async chiama(numero) {
      if (!numeroSicuro(numero)) throw new Error("numero non valido");
      inizio = ora();
      terminata = false;
    },
    async termina() {
      terminata = true;
    },
    async stato() {
      if (terminata) return "terminata";
      return ora() - inizio < secondiPrimaDiRisposta * 1000 ? "composizione" : "attiva";
    },
  };
}

export const backendNessuno = {
  nome: "nessuno",
  async disponibile() {
    return { ok: false, motivo: "Nessun telefono collegato: vedi ARCHITECTURE.md, sezione Telefono." };
  },
  async chiama() {
    throw new Error("nessun telefono collegato");
  },
  async termina() {},
  async stato() {
    return "terminata";
  },
};

/**
 * Sceglie il collegamento giusto. `scelta`: "auto" | "mac" | "ofono" | "simulato" | "nessuno".
 * In "auto": Mac → iPhone; Linux → oFono; altro → nessuno.
 */
export function creaBackend(scelta = "auto", piattaforma = process.platform) {
  const s = String(scelta || "auto").toLowerCase();
  if (s === "mac") return creaBackendMac();
  if (s === "ofono") return creaBackendOfono();
  if (s === "simulato") return creaBackendSimulato();
  if (s === "nessuno") return backendNessuno;
  if (piattaforma === "darwin") return creaBackendMac();
  if (piattaforma === "linux") return creaBackendOfono();
  return backendNessuno;
}

// ---------------------------------------------------------------- stato della chiamata
/**
 * Tiene il conto della chiamata in corso (una sola alla volta) sopra a un backend.
 * @param {object} backend
 * @param {{ora?: () => number}} [opz]
 */
export function creaTelefono(backend, { ora = Date.now } = {}) {
  let c = { attiva: false, nome: "", numero: "", inizio: 0, fase: "inattiva" };
  const pubblico = (extra = {}) => ({
    attiva: c.attiva,
    nome: c.nome,
    numero: c.numero,
    fase: c.fase,
    secondi: c.attiva ? Math.max(0, Math.round((ora() - c.inizio) / 1000)) : 0,
    backend: backend.nome,
    ...extra,
  });
  return {
    backend,
    async disponibile() {
      return backend.disponibile();
    },
    async chiama(nome, numero) {
      if (c.attiva) throw new Error("c'è già una chiamata in corso");
      await backend.chiama(numero);
      c = { attiva: true, nome, numero, inizio: ora(), fase: "composizione" };
      return pubblico();
    },
    async stato() {
      if (!c.attiva) return pubblico();
      let s = null;
      try {
        s = await backend.stato();
      } catch {
        s = null;
      }
      if (s === "terminata") {
        const finale = pubblico({ fase: "terminata", attiva: false });
        c = { ...c, attiva: false, fase: "terminata" };
        return finale;
      }
      if (s === "composizione" || s === "attiva") c.fase = s;
      else c.fase = "sconosciuta"; // il backend non sa dirlo (Mac)
      return pubblico();
    },
    async termina() {
      let errore = "";
      try {
        await backend.termina();
      } catch (e) {
        errore = e.message || String(e);
      }
      const finale = pubblico({ fase: "terminata", attiva: false, errore });
      c = { ...c, attiva: false, fase: "terminata" };
      return finale;
    },
  };
}

// ---------------------------------------------------------------- Contatti del Mac (facoltativo)
/**
 * Legge la rubrica dell'app Contatti del Mac (la stessa dell'iPhone, se sincronizzata con iCloud).
 * La prima volta macOS chiede il permesso «Contatti». Può metterci qualche secondo.
 * @returns {Promise<{nome:string, numeri:{tipo:string,numero:string}[]}[]>}
 */
export async function leggiContattiMac({ eseguiFn = esegui, normalizza } = {}) {
  const js = `
    const C = Application("Contacts");
    const nomi = C.people.name();
    const valori = C.people.phones.value();
    const etichette = C.people.phones.label();
    JSON.stringify(nomi.map((n, i) => ({ n, t: (valori[i] || []).map((v, j) => ({ l: (etichette[i] || [])[j] || "", v })) })));`;
  const r = await eseguiFn("osascript", ["-l", "JavaScript", "-e", js], { timeout: 60000 });
  if (!r.ok) throw new Error(r.err.trim().slice(0, 200) || "Contatti non leggibili");
  const dati = JSON.parse(r.out.trim());
  const tipo = (l) => (/mobile|iphone|cell/i.test(l) ? "cellulare" : /home|casa/i.test(l) ? "casa" : /work|lavoro/i.test(l) ? "lavoro" : "altro");
  return dati
    .map((p) => ({
      nome: String(p.n || "").trim(),
      numeri: (p.t || []).map((x) => ({ tipo: tipo(x.l), numero: normalizza(x.v) })).filter((x) => x.numero),
    }))
    .filter((p) => p.nome && p.numeri.length);
}

// ---------------------------------------------------------------- Diagnosi
/** Controlla cosa manca per telefonare e lo spiega in italiano semplice. */
export async function diagnosi(scelta = "auto", { piattaforma = process.platform, eseguiFn = esegui } = {}) {
  const righe = [];
  const ok = (t) => righe.push(`  ✓ ${t}`);
  const no = (t, come) => righe.push(`  ✗ ${t}${come ? `\n      → ${come}` : ""}`);
  const backend = creaBackend(scelta, piattaforma);
  righe.push(`Collegamento scelto: ${backend.nome} (computer: ${piattaforma})`);

  if (backend.nome === "mac") {
    if (piattaforma !== "darwin") no("Questo non è un Mac.", "Usa JARVIS_PHONE=ofono (Linux) o simulato.");
    else {
      ok("Sei su un Mac.");
      (await eseguiFn("osascript", ["-e", "return 1"])).ok ? ok("osascript disponibile.") : no("osascript non risponde.");
      righe.push("  • Da controllare a mano:");
      righe.push("      – iPhone e Mac con lo stesso Apple Account, sulla stessa rete Wi-Fi;");
      righe.push("      – sull'iPhone: Impostazioni → Telefono → Chiamate su altri dispositivi → attiva il Mac;");
      righe.push("      – sul Mac: app FaceTime/Telefono → Impostazioni → «Chiamate da iPhone» attivo;");
      righe.push("      – prova a mano: nel Terminale scrivi  open tel:+39…  e guarda se parte la chiamata.");
      const c = await eseguiFn("osascript", ["-l", "JavaScript", "-e", 'Application("Contacts").people.name().length'], { timeout: 30000 });
      c.ok ? ok(`Contatti del Mac leggibili (${c.out.trim()} persone).`) : no("Contatti del Mac non leggibili.", "Impostazioni di Sistema → Privacy → Contatti: consenti al Terminale (o a node).");
      const s = await eseguiFn("osascript", ["-e", 'tell application "System Events" to return exists process "Finder"']);
      s.ok ? ok("Permesso Accessibilità presente (serve per premere «Termina»).") : no("Permesso Accessibilità mancante.", "Impostazioni di Sistema → Privacy → Accessibilità: consenti il Terminale.");
    }
  } else if (backend.nome === "ofono") {
    const b = await eseguiFn("busctl", ["--version"]);
    b.ok ? ok("busctl presente.") : no("Manca busctl.", "Fa parte di systemd: installa il pacchetto systemd.");
    const lista = await eseguiFn("busctl", ["--system", "list", "--no-pager"]);
    if (lista.ok && /org\.ofono/.test(lista.out)) ok("Il servizio oFono è in funzione.");
    else no("oFono non è in funzione.", "Installa e avvia:  sudo apt install ofono  &&  sudo systemctl enable --now ofono");
    const d = await backend.disponibile();
    d.ok ? ok("Telefono Bluetooth collegato (profilo vivavoce).") : no(d.motivo, "Associa il telefono:  bluetoothctl → scan on → pair <indirizzo> → trust <indirizzo> → connect <indirizzo>; sull'iPhone consenti «Vivavoce».");
    righe.push("  • Audio della chiamata: il microfono e le casse del computer devono passare dal telefono (PipeWire con backend oFono:");
    righe.push("    bluez5.hfphsp-backend = ofono). Se dopo la chiamata non si sente nulla, è questo il passaggio da sistemare.");
  } else if (backend.nome === "simulato") {
    ok("Modalità di prova: nessuna chiamata vera.");
  } else {
    no("Nessun collegamento telefonico per questo computer.");
  }
  return righe.join("\n");
}
