# Come funziona J.A.R.V.I.S.

> 🇬🇧 English: [ARCHITECTURE.en.md](ARCHITECTURE.en.md) — i due file dicono sempre la stessa cosa: se ne cambi uno, cambia anche l'altro.

> Guida all'architettura, scritta per chi **non ha mai programmato**.
> Ricavata leggendo il codice reale il **1 dicembre 2026**. Se codice e documento divergono, il codice ha ragione: correggi il documento.
> Per installare e usare Jarvis vedi `README.md` e `AGENTS.md`; per l'elenco di tutte le frasi che capisce vedi `COMANDI.md`. Qui spieghiamo **come è fatto dentro**.

---

## Indice

1. [Cos'è Jarvis, in due minuti](#1-cosè-jarvis-in-due-minuti)
2. [Le tre parti e i servizi esterni](#2-le-tre-parti-e-i-servizi-esterni)
3. [Mappa dei file](#3-mappa-dei-file)
4. [Piccolo glossario](#4-piccolo-glossario)
5. [Un giro completo, passo per passo](#5-un-giro-completo-passo-per-passo)
6. [Il frontend (la pagina nel browser)](#6-il-frontend-la-pagina-nel-browser)
7. [Il backend (il server Node)](#7-il-backend-il-server-node)
8. [Il servizio vocale Python](#8-il-servizio-vocale-python)
9. [Dove stanno i dati](#9-dove-stanno-i-dati)
10. [Configurazione e variabili](#10-configurazione-e-variabili)
11. [Le regole che non si rompono](#11-le-regole-che-non-si-rompono)
12. [Codice presente ma non collegato](#12-codice-presente-ma-non-collegato)
13. [Limiti e punti fragili noti](#13-limiti-e-punti-fragili-noti)
14. [Ricette: come aggiungere qualcosa](#14-ricette-come-aggiungere-qualcosa)
15. [Se qualcosa non va: dove guardare](#15-se-qualcosa-non-va-dove-guardare)
16. [Se sposti Jarvis su un server Linux](#16-se-sposti-jarvis-su-un-server-linux) — 16.1 cosa si installa · 16.2 installare · 16.3 primi accessi · 16.4 uso quotidiano · 16.5 problemi · 16.6 alternativa senza Docker

---

## 1. Cos'è Jarvis, in due minuti

Jarvis è un **assistente vocale personale** in stile Iron Man. Lo apri in una pagina del browser (Chrome o Edge), clicchi, e puoi **parlargli**: ti risponde a voce, gestisce la tua agenda, ricorda cose di te e ragiona su qualunque domanda usando un'intelligenza artificiale.

### Un'analogia: un piccolo studio con quattro persone

| Nello studio | In Jarvis | Chi lo fa |
|---|---|---|
| **Le orecchie** | ascoltano e trascrivono ciò che dici | il browser (`Ears` in `audio.js`) |
| **La bocca** | trasforma le risposte in voce | `Mouth` in `audio.js`, aiutata dal server |
| **Il centralino** | smista le richieste, tiene i fascicoli | il server (`server.mjs`) |
| **Il cervello** | capisce e risponde | un'AI esterna (FreeLLMAPI, Ollama oppure OpenAI) |
| **La segretaria** | agenda e appunti | `calendar.mjs` e `memoria.mjs` |

La cosa importante da capire: **Jarvis non è un programma solo**. Sono tre programmi che parlano tra loro, più alcuni servizi esterni.

---

## 2. Le tre parti e i servizi esterni

```
┌───────────────────────────── IL TUO COMPUTER ─────────────────────────────┐
│                                                                            │
│  ┌──────────────────────┐   HTTP    ┌──────────────────────┐   HTTP       │
│  │  1. BROWSER          │ ────────► │  2. SERVER NODE      │ ──────────┐  │
│  │  la pagina che vedi  │ ◄──────── │  server.mjs  :4173   │           │  │
│  │  app.js, audio.js,   │ (anche    │  il "centralino"     │           ▼  │
│  │  scene.js, ...       │  SSE)     └─────────┬────────────┘  ┌───────────┴┐
│  └──────────────────────┘                     │               │ 3. PYTHON  │
│       ▲                                       │ avvia e       │ voce :8765 │
│       │ microfono, webcam, altoparlanti       └─────────────► │ voice_     │
│                                                  controlla    │ service.py │
│                                                               └────────────┘
└─────────────────────────────────┬──────────────────────────────────────────┘
                                  │ internet (o rete locale)
        ┌─────────────────────────┼──────────────────────────────┐
        ▼                         ▼                              ▼
  Cervelli AI              Voci (facoltative)            Altri servizi
  · FreeLLMAPI (:3001)     · ElevenLabs                  · il tuo calendario .ics
  · Ollama (:11434)        · VoiceStudio (:3900)         · Microsoft (voce edge-tts)
  · OpenAI                                               · riconoscimento vocale del browser
```

### Le tre parti

1. **Il browser** mostra la grafica 3D, ascolta il microfono, riproduce la voce, riconosce i comandi semplici. È scritto in JavaScript, **senza fase di compilazione**: il browser carica i file così come sono.
2. **Il server Node** (`server.mjs`) è il centralino. Non ha schermo: gira in un terminale (`npm start`) e risponde alle richieste della pagina. Parla con le AI, legge il calendario, tiene la memoria, e fa partire il servizio vocale.
3. **Il servizio Python** (`voice_service.py`) fa due cose: trasforma testo in voce (`edge-tts`) e, se installato, trascrive audio in testo (Whisper). Ascolta **solo** sul computer stesso (`127.0.0.1`).

### Cosa è "locale" e cosa no (importante per la privacy)

Jarvis gira sul tuo computer, **ma non tutto resta lì**:

| Cosa esce dal computer | Verso chi |
|---|---|
| L'audio del microfono, con il riconoscimento del browser | il servizio di Google (Chrome) o Microsoft (Edge) |
| Il testo delle tue domande, l'agenda e la memoria (dentro le istruzioni) | l'AI scelta (FreeLLMAPI passa da vari fornitori; oppure OpenAI) |
| Ogni frase che Jarvis dice | Microsoft (`edge-tts`) oppure ElevenLabs, se configurato |
| Il codice e il modello per il riconoscimento delle mani | jsDelivr e Google Storage, scaricati ad ogni avvio |
| Un piccolo controllo "c'è Internet?" ogni minuto | Cloudflare e Google |

Se scegli **Ollama** come cervello e non usi voci a pagamento, le domande restano sul tuo computer, ma la voce e il microfono continuano a usare i servizi qui sopra.

---

## 3. Mappa dei file

### Cartella principale

| File | A cosa serve | Dove gira |
|---|---|---|
| `server.mjs` | Il centralino: server web, strumenti AI, voce, calendario, configurazione | Node |
| `cervello-gratis.mjs` | Collegamento a **FreeLLMAPI** (router di AI gratuite) | Node |
| `cervello-ollama.mjs` | Collegamento a **Ollama** (AI sul tuo computer) | Node |
| `memoria.mjs` | Legge e scrive la memoria in `data/JARVIS-MEMORIA.md` | Node |
| `calendar.mjs` | Legge i calendari iCal (`.ics`), anche gli eventi ripetuti | Node |
| `calcolo.mjs` | Calcolatrice: risponde ai conti senza disturbare l'AI | Node |
| `lib/scrittura.mjs` | Scritture **atomiche** dei dati (file temporaneo + rinomina), permessi riservati ai segreti, copia `.bak` se un JSON è illeggibile | Node |
| `lib/validazione.mjs` | Controlli sugli strumenti dell'AI (data, ora, durata, titolo), ricerca e **conferma a voce** prima di cancellare un impegno | Node |
| `lib/configurazione.mjs` | Regole per salvare la configurazione (indirizzi validi, calendario, voce) | Node |
| `lib/voce-locale.mjs` | Voce locale senza internet, per Mac **e** Linux: `say`, `piper` o `espeak-ng` (`npm run start:veloce`) | Node |
| `lib/youtube.mjs` | Cerca i video (API ufficiale se c'è `YOUTUBE_API_KEY`, altrimenti legge la pagina dei risultati) e li ordina | Node |
| `lib/contatti.mjs` | Legge i file vCard (.vcf), normalizza i numeri, cerca il contatto anche con pronuncia approssimata | Node |
| `lib/telefono.mjs` | Backend di chiamata (Mac / Linux oFono / simulato / nessuno), stato della chiamata, lettura Contatti del Mac | Node |
| `diagnosi-telefono.mjs` | `npm run telefono:diagnosi`: controlla se il telefono è pronto | Node |
| `deploy/compose/` (`docker-compose.yml`, `Dockerfile`, `nginx.conf`, `install.sh`, `check.sh`, `update.sh`, `backup.sh`) | **Installazione consigliata sul server**: un contenitore per nginx, Jarvis, FreeLLMAPI, Home Assistant, VoiceStudio, Ollama (vedi §16) | Docker Compose / Bash |
| `deploy/standalone/install.sh` · `update.sh` · `check.sh` · `backup.sh` · `uninstall.sh` · `stop.sh` (+ `deploy/common.sh` condiviso) | Installazione *diretta* (senza Docker) su server Linux, aggiornamento, controllo, backup, spegnimento (vedi §16.6) | Bash |
| `lib/servizi.mjs` | Link diretti (FreeLLMAPI, Home Assistant, VoiceStudio) mostrati nella pagina di configurazione | JS |
| `lib/think.mjs` | Filtri sulla risposta dell'AI: toglie i `<think>…</think>` e l'etichetta «Jarvis:» iniziale | Node |
| `lib/dataora.mjs` | Risponde subito a «che giorno è / quanti ne abbiamo / che ore sono» senza AI | Node |
| `setup.mjs` | Installazione: dipendenze e ambiente Python (`npm run setup`) | Node |
| `voice_service.py` | Voce (`edge-tts`) e trascrizione (Whisper, facoltativo) | Python |
| `index.html` | Lo scheletro della pagina: tutti i riquadri e il modulo di configurazione | Browser |
| `styles.css` | L'aspetto grafico | Browser |
| `app.js` | **Il direttore d'orchestra** del frontend | Browser |
| `audio.js` | Orecchie (`Ears`), bocca (`Mouth`), effetti sonori (`sfx`) | Browser |
| `scene.js` | La grafica 3D (l'orb di Jarvis) | Browser |
| `hand.js` | Riconoscimento delle mani con la webcam | Browser |
| `window.js` | Le finestre olografiche che si trascinano | Browser |
| `testo.js` | Funzioni pure sul testo: `stripThinkTags`, `extractSpeakableSentences`, `isGreetingOnly` | Browser |
| `interfaccia.js` | Disegno **sicuro** (senza `innerHTML`) di agenda e lista modelli | Browser |
| `youtube.js` | Lettore YouTube in **una sola** finestra olografica (IFrame Player API), passa al risultato successivo se un video non è incorporabile; **a fine video la finestra si chiude da sola e non parte nient'altro** | Browser |
| `telefono.js` | Finestra della chiamata, cronometro, TERMINA; durante la chiamata Jarvis non esegue comandi | Browser |
| `comanditelefono.js` | Capisce «chiama *contatto*» e le risposte sì/no/scelta | Browser |
| `comanditv.js` | «Modalità televisione»: con la TV accesa Jarvis risponde solo se nella frase c'è il suo nome. Si accende con «Jarvis, modalità televisione» o col pulsante **TV**, si spegne con «Jarvis, disattiva la modalità televisione» o col pulsante; la scelta resta anche dopo aver ricaricato la pagina | Browser |
| `comandidiagnostica.js` | «Esegui diagnostica» / «stato del sistema»: riconosce la frase e costruisce il riepilogo da leggere a voce con i dati del pannello D, del server e degli agenti | Browser |
| `comandiagenti.js` | Comandi vocali per la squadra di agenti («crea una squadra di 3 agenti per…», «ferma/riprendi/elimina l'agente X», «a che punto sono gli agenti») e le risposte alle loro domande | Browser |
| `agentiui.js` | Il contenuto della finestra olografica **AGENTI** (disegno sicuro, solo `textContent`) | Browser |
| `lib/agenti.mjs` | Il motore degli agenti: missioni, agenti, bacheca, domande all'utente, salvataggio su disco, ripresa dopo il riavvio | Node |
| `comandialexa.js` | Capisce «dì ad Alexa …» e sceglie quale frase girare ad Alexa (solo quelle dell'elenco, salvo modalità libera) | Browser |
| `lib/alexa.mjs` | Controlla e ripulisce `data/alexa.json` (l'elenco delle frasi per Alexa) | Node |
| `comandimedia.js` | Comandi vocali per i video: «riproduci…», pausa, riprendi, volume, prossimo, chiudi | Browser |
| `phrases.js` | Risposte rapide "di carattere" (oggi **non collegate**, vedi §12) | Browser |
| `package.json` | Nome, versione, comandi (`npm start`, `npm run setup`, `npm test`) | Node |
| `requirements.txt`, `requirements-whisper.txt` | Librerie Python (voce / Whisper) | Python |
| `README.md`, `AGENTS.md` (+ `.en.md`) | Istruzioni per l'utente e per gli assistenti AI | — |
| `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules` | Rimandi ad `AGENTS.md` per altri strumenti | — |

### Cartelle

| Cartella | Contenuto |
|---|---|
| `lib/` | Logica pura del backend, estratta da `server.mjs` perché sia provabile |
| `tests/` | Test automatici (`npm test`): un file per modulo, nessuna libreria da installare |
| `data/` | I **tuoi** dati e le chiavi. Non va mai in git né condivisa (vedi §9) |
| `assets/`, `music/` | File statici. In `music/` puoi mettere `theme.mp3` (oggi non usato, vedi §12) |
| `node_modules/` | Librerie scaricate da npm. L'unica è `three` (grafica 3D) |
| `.venv/` | Ambiente Python creato da `npm run setup` |

---

## 4. Piccolo glossario

| Parola | Significato semplice |
|---|---|
| **Frontend** | La parte che vedi e tocchi: la pagina nel browser |
| **Backend** | La parte nascosta che lavora per la pagina: il server |
| **Server** | Un programma che resta acceso e risponde alle richieste |
| **API / endpoint** | Un "indirizzo" del server a cui la pagina chiede qualcosa, per esempio `/api/tts` |
| **HTTP** | Il linguaggio con cui browser e server si scrivono |
| **JSON** | Un modo ordinato di scrivere dati come testo: `{"nome": "Mario"}` |
| **SSE (Server-Sent Events)** | Il server manda alla pagina un messaggio dopo l'altro, **mentre** li produce. Serve per far parlare Jarvis prima che la risposta sia finita |
| **Streaming** | Ricevere un pezzo alla volta invece di aspettare tutto |
| **Token / delta** | Un pezzetto di testo che l'AI produce (poche lettere). "delta" è il nome del messaggio che lo trasporta |
| **LLM / cervello** | L'intelligenza artificiale che scrive le risposte |
| **Prompt di sistema** | Le istruzioni nascoste che dicono all'AI chi è e come comportarsi (`instructions()` in `server.mjs`) |
| **Strumento (tool)** | Un'azione che l'AI può chiedere di eseguire, per esempio "aggiungi un impegno" |
| **STT** (speech-to-text) | Dalla voce al testo (le orecchie) |
| **TTS** (text-to-speech) | Dal testo alla voce (la bocca) |
| **Wake word** | La parola che sveglia Jarvis: "Jarvis" |
| **Anti-eco** | Le regole che impediscono a Jarvis di ascoltare se stesso mentre parla |
| **Whisper** | Un riconoscimento vocale che gira sul tuo computer (facoltativo) |
| **iCal / `.ics`** | Il formato standard dei calendari (Google, Apple, Outlook) |
| **Modulo ES** | Un file JavaScript che importa altri file con `import ... from` |
| **Variabile d'ambiente** | Un'impostazione passata al programma all'avvio, per esempio `PORT=5000` |
| **`localStorage`** | Un piccolo archivio dentro il browser, che resta anche dopo la chiusura |
| **LAN** | La rete di casa. Con `npm run start:lan` altri dispositivi possono aprire Jarvis |
| **Fallback** | Il "piano B" quando il piano A non funziona |

---

## 5. Un giro completo, passo per passo

Esempio: dici **«Jarvis, segna dentista domani alle 10»**.

```
 1  Microfono ──► Ears (il browser trascrive: "jarvis segna dentista domani alle 10")
 2             └► onFinal: scarta se Jarvis sta parlando (anti-eco)
 3                └► handleVoiceInput: toglie la parola "jarvis", controlla lo stato
 4                   └► handleIntent: è un comando locale (apri finestra, standby...)? NO
 5                      └► streamChatAndSpeak: POST /api/chat/stream  { message, history }
 6   ─────────────────────────────── passa al server ───────────────────────────────
 7  server: think()
 8     ├─ tryCalc: è un conto? NO
 9     ├─ legge la memoria (.md) e l'agenda dei prossimi 7 giorni
10     ├─ costruisce le istruzioni (instructions) e sceglie il cervello
11     ├─ l'AI risponde chiedendo lo strumento add_event(dentista, domani, 10:00)
12     ├─ runTool: valida, salva in data/jarvis.json, manda alla pagina l'agenda aggiornata
13     └─ l'AI scrive "Fatto, dentista domani alle dieci." (a pezzetti)
14   ───────────────────── i pezzetti tornano alla pagina (SSE) ─────────────────────
15  app.js: raccoglie i pezzetti, appena c'è una frase completa → Mouth.say(frase)
16  Mouth: POST /api/tts → il server crea l'mp3 (ElevenLabs, VoiceStudio o voce gratuita)
17  Mouth: riproduce con Web Audio. Il livello del suono muove l'orb 3D
18  Fine: Jarvis torna "IN ASCOLTO"
```

### Dove si guadagna e dove si perde tempo

- **Si guadagna** parlando frase per frase (passo 15): Jarvis comincia a rispondere prima che l'AI abbia finito.
- **Si perde** prima del primo pezzetto (passi 8–10: lettura di memoria, agenda e chiave del cervello) e nel passo 16 (un giro di rete per ogni frase).
- Se il cervello gratuito è lento, dopo 15 secondi senza una parola Jarvis lo abbandona e ne prova un altro (fino a 3 tentativi).

---

## 6. Il frontend (la pagina nel browser)

### 6.1 Come parte

1. Il browser apre `index.html`, che carica `app.js` come modulo.
2. `app.js` crea subito: la scena 3D, il gestore delle finestre, il tracciamento mani, la bocca e le orecchie.
3. Alla fine del file parte `boot()`: avvia l'orologio, controlla Internet ogni 60 secondi, ripristina le finestre, **precarica il riconoscimento delle mani (e accende la webcam)**, e chiede al server lo stato iniziale (`/api/bootstrap`).
4. Se nessun cervello è configurato, si apre da sola la finestra **Configura**.
5. Non c'è più una schermata iniziale: `avviaAscolto()` accende il microfono all'apertura (Chrome chiede il permesso la prima volta) e l'audio si sblocca al primo gesto qualunque (clic, tasto, tocco), oppure subito se il sito è autorizzato a riprodurre audio.

### 6.2 Gli "stati" di Jarvis

Non c'è una vera "macchina a stati": ci sono quattro interruttori in `app.js`.

| Variabile | Vale `true` quando… |
|---|---|
| `awake` | Jarvis è sveglio e prende comandi |
| `sleeping` | è in standby o in pausa: si sveglia solo con «Jarvis» o «svegliati» |
| `busy` | sta già elaborando una richiesta (le nuove vengono scartate) |
| `speaking` | la voce sta parlando |

L'etichetta in alto cambia di conseguenza: **STANDBY**, **IN ASCOLTO**, **ELABORO…**, **PARLA**, **IN PAUSA**. Ognuna imposta anche `data-mode` sul `<body>`, che il CSS e la scena 3D usano per cambiare aspetto.

> Jarvis parte **in attesa**: serve «Ciao Jarvis». Poi è sveglio e non serve ripeterlo a ogni frase. Torna in attesa se glielo dici (§6.4), se premi PAUSA, oppure **da solo dopo 60 secondi senza dialogo** (`avviaControlloInattivita` in `app.js`; tempo in `settings.idleSeconds`, 0 = mai; il conteggio si ferma mentre Jarvis pensa o parla).

### 6.3 Le orecchie (`Ears` in `audio.js`)

- **Motore normale**: il riconoscimento vocale del browser (italiano, continuo, con risultati provvisori).
- **Motore di riserva**: dopo 2 errori di tipo rete/servizio/microfono il browser passa a **Whisper**: la pagina registra da sola quando sente voce (soglia sul volume), manda l'audio a `/api/stt` e riceve il testo. Si può forzare con `?stt=whisper` nell'indirizzo.
- Si usa **un solo motore alla volta**. Mai due insieme.
- Il livello del microfono (la barretta in basso) viene calcolato dal browser, non dal server.

### 6.4 Il filtro anti-eco

Se Jarvis sentisse la propria voce, risponderebbe a se stesso all'infinito. La guardia in `app.js` (`ears.onFinal` e `onInterim`) scarta tutto il parlato quando:

- `speaking` è vero, **oppure**
- `mouth.busy` è vero (c'è audio in riproduzione, in coda, o la risposta è ancora in arrivo), **oppure**
- sono passati meno di **1,2 secondi** dall'ultima parola di Jarvis.

Conseguenza: mentre Jarvis ragiona o parla, **non puoi interromperlo a voce**. Per fermarlo premi `R`.

### 6.5 L'imbuto delle priorità: chi risponde per primo

```
 Frase ascoltata
    │
    ▼
 handleVoiceInput ── sei in standby? ──► ascolta solo «jarvis» / «svegliati»
    │
    ▼
 handleIntent
    ├─ 1. solo un saluto?              → presentJarvis (briefing parlato)
    ├─ 2. ingrandisci / rimpicciolisci → finestra in primo piano
    ├─ 3. chiudi finestra(e)           → chiude
    ├─ 4. apri/crea una finestra       → crea e accende le mani
    ├─ 5. attiva/disattiva le mani     → webcam
    ├─ 6. riposa / standby             → mette in standby
    └─ 7. niente di tutto ciò          → se non sei occupato, va all'AI (streamChatAndSpeak)
```

I passi 1–7 sono **locali**: nessuna rete, risposta immediata. Solo il passo 8 chiama il server. **Regola d'oro**: non mettere mai operazioni lente prima del passo 8.

### 6.6 I comandi vocali locali (frasi che funzionano)

> L'elenco **completo e aggiornato** di tutte le frasi è in `COMANDI.md`; questa tabella ne mostra solo le principali.

Le espressioni sono scritte in `app.js` come "regex" (schemi di testo). Quasi tutte devono corrispondere all'**intera frase**: una frase normale che contiene per caso una di queste parole non le attiva.

| Dici | Succede |
|---|---|
| «apri / crea / mostra / nuova (una) finestra (di/per/su/con) *argomento*» | Nuova finestra. Se l'argomento contiene "appunt" o "nota", è un blocco note modificabile |
| «chiudi la finestra» / «chiudi tutte le finestre» | Chiude quella in primo piano / tutte |
| «ingrandisci» / «rimpicciolisci la finestra» | Cambia la dimensione di un quarto |
| «attiva / accendi le mani» (anche «webcam», «telecamera») | Avvia il tracciamento mani |
| «disattiva / spegni le mani» | Lo ferma |
| «riproduci *titolo*» / «riproduci *titolo* di *artista*» (anche «fai partire», «suona», «fammi sentire», «metti la canzone») | Cerca su YouTube e riproduce il risultato più adatto nella finestra video (sempre la stessa). Se un video non si può incorporare passa al successivo |
| «pausa», «riprendi», «alza / abbassa il volume», «prossimo», «chiudi il video» | Governano il video aperto. Mentre un video suona si possono dire senza «Jarvis»; ogni altra richiesta richiede «Jarvis …» (il microfono sente anche la musica) |
| «esegui diagnostica», «stato del sistema» (e varianti: elenco in `COMANDI.md`) | Apre il pannello diagnostico (come il tasto `D`, con le righe SISTEMA e AGENTI; AGENTI dice «NON ESISTONO» se non ce ne sono) e legge a voce i dati (a fine lettura il pannello si richiude da solo): pannello, `/api/setup`, `/api/net/health`, `/api/voice/health`, agenti (`comandidiagnostica.js`, `eseguiDiagnostica` in `app.js`) |
| «riposa», «vai in standby», «buonanotte», «stop ascolto» | Standby |
| «Ciao Jarvis», «ehi», «buongiorno»… | Briefing: saluto, impegni di oggi, «dimmi pure» |
| «svegliati» o «Jarvis» (in standby) | Si risveglia e fa il briefing |

### 6.7 La voce di uscita (`Mouth` in `audio.js`)

1. `say(frase)` ripulisce il testo (toglie `*`, `#`, ecc.), la mette in una **coda** e **chiede subito l'audio** al server (così le frasi successive sono già pronte).
2. `next()` prende la frase in testa alla coda, aspetta l'audio e lo riproduce con **Web Audio** (volume ×2 più un compressore che uniforma i livelli).
3. Se `/api/tts` fallisce, per **quella frase** usa la voce del browser (`speechSynthesis`).
4. Mentre parla, un analizzatore misura il volume e lo passa alla scena 3D: l'orb "pulsa" con la voce.
5. La coda ha un interruttore `open`: durante lo streaming resta `true` (così Jarvis sa che **arriveranno altre frasi**). Alla fine va rimesso a `false` seguito da `next()`, altrimenti resta bloccato su "PARLA".

La cache in memoria usa come chiave il testo della frase.

### 6.8 Lo streaming della risposta (`streamChatAndSpeak`)

1. Mette `busy` e `mouth.open` a `true`, mostra "ELABORO…".
2. Invia `{ message, history }` (ultimi 12 messaggi) a `/api/chat/stream`.
3. Legge le righe SSE una per una:
   - `waiting` → «IN ATTESA DI…» nel riquadro del pensiero, con i secondi che scorrono (e «NON RISPONDE: RIPROVO CON UN'ALTRA AI (2/3)» se il cervello gratuito è lento);
   - `brain` → aggiorna il riquadro "CERVELLO" in alto;
   - `agenda` → ridisegna la lista impegni;
   - `delta` → accumula testo, toglie gli eventuali blocchi `<think>…</think>`, e quando trova una frase finita (`. ! ? …`) la manda a `Mouth.say`. Per testi lunghi senza punteggiatura taglia a circa 320 caratteri, **sempre tra due parole**.
4. A fine stream pronuncia l'eventuale pezzo rimasto e salva lo scambio nella cronologia (massimo 24 messaggi).
5. Nel blocco `finally`: `open = false`, `next()`, `busy = false`.

Se qualcosa va storto, oggi viene **letto ad alta voce** un messaggio tecnico (vedi §13).

### 6.9 Finestre olografiche e mani

- `window.js` (`HoloWindowManager`) crea finestre con titolo, testo, pulsanti `+` `−` `×` e una maniglia per ridimensionare. Si muovono con il mouse (trascinando la testata) o con il gesto *pinch*.
- Ogni cambiamento viene salvato **due volte**: nel `localStorage` del browser e sul server (`POST /api/windows` → `data/windows.json`). All'avvio si ricarica dal server; se il server non risponde, dal browser.
- `hand.js` usa **MediaPipe** (scaricato da internet) per trovare la mano nel video. La punta dell'indice muove un cursore luminoso; pollice e indice uniti formano il *pinch*, che "afferra" finestre e pulsanti. Per non avere scatti si usano due soglie diverse per afferrare e per rilasciare.
- Con il gesto o il comando il cursore evidenzia la finestra sotto il dito e ricorda per un istante l'ultimo pulsante puntato, per perdonare i piccoli tremori.

### 6.10 La scena 3D (`scene.js`)

Disegna con **three.js** e un effetto "bagliore": un orb di punti collegati. La pagina le dice cosa sta succedendo (ascolto, pensiero, voce, livello del microfono) e lei reagisce. Le uniche chiamate che `app.js` usa sono: `setMode`, `wake`, `setLevel`, `setMic`, `setSpeaking`, `burstSynapses`.

### 6.11 L'aspetto grafico

C'è **un solo aspetto**: azzurro olografico (orb, finestre, pannelli). Non esistono temi alternativi né comandi per cambiarlo; i colori stanno in `styles.css` e nei piccoli stili di `window.js` e `hand.js`.

### 6.12 I tasti

| Tasto | Cosa fa |
|---|---|
| `D` | Mostra/nasconde la **diagnostica** (stato, microfono, motore, registrazione, voce, cervello, sistema, agenti — «NON ESISTONO» se non ce ne sono —, rete, ultimo testo sentito, note). Si apre anche dicendo «esegui diagnostica» (legge i dati a voce e poi si richiude da solo) |
| `T` | Porta il cursore nella barra per **scrivere** a Jarvis invece di parlare |
| `W` | Sveglia Jarvis a mano e dice «Sì?» |
| `R` | **Reset**: ferma la voce, annulla la risposta in corso, svuota la cronologia e i sottotitoli |
| `J` | Apre/chiude **Configura** |
| `H` | Accende/spegne la webcam per le mani |
| Pulsanti in basso | **CONFIGURA**, **PAUSA/RIPRENDI** (ferma il microfono e mette in standby), **SCHERMO INTERO** |

(Nessun tasto `F` o `N`: i vecchi documenti li citavano per errore. L'etichetta in basso ora dice correttamente "J configura · H mani".)

---

**Indicatore del microfono.** In basso a sinistra una pillola dice se Jarvis ti sente: *IN ASCOLTO* (punto bianco che pulsa), *DÌ «JARVIS»* (standby: sente ma risponde solo al nome), *STO PARLANDO* (microfono chiuso contro l'eco), *MIC IN PAUSA* / *MIC NON ATTIVO* / *IN CHIAMATA* (rosso: non ascolta). Il punto si illumina quando sente la tua voce.

### 6.13 Telefonate (`telefono.js`, `comanditelefono.js`)

Si dice «Jarvis, chiama *Mario*» (varianti: «telefona a», «fai una telefonata a», «chiama Mario a casa / sul cellulare / in ufficio»).

1. `leggiComandoChiamata` (in `comanditelefono.js`) estrae contatto ed eventuale tipo di numero.
2. La pagina chiede al server `GET /api/telefono/cerca?q=` → il server cerca in rubrica (`lib/contatti.mjs`, tollera errori di pronuncia) e risponde `sicuro`, `conferma` («Intendi Mario Rossi?»), `scelta` («Mario Rossi oppure Mario Bianchi?») o `nessuno`.
3. Se la persona ha più numeri Jarvis chiede quale (cellulare, casa, lavoro).
4. Jarvis dice «Chiamo …», aspetta di finire di parlare e fa `POST /api/telefono/chiama`. Il server accetta **solo numeri presenti in rubrica**.
5. Si apre UNA finestra «TELEFONO» (nome, numero, cronometro, TERMINA CHIAMATA). Da quel momento `inChiamata` è vero: microfono in pausa, video in pausa, **nessun comando** (voce, tastiera o scritto) viene eseguito.
6. La pagina interroga `GET /api/telefono/stato` ogni 2 s. La chiamata finisce con TERMINA, con la × della finestra o quando il telefono la chiude (non su Mac: lì lo stato è sconosciuto, si chiude con TERMINA). Poi Jarvis torna in standby e dice «Chiamata con … terminata».

Backend (`lib/telefono.mjs`), scelti da `JARVIS_PHONE` o `PHONE_BACKEND` in `data/secrets.json` (`auto`, `mac`, `ofono`, `simulato`, `nessuno`):

| Sistema | Come chiama | Preparazione |
|---|---|---|
| Mac | `open tel:` verso l'iPhone (Continuity); chiusura con AppleScript | iPhone: Impostazioni → Telefono → Chiamate su altri dispositivi; stesso ID Apple e Wi-Fi; permessi Contatti e Accessibilità al terminale; `JARVIS_PHONE_CONFERMA=1` se serve premere Invio |
| Linux | Bluetooth HFP tramite oFono (`busctl`) | `sudo apt install ofono`, `sudo systemctl enable --now ofono`, accoppiare il telefono con `bluetoothctl` (pair, trust, connect), PipeWire con `bluez5.hfphsp-backend = ofono` |
| Prove | `simulato` | nessuna: finge una chiamata |

Rubrica: `data/contatti.vcf` oppure `data/contatti/*.vcf` (esporta da iPhone/Contatti o Google Contatti), più i Contatti del Mac (letti a gruppi ogni 10 minuti). Il prefisso di default è `+39` (`settings.phoneCountry`). Controllo: `npm run telefono:diagnosi`.

### 6.14 Alexa («Jarvis, dì ad Alexa …») — tramite Home Assistant

Jarvis non parla direttamente con Amazon (non esiste un'interfaccia ufficiale per farlo da casa). Passa da **Home Assistant**, che gira sullo stesso server (installato da `deploy/compose/install.sh`, vedi §16) e usa l'integrazione **Alexa Media Player**: ogni Echo diventa un altoparlante `media_player.*` a cui si può mandare una frase di testo, **come se l'avessi detta ad Alexa**. Nessuna voce ad alta voce, tutto dietro le quinte.

Percorso: voce → `comandialexa.js` (riconosce «dì ad Alexa …») → `POST /api/alexa/esegui` (il server **controlla che la frase sia nell'elenco**) → `lib/homeassistant.mjs` → Home Assistant `media_player.play_media` (`media_content_type: custom`, `media_content_id: <frase senza la parola «Alexa»>`) → Alexa.

1. L'elenco delle frasi sta in `data/alexa.json` (esempio: `data/alexa.esempio.json`; l'installazione lo copia se manca). Ogni voce: `quando` (come lo dici a Jarvis), `alexa` (la frase per Alexa), `risposta` (facoltativa). Si rilegge da solo ogni 10 s.
2. Chiavi facoltative nel file: `"echo": "media_player.salotto"` (quale Echo usare se Home Assistant ne vede più di uno; con un solo Echo si sceglie da solo), `"metodo": "voce"` (vecchio metodo: Jarvis dice «Alexa, …» ad alta voce, senza Home Assistant), `"libero": true` (gira qualsiasi frase: pericoloso, chiedi conferma all'utente).
3. Dici: «Jarvis, dì ad Alexa luci salotto» (o «chiedi ad Alexa…», «manda ad Alexa…»), oppure la frase identica a una voce dell'elenco senza nominare Alexa. Jarvis risponde, manda il comando e per ~6 s non ascolta (la risposta di Alexa non è un comando).
4. Se Home Assistant non è collegato o non vede l'Echo, Jarvis lo dice (nessun ripiego silenzioso). `GET /api/alexa/stato` mostra collegamento e altoparlanti; `check.sh` lo verifica.

Segreti (mai al browser): `data/secrets.json` → `HA_URL`, `HA_CLIENT_ID`, `HA_REFRESH_TOKEN` (scritti da `deploy/ha-link.mjs`), oppure `HA_TOKEN` (token di lunga durata, da creare a mano) e `HA_ALEXA_ENTITY` (facoltativo).

Regole: solo frasi dell'elenco; se parli direttamente ad Alexa («Alexa, accendi la luce») Jarvis sta zitto (si eseguirebbe due volte).

**Non verificato su un Echo reale.** Il formato `play_media … custom` è quello documentato da Alexa Media Player; l'avvio automatico di Home Assistant (`/api/onboarding/*`) è stato scritto da documentazione, non provato su un'installazione vera: se un passo fallisce lo script lo segnala e si finisce dal browser.

### 6.15 La squadra di agenti (Jarvis coordinatore)

Jarvis può guidare **più agenti** che lavorano insieme a un obiettivo comune. Un agente è un piccolo Jarvis con un nome, un ruolo, dei compiti e **una sua AI**: con FreeLLMAPI a ogni agente viene fissata una AI diversa (l'id del modello viene scritto nella richiesta, così l'agente 1 usa l'AI 1, l'agente 2 l'AI 2…; se quella è piena si ripiega su una qualsiasi, `auto:fast`). Con Ollama o OpenAI tutti usano quel cervello.

Come si usa (a voce o dalla finestra **AGENTI**):

1. «Jarvis, crea una squadra di 3 agenti per *obiettivo*» (o «nuova missione: …»). Jarvis (il coordinatore) chiede alla sua AI di spezzare l'obiettivo in compiti, crea gli agenti e li avvia. Con una frase sola: «crea un agente chiamato Luca per *compito*».
2. «Come stanno gli agenti» / «a che punto sono gli agenti» → riassunto a voce. «Apri gli agenti» / «chiudi gli agenti» → la finestra (compare nell'elenco delle finestre olografiche, ha sempre i pulsanti PAUSA, RIPRENDI, ELIMINA).
3. «Ferma l'agente Luca» / «ferma l'agente 2» · «riprendi l'agente Luca» · «elimina l'agente Luca». Per le azioni pesanti Jarvis chiede conferma: «elimina tutti gli agenti», «annulla la missione» (sì/no).

Come lavorano: ogni agente ripete piccoli passi, e a ogni passo risponde con **un solo oggetto JSON**: `nota` (scrive sulla **bacheca** condivisa, che gli altri leggono), `messaggio` (scrive a un collega), `domanda` (chiede all'utente) oppure `fine` (consegna il risultato del compito). Si usa un testo JSON e non gli strumenti nativi dell'AI perché così funziona anche con i modelli piccoli (gemma3:1b); un JSON tagliato a metà si recupera, e un testo libero conta come consegna. Quando tutti hanno finito, Jarvis scrive il **riepilogo** della missione.

**I compiti proseguono anche a Jarvis chiuso o addormentato**: gli agenti girano nel **server** (`lib/agenti.mjs`), non nel browser, e lo stato è salvato a ogni passo in `data/agenti.json`; se il server si riavvia riprendono da soli.

**Domande all'utente**: quando un agente non può proseguire senza di te, si ferma (`ASPETTA TE`) e la domanda resta in coda sul server. Se Jarvis è sveglio e libero la dice a voce («Jarvis, Zoe ha bisogno di te: …») e **la frase successiva è la risposta** (se non è un altro comando; «più tardi» la rimanda, la domanda resta nella finestra, dove si può rispondere anche scrivendo). Se Jarvis è spento, la domanda aspetta e viene fatta appena lo riaccendi e lo svegli. La risposta va **all'agente che l'ha chiesta**, che riparte.

Rotte (`server.mjs`): `GET /api/agenti` (stato, domande aperte, novità), `POST /api/agenti/missione`, `/agente`, `/azione` (`ferma`, `riprendi`, `elimina`, `fermaTutti`, `eliminaTutti`, `annulla`), `/risposta`, `/letti`, `GET /api/agenti/modelli`. La pagina rilegge lo stato ogni 3 secondi.

Limiti messi apposta (in `LIMITI`, `lib/agenti.mjs`): al massimo 8 agenti (`JARVIS_AGENTI_MAX`, tetto 16), 8 passi per compito, 160 chiamate all'AI per missione (i piani gratuiti hanno limiti giornalieri), 2 chiamate in parallelo in tutto, tre errori di fila e l'agente si ferma avvisando (si riprende con RIPRENDI). **Gli agenti non eseguono comandi, non toccano file e non navigano**: ragionano, scrivono e chiedono; l'AI non può far fare azioni al computer. Con Ollama (`num_predict: 180`) le risposte sono corte: è normale.

**Se finiscono i crediti delle AI** (errore 429/402, «quota», «rate limit»…): è gestito a parte, non conta come errore.
1. L'AI fissata a quell'agente viene messa da parte per 30 minuti e all'agente se ne dà **un'altra** pronta (preferendo una non usata dai colleghi). Il tentativo a vuoto non consuma il tetto di chiamate della missione.
2. Se sono finite **tutte** (o anche la seconda va in errore), l'agente passa a `ATTESA CREDITI`: non perde il compito e riprova da solo dopo **2, 5, 15, 30 minuti** (poi ogni 30). La missione resta aperta. Jarvis lo dice a voce **una volta** ogni 15 minuti («i crediti delle intelligenze artificiali sono finiti… riprovano alle 14:30»).
3. In ogni momento: RIPRENDI (o «riprendi gli agenti») riprova subito, PAUSA lo ferma. Dopo un riavvio del server l'attesa riparte da dove era.
4. Gli errori **diversi** dai crediti (AI che non risponde, rete) restano come prima: tre tentativi di fila e l'agente si ferma (`ERRORE`).
Con Ollama locale i crediti non esistono; con OpenAI vale la stessa attesa. Anche le attese per i crediti hanno un limite: dopo 6 (circa 2 ore) l'agente si ferma con `ERRORE`.

**Quando un agente si ferma per un errore** (tre errori di fila, crediti rimasti finiti, tetto di chiamate, errore imprevisto), finiti i tentativi di ripresa:
- il **motivo vero** (es. `l'AI non risponde (ECONNREFUSED …)`), il numero di tentativi e il compito rimasto in sospeso restano salvati sull'agente (campo `errore`, in `data/agenti.json`);
- la **finestra AGENTI** si apre da sola (se era chiusa) e mostra sulla scheda dell'agente un riquadro in evidenza «ERRORE · DOPO N TENTATIVI» con il motivo; l'errore compare anche nel riepilogo della missione («PROBLEMI: …»);
- **Jarvis lo dice a voce** («l'agente Ugo si è fermato dopo 3 tentativi. Motivo: … Puoi rimetterlo al lavoro dalla finestra degli agenti, oppure dire: riprendi l'agente Ugo»). Se è in standby, il testo compare a schermo e la frase viene detta appena è sveglio e libero. «A che punto sono gli agenti» include i motivi degli errori;
- RIPRENDI (pulsante o voce) azzera l'errore e rimette l'agente al lavoro.

**Non verificato**: provato con un finto FreeLLMAPI (agenti con AI diverse, domanda, risposta, riepilogo, ripresa dopo riavvio nei test), non con AI gratuite reali, né in un browser: la finestra e i comandi vocali vanno provati dal vivo.

## 7. Il backend (il server Node)

### 7.1 Il filo conduttore di `server.mjs`

Il file è un unico blocco, diviso in nove sezioni numerate:

| N. | Sezione | Cosa fa |
|---|---|---|
| 1 | Filtro `<think>` | Toglie in tempo reale i "pensieri" che alcune AI scrivono tra `<think>…</think>` |
| 2 | Connessione Internet | Controlla se c'è Internet; se manca, passa temporaneamente a Ollama |
| 3 | Dati persistenti | Carica e salva `jarvis.json`, `secrets.json`, `windows.json` |
| 4 | Servizio Python | Avvia `voice_service.py` dentro `.venv` |
| 5 | Agenda | Unisce impegni locali e calendario `.ics`, prepara il briefing |
| 6 | Strumenti AI e istruzioni | Definisce cosa l'AI può fare e chi "è" |
| 7 | Voce (TTS) | ElevenLabs, VoiceStudio, voce gratuita, cache |
| 8 | Configurazione | Salvataggio chiavi e scelte (`/api/setup`) |
| 9 | Server HTTP | Le rotte e i file della pagina |

**Importante**: appena si carica il file, parte tutto (server, Python, lettura dati). Per questo oggi non si può importare in un test (vedi §13).

### 7.2 Le rotte (gli "indirizzi" del server)

| Rotta | Metodo | Cosa fa |
|---|---|---|
| `/api/bootstrap` | GET | Stato iniziale: appellativo, configurazione, briefing, ultimi 5 ricordi |
| `/api/setup` | GET | Stato della configurazione (chiavi **mascherate**) |
| `/api/setup` | POST | Salva cervello, voce, chiavi, calendario. Verifica prima di salvare *alcune* cose |
| `/api/briefing` | GET | Le frasi del saluto e gli impegni di oggi |
| `/api/agenda` | GET | Gli impegni di oggi e il numero della settimana |
| `/api/windows` | GET / POST | Legge / salva le finestre in `data/windows.json` |
| `/api/agenti` (+ `/missione`, `/agente`, `/azione`, `/risposta`, `/letti`, `/modelli`) | GET / POST | La squadra di agenti (vedi 6.15) |
| `/api/net/health` | GET | C'è Internet? Quale cervello è attivo? Ollama risponde? |
| `/api/voice/health` | GET | Il servizio vocale è vivo? C'è Whisper? |
| `/api/tts` | POST | Da testo a mp3 (massimo 1200 caratteri) |
| `/api/stt` | POST | Da audio a testo (passa l'audio al servizio Python) |
| `/api/chat/stream` | POST | **La conversazione**, in streaming (SSE) |
| *tutto il resto* | GET | I file della pagina, ma **solo quelli consentiti** (vedi §11) |

### 7.3 I messaggi SSE che il server manda durante una risposta

| Tipo | Contenuto | La pagina lo usa? |
|---|---|---|
| `waiting` | sto interrogando un cervello (provider, modello, tentativo n di m) | sì |
| `brain` | quale AI ha risposto (nome, modello, se è cambiata) | sì |
| `agenda` | impegni di oggi aggiornati | sì |
| `delta` | un pezzetto di testo da leggere | sì |
| `done` | fine | no (basta che il flusso si chiuda) |
| `context` | quanti ricordi sono stati usati | **no** |
| `tool` | quale strumento sta girando | **no** |
| `memory` | un ricordo appena salvato | **no** |
| `stat` | un numero da mostrare in grande | **no** |

### 7.4 `think()`: il cuore della risposta

In ordine:

1. **Calcolatrice** (`calcolo.mjs`): se il messaggio è solo un conto («quanto fa 12 per 75», «il 20% di 150», «radice di 144»), risponde subito, **senza AI**, mostra il risultato in grande e si ferma.
2. **Contesto**: legge insieme la **memoria** (file `.md`, riletto ogni volta) e l'**agenda** dei prossimi 7 giorni (massimo 60 impegni).
3. **Istruzioni** (`instructions()`): personalità, regole di parlato, data e ora, agenda, memoria.
4. **Scelta del cervello** (vedi 7.5) e **ciclo degli strumenti**: l'AI può chiedere uno strumento, il server lo esegue e le rimanda il risultato, **fino a 4 giri**.
5. I pezzetti di testo passano dal filtro `<think>` e partono verso la pagina come `delta`.
6. Fine: `memory.afterTurn` aggiorna le ultime battute nel file di memoria.

Le istruzioni impongono un parlato **breve, senza elenchi, markdown, emoji, link né parentesi**, perché le risposte vengono lette ad alta voce.

### 7.5 I tre cervelli

La scelta segue questo ordine:

1. Se manca Internet → **Ollama** (temporaneo, **senza** toccare le impostazioni salvate).
2. Altrimenti `JARVIS_BRAIN` oppure `BRAIN` in `secrets.json` (`free`, `openai`, `ollama`).
3. Se non è scelto nulla: `openai` se c'è la chiave, altrimenti `free`.

| Cervello | Dove | Note |
|---|---|---|
| **Gratis** (`cervello-gratis.mjs`) | FreeLLMAPI su `localhost:3001` | Router di AI gratuite, formato "chat/completions". Cerca da solo la chiave nell'app desktop (se non gliela dai a mano). Legge l'intestazione `X-Routed-Via` per sapere chi ha risposto. Se una AI non dice nulla entro 15 secondi, ne prova un'altra (fino a 3 volte) |
| **Ollama** (`cervello-ollama.mjs`) | `localhost:11434` | AI sul tuo computer. Usa il primo modello installato se non ne scegli uno. Per i modelli piccoli passa gli strumenti solo se la frase sembra richiederli. Limiti stretti: contesto 2048, risposta massima 180 token |
| **OpenAI** (dentro `server.mjs`) | API di OpenAI | Usa la *Responses API*. Se non scegli un modello, ne sceglie uno da solo e lo ricorda fino al riavvio |

I tre cervelli condividono gli **stessi strumenti**. Ogni modifica agli strumenti va provata su tutti e tre.

### 7.6 Gli strumenti (le azioni dell'AI)

| Strumento | Cosa fa |
|---|---|
| `add_event` | Aggiunge un impegno (titolo, data, ora, durata). Controlla che data e ora esistano davvero (niente 31 febbraio), durata tra 1 e 1440 minuti, titolo ≤140 caratteri, massimo 500 impegni. Salva in `jarvis.json` e manda la nuova agenda alla pagina |
| `delete_event` | Cancella un impegno **aggiunto a voce** cercando per titolo. Un titolo vuoto o ambiguo non cancella nulla; la prima richiesta serve solo a **chiedere conferma**, e si cancella solo se il tuo messaggio successivo (letto dal server, non deciso dall'AI) è un «sì» entro 3 minuti. Non tocca quelli del calendario collegato |
| `save_memory` | Salva un fatto su di te (max 500 caratteri, max 300 ricordi; in `jarvis.json` e nel file `.md`) |
| `show_number` | Mostra un numero in grande (oggi la pagina non lo visualizza, §12) |

### 7.7 La memoria (`memoria.mjs`)

È un normale file di testo, **che puoi aprire e modificare**: `data/JARVIS-MEMORIA.md`. Ha tre sezioni, e **i titoli non vanno cambiati**:

| Titolo | Chi lo scrive |
|---|---|
| `## Cosa so di te` | Tu e Jarvis (un fatto per riga, con `- `) |
| `## Di cosa stavamo parlando` | Jarvis: le ultime 8 battute, dopo ogni risposta |
| `## Ultimi cervelli usati` | Jarvis: le ultime 10 AI che hanno risposto |

Viene **riletta a ogni risposta**: le modifiche a mano valgono subito, e il contesto sopravvive ai cambi di AI e ai riavvii.

### 7.8 L'agenda e il calendario (`calendar.mjs`)

- Due fonti: gli **impegni locali** (aggiunti a voce, in `jarvis.json`) e il **calendario iCal** (link privato `.ics`, in sola lettura).
- Il calendario si scarica al massimo ogni 5 minuti. Se il download fallisce, riprova dopo 1 minuto e intanto usa la copia vecchia.
- Capisce eventi singoli, giornate intere, fusi orari ed eventi ripetuti comuni (giornalieri, settimanali, mensili, annuali, con `UNTIL`, `COUNT`, `EXDATE`).
- Il **briefing** produce tre frasi: saluto, quanti impegni oggi (e l'ora del primo), invito a parlare.

### 7.9 La voce in uscita: chi parla?

`tts(testo, qualità)` sceglie il motore così:

```
 motore = VoiceStudio                  ─► VoiceStudio ─► (se fallisce) ElevenLabs ─► voce gratuita
 chiave ElevenLabs presente            ─► ElevenLabs ─► (se fallisce) voce gratuita
 altrimenti                            ─► voce gratuita (edge-tts via Python)
 e se anche questo manca (nel browser) ─► voce del browser
```

- Ogni audio ha una **chiave** che mette insieme motore, voce, velocità, tono e testo (hash SHA-1). Se la stessa frase è già stata creata, si riusa: prima dalla memoria, poi dal file `data/tts-cache/*.mp3`.
- Se ElevenLabs risponde con errore di chiave o credito, viene messo da parte per **10 minuti**.
- All'avvio il server **prepara in anticipo** le frasi del briefing, per rispondere subito.

### 7.10 Internet e il piano B

Ogni 60 secondi (il server da solo, e la pagina chiedendolo) si prova a contattare due indirizzi noti. Se nessuno risponde, `netOverrideBrain` diventa `ollama` e il cervello cambia **solo in memoria**. Quando Internet torna, si ripristina da sola la scelta salvata.

### 7.11 Configurazione (`/api/setup`)

Il modulo "Attiviamo J.A.R.V.I.S." in `index.html` ha tre passi: cervello, voce, calendario (più il riquadro dei link ai pannelli dei servizi). Il server controlla (ove possibile) che FreeLLMAPI, la chiave OpenAI/ElevenLabs, Ollama, VoiceStudio e il link del calendario funzionino davvero, e risponde con eventuali errori in italiano. Le chiavi si inseriscono **nella pagina**, mai in chat, e vengono scritte in `data/secrets.json` (permessi riservati al solo utente). Regole: i valori si **verificano prima e si salvano dopo**; un campo calendario vuoto **non** scollega il calendario (serve il pulsante **SCOLLEGA**, che invia `calendarUnlink`); gli indirizzi devono essere `http`/`https`.

### 7.12 I file che il server mostra al browser

Solo quelli che corrispondono a questo elenco: `index.html`, `styles.css`, i file `*.js` **di sole lettere minuscole** nella cartella principale, il contenuto di `assets/`, i `.mp3` di `music/`, e i file `.js` di `three` dentro `node_modules`. I file `.mjs` (backend) e `data/` **non sono mai serviti**.

---

## 8. Il servizio vocale Python

`voice_service.py` è un piccolo server a parte su `127.0.0.1:8765`. Lo avvia e lo ferma `server.mjs`; lo trova in `.venv`.

| Rotta | Cosa fa |
|---|---|
| `POST /tts` | Testo → mp3 con una voce neurale Microsoft (`edge-tts`). Riprova fino a 4 volte, perché il servizio ogni tanto risponde 403 |
| `POST /transcribe` | Audio → testo con **faster-whisper** (solo se installato con `npm run setup -- --whisper`) |
| `GET /health` | Dice se il TTS e Whisper sono pronti |

Whisper scarta le "frasi inventate" che compaiono con rumore e silenzio (sottotitoli, «grazie per la visione», ecc.). Se Python manca, Jarvis funziona lo stesso con la voce del browser.

---

## 9. Dove stanno i dati

### Sul computer (cartella `data/`, fuori da git)

| File / cartella | Contenuto | Si può modificare a mano? |
|---|---|---|
| `jarvis.json` | Impostazioni (`addressAs`, voce, modello…), impegni aggiunti a voce, ricordi | Sì, con cautela |
| `secrets.json` | **Chiavi e link privati**: OpenAI, ElevenLabs, FreeLLMAPI, calendario, `BRAIN`, `VOICE_ENGINE`… | Meglio dalla pagina. **Mai condividerlo** |
| `JARVIS-MEMORIA.md` | La memoria (vedi 7.7) | Sì, è fatta apposta |
| `windows.json` | Posizione e contenuto delle finestre | Meglio di no |
| `agenti.json` | Agenti, missioni, bacheca e domande aperte (i compiti ripartono da qui dopo un riavvio) | Meglio di no |
| `tts-cache/` | Gli mp3 già generati (cresce, non si svuota da sola) | Si può cancellare |
| `models/` | Modelli di Whisper | Si può cancellare (verranno riscaricati) |

> Dentro `data/` ci sono anche dati personali (agenda, ricordi, frasi pronunciate). Non copiarla in chat, non metterla in git, non mandarla a nessuno.

### Nel browser (`localStorage`)

| Chiave | Contenuto |
|---|---|
| `jarvis_holo_windows_v1` | Copia di riserva delle finestre |

### Le impostazioni più utili (`data/jarvis.json` → `settings`)

| Voce | Significato |
|---|---|
| `addressAs` | Come ti chiama (predefinito «signore») |
| `idleSeconds` | Secondi senza dialogo prima che Jarvis torni in attesa (predefinito 60, `0` = mai) |
| `ttsVoice`, `ttsRate`, `ttsPitch` | Voce gratuita, velocità e tono |
| `model` | Modello OpenAI (se vuoto, sceglie da solo) |
| `freeModel` | Modello FreeLLMAPI (`auto`, `auto:fast`, `auto:smart`) |
| `ollamaModel` | Modello Ollama |

---

## 10. Configurazione e variabili

Le variabili d'ambiente hanno la precedenza sui valori in `secrets.json`. Si usano così: `PORT=5000 npm start`.

| Variabile | A cosa serve | Predefinito |
|---|---|---|
| `PORT` | Porta del server | `4173` |
| `JARVIS_LAN` (o `--lan`) | Ascolta su tutta la rete | spento (solo `127.0.0.1`) |
| `JARVIS_BRAIN` | `free`, `openai` o `ollama` | da `secrets.json` |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL` | Chiave e indirizzo OpenAI | — |
| `JARVIS_MODEL` | Modello OpenAI | automatico |
| `FREELLM_API_KEY`, `FREELLM_URL` | Chiave e indirizzo FreeLLMAPI | trovati da soli / `localhost:3001` |
| `JARVIS_FREE_MODEL` | Modello FreeLLMAPI | `auto` |
| `JARVIS_FREE_TIMEOUT_MS` | Attesa della prima parola prima di cambiare AI | `15000` |
| `JARVIS_AGENTI_MAX` | Quanti agenti al massimo (1–16) | `8` |
| `OLLAMA_BASE_URL`, `JARVIS_OLLAMA_MODEL` | Ollama | `localhost:11434` / primo modello |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Voce ElevenLabs | — |
| `YOUTUBE_API_KEY` | *Facoltativa.* Chiave gratuita di YouTube Data API: ricerca più stabile, solo video incorporabili (`data/secrets.json` o variabile d'ambiente) | — |
| `JARVIS_PHONE` / `PHONE_BACKEND` | Backend telefono: `auto` (Mac→mac, Linux→ofono), `mac`, `ofono`, `simulato`, `nessuno` (variabile d'ambiente o `data/secrets.json`) | `auto` |
| `JARVIS_PHONE_CONFERMA` | `1`: su Mac preme Invio dopo `tel:` | spento |
| `JARVIS_VOICE=voicestudio` | Usa VoiceStudio | spento |
| `HA_DASHBOARD`, `VOICESTUDIO_DASHBOARD` (e `FREELLM_DASHBOARD`) | Indirizzi dei pannelli: compaiono come link nella pagina di configurazione di Jarvis (vuoto = nessun link). Li scrive l'installazione | vuoto |
| `FREELLM_URL`, `FREELLM_DASHBOARD`, `OLLAMA_BASE_URL`, `JARVIS_OLLAMA_MODEL` | Indirizzi e modello dei servizi quando girano in altri contenitori (li imposta `docker-compose.yml`) | `127.0.0.1` |
| `HA_URL`, `HA_CLIENT_ID`, `HA_REFRESH_TOKEN` (o `HA_TOKEN`), `HA_ALEXA_ENTITY` | Home Assistant per Alexa (in `data/secrets.json`; li scrive `deploy/ha-link.mjs`) | — |
| `VOICESTUDIO_URL`, `VOICESTUDIO_MODEL`, `VOICESTUDIO_VOICE` | VoiceStudio | `localhost:3900`, `omnivoice`, `default` |
| `JARVIS_VOICE_PORT` | Porta del servizio Python | `8765` |
| `WHISPER_MODEL` | Dimensione di Whisper | `base` |
| `CALENDAR_ICS_URL` | Link del calendario | — |

### Le porte in uso

| Porta | Chi |
|---|---|
| `4173` | Jarvis (la pagina e le API) |
| `8765` | Servizio vocale Python (solo locale) |
| `3001` | FreeLLMAPI (se usi il cervello gratis) |
| `11434` | Ollama |
| `3900` | VoiceStudio |

---

## 11. Le regole che non si rompono

Chi modifica il codice deve rispettarle. Ognuna ha un perché.

1. **Priorità a imbuto.** Prima i comandi locali (`handleIntent`), poi l'AI. *Perché:* un comando semplice deve rispondere subito, senza rete.
2. **Anti-eco.** Non indebolire la guardia di `ears.onFinal` e `onInterim`. *Perché:* altrimenti Jarvis risponde a se stesso.
3. **Un solo riconoscimento vocale alla volta.** *Perché:* due motori insieme producono doppie risposte.
4. **Coda vocale.** Nel `finally` di `streamChatAndSpeak`: `mouth.open = false` e poi `mouth.next()`. *Perché:* altrimenti resta bloccato su "PARLA".
5. **Tag `<think>`.** Si tolgono sia sul server (`createThinkStripper`) sia nel browser (`stripThinkTags`). Se cambi uno, controlla l'altro.
6. **Cache audio.** Ogni parametro che cambia la voce deve entrare nella chiave di cache, sul server (`tts()`) e nel browser (`Mouth.fetchAudio`, che oggi usa solo il testo). *Perché:* altrimenti si riascoltano voci vecchie.
7. **Risposte "da parlare".** Frasi brevi, niente markdown, niente emoji. Se cambi `instructions()` mantieni questi vincoli.
8. **Tre cervelli, un solo comportamento.** Ogni modifica a strumenti o flusso va provata su FreeLLMAPI, Ollama e OpenAI. Il passaggio automatico a Ollama senza Internet **non deve scrivere** nella configurazione.
9. **Nomi dei file frontend.** Un nuovo file `.js` del browser va nella cartella principale con un nome di **sole lettere minuscole** (niente trattini o numeri), altrimenti il server non lo mostra. I `.mjs` non vengono mai serviti.
10. **Dati esterni mai come HTML.** Titoli del calendario, nomi dei modelli, testo dell'AI: si inseriscono con `textContent` o `createElement`, **mai** con `innerHTML`.
11. **Memoria leggibile a mano.** Non cambiare i titoli `## …` di `JARVIS-MEMORIA.md` senza una migrazione.
12. **`data/` non si committa e non si legge** se non serve.
13. **Italiano ovunque nel codice**: commenti, nomi, messaggi, log (`[mente]`, `[voce]`, `[rete]`). La documentazione invece è **doppia** (italiano + inglese): vedi la regola in `AGENTS.md`.

---

## 12. Codice presente ma non collegato

Queste parti esistono, ma oggi **nessuno le usa**. Non darle per funzionanti e non cancellarle senza chiedere.

| Cosa | Dove | Stato |
|---|---|---|
| Risposte rapide di carattere (battute, «chi sei?»…) | `phrases.js` | Non importato da `app.js`: tutto passa dall'AI |
| Musica di sottofondo | classe `Music` in `audio.js`, `music/` | Mai creata da `app.js` |
| Card con numeri in grande | `#stats` in `index.html`, eventi `stat` | La pagina non li gestisce |
| Etichetta «ANALISI SEMANTICA» che cambia con lo strumento | `#thinkLabel`, evento `tool` | Mai aggiornata |
| Evidenziare nodi 3D quando usa la memoria | `scene.highlight`, evento `context` | Mai chiamato |
| Messaggi di stato nel modulo (`freeState`, `openaiState`, …) | `index.html` | Mai riempiti |
| `Mouth.onSentence`, `Mouth.onIdle`, `Ears.mute()` | `audio.js` | Esistono ma `app.js` non li usa |

Anche **l'interruzione a voce** («stop», «basta») e il **ritorno in standby dopo un po' di silenzio** sono descritti in vecchie versioni dei documenti ma **non esistono** nel codice attuale.

---

## 13. Limiti e punti fragili noti

> Situazione al 1 dicembre 2026, dopo il giro di correzioni. Alcuni punti sono ipotesi da verificare con una prova (segnati *da verificare*). Quando uno viene risolto, spostalo in «Già risolti».

### Già risolti

- **HTML da dati esterni**: agenda e modelli Ollama sono disegnati con `textContent` (`interfaccia.js`), un titolo con codice dentro resta testo.
- **Dati illeggibili o scritture interrotte**: ora le scritture sono atomiche, e se un JSON è guasto ne viene salvata una copia `.danneggiato-<data>.bak` prima di ripartire.
- **File riservati**: `data/` ha permessi `0700` e `secrets.json` `0600`.
- **Salvataggio configurazione**: non cancella più il calendario e verifica prima di salvare.
- **Strumenti dell'AI**: `add_event`, `delete_event` (con conferma a voce) e `save_memory` validati con limiti.
- **Voce bloccata su "PARLA"**: c'è un cane da guardia (watchdog) sulla coda vocale e un timeout sull'audio.
- **Richieste all'AI**: annullabili (tasto `R`) e con timeout di 75 secondi di silenzio.
- **Errori tecnici**: non vengono più letti a voce, finiscono solo nella diagnostica.
- **Incoerenze**: contatore sinapsi, etichetta dei tasti, porta di FreeLLMAPI (3001), messaggio finale di `setup.mjs`, `AGENTS.md`.
- **Test automatici**: `npm test` (94 prove su scrittura, validazione, configurazione, testo, interfaccia, calcolo, calendario, memoria, frasi).

### Sicurezza (accettati, per scelta)

- **Nessuna autenticazione e nessun limite alle richieste.** Va bene finché Jarvis resta in casa su una rete fidata; **non** esporlo a internet e usa `start:lan` solo su reti conosciute. Prima di aprirlo all'esterno serviranno almeno una password e limiti di dimensione.
- **Codice scaricato da internet** (MediaPipe) con gli stessi poteri della pagina; la webcam si accende da sola all'apertura.
- **Istruzioni nascoste nei titoli del calendario o nella memoria** potrebbero influenzare l'AI; la conferma a voce protegge almeno dalle cancellazioni.
- Nessuna *Content-Security-Policy*.
- Gli indirizzi configurabili (calendario, FreeLLMAPI) ora devono essere `http`/`https`, ma il server li contatta comunque.

### Affidabilità

- **Ascolto sempre acceso** dall'apertura della pagina: ogni frase captata va all'AI (costi e privacy). In standby serve «Jarvis».
- **Ollama, contesto volutamente piccolo** (`num_ctx: 2048`, `num_predict: 180`): è una scelta per avere risposte rapide su hardware modesto. Può tagliare memoria o agenda molto lunghe. *Da verificare:* nel secondo giro dopo uno strumento i parametri vengono rimandati come testo.
- **Con Node 20** la ricerca automatica della chiave di FreeLLMAPI usa `node:sqlite` (Node 22), *da verificare*: servirebbe la chiave manuale.
- **Il controllo Internet usa un solo tentativo** e indirizzi fissi: in alcune reti potrebbe far passare Jarvis a Ollama anche quando Internet c'è.
- **Whisper scarta i segmenti** che contengono la parola «musica» o parentesi.
- **Calendario**, *da misurare*: i fusi orari si ricalcolano a ogni risposta; le occorrenze annullate di un evento ripetuto probabilmente compaiono ancora.
- **`data/tts-cache` cresce senza limite** (audio di ciò che Jarvis dice).
- **`calcolo.mjs`**: una virgola dopo il nome («Jarvis, quanto fa…») fa fallire il riconoscimento del conto; in pratica la frase va all'AI, che risponde comunque.

### Struttura del codice

- `server.mjs` e `app.js` restano lunghi; i tre rami di `think()` sono quasi uguali. `server.mjs` e `app.js` non si possono importare nei test perché partono subito: la logica provabile sta in `lib/`, `testo.js`, `interfaccia.js`.
- Molte parti dell'interfaccia sono descritte nell'HTML ma mai riempite (§12).

---

- **Telefonate non provate su hardware reale.** I backend `mac` e `ofono` sono scritti sulla documentazione e testati solo con comandi finti. Rischi: su Mac Telefono/FaceTime può chiedere un clic dopo `tel:`, la chiusura richiede il permesso Accessibilità e non si sa quando l'altro riaggancia; su Linux l'audio Bluetooth (HFP) verso casse e microfono del server può richiedere configurazione di PipeWire. Le chiamate in arrivo non sono gestite.

- **Alexa tramite Home Assistant, mai provata con un Echo vero.** Il comando `play_media … custom` e l'avvio automatico di Home Assistant sono scritti dalla documentazione. Il login ad Amazon è manuale e può richiedere di essere rifatto (codice a due passaggi, scadenza della sessione). Alexa Media Player è un progetto non ufficiale e può rompersi quando Amazon cambia qualcosa. Jarvis non riceve la risposta di Alexa, solo l'esito dell'invio del comando.

## 14. Ricette: come aggiungere qualcosa

### A. Un nuovo comando vocale locale (senza AI)

1. In `app.js` scrivi la regex accanto alle altre (`OPEN_WIN_CMD`, `SLEEP_CMD`…), **ancorata all'intera frase** (`^…$`).
2. In `handleIntent` aggiungi il ramo **prima** di `if (busy) return; await streamChatAndSpeak(text)`. Deve rispondere subito con `speak(...)` e non fare chiamate lente.
3. Usa `state.settings.addressAs` per rivolgerti all'utente.
4. Provalo senza microfono con il tasto `T`.

### B. Un nuovo strumento per l'AI

1. **Definizione** in `TOOLS` (`server.mjs`): nome, descrizione che dice *quando* usarlo, parametri con `required` e `additionalProperties: false`.
2. **Esecuzione** in `runTool`: leggi gli argomenti in modo sicuro, **valida ogni campo** (tipo, lunghezza, intervalli), esegui, restituisci una frase breve. Per aggiornare la pagina usa `emit({ type: "nome", … })`.
3. **Interfaccia** in `handleSseLine` dentro `streamChatAndSpeak` (`app.js`): aggiungi il ramo per il nuovo `type`. Oggi gestisce solo `waiting`, `brain`, `agenda`, `delta`.
4. Una riga in `instructions()` (sezione STRUMENTI) su quando usarlo, senza far nominare lo strumento a Jarvis.
5. Prova su **FreeLLMAPI, Ollama e OpenAI**.

### C. Un nuovo cervello

I due moduli esistenti hanno interfacce diverse (`streamChat` con o senza `onBrain`). Prima valuta se unificarle. Poi tocca: `brainMode()`, un nuovo ramo in `think()`, `applySetup()`, `setupStatus()`, il modulo in `index.html`/`app.js` e questo documento.

### D. Una nuova impostazione della voce

Ogni parametro che cambia l'audio deve entrare nella chiave di cache: in `tts()` (variabile `tag`) e in `Mouth.fetchAudio`. Svuota la cache al salvataggio.

### E. Un nuovo endpoint

Aggiungilo nella catena di `if` di `createServer` **prima** del 404 per `/api/`. Controlla il metodo, limita la dimensione, valida l'input, rispondi con errori chiari in JSON. Pensa a chi potrebbe chiamarlo con `--lan`. Documentalo in §7.2.

### F. Un nuovo file per il browser

Nella cartella principale, nome di **sole lettere minuscole** (`widgets.js`, non `widgets-2.js`), poi importalo da `app.js`. Se contiene logica pura, aggiungi un file in `tests/` e lancia `npm test`.

### G. Riattivare le risposte di carattere

Servirebbe importare `phrases.js` in `app.js`, provare `matchPhrase(text)` in `handleIntent` prima dell'AI, gestire il contesto (`ctx`), le card `#stats` e la musica. È una decisione da prendere (vedi §12).

---

## 15. Se qualcosa non va: dove guardare

Per prima cosa: tasto **`D`** nella pagina (diagnostica) e il terminale dove gira `npm start`, dove compaiono righe con `[mente]`, `[voce]`, `[rete]`. Due pagine di controllo rapido: `http://localhost:4173/api/voice/health` e `http://localhost:4173/api/net/health`.

| Sintomo | Causa probabile | Dove controllare |
|---|---|---|
| Non sente | Non è Chrome/Edge, microfono negato, pagina non su `localhost` | Diagnostica (`D`): righe MIC, ASCOLTO, REC |
| Sente ma non risponde | Guardia anti-eco attiva, Jarvis occupato, in standby | Riga STATO; prova `R` |
| Resta su "PARLA" | Fine frase non segnalata dal browser | Premi `R` |
| Voce robotica | Python mancante o servizio vocale spento | `/api/voice/health`, `npm run setup` |
| «Il mio cervello gratuito è spento» | FreeLLMAPI non avviato | Icona vicino all'orologio, pannello su `localhost:3001` |
| «Cervello gratuito non collegato» | Nessuna chiave trovata | Configura → passo 1 |
| «Tutte le intelligenze gratuite sono occupate» | Limiti giornalieri esauriti | Aggiungi chiavi in FreeLLMAPI o riprova più tardi |
| Errore 401 / 429 da OpenAI | Chiave non valida / credito finito | Configura / fatturazione OpenAI |
| Risponde in modo strano e "dimentica" chi è | Passato a Ollama con poco contesto | Riga MENTE; `/api/net/health` |
| Il calendario non compare | Link non iCal, o cancellato salvando la configurazione | Configura → passo 3 |
| Le finestre non si ricordano | Server spento durante il salvataggio | `data/windows.json` |
| La webcam si accende da sola | Precaricamento delle mani all'avvio | `preloadHandTracking` in `app.js` |

---

## 16. Se sposti Jarvis su un server Linux

Questa sezione è la guida unica per il server. Si legge in ordine: **16.1** capire cosa si installa, **16.2** installare, **16.3** i primi accessi (una volta sola), **16.4** la vita di tutti i giorni, **16.5** i problemi. La **16.6** descrive l'installazione «diretta» senza Docker, un'alternativa.

### 16.1 Cosa si installa e come ci si collega

Un solo comando installa **tutto**, senza nessuna password nostra, in contenitori Docker separati (uno per servizio):

| Contenitore | A cosa serve | Come si apre dal tuo computer |
|---|---|---|
| `nginx` | porta d'ingresso HTTPS di tutto | (è lui che risponde alle porte qui sotto) |
| `jarvis` | Jarvis (server Node + voce Python) | `https://NOME.local` |
| `freellmapi` | cervello gratuito (router di AI gratuite) | `https://NOME.local:3443` |
| `homeassistant` | collega Jarvis ad Alexa e agli Echo | `https://NOME.local:8443` |
| `voicestudio` | voce premium | `https://NOME.local:3943` |
| `ollama` | cervello locale di riserva (`gemma3:1b`) | solo interno, non si apre |

`NOME` è il risultato del comando `hostname` sul server. Se `NOME.local` non funziona sul tuo computer, usa l'IP del server (`https://192.168.x.y`): tutto funziona, ma i video di YouTube non si incorporano su un indirizzo IP (vedi §16.5).

Perché HTTPS: il browser concede il microfono solo su `localhost` o su HTTPS. Il certificato è autofirmato (lo crea lo script): la prima volta ogni porta mostra un avviso, **Avanzate → Procedi**. Sulla porta **443 non c'è nessuna password**: va bene su una rete di casa di cui ti fidi; **non aprire mai queste porte verso internet** (Jarvis non ha un'autenticazione propria, vedi §13). Le uniche richieste di accesso che incontri sono quelle dei programmi stessi (account FreeLLMAPI, chiave VoiceStudio, login Amazon): non le mettiamo noi e non si possono togliere.

### 16.2 Installare

Sul server serve solo la cartella del progetto (copiala o fai `git clone`). Lo script installa Docker se manca. Funziona su Debian (anche 12 «bookworm»), Ubuntu, CentOS Stream, Rocky, AlmaLinux, RHEL e Fedora.

```
cd jarvis
sudo ./deploy/compose/install.sh --dry-run     # (facoltativo) mostra cosa farebbe, senza fare niente
sudo ./deploy/compose/install.sh             # installa tutto
```

**Se prima avevi l'installazione diretta (§16.6)**: le sue porte (443, 3443, 8443, 3943, 4173) bloccano i contenitori. Spegnila con `sudo ./deploy/standalone/stop.sh` (ferma e disattiva all'avvio jarvis, nginx, freellmapi, homeassistant, voicestudio, ollama e gli eventuali contenitori singoli; **non cancella i dati**; `--dry-run` per provare, `--restore` per tornare indietro). L'installatore Compose si ferma con un messaggio chiaro se trova le porte ancora occupate.

**Nome `NOME.local` (avahi)**: l'installatore installa e attiva `avahi-daemon` **sul server** (non in un contenitore: i contenitori in rete «bridge» non possono annunciarsi via mDNS), mette `NOME.local` nel certificato e apre nel firewall la porta mDNS (UDP 5353). Non c'è nulla da rifare a mano.

**Link nella configurazione**: la pagina di configurazione di Jarvis mostra i link ai pannelli di FreeLLMAPI, Home Assistant e VoiceStudio (solo quelli installati).

A fine installazione lo script stampa gli indirizzi e cosa resta da fare a mano (§16.3). Si può rilanciare quando vuoi: non rifà ciò che esiste e **non tocca chiavi, account e dati**.

Opzioni (tutte facoltative; di serie c'è tutto): `--no-freellmapi`, `--no-homeassistant`, `--no-voicestudio`, `--no-ollama`, `--model NOME` (modello di Ollama, di serie `gemma3:1b`), `--no-backup`, `--dry-run`.

Cosa fa, in ordine: **1.** riconosce il sistema e installa Docker (script ufficiale get.docker.com) e il «compose» se mancano; **2.** crea le cartelle dei dati; **3.** crea il certificato (valido per nome, `nome.local` e IP; lo rifà da solo se cambia l'IP); **4.** scrive `.env` e le chiavi (cifratura di FreeLLMAPI, accesso di VoiceStudio), prepara Home Assistant con l'integrazione Alexa Media Player; **5.** costruisce Jarvis, scarica le altre immagini, avvia tutto e scarica il modello di Ollama; **6.** collega Home Assistant a Jarvis (utente, accesso dalla rete di casa senza password); **7.** attiva il backup notturno e apre le porte nel firewall.

La prima installazione scarica parecchio (circa 2,4 GB di modelli per VoiceStudio, più le immagini): serve pazienza e spazio su disco.

**Dove stanno i file** (nella cartella `deploy/compose/`):

| File | Cosa fa |
|---|---|
| `docker-compose.yml` | i servizi, i profili, la rete interna `172.28.0.0/24` (nginx ha l'indirizzo fisso `172.28.0.2`) |
| `Dockerfile` | immagine di Jarvis: Node 22 + Python (edge-tts) + espeak-ng, utente non-root |
| `nginx.conf` | porte 443/3443/8443/3943 → servizi, WebSocket, nessuna password; i nomi si risolvono a ogni richiesta, quindi nginx parte anche se un servizio facoltativo manca |
| `install.sh` · `info.sh` · `check.sh` · `update.sh` · `backup.sh` · `environment.sh` | installazione, verifica, aggiornamento, backup, utilità comune |
| `.env` | indirizzo, fuso orario, servizi attivi (`COMPOSE_PROFILES`), chiave di VoiceStudio, modello di Ollama (scritto dallo script) |
| `stato/` | **tutti i dati**: `jarvis/` (la cartella `data/` di Jarvis), `freellmapi/`, `homeassistant/`, `voicestudio/`, `ollama/`, `tls/` |

Per **spostare tutto su un altro server**: `docker compose down`, copia la cartella del progetto **con `stato/` e `.env`**, lancia `install.sh`.

Come si parlano i contenitori: Jarvis usa `http://freellmapi:3001/v1`, `http://homeassistant:8123`, `http://voicestudio:3900`, `http://ollama:11434` (variabili `FREELLM_URL`, `VOICESTUDIO_URL`, `OLLAMA_BASE_URL`, `JARVIS_OLLAMA_MODEL`; `HA_URL` sta in `data/secrets.json`). La cartella dati di FreeLLMAPI è montata anche dentro Jarvis (`/xdg/FreeLLMAPI`): così Jarvis trova da solo la chiave unica. Home Assistant si fida come proxy solo della rete interna dei contenitori (`trusted_proxies: 172.28.0.0/24`; nginx ha l'indirizzo fisso `172.28.0.2`, gli altri contenitori ricevono indirizzi da `.128` in su). Senza questa riga Home Assistant risponde «400 Bad Request» dietro nginx. Con Home Assistant 2026.12 il 400 restava anche con la riga giusta: per questo nginx **non gli manda `X-Forwarded-For`/`X-Forwarded-Proto`** (`nginx.conf`, blocco 8443), e per lui il client è nginx, che sta nelle reti fidate.

### 16.3 Primi accessi (una volta sola)

Tre servizi vogliono un'azione tua la prima volta. Ollama e nginx no: sono già pronti. I comandi `docker compose …` si lanciano dalla cartella `deploy/compose`.

**Scorciatoia:** `sudo ./deploy/compose/info.sh` mostra tutto insieme (il «setup code» di FreeLLMAPI già estratto dai log, la chiave API che chiede VoiceStudio e i passi per Alexa). L'installazione lo lancia da sola in fondo; puoi rilanciarlo quando vuoi.

**A) FreeLLMAPI — cervello gratuito**

1. Apri `https://NOME.local:3443` (avviso del certificato: Avanzate → Procedi).
2. Ricava il codice di primo uso: `docker compose logs freellmapi 2>&1 | grep -i "setup code"` → risposta tipo `First-run setup code: EPS5GZHYTH`; il codice è la parola in fondo. Se non compare, `docker compose restart freellmapi` e ripeti dopo qualche secondo (ne crea uno nuovo a ogni avvio finché non esiste un account).
3. Inserisci il codice, poi un nome utente (o email) e una password a tua scelta: servono solo per rientrare nel pannello, Jarvis non le usa e non le chiede.
4. Scheda **Keys**: incolla almeno una chiave gratuita (Google AI Studio, Groq, Cerebras…). Le chiavi si creano sui siti dei fornitori; quelle dell'app sul Mac non si possono copiare.
5. In Jarvis → CONFIGURA → cervello gratis: vedi quante AI sono pronte.

**B) Alexa — tramite Home Assistant** (il login ad Amazon lo puoi fare solo tu: codice a due passaggi / captcha)

1. Apri `https://NOME.local:8443` (dalla rete di casa entra senza password).
2. **Impostazioni → Dispositivi e servizi → Aggiungi integrazione → «Alexa Media Player»**.
3. Accedi con l'account Amazon (amazon.it), conferma il codice. Se chiede l'indirizzo di Home Assistant: `https://NOME.local:8443`.
4. Compaiono i tuoi Echo. Scrivi le frasi in `stato/jarvis/alexa.json` (l'esempio è già lì; con più Echo aggiungi `"echo": "media_player.…"`). Come funziona e come si usa: §6.14.
5. Verifica: `sudo ./deploy/compose/check.sh` deve dire «Jarvis ↔ Home Assistant collegati».

**C) VoiceStudio — voce premium**

1. Il primo avvio scarica ~2,4 GB di modelli: `docker compose logs -f voicestudio` (pronto quando `check.sh` dice «VoiceStudio pronto»).
2. La chiave di accesso è stata generata dallo script: la vedi a fine installazione e nel file `.env` (`OMNIVOICE_API_KEY`). Serve se apri l'interfaccia `https://NOME.local:3943`.
3. In Jarvis: CONFIGURA → voce → **VoiceStudio**. Finché non lo scegli, Jarvis usa le voci di prima.

### 16.4 Uso quotidiano

Tutti i comandi si lanciano dalla cartella `deploy/compose`.

| Cosa vuoi | Comando |
|---|---|
| Sta andando tutto? | `sudo ./check.sh` |
| Aggiornare (backup → ricostruzione → riavvio) e **applicare ogni correzione del progetto a un'installazione già fatta** (configurazioni, rete, link, firewall: nessun comando a mano) | `sudo ./update.sh` (se la cartella è un clone git fa prima `git pull`; altrimenti copia prima la nuova versione sopra la cartella, **senza cancellare `stato/` e `.env`**) |
| Backup a mano | `sudo ./backup.sh` → `/var/backups/jarvis-stack` (14 copie, solo root; ogni notte alle 03:30 da solo; contiene chiavi e login: custodiscilo) |
| Vedere i messaggi di un servizio | `docker compose logs -f jarvis` (o `freellmapi`, `homeassistant`, `voicestudio`, `ollama`, `nginx`) |
| Riavviare un servizio | `docker compose restart jarvis` |
| Fermare / riaccendere tutto | `docker compose down` / `docker compose up -d` |
| Cambiare modello di Ollama | `docker compose exec ollama ollama pull NOME` e, in Jarvis, scegli il modello (o rilancia `install.sh --model NOME`) |
| Togliere un servizio | rilancia `install.sh` con `--no-…`, poi `docker compose down` e `up -d` |

Tutti i contenitori ripartono da soli dopo un riavvio del server o un errore (`restart: unless-stopped`).

### 16.5 Se qualcosa non va

Per prima cosa: `sudo ./check.sh` (nella cartella `deploy/compose`): dice quale servizio non va e quale comando guardare.

| Sintomo | Causa e rimedio |
|---|---|
| `https://IP:4173` → ERR_SSL_PROTOCOL_ERROR | La 4173 non esiste da fuori e parla solo HTTP. Usa `https://NOME.local` (porta 443, senza numero). |
| Il browser dice che il sito non è sicuro | È il certificato autofirmato: Avanzate → Procedi. |
| Il microfono non si attiva | Serve HTTPS (o `localhost`): apri `https://NOME.local`, non `http://`. |
| `NOME.local` non si apre | Il tuo computer non risolve i nomi `.local`: usa l'IP, oppure installa/attiva mDNS (Avahi sul server c'è già). I video YouTube vogliono un nome, non un IP. |
| YouTube: «video non disponibile» | Pagina aperta da un indirizzo IP: aprila da `https://NOME.local`. |
| «Failed to fetch» creando l'account FreeLLMAPI | nginx deve passare `Host` con la porta (`$http_host`): la versione attuale lo fa; se hai file vecchi, aggiorna e `docker compose up -d`. |
| «FreeLLMAPI è acceso ma non ha ancora nessuna AI pronta» | Nel pannello non ci sono chiavi: aggiungile in **Keys**. Nel frattempo Jarvis usa Ollama. |
| Jarvis non trova da solo la chiave di FreeLLMAPI | Copia la «Unified API key» dal pannello e incollala nella pagina di Jarvis (CONFIGURA → cervello gratis). |
| Ho perso la password del pannello FreeLLMAPI | Non serve a Jarvis. Per ricrearla: `docker compose stop freellmapi`, sposta `stato/freellmapi/freeapi.db` (perdi le chiavi inserite), `docker compose start freellmapi`, ripeti §16.3-A. |
| Jarvis dice «Alexa non è raggiungibile» | `check.sh` mostra il motivo: Home Assistant spento, login Amazon da rifare o più Echo senza `"echo"` in `alexa.json`. |
| Home Assistant già configurato a mano, il collegamento automatico fallisce | Crea un «token di lunga durata» (profilo → Sicurezza), scrivilo in `stato/jarvis/secrets.json` come `"HA_TOKEN"` con `"HA_URL": "http://homeassistant:8123"`, poi `docker compose restart jarvis`. Non cancellare `stato/homeassistant`: contiene il login Amazon. |
| VoiceStudio «non ancora pronto» | Sta scaricando i modelli: `docker compose logs -f voicestudio`. |
| `install.sh` dice che Docker non si installa | Leggi l'errore sopra; su sistemi molto vecchi (CentOS 7/RHEL 7) non è supportato: usa Rocky/AlmaLinux 9 o Debian 12. |
| Conflitto di rete `172.28.0.0/24` | La subnet è già usata: cambia subnet e indirizzo di nginx in `docker-compose.yml` e `trusted_proxies` in `install.sh`. |

**Limiti noti:** non provato su un server reale (stack controllato con simulazioni `--dry-run`, test e controlli di sintassi): il primo collaudo vero è l'installazione sul tuo server, se un passo fallisce rilancia lo script (è sicuro) e riporta l'errore. Certificato solo autofirmato (Let's Encrypt c'è solo nell'installazione diretta). Su macchine ARM l'immagine di VoiceStudio può non esistere. Le telefonate Bluetooth (§6.13) non sono pensate per i contenitori. Il passaggio automatico di Home Assistant (`/api/onboarding`) è scritto dalla documentazione: se un passo fallisce lo script lo dice e si finisce dal browser.

### 16.6 Alternativa: installazione diretta, senza Docker

Installa Jarvis come servizio di sistema (`/opt/jarvis`, systemd) con nginx sul server; FreeLLMAPI e Home Assistant sono opzionali (`--freellmapi`, `--homeassistant`, in contenitore singolo, Docker o Podman). **Non include VoiceStudio.** Con questa strada: Home Assistant si apre su `https://NOME.local:8443`, FreeLLMAPI su `https://NOME.local:3443`; per i primi accessi di §16.3 al posto di `docker compose logs …` si usa `sudo journalctl -u freellmapi --no-pager | grep -i "setup code"` (e `homeassistant` per Home Assistant), e i file stanno in `/opt/jarvis/data`, `/opt/jarvis/.config/FreeLLMAPI`, `/var/lib/homeassistant`, `/etc/jarvis`. Se un collegamento di Home Assistant fallisce, vale il rimedio del token di lunga durata in §16.5 (con `"HA_URL": "http://127.0.0.1:8123"` in `/opt/jarvis/data/secrets.json`).

#### 16.6.1 Installare

```
git clone <il tuo repository> jarvis && cd jarvis        (oppure copia la cartella sul server)
sudo ./deploy/standalone/install.sh --dry-run                        # mostra cosa farebbe, senza fare niente
sudo ./deploy/standalone/install.sh                                # installa davvero
```

Opzioni utili: `--freellmapi` (cervello gratuito, pannello su :3443), `--ollama` (installa Ollama e scarica `gemma3:1b`, cambiabile con `--model`), `--domain nome --email indirizzo` (certificato vero Let's Encrypt), `--whisper`, `--piper`, `--phone`, `--no-proxy`, `--port`, `--dir`, `--password`. `./deploy/standalone/install.sh --help` le elenca tutte.

Cosa fa, in ordine:

1. riconosce il sistema; 2. installa i pacchetti (Python 3 + venv, nginx, openssl, rsync, espeak-ng); 3. se Node è assente o più vecchio della 20 (su Debian 12 c'è la 18) installa la **22 dal repository ufficiale NodeSource**; 4. crea l'utente di sistema `jarvis` e copia il codice in `/opt/jarvis`; 5. esegue `setup.mjs` come quell'utente (moduli, ambiente Python, voce); 6. scrive `/etc/jarvis/jarvis.env` e il servizio systemd `jarvis.service`; 7. mette davanti **nginx con HTTPS** (la password è facoltativa: `--with-password`); 8. attiva il backup notturno; 9. avvia e controlla che risponda.

Si può rilanciare quando vuoi: aggiorna il codice e **non tocca mai `data/`** né `/etc/jarvis/jarvis.env`.

#### 16.6.2 Come si raggiunge

- Jarvis ascolta solo su `127.0.0.1:4173`; da fuori si entra da **nginx** su `https://indirizzo-del-server` (porta 443, **non** 4173: quella parla solo HTTP). **Di serie non c'è password**: va bene su una rete di casa di cui ti fidi, e **non** si apre mai la 443 verso internet. Con `--with-password` nginx chiede utente `jarvis` e una password generata (in `/etc/jarvis/accesso.txt`). Per toglierla o metterla a mano: cancella/aggiungi le righe `auth_basic` in `/etc/nginx/conf.d/jarvis*.conf` e `sudo systemctl reload nginx`.
- **Perché HTTPS:** il browser concede il microfono solo su `localhost` o su HTTPS. Con il certificato autofirmato (predefinito) il browser avvisa la prima volta: «Avanzate → Procedi». Con `--domain` il certificato è vero e si rinnova da solo.
- **Senza password chiunque in rete può usare Jarvis** (memoria, chiavi inserite, configurazione): Jarvis non ha un'autenticazione propria (vedi §13). Non aprire mai la porta 4173 direttamente: resta su `127.0.0.1`.
- **Senza nginx** (`--no-proxy`): `ssh -L 4173:localhost:4173 utente@server` e poi `http://localhost:4173` sul tuo computer: il microfono funziona perché per il browser è `localhost`.
- Le risposte arrivano a pezzi (streaming): nginx ha `proxy_buffering off`, se metti un tuo proxy fai lo stesso.

#### 16.6.3 Gli automatismi

| Comando | A cosa serve |
|---|---|
| `sudo deploy/standalone/install.sh` | installazione (e riparazione) completa |
| `sudo deploy/standalone/update.sh /percorso/nuova/versione` | backup, copia della nuova versione, riavvio, controllo; se non risponde dice come tornare indietro (`git pull` se `/opt/jarvis` è un clone) |
| `sudo deploy/standalone/check.sh` | «sta andando tutto?»: servizi, porta, HTTPS, voce, Ollama, backup, spazio |
| `sudo deploy/standalone/backup.sh` | copia di `data/` in `/var/backups/jarvis` (14 copie, solo root; ogni notte alle 03:30 con `jarvis-backup.timer`) |
| `sudo deploy/standalone/uninstall.sh [--delete-data]` | toglie servizio e nginx; tiene i dati salvo `--delete-data` |
| `sudo systemctl restart jarvis` · `sudo journalctl -u jarvis -f` | riavvio e log |

Il servizio riparte da solo dopo un errore (`Restart=on-failure`) e all'avvio del server. È protetto: `ProtectSystem=strict`, scrive solo in `/opt/jarvis/data`. Le impostazioni (porta, `--veloce`, `JARVIS_PHONE`, chiavi come `OPENAI_API_KEY`) stanno in `/etc/jarvis/jarvis.env`; dopo averle cambiate: `sudo systemctl restart jarvis`.

Per provare gli script senza installare niente: `npm test` (controlla la sintassi e simula Debian, Ubuntu, CentOS, Rocky con `--dry-run`).

#### 16.6.4 Cose da sapere

1. **Il browser continua a servire microfono, webcam e altoparlanti**: il server ospita solo la parte backend. Per questo Jarvis sul server non ha bisogno di schede audio.
2. **Telefonate:** su un server l'audio della chiamata passa dal Bluetooth/scheda audio **del server**, non dal tuo browser. Hanno senso solo se il server sta in casa con casse e microfono collegati. `--phone` installa Bluetooth e oFono; la configurazione è in §6.13 e va provata sul campo (`npm run telefono:diagnosi`). Su CentOS/Rocky oFono può non essere nei repository.
3. **FreeLLMAPI (cervello gratuito)**: sul Mac è l'app desktop; sul server si installa con `--freellmapi` come servizio `freellmapi.service` (immagine ufficiale `ghcr.io/tashfeenahmed/freellmapi`; Docker su Debian/Ubuntu, Podman su CentOS/Rocky/Alma), **tutto sul server**, senza tunnel:
   - il router sta su `127.0.0.1:3001` e Jarvis lo trova da solo, come sul Mac: il suo database sta in `/opt/jarvis/.config/FreeLLMAPI/freeapi.db`, proprio dove `cervello-gratis.mjs` cerca la chiave unica per l'utente `jarvis`;
   - il **pannello** si apre dal tuo computer su `https://indirizzo-del-server:3443` (stesso certificato e stesse regole di Jarvis; nginx fa da porta d'ingresso). La pagina di configurazione di Jarvis lo linka grazie a `FREELLM_DASHBOARD` in `/etc/jarvis/jarvis.env`;
   - **una volta sola**: apri il pannello, inserisci il codice di configurazione (lo script lo stampa alla fine; altrimenti `sudo journalctl -u freellmapi | grep -i "setup code"`) e in *Keys* aggiungi almeno una chiave gratuita. Come sul Mac, le chiavi dei fornitori vanno inserite da te: nessun servizio gratuito si può attivare al posto tuo;
   - la chiave di cifratura sta in `/etc/jarvis/freellmapi.env` ed è nel backup notturno: **non perderla**;
   - *da verificare sul server vero:* che il contenitore, avviato con l'utente `jarvis`, scriva il database in `/data/freeapi.db` e che il nome del file `unified_api_key` sia quello atteso. Se Jarvis non trova la chiave, copia la «Unified API key» dal pannello e incollala nella pagina di Jarvis.
   - Non installati dallo script: **VoiceStudio** (voce premium, di solito su un altro computer: si indica l'indirizzo nella pagina) e ElevenLabs/calendario/OpenAI, che sono solo chiavi da inserire nella pagina di configurazione.
4. **Ollama sul server** usa la CPU: con `gemma3:1b` va bene; modelli grandi richiedono RAM e tempo.
5. **Gli indirizzi `127.0.0.1`** di Python, Ollama e VoiceStudio presuppongono che tutto giri sulla stessa macchina (ed è così con questo schema).
6. **Non provato su un server reale.** Gli script sono stati scritti con la documentazione delle distribuzioni e verificati con `--dry-run` e con i test, ma la prima installazione vera su Debian 12 è il collaudo: se un passo fallisce, rilancia lo script (è sicuro) e mandami l'errore.
7. **CentOS 7 / RHEL 7** sono troppo vecchi (Python 3.6): usa Rocky/AlmaLinux 9 o Debian 12.

---

*Fine del documento. Se cambi un endpoint, una variabile, un file o un comportamento visibile, aggiorna la sezione corrispondente nello stesso intervento — in entrambe le lingue (`ARCHITECTURE.md` e `ARCHITECTURE.en.md`).*
