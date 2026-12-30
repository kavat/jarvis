# J.A.R.V.I.S. — Every phrase Jarvis understands

> 🇮🇹 Versione italiana: [COMANDI.md](COMANDI.md)
>
> This page is the **complete list** of phrases Jarvis understands by itself (without asking the AI) and what happens when it hears them. It must be updated **every time** a command is added, changed or removed, always in Italian **and** English (see `AGENTS.md`). Technical details of each module are in `ARCHITECTURE.md`. The phrases themselves are Italian: that is the language Jarvis listens in, so they are shown as they must be said.

## 1. How it works (rules that apply to everything)

1. **Waking it.** When awake, just speak. In standby (or asleep) you need the name: «Jarvis, …». The microphone always listens, but in standby it answers only if it hears «Jarvis».
2. **Whole sentence.** Almost every command must be **the whole sentence**: «apri una finestra appunti» works, «ieri ho aperto una finestra appunti per Marco» does not (it goes to the AI as a normal question).
3. **Capitals, punctuation and accents do not matter.** You can prefix «per favore», «ehi», «ok» (video) or «Jarvis,».
4. **Priority.** Local commands (this page) come first; if none matches, the sentence goes to the AI brain. Local commands answer instantly, without network.
5. **Too-poor phrases** heard by the microphone («avvia», «ok allora», «ehm») are ignored and never reach the brain. The valid single words are: grazie, meteo, agenda, calendario, notizie, barzelletta, ricordi, memoria, aiuto, impegni, ore, data, temperatura. What you **type** is never discarded.
6. **During a phone call** Jarvis runs no commands and does not listen (§6).
7. **TV mode on:** Jarvis only obeys sentences containing its name (§8).

## 2. Waking it and putting it to rest

| You say | What happens |
|---|---|
| «Jarvis» · «Ciao Jarvis» · «Ehi Jarvis» · «Buongiorno» · «Buonasera» · «Salve» · «Pronto» (alone) | Welcome greeting: courtesy phrase, today's appointments, «dimmi pure» (go ahead) |
| «Jarvis, sei in linea?» · «sei online?» · «sei connesso / collegato?» | Confirms it is there and answers |
| «riposa» · «vai in standby» · «buonanotte» · «stop ascolto» | Goes to standby: keeps listening but answers only if you say «Jarvis» |
| *(silence for the set time, 60 seconds by default)* | Goes back to standby by itself |

## 3. Questions and diagnostics Jarvis solves by itself (no AI)

| You say | What happens |
|---|---|
| «che ore sono» · «che ora è» · «mi dici l'ora» · «dimmi l'ora» · «che ore fai» · «l'ora esatta» | Tells the time |
| «che giorno è» · «quanti ne abbiamo» · «che data è» · «in che giorno siamo» · «data di oggi / domani / ieri» · «che giorno della settimana è» (also with «domani», «dopodomani», «ieri», «l'altro ieri») | Tells the date (sentences over 9 words go to the AI) |
| «esegui diagnostica» · «esegui diagnostica del sistema» · «stato del sistema» · «Jarvis, esegui diagnostica» · «avvia / lancia / fai / mostra la diagnostica» · «come sta il sistema» | **Opens the diagnostics panel** (the same as the `D` key, with extra SISTEMA and AGENTI rows; AGENTI shows «NON ESISTONO» (none exist) when there are no agents) and **reads the data aloud**: state, Internet, active brain and last AI used, FreeLLMAPI (how many AIs ready), Ollama, voice, Whisper, microphone (level), listening engine, calendar, agents (including those stopped by an error) and the latest notes. Ends with «Da controllare: …» (to check) if something is wrong, or «Non vedo problemi» (no problems). When the spoken report ends, **the panel closes by itself** (reopen it with the `D` key) |
| «quanto fa 12 per 75» · «calcola 15% di 200» · «radice quadrata di 81» · «5 al quadrato» · «100 diviso 4» · «più», «meno», «per cento», spoken brackets | Calculator: answers the result at once |

## 4. Holographic windows and hands

| You say | What happens |
|---|---|
| «apri / crea / mostra / nuova (una) finestra (di / per / su / con) *topic*» (also «scheda», «pannello») | New window. If the topic contains «appunt» or «nota» it is an editable **notepad** |
| «chiudi la finestra» (also «scheda», «pannello», «… attiva») | Closes the front window |
| «chiudi tutte le finestre» · «chiudi le finestre» | Closes them all |
| «ingrandisci / allarga / aumenta la finestra» | +25% |
| «rimpicciolisci / restringi / riduci la finestra» | −25% |
| «attiva / accendi le mani» (also «webcam», «telecamera», «hand tracking») | Starts hand tracking |
| «disattiva / spegni le mani» (same) | Stops it |

## 5. Video and music (YouTube)

| You say | What happens |
|---|---|
| «riproduci *title*» · «riproduci *title* di *artist*» · «play …» · «fai partire …» · «suona …» · «fammi sentire / vedere …» · «metti la canzone / il video / la musica / il brano …» | Searches YouTube and plays the best result in **one single video window** (always the same). If a video cannot be embedded it moves to the next. When it ends, the window closes by itself and **nothing else starts** |
| «pausa» · «stop» · «ferma» · «metti in pausa» | Pause |
| «riprendi» · «riparti» · «continua» · «riavvia» | Resume |
| «alza / aumenta il volume» · «più forte» | Volume up |
| «abbassa / diminuisci / riduci il volume» · «più piano» · «meno forte» | Volume down |
| «prossimo» · «salta» · «cambia» · «un altro» · «altro risultato» | Next result |
| «chiudi / spegni il video» (also «la musica», «la canzone») · «basta con la musica» | Closes the video window |

While a video plays, **pause, resume, volume, next and close** can also be said **without «Jarvis»**; any other request needs «Jarvis, …» (the microphone also hears the music).

## 6. Phone

| You say | What happens |
|---|---|
| «chiama *contact*» · «telefona (a) *contact*» · «fai una telefonata a …» · «mettimi in contatto con …» | Looks the contact up in the address book and calls from your phone |
| «chiama *contact* sul cellulare / a casa / al lavoro» | Picks that kind of number |
| *(answers to «intendi Mario Rossi?» / «cellulare o casa?»)* «sì», «certo», «ok», «confermo», «va bene», «procedi» · «no», «annulla», «lascia stare» · «il primo», «la seconda», «tre» · a distinguishing word («rossi», «casa») | Confirms, cancels or chooses. A different sentence drops the question; it expires after 30 seconds |
| *(call window)* TERMINA | Ends the call |

## 7. Alexa (through Home Assistant)

| You say | What happens |
|---|---|
| «dì / chiedi / ordina / manda / gira / inoltra / passa ad Alexa *phrase*» | If the phrase is in the `data/alexa.json` list, forwards it to Alexa. If not: Jarvis says so (unless `"libero": true`) |
| *a phrase identical to one in the list*, without naming Alexa (e.g. «luci salotto») | Forwards it to Alexa. Then Jarvis does not listen for ~6 s |
| «Alexa, …» (you speak to Alexa directly) | Jarvis stays quiet: Alexa already heard |

## 8. TV mode

| You say | What happens |
|---|---|
| «modalità televisione / tv / tele» · «attiva / metti / avvia la modalità tv» · «ho acceso la tv» · «sto guardando la tv» | Turns on: afterwards Jarvis answers **only** if the sentence contains «Jarvis» |
| «disattiva / spegni / togli la modalità tv» · «esci dalla modalità tv» · «ho spento la tv» · «la tv è spenta» | Turns off. The **TV** button at the bottom does the same (the choice survives a page reload) |

## 9. Agent team

| You say | What happens |
|---|---|
| «crea / forma / prepara / avvia / organizza / coordina una squadra (or un team) di *N* agenti per *goal*» · «crea *N* agenti per *goal*» · «nuova missione: *goal*» | Jarvis splits the goal into tasks, creates the agents (1 to 8, 3 by default), pins a different AI to each and starts them. Opens the AGENTI window |
| «crea un agente (chiamato *Name*) per *task*» | One agent only |
| «ferma / sospendi / metti in pausa l'agente *Name or number*» | Pauses it |
| «riprendi / riattiva l'agente *Name or number*» | Puts it back to work |
| «elimina / cancella / rimuovi l'agente *Name or number*» | Deletes it |
| «ferma tutti gli agenti» · «riprendi gli agenti» | Pause / resume everyone (also those waiting because the AI credits ran out: they retry at once) |
| «elimina tutti gli agenti» · «annulla la missione» | Asks for confirmation («sì» / «no») |
| «a che punto sono gli agenti» · «come stanno gli agenti» · «cosa stanno facendo gli agenti» · «stato degli agenti» | Spoken summary, including the reasons of agents stopped by an error |
| «apri / mostra gli agenti» · «mostra la squadra» | Opens the AGENTI window |
| «chiudi gli agenti» · «chiudi la finestra degli agenti» | Closes it (agents keep working) |
| *(when an agent asks you a question)* your next sentence | It is the answer, forwarded to that agent. «rispondi: …» works as an explicit prefix; «più tardi», «non ora», «salta» postpone it (the question stays in the window) |

## 10. Everything else: the AI brain

Every sentence that matches none of the commands above goes to the brain (free, Ollama or OpenAI), which can use these **tools**:

| If you ask | The tool |
|---|---|
| «segna / fissa / aggiungi / ricordami un appuntamento domani alle 15 dal dentista» | `add_event`: adds the appointment to the agenda |
| «cancella l'appuntamento col dentista» | `delete_event`: asks for spoken confirmation, then deletes (only appointments added by voice, not those of the linked calendar) |
| «ricordati che mia sorella si chiama Anna» | `save_memory`: saves to long-term memory |
| an answer whose heart is a number | `show_number`: shows the number big on screen |

## 11. Keys and buttons

| Key | What it does |
|---|---|
| `D` | Shows/hides diagnostics (state, microphone, listening, recording, voice, brain, system, agents, network, last phrase heard, notes). By voice: «esegui diagnostica» (opens, reads and closes by itself) |
| `T` | Type to Jarvis instead of speaking |
| `W` | Wakes Jarvis by hand («Sì?») |
| `R` | Reset: stops the voice and cancels the current answer |
| `J` | Opens/closes Configure |
| `H` | Turns the webcam for hands on/off |
| `Esc` | Closes the Configure page |
| Bottom buttons | CONFIGURA, PAUSA/RIPRENDI, TV, SCHERMO INTERO |
