// ============================================================================
// youtube.js — Il lettore video di Jarvis (YouTube dentro una finestra olografica)
// ============================================================================
// Regole:
//  - c'è UNA sola finestra video: una nuova richiesta riusa la stessa finestra;
//  - il video si cerca sul server (/api/youtube/search) che restituisce più candidati;
//    se il primo non si può incorporare (alcuni video lo vietano), si passa al successivo;
//  - a fine video non parte nient'altro e la finestra si chiude da sola;
//  - mentre Jarvis parla il volume si abbassa, poi torna com'era;
//  - il browser può bloccare l'audio finché non c'è un gesto: in quel caso il video parte
//    senza audio e si attiva con il primo clic o tasto.
// Il lettore usa l'API ufficiale "IFrame Player" di YouTube (script caricato da youtube.com).
// ============================================================================

const ID_FINESTRA = "video-youtube";
const ERRORI_NON_INCORPORABILE = [2, 5, 100, 101, 150, 152, 153];

let promessaApi = null;
function caricaApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  promessaApi ??= new Promise((ok, no) => {
    const precedente = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      precedente?.();
      ok(window.YT);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => {
      promessaApi = null;
      no(new Error("YouTube non raggiungibile"));
    };
    document.head.appendChild(s);
    setTimeout(() => {
      if (!window.YT?.Player) {
        promessaApi = null;
        no(new Error("YouTube non risponde"));
      }
    }, 10_000);
  });
  return promessaApi;
}

export class YouTubePlayer {
  /**
   * @param {object} o
   * @param {import("./window.js").HoloWindowManager} o.windows - Gestore delle finestre.
   * @param {(testo:string)=>void} [o.onMessage] - Per avvisi brevi (es. «clicca per l'audio»).
   * @param {()=>boolean} [o.staParlando] - True se Jarvis sta parlando (volume abbassato).
   */
  constructor({ windows, onMessage, staParlando }) {
    this.windows = windows;
    this.onMessage = onMessage;
    this.staParlando = staParlando || (() => false);
    this.player = null;
    this.candidati = [];
    this.indice = 0;
    this.stato = -1; // -1 non partito, 0 finito, 1 in riproduzione, 2 in pausa, 3 caricamento
    this.volume = 100;
    this.abbassato = false;
    this.timerAutoplay = null;
  }

  /** C'è un video che suona adesso (non in pausa)? Serve a non scambiare la musica per comandi. */
  get inRiproduzione() {
    return !!this.player && (this.stato === 1 || this.stato === 3);
  }

  /** La finestra video è aperta? */
  get aperto() {
    return !!this.player;
  }

  get corrente() {
    return this.candidati[this.indice] || null;
  }

  /**
   * Riproduce il primo candidato (passando ai successivi se non si può incorporare).
   * @param {{id:string,title:string,channel:string}[]} candidati
   */
  async riproduci(candidati) {
    if (!candidati?.length) throw new Error("nessun candidato");
    this.candidati = candidati;
    this.indice = 0;
    const YT = await caricaApi();

    if (this.player) {
      this.windows.focus(ID_FINESTRA);
      this.carica();
      return;
    }

    const w = this.windows.create({
      id: ID_FINESTRA,
      tag: "VIDEO",
      title: "YOUTUBE",
      media: true,
      width: 480,
      height: 330,
      x: Math.max(20, window.innerWidth - 520),
      y: 110,
      onClose: () => this.distruggi(),
    });
    const host = document.createElement("div");
    w.bodyEl.appendChild(host);

    await new Promise((ok) => {
      this.player = new YT.Player(host, {
        width: "100%",
        height: "100%",
        videoId: this.corrente.id,
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
        events: {
          onReady: () => {
            this.applicaVolume();
            this.sorvegliaAvvio();
            ok();
          },
          onStateChange: (e) => this.suCambioStato(e.data),
          onError: (e) => this.suErrore(e.data),
        },
      });
    });
  }

  carica() {
    this.stato = 3;
    this.player.loadVideoById(this.corrente.id);
    this.sorvegliaAvvio();
  }

  /** Se dopo 3 secondi non è partito (audio bloccato dal browser), parte senza audio e si riattiva al primo gesto. */
  sorvegliaAvvio() {
    clearTimeout(this.timerAutoplay);
    this.timerAutoplay = setTimeout(() => {
      if (!this.player || this.stato === 1 || this.stato === 2) return;
      try {
        this.player.mute();
        this.player.playVideo();
      } catch {}
      this.onMessage?.("Il browser blocca l'audio: tocca un tasto o clicca una volta per attivarlo.");
      const riattiva = () => {
        try {
          this.player?.unMute();
          this.applicaVolume();
        } catch {}
      };
      window.addEventListener("pointerdown", riattiva, { once: true, capture: true });
      window.addEventListener("keydown", riattiva, { once: true, capture: true });
    }, 3000);
  }

  suCambioStato(codice) {
    this.stato = codice;
    // Fine del video: niente riproduzione automatica di altri video (si riproduce sempre UN solo video,
    // mai una playlist) e la finestra si chiude da sola.
    if (codice === 0) {
      clearTimeout(this.timerAutoplay);
      setTimeout(() => this.chiudi(), 0);
      return;
    }
    if (codice === 1) {
      clearTimeout(this.timerAutoplay);
      const titolo = this.player?.getVideoData?.().title;
      if (titolo) this.windows.setTitle(ID_FINESTRA, titolo);
      this.applicaVolume();
    }
  }

  suErrore(codice) {
    this.ultimoErrore = codice;
    if (!ERRORI_NON_INCORPORABILE.includes(codice)) return;
    if (!this.prossimo()) {
      const suggerimento = codice === 153 || codice === 152
        ? " Di solito succede quando la pagina è aperta da un indirizzo IP: prova da un nome (es. jarvis.local) o con un certificato HTTPS fidato."
        : "";
      this.onMessage?.(`Nessun risultato si può riprodurre qui (errore YouTube ${codice}).${suggerimento}`);
    }
  }

  /** Passa al risultato successivo. Restituisce false se non ce ne sono altri. */
  prossimo() {
    if (!this.player || this.indice + 1 >= this.candidati.length) return false;
    this.indice++;
    this.carica();
    return true;
  }

  pausa() {
    this.player?.pauseVideo?.();
  }

  riprendi() {
    this.player?.playVideo?.();
  }

  chiudi() {
    if (this.player) this.windows.close(ID_FINESTRA);
  }

  distruggi() {
    clearTimeout(this.timerAutoplay);
    try {
      this.player?.destroy?.();
    } catch {}
    this.player = null;
    this.stato = -1;
    this.candidati = [];
  }

  /** Alza o abbassa il volume di `delta` punti (0-100). */
  cambiaVolume(delta) {
    this.volume = Math.max(5, Math.min(100, this.volume + delta));
    this.applicaVolume();
    return this.volume;
  }

  /** Abbassa il volume mentre Jarvis parla (true) e lo ripristina dopo (false). */
  abbassa(on) {
    this.abbassato = !!on;
    this.applicaVolume();
  }

  applicaVolume() {
    try {
      const v = this.abbassato || this.staParlando() ? Math.round(this.volume * 0.22) : this.volume;
      this.player?.setVolume?.(v);
    } catch {}
  }
}
