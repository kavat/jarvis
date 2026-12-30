# J.A.R.V.I.S. — Tutte le frasi che Jarvis riconosce

> 🇬🇧 English version: [COMANDI.en.md](COMANDI.en.md)
>
> Questa pagina è l'**elenco completo** delle frasi che Jarvis capisce da solo (senza chiedere all'AI) e di cosa succede quando le sente. Va aggiornata **ogni volta** che si aggiunge, cambia o toglie un comando, sempre in italiano **e** in inglese (vedi `AGENTS.md`). I dettagli tecnici di ogni modulo stanno in `ARCHITECTURE.md`.

## 1. Come funziona (le regole che valgono per tutto)

1. **Svegliarlo.** Da sveglio basta parlare. In standby (o a riposo) serve il nome: «Jarvis, …». Il microfono sente sempre, ma in standby risponde solo se sente «Jarvis».
2. **Frase intera.** Quasi tutti i comandi devono essere **l'intera frase**: «apri una finestra appunti» funziona, «ieri ho aperto una finestra appunti per Marco» no (e va all'AI come una normale domanda).
3. **Maiuscole, punteggiatura e accenti non contano.** Si può anteporre «per favore», «ehi», «ok» (video) o «Jarvis,».
4. **Priorità.** Prima i comandi locali (questa pagina), poi, se nessuno corrisponde, la frase va al cervello AI. I comandi locali rispondono subito, senza rete.
5. **Frasi troppo povere** sentite dal microfono («avvia», «ok allora», «ehm») vengono ignorate e non arrivano al cervello. Le parole singole valide sono: grazie, meteo, agenda, calendario, notizie, barzelletta, ricordi, memoria, aiuto, impegni, ore, data, temperatura. Quello che **scrivi** a mano non viene mai scartato.
6. **Durante una telefonata** Jarvis non esegue comandi e non ascolta (§6).
7. **Modalità TV accesa:** Jarvis dà retta solo alle frasi che contengono il suo nome (§8).

## 2. Svegliarlo e metterlo a riposo

| Dici | Succede |
|---|---|
| «Jarvis» · «Ciao Jarvis» · «Ehi Jarvis» · «Buongiorno» · «Buonasera» · «Salve» · «Pronto» (da soli) | Saluto di benvenuto: frase di cortesia, impegni di oggi, «dimmi pure» |
| «Jarvis, sei in linea?» · «sei online?» · «sei connesso / collegato?» | Conferma che c'è e risponde |
| «riposa» · «vai in standby» · «buonanotte» · «stop ascolto» | Va in standby: continua a sentire ma risponde solo se dici «Jarvis» |
| *(silenzio per il tempo impostato, di serie 60 secondi)* | Torna da solo in standby |

## 3. Domande e diagnostica che Jarvis risolve da solo (senza AI)

| Dici | Succede |
|---|---|
| «che ore sono» · «che ora è» · «mi dici l'ora» · «dimmi l'ora» · «che ore fai» · «l'ora esatta» | Dice l'ora |
| «che giorno è» · «quanti ne abbiamo» · «che data è» · «in che giorno siamo» · «data di oggi / domani / ieri» · «che giorno della settimana è» (anche con «domani», «dopodomani», «ieri», «l'altro ieri») | Dice la data (frasi di più di 9 parole vanno all'AI) |
| «esegui diagnostica» · «esegui diagnostica del sistema» · «stato del sistema» · «Jarvis, esegui diagnostica» · «avvia / lancia / fai / mostra la diagnostica» · «come sta il sistema» | **Apre il pannello della diagnostica** (lo stesso del tasto `D`, con le righe SISTEMA e AGENTI in più; AGENTI mostra «NON ESISTONO» se non ce ne sono) e **legge a voce i dati**: stato, Internet, cervello attivo e ultima AI usata, FreeLLMAPI (quante AI pronte), Ollama, voce, Whisper, microfono (livello), motore di ascolto, calendario, agenti (anche quelli fermi per errore) e le ultime note. Chiude con «Da controllare: …» se c'è qualcosa che non va, oppure «Non vedo problemi». Finito il report a voce, **il pannello si richiude da solo** (si riapre col tasto `D`) |
| «quanto fa 12 per 75» · «calcola 15% di 200» · «radice quadrata di 81» · «5 al quadrato» · «100 diviso 4» · «più», «meno», «per cento», parentesi a voce | Calcolatrice: risponde subito il risultato |

## 4. Finestre olografiche e mani

| Dici | Succede |
|---|---|
| «apri / crea / mostra / nuova (una) finestra (di / per / su / con) *argomento*» (anche «scheda», «pannello») | Nuova finestra. Se l'argomento contiene «appunt» o «nota» è un **blocco note** modificabile |
| «chiudi la finestra» (anche «scheda», «pannello», «… attiva») | Chiude quella in primo piano |
| «chiudi tutte le finestre» · «chiudi le finestre» | Le chiude tutte |
| «ingrandisci / allarga / aumenta la finestra» | +25% |
| «rimpicciolisci / restringi / riduci la finestra» | −25% |
| «attiva / accendi le mani» (anche «webcam», «telecamera», «hand tracking») | Avvia il tracciamento delle mani |
| «disattiva / spegni le mani» (idem) | Lo ferma |

## 5. Video e musica (YouTube)

| Dici | Succede |
|---|---|
| «riproduci *titolo*» · «riproduci *titolo* di *artista*» · «play …» · «fai partire …» · «suona …» · «fammi sentire / vedere …» · «metti la canzone / il video / la musica / il brano …» | Cerca su YouTube e riproduce il risultato più adatto in **una sola finestra video** (sempre la stessa). Se un video non si può incorporare passa al successivo. Quando finisce, la finestra si chiude da sola e **non parte nient'altro** |
| «pausa» · «stop» · «ferma» · «metti in pausa» | Pausa |
| «riprendi» · «riparti» · «continua» · «riavvia» | Riprende |
| «alza / aumenta il volume» · «più forte» | Volume su |
| «abbassa / diminuisci / riduci il volume» · «più piano» · «meno forte» | Volume giù |
| «prossimo» · «salta» · «cambia» · «un altro» · «altro risultato» | Passa al risultato successivo |
| «chiudi / spegni il video» (anche «la musica», «la canzone») · «basta con la musica» | Chiude la finestra video |

Mentre un video suona, **pausa, riprendi, volume, prossimo e chiudi** si possono dire anche **senza «Jarvis»**; ogni altra richiesta vuole «Jarvis, …» (il microfono sente anche la musica).

## 6. Telefono

| Dici | Succede |
|---|---|
| «chiama *contatto*» · «telefona (a) *contatto*» · «fai una telefonata a …» · «mettimi in contatto con …» | Cerca il contatto nella rubrica e chiama dal tuo telefono |
| «chiama *contatto* sul cellulare / a casa / al lavoro» | Sceglie quel tipo di numero |
| *(risposte a «intendi Mario Rossi?» / «cellulare o casa?»)* «sì», «certo», «ok», «confermo», «va bene», «procedi» · «no», «annulla», «lascia stare» · «il primo», «la seconda», «tre» · una parola che distingue («rossi», «casa») | Conferma, annulla o sceglie. Una frase diversa fa decadere la domanda dopo 30 secondi |
| *(finestra della chiamata)* TERMINA | Chiude la chiamata |

## 7. Alexa (tramite Home Assistant)

| Dici | Succede |
|---|---|
| «dì / chiedi / ordina / manda / gira / inoltra / passa ad Alexa *frase*» | Se la frase è nell'elenco `data/alexa.json`, la gira ad Alexa. Se non c'è: Jarvis lo dice (a meno che `"libero": true`) |
| *una frase identica a una dell'elenco*, senza nominare Alexa (es. «luci salotto») | La gira ad Alexa. Poi per ~6 s Jarvis non ascolta |
| «Alexa, …» (parli direttamente ad Alexa) | Jarvis sta zitto: Alexa ha già sentito |

## 8. Modalità televisione

| Dici | Succede |
|---|---|
| «modalità televisione / tv / tele» · «attiva / metti / avvia la modalità tv» · «ho acceso la tv» · «sto guardando la tv» | Accende: dopo, Jarvis risponde **solo** se nella frase c'è «Jarvis» |
| «disattiva / spegni / togli la modalità tv» · «esci dalla modalità tv» · «ho spento la tv» · «la tv è spenta» | Spegne. Vale anche il pulsante **TV** in basso (la scelta resta dopo il ricaricamento) |

## 9. Squadra di agenti

| Dici | Succede |
|---|---|
| «crea / forma / prepara / avvia / organizza / coordina una squadra (o un team) di *N* agenti per *obiettivo*» · «crea *N* agenti per *obiettivo*» · «nuova missione: *obiettivo*» | Jarvis divide l'obiettivo in compiti, crea gli agenti (da 1 a 8, di serie 3), assegna a ciascuno una AI diversa e li avvia. Apre la finestra AGENTI |
| «crea un agente (chiamato *Nome*) per *compito*» | Un agente solo |
| «ferma / sospendi / metti in pausa l'agente *Nome o numero*» | Lo mette in pausa |
| «riprendi / riattiva l'agente *Nome o numero*» | Lo rimette al lavoro |
| «elimina / cancella / rimuovi l'agente *Nome o numero*» | Lo elimina |
| «ferma tutti gli agenti» · «riprendi gli agenti» | Pausa / ripresa di tutti (anche di quelli in attesa perché i crediti delle AI sono finiti: riprovano subito) |
| «elimina tutti gli agenti» · «annulla la missione» | Chiede conferma («sì» / «no») |
| «a che punto sono gli agenti» · «come stanno gli agenti» · «cosa stanno facendo gli agenti» · «stato degli agenti» | Riassunto a voce, compresi i motivi degli agenti fermi per errore |
| «apri / mostra gli agenti» · «mostra la squadra» | Apre la finestra AGENTI |
| «chiudi gli agenti» · «chiudi la finestra degli agenti» | La chiude (gli agenti continuano a lavorare) |
| *(quando un agente ti fa una domanda)* la tua frase successiva | È la risposta, girata a quell'agente. «rispondi: …» fa da prefisso se vuoi essere esplicito; «più tardi», «non ora», «salta» rimandano (la domanda resta nella finestra) |

## 10. Tutto il resto: il cervello AI

Ogni frase che non corrisponde a nessun comando sopra va al cervello (gratuito, Ollama o OpenAI), che può usare questi **strumenti**:

| Se chiedi | Lo strumento |
|---|---|
| «segna / fissa / aggiungi / ricordami un appuntamento domani alle 15 dal dentista» | `add_event`: aggiunge l'impegno in agenda |
| «cancella l'appuntamento col dentista» | `delete_event`: chiede conferma a voce e poi lo cancella (solo impegni aggiunti a voce, non quelli del calendario collegato) |
| «ricordati che mia sorella si chiama Anna» | `save_memory`: salva nella memoria a lungo termine |
| una risposta il cui cuore è un numero | `show_number`: mostra il numero in grande a schermo |

## 11. Tasti e pulsanti

| Tasto | Cosa fa |
|---|---|
| `D` | Mostra/nasconde la diagnostica (stato, microfono, ascolto, registrazione, voce, cervello, sistema, agenti, rete, ultima frase sentita, note). A voce: «esegui diagnostica» (si apre, legge e si richiude da sola) |
| `T` | Scrivi a Jarvis invece di parlare |
| `W` | Sveglia Jarvis a mano («Sì?») |
| `R` | Reset: ferma la voce e annulla la risposta in corso |
| `J` | Apre/chiude Configura |
| `H` | Accende/spegne la webcam per le mani |
| `Esc` | Chiude la pagina Configura |
| Pulsanti in basso | CONFIGURA, PAUSA/RIPRENDI, TV, SCHERMO INTERO |
