#!/usr/bin/env bash
# ============================================================================
# deploy/standalone/check.sh — «sta funzionando tutto?»  (non modifica niente)
# ============================================================================
CARTELLA="${CARTELLA:-/opt/jarvis}"
CONFIG_DIR="${CONFIG_DIR:-/etc/jarvis}"
PORTA="$(sed -n 's/^PORT=//p' "$CONFIG_DIR/jarvis.env" 2>/dev/null | head -n1)"
PORTA="${PORTA:-4173}"
PROBLEMI=0
bene()  { printf '  ✓ %s\n' "$*"; }
male()  { printf '  ✗ %s\n' "$*"; PROBLEMI=$((PROBLEMI + 1)); }
nota()  { printf '  · %s\n' "$*"; }

echo "Controllo di J.A.R.V.I.S."
systemctl is-active --quiet jarvis.service && bene "servizio jarvis attivo" || male "servizio jarvis NON attivo  →  sudo journalctl -u jarvis -n 50"
systemctl is-enabled --quiet jarvis.service 2>/dev/null && bene "parte da solo all'avvio del server" || male "non è abilitato all'avvio  →  sudo systemctl enable jarvis"
if curl -fsS -o /dev/null "http://127.0.0.1:$PORTA/" 2>/dev/null; then bene "risponde su 127.0.0.1:$PORTA"; else male "non risponde su 127.0.0.1:$PORTA"; fi

if command -v nginx >/dev/null 2>&1 && [ -f /etc/nginx/conf.d/jarvis.conf ]; then
  systemctl is-active --quiet nginx.service && bene "nginx (porta d'ingresso HTTPS) attivo" || male "nginx NON attivo  →  sudo systemctl status nginx"
  CODICE="$(curl -k -s -o /dev/null -w '%{http_code}' https://127.0.0.1/ 2>/dev/null)"
  case "$CODICE" in
    401) bene "HTTPS risponde e chiede la password (corretto)" ;;
    200) nota "HTTPS risponde senza password: controlla $CONFIG_DIR/htpasswd" ;;
    *)   male "HTTPS non risponde (codice $CODICE)" ;;
  esac
else
  nota "nginx non configurato (modalità --no-proxy?)"
fi

if [ -f /etc/systemd/system/freellmapi.service ]; then
  if systemctl is-active --quiet freellmapi.service 2>/dev/null; then
    curl -fsS -o /dev/null http://127.0.0.1:3001/api/ping 2>/dev/null && bene "FreeLLMAPI attivo e risponde (cervello gratuito)" || male "FreeLLMAPI avviato ma non risponde  →  sudo journalctl -u freellmapi -n 50"
  else male "FreeLLMAPI NON attivo  →  sudo journalctl -u freellmapi -n 50"; fi
else
  nota "FreeLLMAPI non installato (cervello gratuito assente: usa Ollama o OpenAI, o rilancia install.sh --freellmapi)"
fi
if [ -f /etc/systemd/system/homeassistant.service ]; then
  if systemctl is-active --quiet homeassistant.service 2>/dev/null; then
    curl -fsS -o /dev/null http://127.0.0.1:8123/api/onboarding 2>/dev/null || curl -sS -o /dev/null -w '' http://127.0.0.1:8123/ 2>/dev/null && bene "Home Assistant attivo e risponde" || male "Home Assistant avviato ma non risponde (il primo avvio dura qualche minuto)  →  sudo journalctl -u homeassistant -n 50"
    STATO_ALEXA="$(curl -fsS "http://127.0.0.1:$PORTA/api/alexa/stato" 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const j=JSON.parse(d);console.log(j.collegato?`collegato, altoparlanti Alexa: ${(j.altoparlanti||[]).length}`:"NO: "+(j.motivo||""))}catch{console.log("illeggibile")}})' 2>/dev/null)"
    case "$STATO_ALEXA" in
      collegato*) bene "Jarvis ↔ Home Assistant: $STATO_ALEXA"
        case "$STATO_ALEXA" in *"altoparlanti Alexa: 0"*) nota "Home Assistant non vede ancora nessun Echo: manca il login Amazon (Alexa Media Player), vedi ARCHITECTURE.md §16.3";; esac ;;
      *) male "Jarvis ↔ Home Assistant: $STATO_ALEXA" ;;
    esac
  else male "Home Assistant NON attivo  →  sudo journalctl -u homeassistant -n 50"; fi
fi
if [ -f /etc/systemd/system/freellmapi.service ]; then
  FLDB="$CARTELLA/.config/FreeLLMAPI/freeapi.db"
  if [ -f "$FLDB" ]; then bene "database di FreeLLMAPI trovato dove lo cerca Jarvis"
  else male "manca $FLDB (Jarvis non può trovare la chiave da solo)  →  contenuto: $(ls "$CARTELLA/.config/FreeLLMAPI" 2>/dev/null | tr '\n' ' ')"; fi
  STATO_FREE="$(curl -fsS "http://127.0.0.1:$PORTA/api/setup" 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const f=JSON.parse(d).free||{};console.log(`fonte=${f.source||"nessuna"} online=${f.online} chiave_ok=${f.keyOk} ai_pronte=${f.ready}`)}catch{console.log("illeggibile")}})' 2>/dev/null)"
  nota "Jarvis → FreeLLMAPI: ${STATO_FREE:-non risponde}"
  case "$STATO_FREE" in *"fonte=nessuna"*) male "Jarvis non ha trovato la chiave di FreeLLMAPI: incolla la «Unified API key» nella pagina di Jarvis (CONFIGURA → cervello gratis)" ;; esac
  case "$STATO_FREE" in *"ai_pronte=0"*) nota "nessuna AI gratuita pronta: nel pannello di FreeLLMAPI, in «Keys», aggiungi almeno una chiave" ;; esac
fi
[ -x "$CARTELLA/.venv/bin/python" ] && bene "voce neurale (Python) installata" || nota "Python/voce neurale non installati: usa la voce del browser"
command -v espeak-ng >/dev/null 2>&1 && bene "voce locale di riserva (espeak-ng) presente" || nota "espeak-ng assente (facoltativo)"
if command -v ollama >/dev/null 2>&1; then
  systemctl is-active --quiet ollama.service && bene "Ollama attivo ($(ollama list 2>/dev/null | tail -n +2 | wc -l | tr -d ' ') modelli)" || male "Ollama installato ma spento"
else
  nota "Ollama non installato (cervello locale non disponibile)"
fi
systemctl is-active --quiet jarvis-backup.timer && bene "backup notturno attivo ($(ls -1 /var/backups/jarvis/jarvis-dati-*.tar.gz 2>/dev/null | wc -l | tr -d ' ') copie)" || nota "backup notturno non attivo"

LIBERO="$(df -Pk "$CARTELLA" 2>/dev/null | awk 'NR==2 {printf "%d", $4/1024}')"
[ -n "$LIBERO" ] && { [ "$LIBERO" -gt 500 ] && bene "spazio libero: ${LIBERO} MB" || male "spazio libero basso: ${LIBERO} MB"; }
PY="$([ -x "$CARTELLA/.venv/bin/python" ] && "$CARTELLA/.venv/bin/python" -V 2>&1 | cut -d' ' -f2 || echo assente)"
nota "Node $(node -v 2>/dev/null || echo '?')  ·  Python $PY"

echo
if [ "$PROBLEMI" = 0 ]; then echo "Tutto a posto."; else echo "$PROBLEMI problema/i trovato/i."; fi
exit "$([ "$PROBLEMI" = 0 ] && echo 0 || echo 1)"
