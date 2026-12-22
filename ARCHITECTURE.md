# Come funziona J.A.R.V.I.S.

> Guida all'architettura, scritta per chi **non ha mai programmato**.
> Ricavata leggendo il codice reale il **1 dicembre 2026**. Se codice e documento divergono, il codice ha ragione: correggi il documento.
> Per installare e usare Jarvis vedi `README.md` e `AGENTS.md`. Qui spieghiamo **come è fatto dentro**.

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
16. [Se sposti Jarvis su un server Linux](#16-se-sposti-jarvis-su-un-server-linux)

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
| `deploy/installa.sh` · `aggiorna.sh` · `controlla.sh` · `backup.sh` · `disinstalla.sh` · `comune.sh` | Installazione su server Linux (Debian/Ubuntu/CentOS…), aggiornamento, controllo, backup (vedi §16) | Bash |
| `lib/think.mjs` | Filtri sulla risposta dell'AI: toglie i `<think>…</think>` e l'etichetta «Jarvis:» iniziale | Node |
| `lib/dataora.mjs` | Risponde subito a «che giorno è / quanti ne abbiamo / che ore sono» senza AI | Node |
| `setup.mjs` | Installazione: dipendenze e ambiente Python (`npm run setup`) | Node |
| `voice_service.py` | Voce (`edge-tts`) e trascrizione (Whisper, facoltativo) | Python |
| `index.html` | Lo scheletro della pagina: tutti i riquadri e il modulo di configurazione | Browser |
| `styles.css` | L'aspetto grafico, compresi i due temi | Browser |
| `app.js` | **Il direttore d'orchestra** del frontend | Browser |
| `audio.js` | Orecchie (`Ears`), bocca (`Mouth`), effetti sonori (`sfx`) | Browser |
| `scene.js` | La grafica 3D (l'orb di Jarvis e l'Occhio di Sauron) | Browser |
| `hand.js` | Riconoscimento delle mani con la webcam | Browser |
| `window.js` | Le finestre olografiche che si trascinano | Browser |
| `testo.js` | Funzioni pure sul testo: `stripThinkTags`, `extractSpeakableSentences`, `isGreetingOnly` | Browser |
| `interfaccia.js` | Disegno **sicuro** (senza `innerHTML`) di agenda e lista modelli | Browser |
| `youtube.js` | Lettore YouTube in **una sola** finestra olografica (IFrame Player API), passa al risultato successivo se un video non è incorporabile | Browser |
| `telefono.js` | Finestra della chiamata, cronometro, TERMINA; durante la chiamata Jarvis non esegue comandi | Browser |
| `comanditelefono.js` | Capisce «chiama *contatto*» e le risposte sì/no/scelta | Browser |
| `comandimedia.js` | Comandi vocali per i video: «riproduci…», pausa, riprendi, volume, prossimo, chiudi | Browser |
| `phrases.js` | Risposte rapide "di carattere" (oggi **non collegate**, vedi §12) | Browser |
| `package.json` | Nome, versione, comandi (`npm start`, `npm run setup`, `npm test`) | Node |
| `requirements.txt`, `requirements-whisper.txt` | Librerie Python (voce / Whisper) | Python |
| `README.md`, `AGENTS.md` | Istruzioni per l'utente e per gli assistenti AI | — |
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
3. Alla fine del file parte `boot()`: avvia l'orologio, applica il tema, controlla Internet ogni 60 secondi, ripristina le finestre, **precarica il riconoscimento delle mani (e accende la webcam)**, e chiede al server lo stato iniziale (`/api/bootstrap`).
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
    ├─ 6. tema Sauron / Jarvis         → cambia tema
    ├─ 7. riposa / standby             → mette in standby
    └─ 8. niente di tutto ciò          → se non sei occupato, va all'AI (streamChatAndSpeak)
```

I passi 1–7 sono **locali**: nessuna rete, risposta immediata. Solo il passo 8 chiama il server. **Regola d'oro**: non mettere mai operazioni lente prima del passo 8.

### 6.6 I comandi vocali locali (frasi che funzionano)

Le espressioni sono scritte in `app.js` come "regex" (schemi di testo). Quasi tutte devono corrispondere all'**intera frase**: una frase normale che contiene per caso una di queste parole non le attiva.

| Dici | Succede |
|---|---|
| «apri / crea / mostra / nuova (una) finestra (di/per/su/con) *argomento*» | Nuova finestra. Se l'argomento contiene "appunt" o "nota", è un blocco note modificabile |
| «chiudi la finestra» / «chiudi tutte le finestre» | Chiude quella in primo piano / tutte |
| «ingrandisci» / «rimpicciolisci la finestra» | Cambia la dimensione di un quarto |
| «attiva / accendi le mani» (anche «webcam», «telecamera») | Avvia il tracciamento mani |
| «disattiva / spegni le mani» | Lo ferma |
| «modalità / tema / passa a / attiva Sauron» oppure «…Jarvis» | Cambia tema (qui basta che la frase **contenga** l'espressione) |
| «riproduci *titolo*» / «riproduci *titolo* di *artista*» (anche «fai partire», «suona», «fammi sentire», «metti la canzone») | Cerca su YouTube e riproduce il risultato più adatto nella finestra video (sempre la stessa). Se un video non si può incorporare passa al successivo |
| «pausa», «riprendi», «alza / abbassa il volume», «prossimo», «chiudi il video» | Governano il video aperto. Mentre un video suona si possono dire senza «Jarvis»; ogni altra richiesta richiede «Jarvis …» (il microfono sente anche la musica) |
| «riposa», «vai in standby», «buonanotte», «stop ascolto» | Standby |
| «Ciao Jarvis», «ehi», «buongiorno»… | Briefing: saluto, impegni di oggi, «dimmi pure» |
| «svegliati» o «Jarvis» (in standby) | Si risveglia e fa il briefing |

### 6.7 La voce di uscita (`Mouth` in `audio.js`)

1. `say(frase)` ripulisce il testo (toglie `*`, `#`, ecc.), la mette in una **coda** e **chiede subito l'audio** al server (così le frasi successive sono già pronte).
2. `next()` prende la frase in testa alla coda, aspetta l'audio e lo riproduce con **Web Audio** (volume ×2 più un compressore che uniforma i livelli).
3. Se `/api/tts` fallisce, per **quella frase** usa la voce del browser (`speechSynthesis`).
4. Con il **tema Sauron** il suono viene rallentato (×0,82) e passa da filtri, saturazione e riverbero per diventare cupo.
5. Mentre parla, un analizzatore misura il volume e lo passa alla scena 3D: l'orb "pulsa" con la voce.
6. La coda ha un interruttore `open`: durante lo streaming resta `true` (così Jarvis sa che **arriveranno altre frasi**). Alla fine va rimesso a `false` seguito da `next()`, altrimenti resta bloccato su "PARLA".

La cache in memoria usa come chiave `tema|testo`.

### 6.8 Lo streaming della risposta (`streamChatAndSpeak`)

1. Mette `busy` e `mouth.open` a `true`, mostra "ELABORO…".
2. Invia `{ message, history }` (ultimi 12 messaggi) a `/api/chat/stream`.
3. Legge le righe SSE una per una:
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

Disegna con **three.js** e un effetto "bagliore": un orb di punti collegati (tema Jarvis) o un Occhio infuocato (tema Sauron). La pagina le dice cosa sta succedendo (ascolto, pensiero, voce, livello del microfono) e lei reagisce. Le uniche chiamate che `app.js` usa sono: `setTheme`, `setMode`, `wake`, `setLevel`, `setMic`, `setSpeaking`, `burstSynapses`.

### 6.11 I temi

- **Jarvis** (azzurro) e **Sauron** (arancio). Cambiano grafica, scena, aspetto delle finestre e **voce** (con Sauron la voce gratuita è più grave e lenta, con effetti).
- Si cambiano dalla finestra Configura o a voce.
- La scelta è salvata **solo nel browser** (`localStorage`, chiave `jarvis_theme`), non sul server.

### 6.12 I tasti

| Tasto | Cosa fa |
|---|---|
| `D` | Mostra/nasconde la **diagnostica** (stato, microfono, motore, voce, cervello, ultimo testo sentito, note) |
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
| `/api/net/health` | GET | C'è Internet? Quale cervello è attivo? Ollama risponde? |
| `/api/voice/health` | GET | Il servizio vocale è vivo? C'è Whisper? |
| `/api/tts` | POST | Da testo a mp3 (massimo 1200 caratteri) |
| `/api/stt` | POST | Da audio a testo (passa l'audio al servizio Python) |
| `/api/chat/stream` | POST | **La conversazione**, in streaming (SSE) |
| *tutto il resto* | GET | I file della pagina, ma **solo quelli consentiti** (vedi §11) |

### 7.3 I messaggi SSE che il server manda durante una risposta

| Tipo | Contenuto | La pagina lo usa? |
|---|---|---|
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

`tts(testo, qualità, tema)` sceglie il motore così:

```
 tema Sauron (e motore ≠ VoiceStudio) ─► voce gratuita con profilo Sauron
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

Il modulo "Attiviamo J.A.R.V.I.S." in `index.html` ha quattro passi: cervello, voce, calendario, tema. Il server controlla (ove possibile) che FreeLLMAPI, la chiave OpenAI/ElevenLabs, Ollama, VoiceStudio e il link del calendario funzionino davvero, e risponde con eventuali errori in italiano. Le chiavi si inseriscono **nella pagina**, mai in chat, e vengono scritte in `data/secrets.json` (permessi riservati al solo utente). Regole: i valori si **verificano prima e si salvano dopo**; un campo calendario vuoto **non** scollega il calendario (serve il pulsante **SCOLLEGA**, che invia `calendarUnlink`); gli indirizzi devono essere `http`/`https`.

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
| `tts-cache/` | Gli mp3 già generati (cresce, non si svuota da sola) | Si può cancellare |
| `models/` | Modelli di Whisper | Si può cancellare (verranno riscaricati) |

> Dentro `data/` ci sono anche dati personali (agenda, ricordi, frasi pronunciate). Non copiarla in chat, non metterla in git, non mandarla a nessuno.

### Nel browser (`localStorage`)

| Chiave | Contenuto |
|---|---|
| `jarvis_theme` | Il tema scelto |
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
| `OLLAMA_BASE_URL`, `JARVIS_OLLAMA_MODEL` | Ollama | `localhost:11434` / primo modello |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Voce ElevenLabs | — |
| `YOUTUBE_API_KEY` | *Facoltativa.* Chiave gratuita di YouTube Data API: ricerca più stabile, solo video incorporabili (`data/secrets.json` o variabile d'ambiente) | — |
| `JARVIS_PHONE` / `PHONE_BACKEND` | Backend telefono: `auto` (Mac→mac, Linux→ofono), `mac`, `ofono`, `simulato`, `nessuno` (variabile d'ambiente o `data/secrets.json`) | `auto` |
| `JARVIS_PHONE_CONFERMA` | `1`: su Mac preme Invio dopo `tel:` | spento |
| `JARVIS_VOICE=voicestudio` | Usa VoiceStudio | spento |
| `VOICESTUDIO_URL`, `VOICESTUDIO_MODEL`, `VOICESTUDIO_VOICE` | VoiceStudio | `localhost:3900`, `omnivoice`, `default` |
| `JARVIS_VOICE_PORT` | Porta del servizio Python | `8765` |
| `SAURON_TTS_VOICE`, `SAURON_TTS_RATE`, `SAURON_TTS_PITCH` | Voce del tema Sauron | `it-IT-DiegoNeural`, `-14%`, `-18Hz` |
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
6. **Cache audio.** Ogni parametro che cambia la voce deve entrare nella chiave di cache, sul server (`tts()`) e nel browser (`Mouth.fetchAudio`, che oggi usa solo `tema|testo`). *Perché:* altrimenti si riascoltano voci vecchie.
7. **Risposte "da parlare".** Frasi brevi, niente markdown, niente emoji. Se cambi `instructions()` mantieni questi vincoli.
8. **Tre cervelli, un solo comportamento.** Ogni modifica a strumenti o flusso va provata su FreeLLMAPI, Ollama e OpenAI. Il passaggio automatico a Ollama senza Internet **non deve scrivere** nella configurazione.
9. **Nomi dei file frontend.** Un nuovo file `.js` del browser va nella cartella principale con un nome di **sole lettere minuscole** (niente trattini o numeri), altrimenti il server non lo mostra. I `.mjs` non vengono mai serviti.
10. **Dati esterni mai come HTML.** Titoli del calendario, nomi dei modelli, testo dell'AI: si inseriscono con `textContent` o `createElement`, **mai** con `innerHTML`.
11. **Memoria leggibile a mano.** Non cambiare i titoli `## …` di `JARVIS-MEMORIA.md` senza una migrazione.
12. **`data/` non si committa e non si legge** se non serve.
13. **Italiano ovunque**: commenti, nomi, messaggi, log (`[mente]`, `[voce]`, `[rete]`).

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

## 14. Ricette: come aggiungere qualcosa

### A. Un nuovo comando vocale locale (senza AI)

1. In `app.js` scrivi la regex accanto alle altre (`OPEN_WIN_CMD`, `SLEEP_CMD`…), **ancorata all'intera frase** (`^…$`).
2. In `handleIntent` aggiungi il ramo **prima** di `if (busy) return; await streamChatAndSpeak(text)`. Deve rispondere subito con `speak(...)` e non fare chiamate lente.
3. Usa `state.settings.addressAs` per rivolgerti all'utente.
4. Provalo senza microfono con il tasto `T`.

### B. Un nuovo strumento per l'AI

1. **Definizione** in `TOOLS` (`server.mjs`): nome, descrizione che dice *quando* usarlo, parametri con `required` e `additionalProperties: false`.
2. **Esecuzione** in `runTool`: leggi gli argomenti in modo sicuro, **valida ogni campo** (tipo, lunghezza, intervalli), esegui, restituisci una frase breve. Per aggiornare la pagina usa `emit({ type: "nome", … })`.
3. **Interfaccia** in `handleSseLine` dentro `streamChatAndSpeak` (`app.js`): aggiungi il ramo per il nuovo `type`. Oggi gestisce solo `brain`, `agenda`, `delta`.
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

Tutto l'occorrente sta nella cartella `deploy/`. Funziona su **Debian (anche 12 «bookworm»), Ubuntu, CentOS Stream, Rocky, AlmaLinux, RHEL e Fedora** con lo stesso comando: lo script riconosce il sistema (`/etc/os-release`) e usa `apt` oppure `dnf`.

### 16.1 Installare

```
git clone <il tuo repository> jarvis && cd jarvis        (oppure copia la cartella sul server)
sudo ./deploy/installa.sh --prova                        # mostra cosa farebbe, senza fare niente
sudo ./deploy/installa.sh                                # installa davvero
```

Opzioni utili: `--freellmapi` (cervello gratuito, pannello su :3443), `--ollama` (installa Ollama e scarica `gemma3:1b`, cambiabile con `--modello`), `--dominio nome --email indirizzo` (certificato vero Let's Encrypt), `--whisper`, `--piper`, `--telefono`, `--senza-proxy`, `--porta`, `--cartella`, `--password`. `./deploy/installa.sh --help` le elenca tutte.

Cosa fa, in ordine:

1. riconosce il sistema; 2. installa i pacchetti (Python 3 + venv, nginx, openssl, rsync, espeak-ng); 3. se Node è assente o più vecchio della 20 (su Debian 12 c'è la 18) installa la **22 dal repository ufficiale NodeSource**; 4. crea l'utente di sistema `jarvis` e copia il codice in `/opt/jarvis`; 5. esegue `setup.mjs` come quell'utente (moduli, ambiente Python, voce); 6. scrive `/etc/jarvis/jarvis.env` e il servizio systemd `jarvis.service`; 7. mette davanti **nginx con HTTPS** (la password è facoltativa: `--con-password`); 8. attiva il backup notturno; 9. avvia e controlla che risponda.

Si può rilanciare quando vuoi: aggiorna il codice e **non tocca mai `data/`** né `/etc/jarvis/jarvis.env`.

### 16.2 Come si raggiunge

- Jarvis ascolta solo su `127.0.0.1:4173`; da fuori si entra da **nginx** su `https://indirizzo-del-server` (porta 443, **non** 4173: quella parla solo HTTP). **Di serie non c'è password**: va bene su una rete di casa di cui ti fidi, e **non** si apre mai la 443 verso internet. Con `--con-password` nginx chiede utente `jarvis` e una password generata (in `/etc/jarvis/accesso.txt`). Per toglierla o metterla a mano: cancella/aggiungi le righe `auth_basic` in `/etc/nginx/conf.d/jarvis*.conf` e `sudo systemctl reload nginx`.
- **Perché HTTPS:** il browser concede il microfono solo su `localhost` o su HTTPS. Con il certificato autofirmato (predefinito) il browser avvisa la prima volta: «Avanzate → Procedi». Con `--dominio` il certificato è vero e si rinnova da solo.
- **Senza password chiunque in rete può usare Jarvis** (memoria, chiavi inserite, configurazione): Jarvis non ha un'autenticazione propria (vedi §13). Non aprire mai la porta 4173 direttamente: resta su `127.0.0.1`.
- **Senza nginx** (`--senza-proxy`): `ssh -L 4173:localhost:4173 utente@server` e poi `http://localhost:4173` sul tuo computer: il microfono funziona perché per il browser è `localhost`.
- Le risposte arrivano a pezzi (streaming): nginx ha `proxy_buffering off`, se metti un tuo proxy fai lo stesso.

### 16.3 Gli automatismi

| Comando | A cosa serve |
|---|---|
| `sudo deploy/installa.sh` | installazione (e riparazione) completa |
| `sudo deploy/aggiorna.sh /percorso/nuova/versione` | backup, copia della nuova versione, riavvio, controllo; se non risponde dice come tornare indietro (`git pull` se `/opt/jarvis` è un clone) |
| `sudo deploy/controlla.sh` | «sta andando tutto?»: servizi, porta, HTTPS, voce, Ollama, backup, spazio |
| `sudo deploy/backup.sh` | copia di `data/` in `/var/backups/jarvis` (14 copie, solo root; ogni notte alle 03:30 con `jarvis-backup.timer`) |
| `sudo deploy/disinstalla.sh [--elimina-dati]` | toglie servizio e nginx; tiene i dati salvo `--elimina-dati` |
| `sudo systemctl restart jarvis` · `sudo journalctl -u jarvis -f` | riavvio e log |

Il servizio riparte da solo dopo un errore (`Restart=on-failure`) e all'avvio del server. È protetto: `ProtectSystem=strict`, scrive solo in `/opt/jarvis/data`. Le impostazioni (porta, `--veloce`, `JARVIS_PHONE`, chiavi come `OPENAI_API_KEY`) stanno in `/etc/jarvis/jarvis.env`; dopo averle cambiate: `sudo systemctl restart jarvis`.

Per provare gli script senza installare niente: `npm test` (controlla la sintassi e simula Debian, Ubuntu, CentOS, Rocky con `--prova`).

### 16.4 Cose da sapere

1. **Il browser continua a servire microfono, webcam e altoparlanti**: il server ospita solo la parte backend. Per questo Jarvis sul server non ha bisogno di schede audio.
2. **Telefonate:** su un server l'audio della chiamata passa dal Bluetooth/scheda audio **del server**, non dal tuo browser. Hanno senso solo se il server sta in casa con casse e microfono collegati. `--telefono` installa Bluetooth e oFono; la configurazione è in §6.13 e va provata sul campo (`npm run telefono:diagnosi`). Su CentOS/Rocky oFono può non essere nei repository.
3. **FreeLLMAPI (cervello gratuito)**: sul Mac è l'app desktop; sul server si installa con `--freellmapi` come servizio `freellmapi.service` (immagine ufficiale `ghcr.io/tashfeenahmed/freellmapi`; Docker su Debian/Ubuntu, Podman su CentOS/Rocky/Alma), **tutto sul server**, senza tunnel:
   - il router sta su `127.0.0.1:3001` e Jarvis lo trova da solo, come sul Mac: il suo database sta in `/opt/jarvis/.config/FreeLLMAPI/freeapi.db`, proprio dove `cervello-gratis.mjs` cerca la chiave unica per l'utente `jarvis`;
   - il **pannello** si apre dal tuo computer su `https://indirizzo-del-server:3443` (stesso certificato e stesse regole di Jarvis; nginx fa da porta d'ingresso). La pagina di configurazione di Jarvis lo linka grazie a `FREELLM_DASHBOARD` in `/etc/jarvis/jarvis.env`;
   - **una volta sola**: apri il pannello, inserisci il codice di configurazione (lo script lo stampa alla fine; altrimenti `sudo journalctl -u freellmapi | grep -i "setup code"`) e in *Keys* aggiungi almeno una chiave gratuita. Come sul Mac, le chiavi dei fornitori vanno inserite da te: nessun servizio gratuito si può attivare al posto tuo;
   - la chiave di cifratura sta in `/etc/jarvis/freellmapi.env` ed è nel backup notturno: **non perderla**;
   - *da verificare sul server vero:* che il contenitore, avviato con l'utente `jarvis`, scriva il database in `/data/freeapi.db` e che il nome del file `unified_api_key` sia quello atteso. Se Jarvis non trova la chiave, copia la «Unified API key» dal pannello e incollala nella pagina di Jarvis.
   - Non installati dallo script: **VoiceStudio** (voce premium, di solito su un altro computer: si indica l'indirizzo nella pagina) e ElevenLabs/calendario/OpenAI, che sono solo chiavi da inserire nella pagina di configurazione.
4. **Ollama sul server** usa la CPU: con `gemma3:1b` va bene; modelli grandi richiedono RAM e tempo.
5. **Gli indirizzi `127.0.0.1`** di Python, Ollama e VoiceStudio presuppongono che tutto giri sulla stessa macchina (ed è così con questo schema).
6. **Non provato su un server reale.** Gli script sono stati scritti con la documentazione delle distribuzioni e verificati con `--prova` e con i test, ma la prima installazione vera su Debian 12 è il collaudo: se un passo fallisce, rilancia lo script (è sicuro) e mandami l'errore.
7. **CentOS 7 / RHEL 7** sono troppo vecchi (Python 3.6): usa Rocky/AlmaLinux 9 o Debian 12.

### 16.5 Guida: primo accesso a FreeLLMAPI sul server (una volta sola)

FreeLLMAPI è il «cervello gratuito». Sul server parte da solo, ma **va configurato una volta**: crei un account nel suo pannello e inserisci le chiavi gratuite dei fornitori. Dopo, Jarvis lo usa da solo e il pannello non serve più.

1. **Apri il pannello** dal tuo computer: `https://NOMEMACCHINA.local:3443` (il nome è il risultato di `hostname` sul server, più `.local`). La prima volta il browser avvisa che il certificato non è fidato: «Avanzate → Procedi».
2. **Ricava il codice di primo uso.** Sul server scrivi:
   ```
   sudo journalctl -u freellmapi --no-pager | grep -i "setup code"
   ```
   Risponde con una riga come `First-run setup code: EPS5GZHYTH`: il codice è la parola in fondo. Se non compare nulla, riavvia il servizio (`sudo systemctl restart freellmapi`) e ripeti il comando dopo qualche secondo: ne viene creato uno nuovo ad ogni avvio finché non esiste un account.
3. **Crea l'account** nel pannello: inserisci il codice, poi un nome utente (o email) e una password a tua scelta. Possono essere anche inventati: servono solo per rientrare nel pannello. Jarvis **non** li usa e non li chiede mai.
4. **Aggiungi le chiavi** nella scheda **Keys**: incolla almeno una chiave gratuita (per esempio Google AI Studio, Groq, Cerebras). Più ne metti, più Jarvis ha cervelli di riserva. Le chiavi dei fornitori si creano dai siti dei fornitori; quelle dell'app FreeLLMAPI sul Mac non si possono copiare sul server.
5. **Torna in Jarvis** → CONFIGURA → cervello gratis. Se tutto è a posto vedi quante AI sono pronte.

Se qualcosa non va:

| Sintomo | Causa e rimedio |
|---|---|
| «FreeLLMAPI è acceso ma non ha ancora nessuna AI pronta» | Nel pannello non ci sono chiavi (o sono state rifiutate). Aggiungile in **Keys**. |
| «Failed to fetch» creando l'account | nginx deve passare l'intestazione `Host` con la porta (`proxy_set_header Host $http_host;`): la versione attuale dello script lo fa già; se hai un file vecchio, rilancia `installa.sh`. |
| Il pannello non si apre | `sudo /opt/jarvis/deploy/controlla.sh` e `sudo journalctl -u freellmapi -n 50`. |
| Jarvis non trova la chiave da solo | Copia la «Unified API key» dal pannello e incollala nella pagina di Jarvis (CONFIGURA → cervello gratis). |
| Hai perso la password del pannello | Non serve a Jarvis. Per ricreare l'account: `sudo systemctl stop freellmapi`, sposta o cancella `/opt/jarvis/.config/FreeLLMAPI/freeapi.db` (perdi le chiavi inserite), `sudo systemctl start freellmapi`, e ripeti da 2. |

Nota: sulla porta 3443 non c'è nessuna password messa da noi (nginx lascia passare tutto, come per Jarvis). Quella che vedi è l'accesso di FreeLLMAPI stesso, che non si può disattivare.

---

*Fine del documento. Se cambi un endpoint, una variabile, un file o un comportamento visibile, aggiorna la sezione corrispondente nello stesso intervento.*
