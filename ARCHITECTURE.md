# Architettura e Flussi Interni di J.A.R.V.I.S.

Questo documento descrive l'architettura del progetto, la responsabilità dei singoli file, la gerarchia delle priorità tra comandi locali e intelligenza artificiale, e i flussi completi (voce, validazione input, streaming LLM, sintesi audio e interazione spaziale con webcam).

## 1. Mappa dei File Principali

| File | Ambiente | Responsabilità principale |
| --- | --- | --- |
| `server.mjs` | Node.js (Backend) | Server HTTP/SSE, gestione configurazione, calendario `.ics`, memoria persistente, prompt di sistema, routing verso LLM (FreeLLMAPI, Ollama, OpenAI), esecuzione tool AI, endpoint TTS/STT. |
| `app.js` | Browser (Frontend) | Orchestratore centrale: macchina a stati (`boot`, `sleep`, `wake`, `listen`, `think`, `speak`, `paused`), validazione input, routing intenti locali vs AI, gestione streaming SSE, HUD, controlli tastiera e setup. |
| `audio.js` | Browser (Frontend) | Motore voce in uscita (`Mouth`), riconoscimento vocale con anti-eco (`Ears`), colonna sonora (`Music`), effetti sonori procedurali (`sfx`) e catena filtri Web Audio per tema `sauron`. |
| `scene.js` | Browser (Frontend) | Rendering grafico 3D/particellare (`#gl`), etichette fluttuanti (`#labels`), reattività al livello audio/microfono e cambio tema (`jarvis` / `sauron`). |
| `phrases.js` | Browser (Frontend) | Configurazione (`CONFIG`), matcher per risposte preimpostate istantanee (`matchPhrase`, `linesFor`, `staticLines`). |
| `calcolo.mjs` | Node.js (Backend) | Riconoscimento e risoluzione istantanea di espressioni matematiche (`tryCalc`, `sayNumber`) senza passare dal modello LLM. |
| `memoria.mjs` | Node.js (Backend) | Gestione della memoria persistente su `JARVIS-MEMORIA.md` (`createMemory`, `init`, `forPrompt`, `addFact`, `afterTurn`). |
| `hand.js` | Browser (Frontend) | Webcam e hand-tracking via MediaPipe (`HandTracker`), cursore olografico (`#handCursor`) e riconoscimento gesto *pinch* (pollice + indice). |
| `window.js` | Browser (Frontend) | Gestione finestre olografiche fluttuanti (`HoloWindowManager`), trascinamento via mouse o *pinch*, focus (`z-index`) e chiusura. |

## 2. Macchina a Stati (`app.js`)

Lo stato globale dell'interfaccia è governato da `mode` e aggiornato esclusivamente tramite `setMode(m)`:

* `boot`: avvio iniziale prima del click sul `#gate`.
* `sleep`: sistema in attesa della wake word (`WAKE` regex: *"jarvis"*, *"giarvis"*, ecc.).
* `wake`: primo risveglio con animazione, musica introduttiva e riproduzione del briefing iniziale.
* `listen`: microfono attivo in attesa di un comando o domanda (dopo `45s` di inattività torna in `sleep`, salvo `recMode === true`).
* `think`: elaborazione locale o attesa risposta in streaming dal server (`/api/chat/stream`).
* `speak`: riproduzione audio della risposta; `ears.mute(true)` attiva l'anti-eco.
* `paused`: microfono e musica sospesi manualmente.

## 3. Gerarchia delle Priorità (Chi risponde per primo)

Quando arriva un input vocale o da tastiera, il sistema segue una **priorità a imbuto** rigorosa: prima i controlli locali istantanei in `app.js`, poi il server AI in `server.mjs`.

```
Input Utente (Ears.onFinal / Tastiera 'T')
   │
   ▼
[handleFinal] (app.js) ──► Validazione stato, eco, duplicati, lunghezza, confidenza
   ├── Se mode === "sleep" ──► verifica regex WAKE ──► wake()
   ├── Se mode === "think" | "speak" | "wake" ──► verifica STOP (e !looksLikeEcho) ──► interrupt()
   └── Se mode === "listen" ──► process(text)
                                    │
                                    ▼
                             [handleIntent] (app.js)
                                │
   ┌────────────────────────────┴────────────────────────────┐
   ▼ (Priorità 1: Locale in app.js - 0ms latenza LLM)        ▼ (Priorità 2: Remoto/AI in server.mjs)
1. STANDBY regex ──► sleepAfterSpeech = true + speak()       [askMind] (app.js)
2. HAND_ON_CMD / HAND_OFF_CMD ──► hands.start() / stop()       │
3. CLOSE_WIN_CMD ──► windows.closeAll()                        ▼
4. OPEN_WIN_CMD ──► windows.create() + hands.start()        POST /api/chat/stream (server.mjs)
5. matchPhrase(text) (phrases.js) ──► runPhrase()              ├── tryCalc() (calcolo.mjs)
                                                               ├── Prompt di sistema + Memoria + Agenda
                                                               ├── Chiamata LLM (Free / Ollama / OpenAI)
                                                               ├── Esecuzione Tool AI (eventi, memoria, numeri)
                                                               └── Stream SSE (delta, tool, agenda, memory, stat)
```

## 4. Flusso Completo di Validazione dell'Input (Step by Step)

Prima che una richiesta venga eseguita o inviata all'AI, passa attraverso una catena di validazioni e filtri distribuiti tra `audio.js`, `app.js` e `server.mjs`:

### Step 1 — Cattura grezza e filtro audio iniziale (`audio.js`)
* **File:** `audio.js` (`Ears.startBrowser`, `Ears.startWhisper`, `Ears.sendWhisper`).
* **Cosa succede:**
  * Nel motore browser (`SpeechRecognition`), vengono raccolti i risultati (`e.results`); solo quando `res.isFinal` è `true` e `text.trim()` non è vuoto viene invocato `this.onFinal?.(text, { echo: this.muted, confidence: res[0].confidence, engine: "browser" })`.
  * Nel motore Whisper (`startWhisper` / `sendWhisper`), viene applicata una soglia dinamica sul livello RMS (`threshold = Math.max(0.018, this.noiseFloor * 3.2)`), scartando registrazioni più brevi di `450ms` o più leggere di `3000` byte prima di inviare a `POST /api/stt`.
  * Quando JARVIS parla (`mode === "speak"` o `"wake"`), `ears.mute(true)` imposta `this.muted = true` e chiama `flushBrowser()` per scartare l'audio in corso.

### Step 2 — Controllo stringa vuota e stato attivo (`app.js`)
* **File:** `app.js` (`handleFinal`).
* **Cosa succede:**
  * Se `raw.trim()` è vuoto, la richiesta viene ignorata subito.
  * Se `mode === "paused"` o `mode === "boot"`, l'input viene scartato (tranne l'attivazione manuale da UI/tastiera).
  * Se `mode === "sleep"`, viene accettata **solo** una frase che combacia con la regex `WAKE` (`/\b(jarvis|giarvis|...)\b/i`); tutto il resto viene ignorato.

### Step 3 — Anti-eco e interruzione (`app.js`)
* **File:** `app.js` (`handleFinal`, `looksLikeEcho`, `normalize`).
* **Cosa succede:**
  * Se `info.echo` è `true` oppure il sistema è in `"think"`, `"speak"` o `"wake"`, una frase viene accettata **solo** se contiene un comando di stop (`STOP` regex: *"stop"*, *"basta"*, *"fermati"*, *"zitto"*, *"silenzio"*, *"aspetta"*, *"jarvis"*) **e** `looksLikeEcho(text)` restituisce `false` (cioè meno del `50%` delle parole significative coincide con `lastSpoken`, l'ultima frase pronunciata da JARVIS).
  * L'unica eccezione è l'input da tastiera (`info.engine === "tastiera"`): se arriva mentre il sistema non è in `listen`, chiama `interrupt()` e procede con `process(text)`.

### Step 4 — Modalità registrazione (`recMode`), deduplicazione, lunghezza e confidenza (`app.js`)
* **File:** `app.js` (`handleFinal`, `normalize`).
* **Cosa succede quando `mode === "listen"`:**
  1. **Modalità registrazione (`recMode`)**: se `recMode` è attiva (tasto `J`), la frase viene accettata **solo** se contiene la wake word (`WAKE.test(text)`).
  2. **Deduplicazione temporale**: normalizza il testo (`normalize(text)` rimuove accenti, punteggiatura e spazi doppi). Se `key === lastHandled.text` ed è trascorso meno di `4000ms` (`Date.now() - lastHandled.at < 4000`), la frase viene scartata come duplicato.
  3. **Lunghezza minima e parole brevi consentite**: conta le parole (`words`). Se `text.length < 3` oppure (`words.length < 2` e non combacia con `SHORT_OK` — es. *"sì"*, *"no"*, *"ok"*, *"grazie"*, *"conferma"*, *"annulla"*, ecc. — e non contiene `WAKE`), viene scartata come rumore/frammento.
  4. **Soglia di confidenza STT**: se `info.confidence > 0 && info.confidence < 0.35 && words.length < 4`, la frase viene scartata per bassa confidenza.

### Step 5 — Pulizia della wake word e instradamento (`app.js`)
* **File:** `app.js` (`handleFinal`, `process`, `handleIntent`).
* **Cosa succede:**
  * Viene ripulito l'eventuale prefisso di invocazione (`^(ciao |ehi |hey )?(jarvis|giarvis)[,.]?\s*`) prima di passare la richiesta a `process(text)` → `handleIntent(text)`.
  * `process()` avvolge `handleIntent()` in un `try/catch`: in caso di eccezione imprevista nel client, risponde con una frase di cortesia tramite `speak(...)` e logga l'errore in `#debugError`.
  * In `handleIntent(text)`, la stringa viene ripulita dalla punteggiatura finale (`replace(/[.!?]+$/g, "").trim()`) e verificata contro i comandi locali (`STANDBY`, `HAND_ON_CMD`, `HAND_OFF_CMD`, `CLOSE_WIN_CMD`, `OPEN_WIN_CMD`) e `matchPhrase(text)` (`phrases.js`). Se nulla combacia, si passa ad `askMind(text)`.

### Step 6 — Validazione lato server, calcoli rapidi e payload LLM (`app.js` + `server.mjs` + `calcolo.mjs`)
* **File:** `app.js` (`askMind`), `server.mjs` (`POST /api/chat/stream`, `cleanHistory`, `think`, `runTool`), `calcolo.mjs` (`tryCalc`).
* **Cosa succede:**
  * `askMind()` invia `{ message, history }` tramite `POST /api/chat/stream`.
  * Sul server, `cleanHistory(h)` filtra solo i ruoli `"user"` e `"assistant"` con `content` stringa non vuota, limita agli ultimi `12` messaggi e tronca ciascun contenuto a `2000` caratteri.
  * `tryCalc(message)` (`calcolo.mjs`) intercetta eventuali operazioni matematiche dirette rispondendo subito senza chiamare un LLM.
  * Per le richieste AI, `think()` verifica la disponibilità e configurazione del cervello attivo (`free` / `ollama` / `openai`), costruisce il prompt di sistema con memoria e agenda, e valida gli argomenti dei tool (`add_event` controlla `isNaN(start)` sulla data; `delete_event` cerca corrispondenza sul titolo; `save_memory` ignora testi vuoti).
  * Se il modello o il provider restituisce un errore (quota esaurita, chiave non valida, timeout, rete), `server.mjs` intercetta l'eccezione nel blocco `POST /api/chat/stream` e invia un messaggio di errore comprensibile via SSE (`delta`) o `askMind()` gestisce l'interruzione/fallimento lato client.

## 5. Dettaglio degli Altri Flussi Principali

### Flusso A: Ascolto Vocale e Anti-Eco (`audio.js` → `app.js`)

1. `ears.start()` in `audio.js` apre lo stream microfonico con `echoCancellation`, `noiseSuppression` e `autoGainControl`.
2. Se disponibile nel browser, usa `SpeechRecognition` (`startBrowser`); in alternativa attiva il fallback con VAD (`startWhisper` → `POST /api/stt`).
3. Appena JARVIS entra in `speak` o `wake`, `setMode()` chiama `ears.mute(true)` che esegue `flushBrowser()` (`rec.abort()`) per scartare l'audio della voce stessa di JARVIS.
4. Al termine della frase, `Mouth.onIdle` in `app.js` riporta lo stato su `listen` dopo `250ms` e riapre l'ascolto.

### Flusso B: Conversazione AI e Streaming (`app.js` ↔ `server.mjs`)

1. `askMind(text)` in `app.js` avvia una `fetch("/api/chat/stream", { method: "POST" })` passando `{ message, history }` e un `AbortController` (`streamAbort`) per permettere l'interruzione vocale.
2. `server.mjs` assembla le istruzioni di sistema (`instructions(...)`) includendo:
   * personalità e stile di risposta;
   * memorie salvate;
   * impegni del calendario;
   * definizioni dei tool invocabili dal modello (`add_event`, `delete_event`, `save_memory`, `show_number`).
3. Il server invia eventi Server-Sent Events (`data: {...}\n\n`) letti dal ciclo `while ((i = raw.indexOf("\n\n")) >= 0)` in `askMind()`:
   * `brain`: informa il client su provider/modello attivo ed eventuali fallback (`showBrain`).
   * `context`: evidenzia i nodi nella scena 3D (`scene.highlight()`).
   * `tool`: aggiorna `#thinkLabel` in base allo strumento eseguito.
   * `agenda` / `memory` / `stat`: aggiornano immediatamente l'HUD laterale e i contatori animati (`revealAgenda`, `revealStat`).
   * `delta`: accumula testo in `buffer`; appena `flush()` trova fine frase (`.!?…;`), invia subito la singola frase a `speak(s)` senza attendere la fine dell'intera generazione.

### Flusso C: Sintesi Vocale e Temi (`app.js` → `audio.js` → `server.mjs`)

1. `Mouth.say(text)` in `audio.js` pulisce il markdown, mette la frase in `this.queue` e chiama `fetchAudio(clean)`.
2. `fetchAudio` legge il tema corrente tramite `window.__jarvisTheme()` (`"jarvis"` o `"sauron"`), usa una chiave di cache separata (`${theme}|${text}`) e invia `POST /api/tts` con `{ text, quality, theme }`.
3. Quando il buffer decodificato viene riprodotto in `Mouth.next()`:
   * **Tema `jarvis`**: collega `AudioBufferSourceNode` direttamente a `this.gain`.
   * **Tema `sauron`**: rallenta leggermente (`playbackRate = 0.82`) e instrada l'audio attraverso `BiquadFilterNode` (`lowshelf` + `lowpass`), `WaveShaperNode` (saturazione) e `ConvolverNode` (riverbero cupo).
4. Se `/api/tts` fallisce, `Mouth.browserSpeak()` usa `window.speechSynthesis` come fallback automatico.

### Flusso D: Controllo Gestuale e Finestre Olografiche (`hand.js` + `window.js` + `app.js`)

1. **Attivazione**: tramite tasto `H`, tasto `N` (crea finestra + avvia camera) oppure comando vocale (`OPEN_WIN_CMD` / `HAND_ON_CMD`).
2. **Tracciamento (`HandTracker.loop` in `hand.js`)**:
   * Carica `@mediapipe/tasks-vision` (`HandLandmarker`) in modalità `VIDEO`.
   * Legge la punta dell'indice (`landmarks[8]`), specchia l'asse X (`1 - indexTip.x`), applica smoothing esponenziale (`0.34`) e aggiorna `#handCursor`.
   * Calcola il rapporto tra distanza pollice-indice (`landmarks[4]`–`landmarks[8]`) e scala del palmo (`landmarks[0]`–`landmarks[9]`) con isteresi (`< 0.34` per agganciare, `>= 0.46` per rilasciare) per evitare sganci accidentali.
3. **Interazione con le finestre (`HoloWindowManager` in `window.js`)**:
   * `onMove` → `windows.handleHandMove`: se `pinching` e c'è una finestra agganciata (`this.grabbed`), aggiorna `transform: translate3d(x, y, 0)`; altrimenti evidenzia la finestra sotto il cursore (`.hand-hover`).
   * `onPinchStart` → `windows.handleHandPinchStart`: verifica `hitTest(x, y)` ordinato per `z-index` decrescente. Se il cursore è sul pulsante `×` (`onClose`), chiude la finestra; altrimenti avvia il trascinamento (`startDrag`).
   * `onPinchEnd` → `windows.handleHandPinchEnd`: rilascia la finestra (`endDrag`).

## 6. Scorciatoie da Tastiera (`app.js`)

| Tasto | Azione |
| --- | --- |
| `T` | Apre/chiude la barra di input testuale (`#typeBox`) per inviare comandi senza microfono. |
| `W` | Risveglia immediatamente JARVIS se è in stato `sleep`. |
| `H` | Attiva o disattiva webcam e riconoscimento gestuale (`hands.toggle()`). |
| `N` | Crea una nuova finestra olografica e attiva il tracciamento mani se spento. |
| `J` | Attiva/disattiva la modalità registrazione (`recMode`: risponde solo se pronunci "Jarvis" e disattiva lo standby automatico). |
| `D` | Mostra/nasconde il pannello di diagnostica (`#debug`). |
| `F` | Attiva/disattiva schermo intero. |
| `R` | Resetta la sessione corrente, svuota la cronologia e torna in `sleep`. |

## 7. Regole Pratiche per Modificare il Codice in Sicurezza

1. **Non bloccare mai `handleIntent` con chiamate lente**: se aggiungi nuovi comandi rapidi in `app.js`, falli restituire subito `speak(...)` o una funzione sincrona prima di `askMind(text)`.
2. **Attenzione ai filtri di validazione in `handleFinal`**: se aggiungi comandi vocali monosillabici o molto corti che vuoi far passare in `listen`, includili in `SHORT_OK` oppure verifica i vincoli di lunghezza/confidenza in `handleFinal`.
3. **Aggiungere un nuovo Tool all'AI (es. far aprire finestre autonomamente all'LLM)**:
   * Definisci lo schema del tool in `server.mjs` accanto a `add_event` / `show_number`.
   * Quando l'LLM invoca il tool nel backend, emetti un evento SSE dedicato (es. `send({ type: "window", title, content })`).
   * Gestisci `else if (ev.type === "window") { windows.create(...); }` nel ciclo SSE di `askMind()` in `app.js`.
4. **Cache audio TTS**: ogni volta che cambi impostazioni vocali o aggiungi parametri che alterano la voce in `audio.js`, assicurati che la chiave di `mouth.cache` includa quei parametri (come già avviene con `${theme}|${text}`) e svuota `mouth.cache = new Map()` al salvataggio del setup.
5. **Risoluzione file statici in `server.mjs`**: il server serve automaticamente i file `.js` nella root che rispettano la whitelist dei nomi file; se crei nuovi moduli nella root, usa nomi semplici minuscoli (es. `widgets.js`).