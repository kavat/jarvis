// ============================================================================
// audio.js — Sintesi vocale (Mouth), ascolto (Ears), musica ed effetti (sfx)
// ============================================================================

export const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const master = audioCtx.createGain();
master.gain.value = 1;
master.connect(audioCtx.destination);

// Legge il tema attivo ("jarvis" o "sauron") se esposto da app.js
const currentTheme = () =>
  typeof window !== "undefined" && window.__jarvisTheme ? window.__jarvisTheme() : "jarvis";

// Crea una curva di saturazione per rendere la voce più cupa/rauca in modalità Sauron
function makeSaturationCurve(amount = 28) {
  const n = 256;
  const curve = new Float32Array(n);
  const k = typeof amount === "number" ? amount : 28;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

// Genera un impulso di riverbero scuro per la modalità Sauron
function createDarkReverbBuffer(ctx, duration = 0.65, decay = 3.2) {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * duration));
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      const white = Math.random() * 2 - 1;
      lp = lp * 0.78 + white * 0.22;
      data[i] = lp * env * 0.55;
    }
  }
  return impulse;
}

// ============================================================================
// Mouth: gestisce la coda vocale, il TTS neurale (/api/tts) e il fallback browser
// ============================================================================
export class Mouth {
  constructor({ onLevel, onSentence, onIdle, onStart, onEnd } = {}) {
    Object.assign(this, { onLevel, onSentence, onIdle, onStart, onEnd });
    this.queue = [];          // Coda di frasi da pronunciare
    this.playing = null;      // Elemento attualmente in riproduzione
    this.generation = 0;      // Contatore per annullare riproduzioni vecchie su stop()
    this.open = false;        // True se uno stream sta ancora aggiungendo frasi
    this.wasSpeaking = false; // Traccia se era già partita la voce per emettere onStart/onEnd

    this.voiceCfg = { name: "", rate: 1.0, pitch: 0.94 };

    this.analyser = audioCtx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.5;

    this.gain = audioCtx.createGain();
    // Un leggero incremento di livello aiuta le voci TTS che arrivano
    // con volume RMS basso, senza alzare indiscriminatamente musica ed effetti.
    this.gain.gain.value = 2.0;

    // Compressione più efficace: limita i picchi dopo il boost e rende
    // il parlato più uniforme, evitando che le sillabe deboli spariscano.
    const comp = audioCtx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;

    this.gain.connect(comp).connect(this.analyser);
    this.analyser.connect(master);

    this.samples = new Float32Array(this.analyser.fftSize);
    this.fakeLevel = 0;
    this.reverbImpulse = createDarkReverbBuffer(audioCtx);
    this.meter();
  }

  get busy() {
    return !!this.playing || this.queue.length > 0 || this.open;
  }

  // Salva preferenze di voce passate da app.js
  setVoice({ name = "", rate = 1.0, pitch = 0.94 } = {}) {
    this.voiceCfg = { name, rate, pitch };
  }

  // Notifica l'inizio della voce una sola volta per ciclo di riproduzione
  markStarted() {
    if (!this.wasSpeaking) {
      this.wasSpeaking = true;
      this.onStart?.();
    }
  }

  // Notifica la fine della voce quando non ci sono più frasi in coda
  markFinishedAll() {
    if (this.wasSpeaking) {
      this.wasSpeaking = false;
      this.onEnd?.();
    }
    this.onIdle?.();
  }

  // Recupera o genera l'audio di una frase (con cache in memoria per tema + testo)
  fetchAudio(text, quality = "fast") {
    this.cache ??= new Map();
    const theme = currentTheme();
    const key = `${theme}|${text}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const p = this.rawAudio(text, quality, theme);
    this.cache.set(key, p);
    p.then((b) => b || this.cache.delete(key));
    return p;
  }

  // Chiama /api/tts e decodifica il buffer audio; in caso di errore restituisce null per usare il browser
  rawAudio(text, quality, theme = currentTheme()) {
    const chiama = () =>
      fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, quality, theme }),
        signal: AbortSignal.timeout(30000), // se il server non risponde, si passa alla voce del browser
      }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`TTS ${r.status}`))));
    // Il servizio gratuito ogni tanto inciampa: un secondo tentativo evita di cambiare voce a metà discorso.
    return chiama()
      .catch(() => new Promise((ok) => setTimeout(ok, 400)).then(chiama))
      .then((buf) => audioCtx.decodeAudioData(buf))
      .catch((e) => {
        console.warn("[voice] TTS neurale non disponibile, uso la voce del browser", e);
        return null;
      });
  }

  // Precarica una lista di frasi senza riprodurle
  preload(texts) {
    return Promise.all(texts.map((t) => this.fetchAudio(t, "high")));
  }

  // Pulisce i caratteri markdown e accoda la frase
  say(text, meta = {}, audio = null) {
    const clean = text.replace(/[*_#`>\[\]()]/g, "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    this.queue.push({
      text: clean,
      meta,
      audio: audio ? Promise.resolve(audio) : this.fetchAudio(clean),
    });
    this.next();
  }

  // Estrae e riproduce la prossima frase in coda
  async next() {
    if (this.playing || !this.queue.length) {
      if (!this.playing && !this.queue.length && !this.open) {
        this.markFinishedAll();
      }
      return;
    }

    const gen = this.generation;
    const item = this.queue.shift();
    this.playing = item;
    this.markStarted();

    const buffer = await item.audio;
    if (gen !== this.generation) return;

    // Se il browser non riattiva l'audio entro 3 secondi si prosegue comunque.
    if (audioCtx.state !== "running") {
      await Promise.race([audioCtx.resume(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
    }

    if (buffer) {
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      const isSauron = currentTheme() === "sauron";
      let dur = buffer.duration;

      if (isSauron) {
        const rate = 0.82;
        src.playbackRate.value = rate;
        dur = buffer.duration / rate;

        const lowShelf = audioCtx.createBiquadFilter();
        lowShelf.type = "lowshelf";
        lowShelf.frequency.value = 190;
        lowShelf.gain.value = 9;

        const lowPass = audioCtx.createBiquadFilter();
        lowPass.type = "lowpass";
        lowPass.frequency.value = 1450;
        lowPass.Q.value = 1.1;

        const shaper = audioCtx.createWaveShaper();
        shaper.curve = makeSaturationCurve(32);
        shaper.oversample = "2x";

        const dryGain = audioCtx.createGain();
        dryGain.gain.value = 0.92;

        const convolver = audioCtx.createConvolver();
        convolver.buffer = this.reverbImpulse;

        const wetGain = audioCtx.createGain();
        wetGain.gain.value = 0.24;

        src.connect(lowShelf).connect(lowPass).connect(shaper);
        shaper.connect(dryGain).connect(this.gain);
        shaper.connect(convolver).connect(wetGain).connect(this.gain);
      } else {
        src.connect(this.gain);
      }

      item.src = src;
      this.onSentence?.(item.text, dur, item.meta);
      this.armaWatchdog(item, gen, dur * 1000 + 3000);
      src.onended = () => {
        // Si conclude solo se questa frase è ancora quella in riproduzione
        // (il "cane da guardia" potrebbe averla già chiusa).
        if (gen === this.generation && this.playing === item) this.finish();
      };
      src.start();
    } else {
      this.browserSpeak(item, gen);
    }
  }

  finish() {
    clearTimeout(this.playing?.timer);
    this.playing = null;
    this.next();
  }

  // Rete di sicurezza ("cane da guardia"): se la fine di una frase non viene mai
  // segnalata (succede con la voce del browser), dopo `ms` millisecondi si passa
  // alla frase successiva. Senza, Jarvis resterebbe bloccato su "PARLA".
  armaWatchdog(item, gen, ms) {
    clearTimeout(item.timer);
    item.timer = setTimeout(() => {
      if (gen !== this.generation || this.playing !== item) return;
      console.warn("[voice] fine frase non segnalata: passo alla successiva");
      try {
        item.src?.stop();
      } catch {}
      try {
        speechSynthesis.cancel();
      } catch {}
      this.fake = false;
      this.finish();
    }, ms);
  }

  // Fallback su sintesi vocale integrata nel browser (SpeechSynthesis)
  browserSpeak(item, gen) {
    const u = new SpeechSynthesisUtterance(item.text);
    u.lang = "it-IT";
    u.volume = 1.0;
    const isSauron = currentTheme() === "sauron";
    u.rate = isSauron ? 0.82 : Number(this.voiceCfg?.rate) || 1.02;
    u.pitch = isSauron ? 0.55 : Number(this.voiceCfg?.pitch) || 1.0;

    const voices = speechSynthesis.getVoices();
    if (this.voiceCfg?.name) {
      const exact = voices.find((v) => v.name === this.voiceCfg.name);
      if (exact) u.voice = exact;
    }
    if (!u.voice) {
      const itVoices = voices.filter((v) => v.lang.startsWith("it"));
      // La voce di riserva deve restare maschile: prima i nomi maschili noti, mai quelli femminili.
      const maschile = /diego|giuseppe|cosimo|luca|male(?!.*female)|uomo|maschi/i;
      const femminile = /alice|elsa|isabella|federica|paola|carla|silvia|female|donna/i;
      u.voice =
        itVoices.find((v) => /natural|online|neural/i.test(v.name) && maschile.test(v.name)) ||
        itVoices.find((v) => maschile.test(v.name) && !femminile.test(v.name)) ||
        itVoices.find((v) => /natural|online|neural/i.test(v.name)) ||
        itVoices.find((v) => !femminile.test(v.name) && /natural|online|neural/i.test(v.name)) ||
        itVoices.find((v) => /google/i.test(v.name)) ||
        itVoices[0] ||
        null;
    }

    const est = item.text.split(/\s+/).length / 2.6;
    this.onSentence?.(item.text, est, item.meta);
    this.fake = true;
    this.armaWatchdog(item, gen, est * 2000 + 5000);
    const done = () => {
      if (this.playing !== item) return; // frase già chiusa (dal cane da guardia o da stop)
      this.fake = false;
      if (gen === this.generation) this.finish();
    };
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  }

  // Interrompe immediatamente ogni riproduzione e svuota la coda
  stop() {
    this.generation++;
    this.queue.length = 0;
    this.open = false;
    clearTimeout(this.playing?.timer);
    try {
      this.playing?.src?.stop();
    } catch {}
    speechSynthesis.cancel();
    this.fake = false;
    this.playing = null;
    this.markFinishedAll();
  }

  // Calcola il livello audio in tempo reale (o simulato per SpeechSynthesis) e lo invia a onLevel
  meter() {
    const loop = () => {
      let level = 0;
      if (this.fake) {
        this.fakeLevel += (Math.random() * 0.9 - this.fakeLevel) * 0.25;
        level = this.fakeLevel;
      } else if (this.playing) {
        this.analyser.getFloatTimeDomainData(this.samples);
        let sum = 0;
        for (let i = 0; i < this.samples.length; i++) sum += this.samples[i] * this.samples[i];
        level = Math.min(1, Math.sqrt(sum / this.samples.length) * 4.2);
      }
      this.onLevel?.(level);
      requestAnimationFrame(loop);
    };
    loop();
  }
}

// ============================================================================
// Music: colonna sonora opzionale di sottofondo
// ============================================================================
export class Music {
  constructor(cfg) {
    this.cfg = cfg;
    this.gain = audioCtx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(master);
    this.src = null;
    this.buffer = null;
    this.ready = fetch(cfg.file)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("nessun file musica"))))
      .then((b) => audioCtx.decodeAudioData(b))
      .then((buf) => (this.buffer = buf))
      .catch(() => null);
  }

  get playing() {
    return !!this.src;
  }

  fade(volume, seconds = 0.8) {
    const t = audioCtx.currentTime;
    const g = this.gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(volume, t + seconds);
  }

  async play(volume = this.cfg.intro) {
    await this.ready;
    if (!this.buffer) return false;
    if (!this.src) {
      const src = audioCtx.createBufferSource();
      src.buffer = this.buffer;
      src.loop = this.cfg.loop !== false;
      src.loopStart = this.cfg.start || 0;
      src.loopEnd = this.buffer.duration;
      src.onended = () => {
        if (this.src === src) this.src = null;
      };
      src.connect(this.gain);
      src.start(0, this.cfg.start || 0);
      this.src = src;
    }
    this.fade(volume, 0.35);
    return true;
  }

  stop(seconds = 2.5) {
    if (!this.src) return;
    const src = this.src;
    this.src = null;
    this.fade(0, seconds);
    setTimeout(() => {
      try {
        src.stop();
      } catch {}
    }, seconds * 1000 + 100);
  }
}

// ============================================================================
// Ears: ascolto microfono con Web Speech API o fallback Whisper VAD (/api/stt)
// ============================================================================
export class Ears {
  constructor({ onFinal, onInterim, onMic, onState, onError } = {}) {
    Object.assign(this, { onFinal, onInterim, onMic, onState, onError });
    this.engine = null;
    this.muted = false;
    this.paused = false;
    this.mutedAt = 0;
    this.unmutedAt = 0;
  }

  async start(preferred = new URLSearchParams(location.search).get("stt") || "auto") {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.micLabel = this.stream.getAudioTracks()[0]?.label || "microfono";
    this.analyser = audioCtx.createAnalyser();
    this.analyser.fftSize = 1024;
    audioCtx.createMediaStreamSource(this.stream).connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.noiseFloor = 0.01;
    this.level = 0;
    this.meterLoop();

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (preferred !== "whisper" && SR) this.startBrowser(SR);
    else this.startWhisper();
  }

  meterLoop() {
    const tick = () => {
      if (this.analyser) {
        this.analyser.getFloatTimeDomainData(this.buf);
        let s = 0;
        for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
        this.rms = Math.sqrt(s / this.buf.length);
        this.level += (Math.min(1, this.rms * 9) - this.level) * 0.3;
        this.onMic?.(this.muted || this.paused ? 0 : this.level, this.rms);
      }
      requestAnimationFrame(tick);
    };
    tick();
  }

  startBrowser(SR) {
    this.engine = "browser";
    this.onState?.("BROWSER STT");
    const r = (this.rec = new SR());
    r.lang = "it-IT";
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    this.recRunning = false;
    this.browserFailures = 0;

    r.onstart = () => {
      this.recRunning = true;
      this.onState?.(this.muted ? "ECHO GUARD" : "LISTENING");
    };

    r.onresult = (e) => {
      this.browserFailures = 0;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const text = res[0].transcript.trim();
        if (res.isFinal) {
          if (text) this.onFinal?.(text, { echo: this.muted, confidence: res[0].confidence, engine: "browser" });
        } else {
          interim += text + " ";
        }
      }
      if (interim.trim()) this.onInterim?.(interim.trim(), { echo: this.muted });
    };

    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      this.onError?.(`STT browser: ${e.error}`);
      if (
        ["network", "service-not-allowed", "language-not-supported", "audio-capture"].includes(e.error) &&
        ++this.browserFailures >= 2
      ) {
        this.rec = null;
        try {
          r.abort();
        } catch {}
        this.startWhisper();
      }
    };

    r.onend = () => {
      this.recRunning = false;
      if (this.rec === r && !this.paused) setTimeout(() => this.restartBrowser(), 120);
    };

    this.restartBrowser();
  }

  restartBrowser() {
    if (!this.rec || this.recRunning || this.paused) return;
    try {
      this.rec.start();
    } catch {}
  }

  flushBrowser() {
    if (this.rec && this.recRunning) {
      try {
        this.rec.abort();
      } catch {}
    }
  }

  startWhisper() {
    this.engine = "whisper";
    this.onState?.("WHISPER VAD");
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
    let speaking = false,
      above = 0,
      below = 0,
      started = 0,
      recorder = null;

    const loop = () => {
      if (this.engine !== "whisper") return;
      const rms = this.rms || 0;
      const threshold = Math.max(0.018, this.noiseFloor * 3.2);
      if (!speaking) this.noiseFloor += (Math.min(rms, 0.05) - this.noiseFloor) * 0.02;
      const blocked = this.muted || this.paused;

      if (!speaking && !blocked) {
        above = rms > threshold ? above + 1 : 0;
        if (above >= 4) {
          speaking = true;
          below = 0;
          started = performance.now();
          const myChunks = [],
            t0 = started;
          recorder = new MediaRecorder(this.stream, { mimeType: mime });
          recorder.ondataavailable = (e) => e.data.size && myChunks.push(e.data);
          recorder.onstop = () => this.sendWhisper(new Blob(myChunks, { type: mime }), performance.now() - t0, mime);
          recorder.start();
          this.onState?.("RECORDING");
        }
      } else if (speaking) {
        below = rms < threshold * 0.75 ? below + 1 : 0;
        const dur = performance.now() - started;
        if (blocked || below > 45 || dur > 12000) {
          speaking = false;
          above = 0;
          if (blocked) recorder.onstop = null;
          try {
            recorder.stop();
          } catch {}
          this.onState?.("LISTENING");
        }
      }
      setTimeout(loop, 16);
    };
    loop();
  }

  async sendWhisper(blob, duration, mime) {
    if (duration < 450 || blob.size < 3000) return;
    try {
      const r = await fetch("/api/stt", { method: "POST", headers: { "Content-Type": mime }, body: blob });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || r.status);
      if (data.text) this.onFinal?.(data.text, { echo: this.muted, engine: "whisper" });
    } catch (e) {
      this.onError?.(`Whisper: ${e.message || e}`);
    }
  }

  mute(on) {
    if (this.muted === on) return;
    this.muted = on;
    if (on) this.mutedAt = performance.now();
    else this.unmutedAt = performance.now();
    if (this.engine === "browser") this.flushBrowser();
    this.onState?.(on ? "ECHO GUARD" : "LISTENING");
  }

  pause() {
    this.paused = true;
    if (this.rec) {
      try {
        this.rec.abort();
      } catch {}
    }
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = false));
  }

  resume() {
    this.paused = false;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = true));
    this.restartBrowser();
  }
}

// ============================================================================
// Effetti sonori sintetizzati (sfx)
// ============================================================================
function noiseBuffer(seconds) {
  const b = audioCtx.createBuffer(1, audioCtx.sampleRate * seconds, audioCtx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

export const sfx = {
  wake() {
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator(),
      g = audioCtx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 1.4);
    env(g, t, 0.02, 0.9, 1.6);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 1.8);

    const n = audioCtx.createBufferSource(),
      f = audioCtx.createBiquadFilter(),
      ng = audioCtx.createGain();
    n.buffer = noiseBuffer(2.5);
    f.type = "bandpass";
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(180, t);
    f.frequency.exponentialRampToValueAtTime(5200, t + 0.9);
    f.frequency.exponentialRampToValueAtTime(900, t + 2.2);
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.22, t + 0.5);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 2.3);
    n.connect(f).connect(ng).connect(master);
    n.start(t);
    n.stop(t + 2.5);

    [523.25, 783.99, 1046.5, 1567.98].forEach((fr, i) => {
      const s = audioCtx.createOscillator(),
        sg = audioCtx.createGain();
      s.type = "sine";
      s.frequency.value = fr;
      s.detune.value = (i - 1.5) * 6;
      env(sg, t + 0.45 + i * 0.07, 0.25, 0.05 / (i + 1), 1.8);
      s.connect(sg).connect(master);
      s.start(t + 0.4);
      s.stop(t + 3);
    });
  },
  listen() {
    const t = audioCtx.currentTime;
    [1318.5, 1975.5].forEach((fr, i) => {
      const o = audioCtx.createOscillator(),
        g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.value = fr;
      env(g, t + i * 0.07, 0.008, 0.05, 0.18);
      o.connect(g).connect(master);
      o.start(t + i * 0.07);
      o.stop(t + 0.4);
    });
  },
  think() {
    const t = audioCtx.currentTime,
      o = audioCtx.createOscillator(),
      g = audioCtx.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(440, t + 0.25);
    env(g, t, 0.02, 0.03, 0.3);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.4);
  },
  sleep() {
    const t = audioCtx.currentTime;
    [987.77, 659.25, 440].forEach((fr, i) => {
      const o = audioCtx.createOscillator(),
        g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.value = fr;
      env(g, t + i * 0.11, 0.01, 0.045, 0.35);
      o.connect(g).connect(master);
      o.start(t + i * 0.11);
      o.stop(t + 0.9);
    });
  },
  tick() {
    const t = audioCtx.currentTime,
      o = audioCtx.createOscillator(),
      g = audioCtx.createGain();
    o.type = "square";
    o.frequency.value = 2400;
    env(g, t, 0.002, 0.012, 0.03);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.05);
  },
};
