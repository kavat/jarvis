# Jarvis come «Progetto» di Claude

> 🇬🇧 English: [PROGETTO-CLAUDE.en.md](PROGETTO-CLAUDE.en.md)

Per avere sempre a disposizione Claude con tutto il contesto di Jarvis, crea un **Progetto** nell'app Claude (barra laterale → *Progetti* → *Nuovo progetto*) e usa questi due pezzi.

## 1. Istruzioni del progetto (da incollare)

> Stiamo sviluppando J.A.R.V.I.S., il mio assistente vocale personale (backend Node `server.mjs`, frontend senza build in `app.js` e moduli, servizio vocale Python). Parlami in italiano semplice: non sono un programmatore. Leggi sempre AGENTS.md e ARCHITECTURE.md prima di proporre modifiche. Regole fisse: tutto deve funzionare insieme su Mac e Linux (Debian/Ubuntu/CentOS); non cambiare `num_ctx: 2048` e `num_predict: 180` di Ollama; niente `git commit` se non lo chiedo; le frasi vocali brevi o senza senso non vanno mandate al cervello; durante una telefonata Jarvis non esegue comandi; dopo ogni modifica gira `npm test` e aggiorna AGENTS.md/ARCHITECTURE.md. Sul server: installazione a contenitori con `deploy/compose/install.sh` (nginx HTTPS, nessuna password nostra); opzioni e nomi degli script in inglese. La documentazione va SEMPRE scritta in due lingue (italiano + inglese, file `.md` e `.en.md`), ogni volta che la chiedo.

## 2. File da aggiungere alla «conoscenza» del progetto

`AGENTS.md`, `ARCHITECTURE.md`, `README.md` (e le versioni `.en.md`) e, se vuoi, `server.mjs` e `app.js`. Sono i file che spiegano come è fatto Jarvis; quando cambiano, ricaricali.

## 3. Spostare questa conversazione nel progetto

Nell'elenco delle chat apri il menu della conversazione → *Aggiungi al progetto* (o trascinala sul progetto). Da quel momento ogni nuova chat del progetto parte già con istruzioni e file.
