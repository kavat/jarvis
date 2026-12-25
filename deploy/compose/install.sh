#!/usr/bin/env bash
# ============================================================================
# deploy/compose/install.sh — installa J.A.R.V.I.S. a microservizi (Docker Compose)
# ============================================================================
#   sudo ./deploy/compose/install.sh      installa TUTTO, senza password: nginx, Jarvis, FreeLLMAPI, Home Assistant, VoiceStudio, Ollama
# Opzioni (tutte facoltative):
#   --dry-run                   mostra cosa farebbe, senza fare niente
#   --no-freellmapi        non installa il cervello gratuito
#   --no-homeassistant     non installa Home Assistant (niente Alexa)
#   --no-voicestudio       non installa VoiceStudio (la voce premium pesa ~2,4 GB di modelli)
#   --no-ollama            non installa Ollama (cervello locale)      --model NOME  (di serie gemma3:1b)
#   --no-backup            non attiva il backup notturno
# Si può rilanciare quante volte vuoi: non rifà ciò che esiste (chiavi, account, dati restano).
# Tutto gira in contenitori: sul server servono solo Docker e questa cartella.
# ============================================================================
set -eu
QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RADICE="$(cd "$QUI/../.." && pwd)"
. "$QUI/../common.sh"

FREELLM=1; HA=1; VOICE=1; OLLAMA=1; MODELLO="gemma3:1b"; BACKUP=1
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run|--prova) PROVA=1 ;;
    --no-freellmapi|--senza-freellmapi) FREELLM=0 ;;
    --no-homeassistant|--senza-homeassistant) HA=0 ;;
    --no-voicestudio|--senza-voicestudio) VOICE=0 ;;
    --ollama) OLLAMA=1 ;;               # (già di serie: accettata per compatibilità)
    --no-ollama|--senza-ollama) OLLAMA=0 ;;
    --model|--modello) MODELLO="${2:?manca il modello}"; shift ;;
    --no-backup|--senza-backup) BACKUP=0 ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) errore "Opzione sconosciuta: $1  (vedi --help)" ;;
  esac
  shift
done

STATO="$QUI/stato"
NOME_HOST="$(hostname 2>/dev/null || echo jarvis)"
INDIRIZZO="$NOME_HOST.local"      # quello che si scrive nel browser (YouTube vuole un nome, non un IP)
IP="$(ip_principale)"
FUSO="$(timedatectl show -p Timezone --value 2>/dev/null || true)"; [ -n "$FUSO" ] || FUSO="Europe/Rome"
[ "$PROVA" != 1 ] || printf '\n  *** MODALITÀ PROVA: non viene eseguito né scritto nulla ***\n'

# ---------------------------------------------------------------------------
dice "1/7  Sistema e Docker"
serve_root "$@"
riconosci_sistema
pacchetti ca-certificates curl openssl
pacchetti_facoltativi avahi-daemon
[ "$FAMIGLIA" != rhel ] || pacchetti_facoltativi avahi
prova_facoltativo systemctl enable --now avahi-daemon.service

DC=""
if [ "$PROVA" = 1 ]; then DC="docker compose"
else
  if ! command -v docker >/dev/null 2>&1; then
    # Installazione ufficiale di Docker (Debian, Ubuntu, CentOS, Rocky, Alma, RHEL, Fedora): porta anche il «compose».
    avviso "Docker non c'è: lo installo con lo script ufficiale (get.docker.com)."
    curl -fsSL https://get.docker.com -o /tmp/get-docker.sh || errore "Non riesco a scaricare l'installatore di Docker."
    sh /tmp/get-docker.sh || errore "Installazione di Docker non riuscita. Guarda l'errore qui sopra."
    rm -f /tmp/get-docker.sh
  fi
  prova_facoltativo systemctl enable --now docker.service
  if docker compose version >/dev/null 2>&1; then DC="docker compose"
  elif command -v docker-compose >/dev/null 2>&1 && docker-compose version 2>/dev/null | grep -q 'v\?2\.'; then DC="docker-compose"
  else
    avviso "Manca il «compose» di Docker: scarico il programma ufficiale."
    ARCH="$(uname -m)"
    mkdir -p /usr/local/lib/docker/cli-plugins
    curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-$ARCH" \
      -o /usr/local/lib/docker/cli-plugins/docker-compose || errore "Non riesco a scaricare docker compose."
    chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
    docker compose version >/dev/null 2>&1 || errore "docker compose non parte."
    DC="docker compose"
  fi
fi
ok "Uso: $DC"
DCF="$DC -f $QUI/docker-compose.yml --project-directory $QUI"

# ---------------------------------------------------------------------------
dice "2/7  Cartelle dei dati ($STATO)"
for d in jarvis freellmapi homeassistant voicestudio ollama tls; do esegui mkdir -p "$STATO/$d"; done
# Jarvis e FreeLLMAPI girano come utente 1000 dentro il contenitore: devono poter scrivere nelle loro cartelle.
esegui chown -R 1000:1000 "$STATO/jarvis" "$STATO/freellmapi"

# ---------------------------------------------------------------------------
dice "3/7  Certificato HTTPS (autofirmato, per il microfono)"
SAN="DNS:$NOME_HOST,DNS:$INDIRIZZO,DNS:localhost,IP:127.0.0.1"
for ip in $(hostname -I 2>/dev/null || true); do SAN="$SAN,IP:$ip"; done
RIFAI_CERT=1
if [ "$PROVA" != 1 ] && [ -f "$STATO/tls/jarvis.crt" ]; then
  SAN_ATTUALE="$(openssl x509 -in "$STATO/tls/jarvis.crt" -noout -ext subjectAltName 2>/dev/null || true)"
  RIFAI_CERT=0
  for voce in "DNS:$NOME_HOST" "DNS:$INDIRIZZO" "IP Address:$IP"; do
    case "$SAN_ATTUALE" in *"$voce"*) ;; *) RIFAI_CERT=1 ;; esac
  done
fi
if [ "$RIFAI_CERT" = 0 ]; then ok "certificato già valido per nome, nome.local e IP: lo riuso"
else
  esegui openssl req -x509 -nodes -newkey rsa:2048 -days 825 -subj "/CN=$NOME_HOST" -addext "subjectAltName=$SAN" \
    -keyout "$STATO/tls/jarvis.key" -out "$STATO/tls/jarvis.crt"
  esegui chmod 644 "$STATO/tls/jarvis.key" "$STATO/tls/jarvis.crt"   # lo legge nginx (utente diverso) dentro il suo contenitore
fi

# ---------------------------------------------------------------------------
dice "4/7  Configurazione"
PROFILI=""
[ "$FREELLM" != 1 ] || PROFILI="$PROFILI,freellmapi"
[ "$HA" != 1 ] || PROFILI="$PROFILI,homeassistant"
[ "$VOICE" != 1 ] || PROFILI="$PROFILI,voicestudio"
[ "$OLLAMA" != 1 ] || PROFILI="$PROFILI,ollama"
PROFILI="${PROFILI#,}"
CHIAVE_VS=""
[ "$PROVA" = 1 ] || { [ ! -f "$QUI/.env" ] || CHIAVE_VS="$(sed -n 's/^OMNIVOICE_API_KEY=//p' "$QUI/.env" | head -n1)"; }
[ -n "$CHIAVE_VS" ] || CHIAVE_VS="$(openssl rand -hex 24 2>/dev/null || echo cambiami)"
scrivi "$QUI/.env" 600 <<FINE_ENV
# Scritto da install.sh (si rigenera a ogni rilancio; la chiave di VoiceStudio resta la stessa).
JARVIS_HOST=$INDIRIZZO
TZ=$FUSO
COMPOSE_PROFILES=$PROFILI
OMNIVOICE_API_KEY=$CHIAVE_VS
OLLAMA_MODELLO=$MODELLO
# Link diretti nella pagina di configurazione di Jarvis (vuoti = servizio non installato)
FREELLM_DASHBOARD=$([ "$FREELLM" = 1 ] && echo "https://$INDIRIZZO:3443")
HA_DASHBOARD=$([ "$HA" = 1 ] && echo "https://$INDIRIZZO:8443")
VOICESTUDIO_DASHBOARD=$([ "$VOICE" = 1 ] && echo "https://$INDIRIZZO:3943")
FINE_ENV
if [ "$FREELLM" = 1 ]; then
  if [ "$PROVA" != 1 ] && [ -f "$STATO/freellmapi.env" ]; then
    ok "freellmapi.env esiste già (contiene la chiave di cifratura: non lo tocco)"
  else
    scrivi "$STATO/freellmapi.env" 600 <<FINE_FL
# Chiave che cifra le chiavi dei fornitori dentro FreeLLMAPI. SE LA PERDI devi reinserire tutte le chiavi: tienine una copia.
ENCRYPTION_KEY=$(openssl rand -hex 32 2>/dev/null || echo cambiami)
NODE_ENV=production
PORT=3001
FREEAPI_DB_PATH=/data/freeapi.db
FINE_FL
  fi
  esegui chown 1000:1000 "$STATO/freellmapi.env"
fi
if [ "$PROVA" != 1 ] && [ ! -f "$STATO/jarvis/alexa.json" ] && [ -f "$RADICE/data/alexa.esempio.json" ]; then
  cp "$RADICE/data/alexa.esempio.json" "$STATO/jarvis/alexa.json"; chown 1000:1000 "$STATO/jarvis/alexa.json"
fi

if [ "$HA" = 1 ]; then
  # Home Assistant: si fida di nginx (indirizzo fisso nella rete dei contenitori) per l'indirizzo vero del client.
  esegui mkdir -p "$STATO/homeassistant/custom_components"
  if [ "$PROVA" = 1 ] || [ ! -f "$STATO/homeassistant/configuration.yaml" ]; then
    scrivi "$STATO/homeassistant/configuration.yaml" 644 <<'FINE_HACFG'
# Home Assistant — configurazione base creata da J.A.R.V.I.S.
default_config:

http:
  use_x_forwarded_for: true
  trusted_proxies:
    - 172.28.0.0/24
FINE_HACFG
  fi
  # Riparazione automatica di installazioni precedenti: Home Assistant deve fidarsi di tutta la rete dei contenitori.
  HA_RIAVVIO=0
  if [ "$PROVA" != 1 ] && [ -f "$STATO/homeassistant/configuration.yaml" ] && grep -qE '^ +- 172\.28\.0\.2 *$' "$STATO/homeassistant/configuration.yaml"; then
    sed -i -E 's#^( +- )172\.28\.0\.2 *$#\1172.28.0.0/24#' "$STATO/homeassistant/configuration.yaml"
    ok "configurazione di Home Assistant aggiornata (trusted_proxies = rete dei contenitori)"; HA_RIAVVIO=1
  fi
  if [ "$PROVA" = 1 ] || [ ! -d "$STATO/homeassistant/custom_components/alexa_media" ]; then
    # Integrazione «Alexa Media Player» (alandtse/alexa_media_player, Apache-2.0): comanda gli Echo da Home Assistant.
    esegui curl -fsSL -o /tmp/alexa_media.tar.gz https://github.com/alandtse/alexa_media_player/archive/HEAD.tar.gz
    esegui tar -xzf /tmp/alexa_media.tar.gz -C "$STATO/homeassistant/custom_components" --strip-components=2 --wildcards '*/custom_components/alexa_media'
    esegui rm -f /tmp/alexa_media.tar.gz
  fi
fi

# ---------------------------------------------------------------------------
dice "5/7  Costruzione e avvio dei contenitori (la prima volta scarica parecchio: pazienza)"
# Riparazione automatica: una rete creata con la versione vecchia (senza ip_range) va ricreata, altrimenti nginx non prende il suo IP.
# I contenitori vengono ricreati; i dati in stato/ non si toccano.
if [ "$PROVA" != 1 ] && docker network inspect jarvis_rete >/dev/null 2>&1 && ! docker network inspect jarvis_rete 2>/dev/null | grep -q '172.28.0.128/25'; then
  avviso "Rete dei contenitori da aggiornare: ricreo i contenitori (i dati restano)."
  $DCF down || true
fi
# Le porte devono essere libere: se c'è ancora l'installazione diretta (standalone) i contenitori non partono.
if [ "$PROVA" != 1 ] && command -v ss >/dev/null 2>&1 && [ -z "$($DCF ps -q 2>/dev/null)" ]; then
  OCCUPATE=""
  for p in 443 3443 8443 3943 4173; do
    ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$p$" && OCCUPATE="$OCCUPATE $p"
  done
  [ -z "$OCCUPATE" ] || errore "Le porte$OCCUPATE sono già occupate (di solito dall'installazione diretta). Spegnila con:  sudo $RADICE/deploy/standalone/stop.sh  e rilancia."
fi
esegui $DCF build
esegui $DCF pull --ignore-buildable
esegui $DCF up -d
# nginx.conf è montato come singolo file: dopo un «git pull» il contenitore può vedere ancora il file vecchio
# (cambia il file, non il suo «numero»). Ricreo solo nginx (pochi secondi, stesso indirizzo fisso): rilegge sempre quello giusto.
[ "$PROVA" = 1 ] || $DCF up -d --force-recreate --no-deps nginx || true
[ "${HA_RIAVVIO:-0}" != 1 ] || { $DCF restart homeassistant || true; ok "Home Assistant riavviato con la configurazione nuova"; }
if [ "$OLLAMA" = 1 ]; then
  dice "     Modello locale $MODELLO"
  if [ "$PROVA" = 1 ]; then printf '  [prova] %s exec -T ollama ollama pull %s\n' "$DCF" "$MODELLO"
  else
    SCARICATO=0
    for _ in 1 2 3 4 5 6; do   # Ollama impiega qualche secondo a partire
      if $DCF exec -T ollama ollama pull "$MODELLO"; then SCARICATO=1; break; fi
      sleep 5
    done
    [ "$SCARICATO" = 1 ] || avviso "Modello $MODELLO non scaricato: riprova con  $DC exec ollama ollama pull $MODELLO"
  fi
fi

# ---------------------------------------------------------------------------
dice "6/7  Collegamento di Home Assistant a Jarvis e ad Alexa"
HA_FATTO=0
if [ "$HA" = 1 ]; then
  HA_PRONTO=0
  if [ "$PROVA" = 1 ]; then printf '  [prova] attenderei Home Assistant (fino a 5 minuti)\n'; HA_PRONTO=1
  else
    printf '  Attendo Home Assistant (al primo avvio o dopo un riavvio può servire qualche minuto; un punto ogni 10 secondi)\n  '
    for i in $(seq 1 150); do
      # Controllo diretto, senza passare da nginx: basta che Home Assistant risponda (qualsiasi codice sotto 500).
      if $DCF exec -T jarvis node -e "fetch('http://homeassistant:8123/api/onboarding').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then HA_PRONTO=1; break; fi
      [ $((i % 5)) -ne 0 ] || printf '.'
      sleep 2
    done
    printf '\n'
  fi
  if [ "$HA_PRONTO" = 1 ] && [ "$PROVA" != 1 ]; then
    # Verifica come la fa il browser (passando da nginx). Se risponde 400 Home Assistant non ha letto la regola sul proxy:
    # lo riavvio da solo (rilegge configuration.yaml) e ricontrollo.
    codice_ha() { curl -ks -o /dev/null -m 8 -w '%{http_code}' https://127.0.0.1:8443/api/onboarding 2>/dev/null; }
    CH="$(codice_ha)"
    if [ "$CH" = 400 ]; then
      avviso "Home Assistant risponde 400 dietro nginx: lo riavvio per fargli rileggere la configurazione."
      $DCF restart homeassistant || true
      for _ in $(seq 1 60); do sleep 3; CH="$(codice_ha)"; [ "$CH" != 400 ] && [ "$CH" != 000 ] && [ "$CH" != 502 ] && break; done
    fi
    case "$CH" in
      2??|3??|404) ok "Home Assistant raggiungibile da nginx (HTTP $CH)" ;;
      *) avviso "Home Assistant dietro nginx risponde ancora HTTP $CH. Righe utili:"
         $DCF logs --tail 8 homeassistant 2>&1 | sed 's/^/     /' || true ;;
    esac
  fi
  if [ "$HA_PRONTO" != 1 ]; then
    avviso "Home Assistant non è ancora pronto: rilancia  sudo $QUI/update.sh  tra poco. Ultime righe del suo registro:"
    $DCF logs --tail 15 homeassistant 2>&1 | sed 's/^/     /' || true
  elif [ "$PROVA" = 1 ]; then
    printf '  [prova] node deploy/ha-link.mjs dentro il contenitore jarvis (crea utente, accesso senza password da casa)\n'; HA_FATTO=1
  else
    ESITO="$($DCF exec -T jarvis node deploy/ha-link.mjs --url http://homeassistant:8123 --client-url "https://$INDIRIZZO:8443" \
      --secrets /app/data/secrets.json --accesso /app/data/homeassistant-accesso.txt 2>&1 || true)"
    if printf '%s' "$ESITO" | grep -q '"ok":true'; then
      ok "Home Assistant collegato a Jarvis"
      if [ -f "$STATO/jarvis/homeassistant-accesso.txt" ]; then
        # Dalla rete di casa si entra senza password («reti fidate», legate all'utente jarvis).
        HA_UID=""
        for _ in $(seq 1 15); do
          HA_UID="$($DCF exec -T homeassistant python3 -c 'import json;d=json.load(open("/config/.storage/auth"));print(next((u["id"] for u in d["data"]["users"] if u["name"]=="Jarvis" and not u.get("system_generated")),""))' 2>/dev/null | tr -d '\r\n' || true)"
          [ -z "$HA_UID" ] || break
          sleep 2
        done
        if [ -n "$HA_UID" ]; then
          cat >"$STATO/homeassistant/configuration.yaml" <<FINE_HAAUTH
# Home Assistant — configurazione creata da J.A.R.V.I.S.
default_config:

http:
  use_x_forwarded_for: true
  trusted_proxies:
    - 172.28.0.0/24

homeassistant:
  auth_providers:
    - type: trusted_networks
      trusted_networks:
        - 127.0.0.1
        - 172.28.0.0/24
        - 10.0.0.0/8
        - 172.16.0.0/12
        - 192.168.0.0/16
      trusted_users:
        127.0.0.1: $HA_UID
        172.28.0.0/24: $HA_UID
        10.0.0.0/8: $HA_UID
        172.16.0.0/12: $HA_UID
        192.168.0.0/16: $HA_UID
      allow_bypass_login: true
    - type: homeassistant
FINE_HAAUTH
          $DCF restart homeassistant || true
          ok "accesso senza password dalla rete di casa"
        else
          avviso "Non ho trovato l'utente in Home Assistant: l'accesso senza password non è attivo (dati in stato/jarvis/homeassistant-accesso.txt)."
        fi
      fi
      HA_FATTO=1
    else
      MOTIVO="$(printf '%s' "$ESITO" | sed -n 's/.*"motivo":"\([^"]*\)".*/\1/p' | head -n1)"
      case "$ESITO" in *saltato*) ok "Jarvis era già collegato a Home Assistant"; HA_FATTO=1 ;;
        *) avviso "Collegamento a Home Assistant non riuscito (${MOTIVO:-$ESITO}). Guida: ARCHITECTURE.md §16.3" ;; esac
    fi
  fi
else
  ok "Home Assistant non richiesto: salto"
fi

# ---------------------------------------------------------------------------
dice "7/7  Backup notturno e firewall"
if [ "$BACKUP" = 1 ] && [ -d /run/systemd/system -o "$PROVA" = 1 ]; then
  scrivi /etc/systemd/system/jarvis-stack-backup.service 644 <<FINE_BS
[Unit]
Description=Backup di Jarvis (contenitori)

[Service]
Type=oneshot
ExecStart=$QUI/backup.sh
FINE_BS
  scrivi /etc/systemd/system/jarvis-stack-backup.timer 644 <<'FINE_BT'
[Unit]
Description=Backup notturno di Jarvis (contenitori)

[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
RandomizedDelaySec=300

[Install]
WantedBy=timers.target
FINE_BT
  esegui systemctl daemon-reload
  esegui systemctl enable --now jarvis-stack-backup.timer
else
  ok "backup notturno non attivato"
fi
esegui chmod +x "$QUI"/*.sh
PORTE="443 3443 8443 3943"
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  for p in $PORTE; do esegui firewall-cmd --permanent --add-port="$p/tcp"; done
  esegui firewall-cmd --permanent --add-service=mdns   # NOME.local (avahi)
  esegui firewall-cmd --reload
fi
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  for p in $PORTE; do esegui ufw allow "$p/tcp"; done
  esegui ufw allow 5353/udp   # NOME.local (avahi)
fi

# ---------------------------------------------------------------------------
printf '\n%s============================================================%s\n' "$NEGRETTO" "$FINE"
printf '  J.A.R.V.I.S. è pronto (a microservizi).\n\n'
printf '  Apri da qui:   https://%s     (oppure https://%s)\n' "$INDIRIZZO" "$IP"
printf '                 il browser avvisa del certificato la prima volta: Avanzate → Procedi.\n'
if [ "$FREELLM" = 1 ]; then
  printf '\n  CERVELLO GRATUITO — pannello  https://%s:3443  (una volta sola: account e chiavi gratuite)\n' "$INDIRIZZO"
  printf '   codice di primo uso:  cd %s && %s logs freellmapi 2>&1 | grep -i "setup code"\n' "$QUI" "$DC"
fi
if [ "$HA_FATTO" = 1 ]; then
  printf '\n  ALEXA — una volta sola (il login ad Amazon lo puoi fare solo tu):\n'
  printf '   1. apri  https://%s:8443   (dalla rete di casa entra senza password)\n' "$INDIRIZZO"
  printf '   2. Impostazioni → Dispositivi e servizi → Aggiungi integrazione → «Alexa Media Player»\n'
  printf '   3. accedi con il tuo account Amazon (amazon.it), conferma il codice; indirizzo di Home Assistant: https://%s:8443\n' "$INDIRIZZO"
  printf '   4. le frasi per Alexa stanno in  %s/jarvis/alexa.json\n' "$STATO"
fi
if [ "$VOICE" = 1 ]; then
  printf '\n  VOCE PREMIUM — VoiceStudio  https://%s:3943  (il primo avvio scarica ~2,4 GB di modelli: controlla con  %s logs -f voicestudio)\n' "$INDIRIZZO" "$DC"
  printf '   chiave di accesso: %s (anche nel file .env). In Jarvis: CONFIGURA → voce → VoiceStudio.\n' "$CHIAVE_VS"
fi
if [ "$OLLAMA" = 1 ]; then
  printf '\n  CERVELLO LOCALE — Ollama con %s (già pronto, nessun accesso da fare; è la riserva se il cervello gratuito non ha chiavi).\n' "$MODELLO"
fi
printf '\n  Controllo:     sudo %s/check.sh\n' "$QUI"
printf '  Aggiornamento: sudo %s/update.sh\n' "$QUI"
printf '  Fermare tutto: cd %s && %s down\n' "$QUI" "$DC"
printf '%s============================================================%s\n' "$NEGRETTO" "$FINE"
# In fondo, bene in vista: codici dei primi accessi (setup code di FreeLLMAPI, chiave di VoiceStudio, Alexa).
[ "$PROVA" = 1 ] || bash "$QUI/info.sh" || true
[ "$PROVA" != 1 ] || printf '\n  [prova] qui verrebbero mostrati i codici dei primi accessi (info.sh)\n'
printf '\n  Per rivedere questi codici in qualsiasi momento:  sudo %s/info.sh\n' "$QUI"
