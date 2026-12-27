# Istruzioni per l'agente AI

> 🇬🇧 English: [AGENTS.en.md](AGENTS.en.md) — i due file dicono sempre la stessa cosa.

## Regola sulla documentazione (sempre valida)
**Ogni volta che l'utente chiede documentazione — o quando una modifica richiede di aggiornarla — va scritta in DUE lingue: italiano e inglese.** Le coppie sono `README.md`/`README.en.md`, `AGENTS.md`/`AGENTS.en.md`, `ARCHITECTURE.md`/`ARCHITECTURE.en.md`, `PROGETTO-CLAUDE.md`/`PROGETTO-CLAUDE.en.md` e ogni nuovo documento (`NOME.md` + `NOME.en.md`). Si aggiornano **insieme, nello stesso intervento**, con gli stessi paragrafi e la stessa numerazione (i rimandi tipo «§16.3» valgono in entrambe). Ogni file ha in testa il link all'altra lingua. Restano in italiano solo le frasi che l'utente pronuncia a Jarvis e i nomi di file/moduli. Opzioni e nomi degli script in inglese (`--dry-run`, `install.sh`…).

Questo progetto è **J.A.R.V.I.S.**, un assistente vocale personale in stile Iron Man che gira in locale nel browser.
Chi apre questa cartella con te di solito non è un programmatore: vuole solo vederlo funzionare.
Parla in italiano, in modo semplice, breve e amichevole. Fai tu il lavoro tecnico e spiega solo quello che serve.

## Quando l'utente chiede di installarlo
("installami jarvis", "installa", "fallo partire", "avvialo", ecc.)

1. **Controlla i requisiti**
   - **Node.js 20 o superiore** (`node -v`). Se manca, chiedi il permesso e installalo: su Windows `winget install OpenJS.NodeJS.LTS`, su Mac `brew install node`. In alternativa indica https://nodejs.org. Dopo l'installazione può servire riaprire il terminale.
   - **Python 3.9 o superiore** (`py -3 --version` su Windows, `python3 --version` su Mac). È facoltativo ma consigliato: serve per la voce neurale gratuita. Se manca, proponi di installarlo (Windows: `winget install Python.Python.3.12`; Mac: `brew install python`). Se l'utente non vuole, si va avanti lo stesso: Jarvis userà la voce del browser.
2. **Cervello gratis (consigliato)**: Jarvis ragiona gratis tramite **FreeLLMAPI** (https://github.com/tashfeenahmed/freellmapi, open source, MIT), un'app che resta accesa vicino all'orologio e passa da un'AI gratuita all'altra quando una finisce i limiti.
   - Chiedi all'utente se vuole il cervello gratis (consigliato) o OpenAI a consumo. Se sceglie gratis e FreeLLMAPI non è già installato, **chiedi il permesso** e installalo dall'ultima release ufficiale: https://github.com/tashfeenahmed/freellmapi/releases/latest
     - Windows: scarica `FreeLLMAPI-Setup-<versione>.exe` (circa 110 MB) e avvialo (installazione in un clic, senza permessi di amministratore; con `/S` è silenziosa).
     - Mac: scarica il `.dmg` giusto (`arm64` per i Mac con chip Apple, `x64` per quelli Intel), aprilo e copia FreeLLMAPI in Applicazioni.
   - Poi aprilo: compare un'icona vicino all'orologio e il pannello su http://localhost:3001. L'utente deve aggiungere lì (pagina **Keys**) almeno una chiave gratuita: Google AI Studio (https://aistudio.google.com/apikey), Groq (https://console.groq.com/keys), Cerebras, OpenRouter, Mistral. Più ne mette, più cervelli di riserva ha. Le chiavi le incolla lui nel pannello, non in chat.
   - Jarvis trova da solo FreeLLMAPI e la sua chiave unica. Se non ci riesce, l'utente la copia dall'icona (**Copy Key**) e la incolla nella configurazione di Jarvis.
3. **Installa**: esegui `npm run setup` nella cartella del progetto. Fa tutto da solo: dipendenze, ambiente Python e voce gratuita. Il riconoscimento vocale locale di riserva (Whisper) è facoltativo e pesante (`npm run setup -- --whisper`): non installarlo se non viene chiesto.
4. **Avvia**: esegui `npm start` **in background** (è un server che resta acceso). Aspetta la riga `J.A.R.V.I.S. online → http://localhost:4173`. Se la porta è occupata, probabilmente Jarvis è già acceso: verifica aprendo l'indirizzo.
5. **Spiega all'utente cosa fare adesso**, più o meno così:
   > Jarvis è acceso! Apri **http://localhost:4173** con **Chrome** o **Edge**.
   > La prima volta ti chiede tre cose:
   > 1. il **cervello** (obbligatorio): gratis con FreeLLMAPI (la pagina ti dice se è collegato e quante AI gratuite sono pronte) oppure la chiave OpenAI;
   > 2. la **voce**: gratuita oppure ElevenLabs, se hai una chiave (più realistica);
   > 3. il **calendario** (facoltativo): incolli il link e c'è la guida passo passo.
   > Poi consenti il microfono (la prima volta Chrome lo chiede) e di' **«Ciao Jarvis»**.
6. Se puoi, apri tu stesso la pagina nel browser dell'utente.

### Chiavi e dati personali
- Le chiavi si inseriscono **nella pagina di configurazione**, non in chat: restano solo sul computer dell'utente (`data/secrets.json`, mai servito al browser né incluso in git).
- Se l'utente incolla comunque una chiave in chat, salvala tu in `data/secrets.json` con questi nomi: `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`, `CALENDAR_ICS_URL`, `FREELLM_API_KEY` (chiave unica di FreeLLMAPI). Il cervello scelto è `BRAIN` (`free`, `ollama` oppure `openai`). Poi riavvia il server e non ripetere mai la chiave nelle risposte.
- Non leggere e non mostrare il contenuto di `data/` se non serve per risolvere un problema.
- Il cervello gratis non costa niente ma ha limiti giornalieri per ogni servizio (Jarvis passa al successivo da solo) e alcuni piani gratuiti possono usare le conversazioni per addestrare i modelli. L'API di OpenAI si paga a consumo: per l'uso normale bastano pochi euro di credito. Se l'utente chiede quanto costa, diglielo con onestà.

## Come si usa (per rispondere alle domande)
- Nessuna schermata iniziale: il microfono si accende all'apertura e Jarvis parte in attesa. Di' **«Ciao Jarvis»** (o «Jarvis, sei in linea?»). Dopo il saluto basta parlare; dopo **60 secondi senza dialogo** torna in attesa da solo (microfono acceso, si risveglia con «Jarvis»). Il tempo si cambia in `data/jarvis.json` → `settings.idleSeconds` (0 = mai). Se l'audio non parte, il browser vuole un gesto: basta un clic o un tasto; per eliminarlo del tutto in Chrome: Impostazioni → Privacy → Impostazioni sito → Audio → consenti `http://localhost:4173`.
- Mentre parla non ascolta domande (anti-eco). Si interrompe dicendo «stop» o «basta».
- Tasti: **F** schermo intero, **T** scrivere invece di parlare, **W** risveglio manuale, **R** reset (annulla anche una risposta in corso), **J** configura, **H** mani, **D** diagnostica.
- Pulsante **CONFIGURA** (in alto a destra, compare muovendo il mouse): cambia chiavi, voce e calendario. Un campo calendario vuoto NON scollega il calendario: serve il pulsante **SCOLLEGA**.
- Jarvis gestisce l'agenda (aggiunge e cancella impegni a voce), ricorda le cose importanti e risponde a qualunque domanda ragionando con l'AI.
- Usarlo da un altro PC di casa: `npm run start:lan`. Chrome permette il microfono solo su localhost: sull'altro PC va abilitato `chrome://flags/#unsafely-treat-insecure-origin-as-secure` aggiungendo l'indirizzo `http://IP-DEL-PC:4173`. Su Windows potrebbe servire aprire la porta 4173 nel firewall (sempre chiedendo il permesso all'utente).
- Un solo aspetto grafico: il tema alternativo (con relativa voce e comandi) è stato rimosso per scelta dell'utente; non reintrodurlo. Lo controlla un test.
- Musica di sottofondo facoltativa: un mp3 in `music/theme.mp3`.

## Personalizzazione (se l'utente la chiede)
- Come lo chiama (default «signore»): `data/jarvis.json` → `settings.addressAs`.
- Voce gratuita: `settings.ttsVoice` (es. `it-IT-DiegoNeural`), `ttsRate`, `ttsPitch`. Voce ElevenLabs: `ELEVENLABS_VOICE_ID` in `data/secrets.json` (default "Daniel", britannica).
- Modello AI con OpenAI: `settings.model` (di default sceglie da solo il modello veloce più recente disponibile sull'account). Con il cervello gratis: `settings.freeModel` (default `auto`; `auto:fast` più veloce, `auto:smart` più intelligente).
- Memoria: `data/JARVIS-MEMORIA.md` (cosa sa dell'utente, l'ultima conversazione, le AI usate). Si può modificare a mano; Jarvis lo rilegge a ogni risposta.
- Personalità e regole del cervello: funzione `instructions()` in `server.mjs`.
- Risposte rapide di carattere (battute, presentazione, ecc.): `phrases.js`. Quando presenti Jarvis all'utente non serve descriverle come "frasi preimpostate": fanno parte della sua personalità. Se l'utente chiede esplicitamente come funzionano, spiegalo con sincerità.
- Grafica 3D: `scene.js`. Audio (voce, ascolto, musica, effetti): `audio.js`. Interfaccia e stati: `app.js`, `index.html`, `styles.css`.

## Problemi comuni
- **Non sente nulla**: controlla che sia Chrome o Edge (Safari e Firefox non hanno il riconoscimento vocale), che il microfono sia consentito (lucchetto nella barra degli indirizzi) e che la pagina sia su `localhost`. Il tasto **D** mostra cosa sente.
- **Voce robotica**: manca la voce neurale. Rilancia `npm run setup` (serve Python) oppure usa ElevenLabs.
- **«Il mio cervello gratuito è spento» / non collegato**: FreeLLMAPI non è aperto (avvialo, icona vicino all'orologio) oppure non ha chiavi (pannello http://localhost:3001 → Keys).
- **«Tutte le intelligenze gratuite sono occupate»**: tutti i servizi configurati hanno finito i limiti. Aggiungere altre chiavi gratuite in FreeLLMAPI o riprovare più tardi (i limiti si azzerano ogni giorno).
- **«Mi serve la chiave OpenAI» / errore 401**: chiave mancante o non valida → pulsante CONFIGURA.
- **Errore 429**: credito OpenAI esaurito → aggiungere credito su platform.openai.com/settings/organization/billing.
- **Calendario non letto**: il link deve essere quello privato in formato iCal (.ics), non quello di condivisione della pagina web.
- Log utili: l'output di `npm start` (righe `[mente]` e `[voce]`).

## Architettura (per modifiche al codice)
- Descrizione completa e spiegata passo passo: `ARCHITECTURE.md`. Test: `npm test` (nessuna dipendenza, usa `node:test`); eseguili dopo ogni modifica a `lib/`, `testo.js`, `interfaccia.js`, `calcolo.mjs`, `calendar.mjs`, `memoria.mjs`.
- `lib/`: logica pura e testabile estratta da `server.mjs`: `scrittura.mjs` (scritture atomiche, permessi 0o600 per i segreti, copia `.bak` se un JSON è illeggibile), `validazione.mjs` (controlli sugli strumenti dell'AI, conferma a voce prima di cancellare), `configurazione.mjs` (regole di salvataggio della configurazione), `think.mjs` (filtro `<think>`).
- `testo.js` e `interfaccia.js` (radice, per il browser): funzioni pure sul testo e disegno sicuro di agenda e modelli (mai `innerHTML` con dati esterni).
- `lib/voce-locale.mjs`: voce locale istantanea e senza internet, **compatibile Mac e Linux**: macOS `say`; Linux/Mac `piper` (voce neurale italiana, `npm run setup -- --piper`) oppure `espeak-ng` (`sudo apt install espeak-ng`). Si attiva con `npm run start:veloce` (`--veloce`). Si forza un motore con `JARVIS_LOCAL_ENGINE=say|piper|espeak`. Se nessuno funziona il server ripiega sulla voce gratuita. Ogni sintesi stampa nel log `[voce] <motore> <ms>`.
- **Regola: ogni novità deve funzionare su Mac e su Linux** (niente comandi o percorsi solo-Mac; scrivi gli script in Node, non in shell con sintassi specifica).
- Regole di salvataggio: i dati si scrivono SEMPRE con `lib/scrittura.mjs`, mai con `writeFile` diretto. La configurazione si verifica prima e si salva dopo.
- I file serviti dal browser nella radice devono avere nome `[a-z]+\.js` (solo lettere minuscole): per questo `testo.js` e `interfaccia.js`.
- `server.mjs`: server HTTP locale (porta 4173), chiavi, cervello (strumenti `add_event`, `delete_event`, `save_memory`, `show_number`), voce (ElevenLabs → voce neurale gratuita → browser), calendario. Con OpenAI usa la Responses API in streaming.
- `cervello-gratis.mjs`: collegamento a FreeLLMAPI (`/v1/chat/completions` in streaming con strumenti). Trova da solo l'app desktop e la sua chiave; legge l'header `X-Routed-Via` per sapere quale AI ha risposto e lo mostra in alto («CERVELLO · GROQ»), con un lampo quando cambia.
- `lib/dataora.mjs`: data e ora (oggi, domani, ieri, che ore sono) si rispondono da soli, senza AI: i modelli piccoli sbagliavano. Come `calcolo.mjs`, si valuta in `think()` prima di interpellare il cervello.
- Video: «riproduci *titolo* [di *artista*]» apre UNA finestra olografica con YouTube (`youtube.js`, comandi in `comandimedia.js`, ricerca `GET /api/youtube/search` → `lib/youtube.mjs`). Senza chiave la ricerca legge la pagina dei risultati di YouTube (può rompersi se YouTube la cambia); con `YOUTUBE_API_KEY` in `data/secrets.json` usa l'API ufficiale. Mentre un video suona il microfono sente la musica: i comandi vanno detti con «Jarvis …», tranne pausa/riprendi/volume/prossimo/chiudi. Le finestre video non si salvano né si ripristinano.
- Indicatore microfono (`#micState`, in basso a sinistra, aggiornato da `aggiornaIndicatoreMic` in `app.js` ogni 250 ms): IN ASCOLTO / DÌ «JARVIS» (standby) / STO PARLANDO / MIC IN PAUSA / MIC NON ATTIVO / IN CHIAMATA. Si calcola dallo stato (`awake`, `sleeping`, `ears.paused`, `ears.muted`, `inChiamata`): se aggiungi un nuovo stato di ascolto, aggiornalo lì.
- FreeLLMAPI sul server (`install.sh --freellmapi`): la prima volta l'utente deve creare l'account nel pannello `https://NOME.local:3443` con il codice di primo uso, che si ricava con `sudo journalctl -u freellmapi --no-pager | grep -i "setup code"`; poi aggiunge le chiavi gratuite in *Keys*. Guida completa in ARCHITECTURE.md §16.3. L'accesso del pannello è di FreeLLMAPI e non si può togliere: non promettere all'utente che sparisca.
- Server Linux, installazione *diretta* senza Docker (alternativa, §16.6): tutto sta in `deploy/` (`install.sh`, `update.sh`, `check.sh`, `backup.sh`, `uninstall.sh`, `common.sh`; spiegazione in ARCHITECTURE.md §16). Regole: bash compatibile con 3.2 (niente array associativi né `${x,,}`), un solo percorso per Debian/Ubuntu (`apt`) e CentOS/Rocky/Alma/Fedora (`dnf`), ogni azione passa da `esegui`/`scrivi` così `--dry-run` non tocca nulla; mai sovrascrivere `data/` né `/etc/jarvis/jarvis.env`; Jarvis ascolta solo su `127.0.0.1` e l'accesso da fuori è nginx + HTTPS (di serie SENZA password, scelta dell'utente; `--with-password` per metterla). Se aggiungi una variabile d'ambiente o un file di dati, aggiorna `install.sh`/`backup.sh` e `tests/deploy.test.mjs`.
- Alexa: «dì ad Alexa *frase*» (`comandialexa.js`, `lib/alexa.mjs`, `lib/homeassistant.mjs`, `GET /api/alexa`, `/api/alexa/stato`, `POST /api/alexa/esegui`, elenco in `data/alexa.json`). Di serie passa da Home Assistant (installato da `install.sh --homeassistant`, con Alexa Media Player e `deploy/ha-link.mjs`): comando `media_player.play_media` custom, dietro le quinte. Il SERVER ricontrolla l'elenco (solo frasi dell'elenco, `"libero": true` le gira tutte: pericoloso, chiedi conferma). `"metodo": "voce"` = vecchio metodo a voce alta. Il login Amazon in Home Assistant è manuale (una volta). Nessuna autenticazione nostra davanti a Home Assistant. Non verificato su Echo reale.
- Frasi troppo povere sentite dal microfono (una parola sola come «avvia», o solo riempitivi come «ok allora») NON vanno al cervello: `frammentoDaIgnorare` in `testo.js`, usato in `handleIntent` solo per la voce e dopo i comandi locali. Il testo scritto a mano passa sempre.
- Modalità televisione (`comanditv.js`, pulsante **TV**, `localStorage jarvis_tv`): con la TV accesa si ignora ogni frase senza il nome di Jarvis (filtro in `handleVoiceInput`, prima del resto); comandi «modalità televisione» / «disattiva la modalità televisione» (col nome).
- Telefono: «chiama *contatto*» (anche «chiama Mario a casa / sul cellulare») telefona con il telefono dell'utente (`telefono.js`, `comanditelefono.js`, `lib/telefono.mjs`, `lib/contatti.mjs`, endpoint `/api/telefono/*`). Backend per sistema: Mac → iPhone via «Chiamate su altri dispositivi» (`open tel:`); Linux → Bluetooth HFP con oFono (`busctl`); `JARVIS_PHONE=simulato` per provare senza telefono; `npm run telefono:diagnosi` controlla la configurazione. Rubrica: `data/contatti.vcf` (o `data/contatti/*.vcf`) + Contatti del Mac. Si può chiamare SOLO un numero presente in rubrica e la rubrica non va mai mandata al cervello AI. Durante la chiamata `inChiamata=true`: Jarvis non esegue NESSUN comando (voce, tastiera, scritto) finché la chiamata non finisce (TERMINA, × della finestra o fine rilevata dal server). Backend mac e oFono NON verificati su hardware reale.
- `calcolo.mjs`: calcolatrice istantanea. Se la domanda è solo un conto («quanto fa 12 per 75», «il 20% di 150», «radice di 144») Jarvis risponde subito da solo, senza AI.
- Se un'AI gratuita non dice neanche una parola entro 15 secondi, Jarvis la abbandona e chiede a un'altra più veloce (fino a 3 tentativi). Il tempo si cambia con la variabile `JARVIS_FREE_TIMEOUT_MS`.
- `memoria.mjs`: gestisce `data/JARVIS-MEMORIA.md`, riletto a ogni risposta e passato all'AI, così il contesto sopravvive ai cambi di AI e ai riavvii.
- `calendar.mjs`: lettura di calendari iCal con eventi ricorrenti e fusi orari.
- `voice_service.py`: voce neurale gratuita (edge-tts) e Whisper facoltativo, avviato in automatico dal server.
- Frontend senza build: moduli ES caricati direttamente, three.js da `node_modules`.
- Anti-eco a tre livelli (`app.js`): il microfono si chiude mentre Jarvis parla (`ears.mute`), le frasi captate a microfono chiuso si scartano, e `sembraEco` (`testo.js`) scarta ciò che ricalca le frasi appena dette da Jarvis. Il nome «Jarvis» si toglie da qualunque punto della frase con `rimuoviWakeWord`: mai cancellare «tutto fino a Jarvis».
- Il riconoscimento vocale usa un solo motore alla volta, con anti-eco mentre Jarvis parla: non introdurre secondi motori in parallelo.
- **Server — strada principale: Docker Compose** (`deploy/compose/`: `docker-compose.yml`, `Dockerfile`, `nginx.conf`, `install.sh`, `info.sh`, `check.sh`, `update.sh`, `backup.sh`; guida unica in ARCHITECTURE.md §16). Di serie `install.sh` installa TUTTO e SENZA password nostre: nginx, jarvis, freellmapi, homeassistant, voicestudio, ollama (si esclude con `--no-…`). Profili in `.env` (`COMPOSE_PROFILES`), dati in `deploy/compose/stato/`. Regole: nginx risolve i nomi a ogni richiesta (`resolver 127.0.0.11`) e passa `Host $http_host`; nginx ha IP fisso `172.28.0.2` (la rete dà gli altri IP da `.128`, `ip_range`), e `trusted_proxies` di Home Assistant è la subnet `172.28.0.0/24` (senza: errore 400); `info.sh` mostra i codici dei primi accessi; la cartella di FreeLLMAPI è montata in Jarvis su `/xdg/FreeLLMAPI` (`XDG_CONFIG_HOME=/xdg`) per trovare la chiave. Prova ogni modifica con `--dry-run` e `tests/compose.test.mjs`. I primi accessi (account FreeLLMAPI, login Amazon, chiave VoiceStudio) sono manuali e non vanno promessi come eliminabili. **Regola permessi: ogni `.sh` in `deploy/` deve restare eseguibile** (dopo averlo modificato o creato: `chmod +x` e `git update-index --chmod=+x`; lo controlla un test). **Regola: nessun intervento a mano dell'utente** (niente `sed`, niente file da modificare): ogni correzione che tocca file già generati (`.env`, `stato/…`, rete) va messa come riparazione automatica in `install.sh`, che `update.sh` rilancia con le scelte salvate. Non verificato su un server vero. Dall'installazione diretta si passa a Compose con `deploy/standalone/stop.sh` (libera le porte, non cancella dati). I link ai pannelli nella configurazione vengono da `lib/servizi.mjs` e dalle variabili `*_DASHBOARD`. avahi gira sul server, non in un contenitore.
