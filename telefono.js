// ============================================================================
// telefono.js — La chiamata in corso: finestra olografica e "modalità chiamata"
// ============================================================================
// Regole:
//  - c'è UNA sola finestra chiamata, come per il video;
//  - mentre la chiamata è in corso Jarvis NON dà retta a nessun comando (lo decide app.js
//    con `onInizio` / `onFine`): la voce sentita dal microfono è quella della telefonata;
//  - la chiamata finisce quando: si preme TERMINA (o la × della finestra), oppure il
//    telefono la chiude (il server lo rileva e la pagina se ne accorge entro ~2 secondi);
//  - sul Mac non si può sapere quando l'altro riaggancia: lì si chiude con TERMINA.
// Tutti i testi che arrivano dalla rubrica sono inseriti con textContent (mai innerHTML).
// ============================================================================

const ID_FINESTRA = "chiamata-telefono";
const CONTROLLO_MS = 2000;

function iniettaStili() {
  if (document.getElementById("jarvis-chiamata-styles")) return;
  const s = document.createElement("style");
  s.id = "jarvis-chiamata-styles";
  s.textContent = `
    .chiamata { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 14px; box-sizing: border-box; text-align: center; background: rgba(2, 12, 24, 0.55); }
    .chiamata .ch-stato { font-size: 10px; letter-spacing: 0.3em; opacity: 0.75; text-transform: uppercase; }
    .chiamata .ch-nome { font-size: 20px; font-weight: 600; letter-spacing: 0.05em; word-break: break-word; }
    .chiamata .ch-numero { font-size: 12px; opacity: 0.7; letter-spacing: 0.12em; }
    .chiamata .ch-timer { font-size: 28px; font-variant-numeric: tabular-nums; letter-spacing: 0.1em; }
    .chiamata .ch-fine { margin-top: 6px; padding: 9px 22px; border-radius: 999px; border: 1px solid rgba(255, 90, 90, 0.7); background: rgba(255, 60, 60, 0.18); color: inherit; font: inherit; font-size: 11px; letter-spacing: 0.22em; cursor: pointer; }
    .chiamata .ch-fine:hover { background: rgba(255, 60, 60, 0.38); }
    .chiamata .ch-nota { font-size: 10px; opacity: 0.55; }
  `;
  document.head.appendChild(s);
}

/** 75 → «01:15»; 3725 → «1:02:05». */
export function formattaDurata(secondi) {
  const s = Math.max(0, Math.round(secondi));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${String(m).padStart(2, "0")}:${ss}`;
}

const FASI = { composizione: "CHIAMATA IN CORSO…", attiva: "IN LINEA", sconosciuta: "CHIAMATA", terminata: "TERMINATA" };

export class ChiamataTelefono {
  /**
   * @param {object} o
   * @param {import("./window.js").HoloWindowManager} o.windows
   * @param {() => void} [o.onInizio] - La chiamata è partita: Jarvis smette di ascoltare i comandi.
   * @param {(info: {motivo: "utente"|"remoto", errore: string, durata: number, nome: string}) => void} [o.onFine]
   */
  constructor({ windows, onInizio, onFine }) {
    this.windows = windows;
    this.onInizio = onInizio;
    this.onFine = onFine;
    this.attiva = false;
    this.nome = "";
    this.inizio = 0;
    this.timer = null;
    this.controllo = null;
    this.chiudendo = false;
  }

  /** Chiede al server di chiamare, poi apre la finestra e passa in "modalità chiamata". */
  async avvia(nome, numero) {
    if (this.attiva) throw new Error("c'è già una chiamata in corso");
    const r = await fetch("/api/telefono/chiama", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome, numero }),
    });
    const dati = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(dati.error || `HTTP ${r.status}`);

    this.attiva = true;
    this.nome = nome;
    this.inizio = Date.now();
    this.apriFinestra(nome, numero, dati.backend);
    this.onInizio?.();
    this.timer = setInterval(() => this.aggiornaTimer(), 1000);
    this.controllo = setInterval(() => this.controllaStato(), CONTROLLO_MS);
  }

  apriFinestra(nome, numero, backend) {
    iniettaStili();
    const w = this.windows.create({
      id: ID_FINESTRA,
      tag: "TELEFONO",
      title: "CHIAMATA",
      media: true,
      width: 320,
      height: 270,
      x: Math.max(20, window.innerWidth - 360),
      y: 110,
      onClose: () => {
        // Chiudere la finestra equivale a riagganciare.
        if (this.attiva && !this.chiudendo) this.termina("utente");
      },
    });
    const box = document.createElement("div");
    box.className = "chiamata";
    const crea = (classe, testo) => {
      const e = document.createElement("div");
      e.className = classe;
      e.textContent = testo;
      box.appendChild(e);
      return e;
    };
    this.elStato = crea("ch-stato", FASI.composizione);
    crea("ch-nome", nome);
    crea("ch-numero", numero);
    this.elTimer = crea("ch-timer", "00:00");
    const bottone = document.createElement("button");
    bottone.type = "button";
    bottone.className = "ch-fine";
    bottone.textContent = "TERMINA CHIAMATA";
    bottone.addEventListener("click", () => this.termina("utente"));
    box.appendChild(bottone);
    if (backend === "mac") crea("ch-nota", "Sul Mac Jarvis non sa quando l'altro riaggancia: premi TERMINA.");
    w.bodyEl.appendChild(box);
  }

  aggiornaTimer() {
    if (this.elTimer) this.elTimer.textContent = formattaDurata((Date.now() - this.inizio) / 1000);
  }

  async controllaStato() {
    if (!this.attiva) return;
    try {
      const s = await (await fetch("/api/telefono/stato", { cache: "no-store" })).json();
      if (!this.attiva) return;
      if (!s.attiva) return this.fine("remoto", "");
      if (this.elStato && FASI[s.fase]) this.elStato.textContent = FASI[s.fase];
    } catch {
      // il server non risponde per un attimo: si riprova al prossimo controllo
    }
  }

  /** Riaggancia (dal telefono) e chiude la modalità chiamata. */
  async termina(motivo = "utente") {
    if (!this.attiva) return;
    let errore = "";
    try {
      const s = await (await fetch("/api/telefono/termina", { method: "POST" })).json();
      errore = s.errore || "";
    } catch (e) {
      errore = "il server non risponde";
    }
    this.fine(motivo, errore);
  }

  fine(motivo, errore) {
    if (!this.attiva) return;
    this.attiva = false;
    clearInterval(this.timer);
    clearInterval(this.controllo);
    const durata = Math.round((Date.now() - this.inizio) / 1000);
    this.chiudendo = true;
    try {
      this.windows.close(ID_FINESTRA);
    } finally {
      this.chiudendo = false;
    }
    this.elStato = this.elTimer = null;
    this.onFine?.({ motivo, errore, durata, nome: this.nome });
  }
}
