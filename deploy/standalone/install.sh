#!/usr/bin/env bash
# ============================================================================
# deploy/standalone/install.sh — installa J.A.R.V.I.S. su un server Linux
# ============================================================================
# Funziona su Debian (anche 12 «bookworm»), Ubuntu, CentOS Stream, Rocky, AlmaLinux, RHEL, Fedora.
# Si può rilanciare quante volte vuoi: aggiorna il codice e NON tocca i tuoi dati (cartella data/).
#
#   sudo ./deploy/standalone/install.sh                       installazione normale
#   sudo ./deploy/standalone/install.sh --dry-run               mostra cosa farebbe, senza fare niente
#   sudo ./deploy/standalone/install.sh --ollama              installa anche Ollama (cervello locale) e scarica il modello
#   sudo ./deploy/standalone/install.sh --domain jarvis.miosito.it --email me@miosito.it    certificato Let's Encrypt
#
# Opzioni:
#   --dry-run               non esegue nulla, stampa i passi
#   --port N             porta interna di Jarvis (predefinita 4173)
#   --dir DIR        dove installarlo (predefinita /opt/jarvis)
#   --user NOME         utente di sistema che lo esegue (predefinito jarvis)
#   --password PW         password d'accesso alla pagina (altrimenti ne genera una)
#   --with-password        metti una password (utente jarvis) davanti a Jarvis; di serie NON c'è: solo HTTPS, per reti di casa di cui ti fidi
#   --domain NOME        nome pubblico del server: certificato vero con Let's Encrypt (serve la porta 80 raggiungibile)
#   --email INDIRIZZO     email per Let's Encrypt (obbligatoria con --domain)
#   --no-proxy         non installa nginx: Jarvis resta solo su 127.0.0.1 (usa un tuo proxy o un tunnel SSH)
#   --whisper             riconoscimento vocale locale di riserva (~200 MB)
#   --piper               voce italiana locale velocissima (~25 MB)
#   --ollama              installa Ollama e scarica il modello (vedi --model)
#   --model NOME        modello Ollama (predefinito gemma3:1b)
#   --freellmapi          installa il cervello gratuito FreeLLMAPI sul server (contenitore Docker/Podman); il suo pannello si apre da https://server:3443
#   --homeassistant       installa Home Assistant sul server e lo collega a Jarvis e ad Alexa (frasi → Alexa «dietro le quinte»)
#   --phone            installa Bluetooth e oFono per le telefonate (vedi ARCHITECTURE.md §6.13)
#   --no-backup        non attiva il backup automatico giornaliero
# ============================================================================
set -eu

QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SORGENTE="$(cd "$QUI/../.." && pwd)"
# shellcheck source=deploy/common.sh
. "$QUI/../common.sh"

HA=0; HA_FATTO=0; HA_VERSIONE="stable"; SENZA_PASSWORD=1; PASSWORD=""; DOMINIO=""; EMAIL=""; PROXY=1; WHISPER=0; PIPER=0; OLLAMA=0; MODELLO="gemma3:1b"; TELEFONO=0; BACKUP=1; FREELLM=0; FREELLM_VERSIONE="v0.16.16"

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run|--prova) PROVA=1 ;;
    --port|--porta) PORTA="${2:?manca il numero}"; shift ;;
    --dir|--cartella) CARTELLA="${2:?manca la cartella}"; shift ;;
    --user|--utente) UTENTE="${2:?manca il nome}"; shift ;;
    --password) PASSWORD="${2:?manca la password}"; SENZA_PASSWORD=0; shift ;;
    --domain|--dominio) DOMINIO="${2:?manca il dominio}"; shift ;;
    --email) EMAIL="${2:?manca lemail}"; shift ;;
    --no-proxy|--senza-proxy) PROXY=0 ;;
    --with-password|--con-password) SENZA_PASSWORD=0 ;;
    --no-password|--senza-password) SENZA_PASSWORD=1 ;;
    --whisper) WHISPER=1 ;;
    --piper) PIPER=1 ;;
    --ollama) OLLAMA=1 ;;
    --model|--modello) MODELLO="${2:?manca il modello}"; shift ;;
    --homeassistant) HA=1 ;;
    --ha-version|--ha-versione) HA_VERSIONE="${2:?manca la versione}"; shift ;;
    --freellmapi) FREELLM=1 ;;
    --freellmapi-version|--freellmapi-versione) FREELLM_VERSIONE="${2:?manca la versione}"; shift ;;
    --phone|--telefono) TELEFONO=1 ;;
    --no-backup|--senza-backup) BACKUP=0 ;;
    -h|--help) sed -n '2,32p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) errore "Opzione sconosciuta: $1  (usa --help)" ;;
  esac
  shift
done
export PROVA UTENTE CARTELLA PORTA

case "$PORTA" in ''|*[!0-9]*) errore "La porta deve essere un numero." ;; esac
[ -z "$DOMINIO" ] || [ -n "$EMAIL" ] || errore "Con --domain serve anche --email (per gli avvisi di scadenza del certificato)."

serve_root "$@"
[ "$PROVA" = 1 ] && printf '\n  *** MODALITÀ PROVA: non viene eseguito né scritto nulla ***\n'

# ---------------------------------------------------------------------------
FREELLM_FATTO=0; CERT_NUOVO=0
dice "1/9  Controllo del sistema"
riconosci_sistema
if [ "$FAMIGLIA" = rhel ] && [ "${OS_MAGGIORE:-0}" -lt 8 ] 2>/dev/null && [ "$OS_ID" != fedora ]; then
  avviso "$OS_NOME è molto vecchio: Python e Node recenti potrebbero mancare. Meglio Rocky/AlmaLinux 9 o Debian 12."
fi

# ---------------------------------------------------------------------------
dice "2/9  Pacchetti del sistema"
if [ "$FAMIGLIA" = debian ]; then
  esegui apt-get update -y
  pacchetti ca-certificates curl openssl rsync python3 python3-venv python3-pip
  [ "$PROXY" = 1 ] && pacchetti nginx
  pacchetti_facoltativi espeak-ng avahi-daemon
else
  if [ "$OS_ID" != fedora ]; then prova_facoltativo "$PKG" install -y epel-release; fi
  pacchetti ca-certificates curl openssl rsync python3 python3-pip
  [ "$PROXY" = 1 ] && pacchetti nginx
  pacchetti_facoltativi espeak-ng avahi
fi
# Nome «NOMEMACCHINA.local» raggiungibile dal Mac senza configurare niente (Bonjour): serve a YouTube, che
# in alcuni casi rifiuta di incorporare i video se la pagina è aperta da un indirizzo IP.
prova_facoltativo systemctl enable --now avahi-daemon.service

# ---------------------------------------------------------------------------
dice "3/9  Node.js 20 o superiore"
NODE_V="$(versione_node)"
if [ "$NODE_V" -ge 20 ] 2>/dev/null; then
  ok "Node.js $NODE_V già presente"
else
  [ "$NODE_V" = 0 ] || avviso "Node.js $NODE_V è troppo vecchio (Debian 12 porta la 18): installo la 22 dal repository ufficiale NodeSource."
  esegui curl -fsSL -o /tmp/nodesource-setup.sh \
    "$( [ "$FAMIGLIA" = debian ] && echo https://deb.nodesource.com/setup_22.x || echo https://rpm.nodesource.com/setup_22.x )"
  esegui bash /tmp/nodesource-setup.sh
  esegui rm -f /tmp/nodesource-setup.sh
  pacchetti nodejs
fi
NODE_BIN="$(command -v node || echo /usr/bin/node)"

# ---------------------------------------------------------------------------
dice "4/9  Utente e cartelle"
if [ "$PROVA" != 1 ] && id "$UTENTE" >/dev/null 2>&1; then
  ok "l'utente $UTENTE esiste già"
else
  esegui useradd --system --create-home --home-dir "$CARTELLA" --shell /usr/sbin/nologin "$UTENTE"
fi
esegui mkdir -p "$CONFIG_DIR" "$BACKUP_DIR"
esegui chmod 750 "$BACKUP_DIR"
copia_codice "$SORGENTE"

# ---------------------------------------------------------------------------
dice "5/9  Jarvis: moduli, ambiente Python, voce"
if scegli_python; then ok "Python: $PYTHON_BIN"; else
  avviso "Python 3.9 o superiore non trovato: la voce neurale gratuita non sarà disponibile (resta la voce del browser)."
  PYTHON_BIN=""
fi
if [ -n "$PYTHON_BIN" ] && [ ! -x "$CARTELLA/.venv/bin/python" ]; then
  come_utente "$PYTHON_BIN" -m venv "$CARTELLA/.venv"
fi
SETUP_ARGS=""
[ "$WHISPER" = 1 ] && SETUP_ARGS="$SETUP_ARGS --whisper"
[ "$PIPER" = 1 ] && SETUP_ARGS="$SETUP_ARGS --piper"
# shellcheck disable=SC2086
come_utente "$NODE_BIN" "$CARTELLA/setup.mjs" $SETUP_ARGS

# ---------------------------------------------------------------------------
dice "6/9  Configurazione e servizio"
if [ "$PROVA" != 1 ] && [ -f "$CONFIG_DIR/jarvis.env" ]; then
  ok "$CONFIG_DIR/jarvis.env esiste già: non lo tocco"
else
  scrivi "$CONFIG_DIR/jarvis.env" 640 <<FINE_ENV
# Impostazioni di Jarvis per il servizio systemd. Dopo ogni modifica:  sudo systemctl restart jarvis
PORT=$PORTA
# Opzioni di avvio, es.  --veloce  (voce locale Piper/espeak). Lascia vuoto per il comportamento normale.
JARVIS_ARGS=
PYTHONDONTWRITEBYTECODE=1
# Telefono: auto | ofono | simulato | nessuno
JARVIS_PHONE=auto
# Altre variabili utili: OLLAMA_URL, OPENAI_API_KEY, YOUTUBE_API_KEY (vedi ARCHITECTURE.md §10)
FINE_ENV
  esegui chgrp "$UTENTE" "$CONFIG_DIR/jarvis.env"
fi

scrivi /etc/systemd/system/jarvis.service 644 <<FINE_UNIT
[Unit]
Description=J.A.R.V.I.S. assistente vocale
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$UTENTE
Group=$UTENTE
WorkingDirectory=$CARTELLA
EnvironmentFile=-$CONFIG_DIR/jarvis.env
ExecStart=$NODE_BIN server.mjs \$JARVIS_ARGS
Restart=on-failure
RestartSec=5
# Protezioni: Jarvis può scrivere solo nella propria cartella data/
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectControlGroups=true
ReadWritePaths=$CARTELLA/data

[Install]
WantedBy=multi-user.target
FINE_UNIT
esegui systemctl daemon-reload
esegui systemctl enable jarvis.service

# ---------------------------------------------------------------------------
dice "7/9  Accesso (HTTPS)"
if [ "$PROXY" = 1 ]; then
  if [ "$SENZA_PASSWORD" = 1 ]; then
    AUTH_JARVIS="    # nessuna password (di serie; per averla usa --with-password)"
    AUTH_FL="    # nessuna password (di serie; per averla usa --with-password)"
  else
    AUTH_JARVIS="    auth_basic \"J.A.R.V.I.S.\";
    auth_basic_user_file $CONFIG_DIR/htpasswd;"
    AUTH_FL="    auth_basic \"FreeLLMAPI\";
    auth_basic_user_file $CONFIG_DIR/htpasswd;"
  fi
  [ -n "$PASSWORD" ] || PASSWORD="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 16)"
  UTENTE_WEB="jarvis"

  NOME_HOST="${DOMINIO:-$(hostname 2>/dev/null || echo jarvis)}"
  IP_PRINCIPALE="$(ip_principale)"
  INDIRIZZO="${DOMINIO:-$NOME_HOST.local}"   # quello che si scrive nel browser e nei link: nome.local (YouTube vuole un nome, non un IP)
  SAN="DNS:$NOME_HOST,DNS:$NOME_HOST.local,DNS:localhost,IP:127.0.0.1"
  for ip in $(hostname -I 2>/dev/null || true); do SAN="$SAN,IP:$ip"; done

  # Il certificato deve valere per nome, nome.local e IP attuali: se manca qualcosa (o cambia l'IP) lo rifà da solo.
  RIFAI_CERT=1
  if [ "$PROVA" != 1 ] && [ -f "$CONFIG_DIR/tls/jarvis.crt" ]; then
    SAN_ATTUALE="$(openssl x509 -in "$CONFIG_DIR/tls/jarvis.crt" -noout -ext subjectAltName 2>/dev/null || true)"
    RIFAI_CERT=0
    for voce in "DNS:$NOME_HOST" "DNS:$NOME_HOST.local" "IP Address:$IP_PRINCIPALE"; do
      case "$SAN_ATTUALE" in *"$voce"*) ;; *) RIFAI_CERT=1 ;; esac
    done
  fi
  if [ "$RIFAI_CERT" = 0 ]; then
    ok "certificato già valido per nome, nome.local e IP: lo riuso"
  else
    esegui mkdir -p "$CONFIG_DIR/tls"
    esegui openssl req -x509 -nodes -newkey rsa:2048 -days 825 -subj "/CN=$NOME_HOST" \
      -addext "subjectAltName=$SAN" -keyout "$CONFIG_DIR/tls/jarvis.key" -out "$CONFIG_DIR/tls/jarvis.crt"
    esegui chmod 600 "$CONFIG_DIR/tls/jarvis.key"
    CERT_NUOVO=1
  fi
  CERT="$CONFIG_DIR/tls/jarvis.crt"; CHIAVE="$CONFIG_DIR/tls/jarvis.key"

  # Utente con cui nginx legge il file delle password (www-data su Debian, nginx su Red Hat).
  NG_UTENTE="$(sed -n 's/^[[:space:]]*user[[:space:]]\{1,\}\([A-Za-z0-9_-]\{1,\}\).*/\1/p' /etc/nginx/nginx.conf 2>/dev/null | head -n1)"
  [ -n "$NG_UTENTE" ] || NG_UTENTE="root"
  if [ "$SENZA_PASSWORD" = 1 ]; then
    ok "nessuna password richiesta (di serie; per averla usa --with-password)"
  elif [ "$PROVA" = 1 ]; then
    printf '  [prova] scriverei %s/htpasswd (utente %s)\n' "$CONFIG_DIR" "$UTENTE_WEB"
  else
    HASH="$(printf '%s' "$PASSWORD" | openssl passwd -apr1 -stdin)"
    printf '%s:%s\n' "$UTENTE_WEB" "$HASH" >"$CONFIG_DIR/htpasswd"
    chown "root:$NG_UTENTE" "$CONFIG_DIR/htpasswd"; chmod 640 "$CONFIG_DIR/htpasswd"
    printf 'Indirizzo: https://%s\nUtente:    %s\nPassword:  %s\n' "$NOME_HOST" "$UTENTE_WEB" "$PASSWORD" >"$CONFIG_DIR/accesso.txt"
    chmod 600 "$CONFIG_DIR/accesso.txt"
  fi

  scrivi /etc/nginx/conf.d/jarvis.conf 644 <<FINE_NGINX
# Generato da deploy/standalone/install.sh. Fa da porta d'ingresso a Jarvis: HTTPS (serve per il microfono) + password.
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $NOME_HOST;

    ssl_certificate     $CERT;
    ssl_certificate_key $CHIAVE;
    ssl_protocols TLSv1.2 TLSv1.3;

$AUTH_JARVIS
    client_max_body_size 25m;   # frasi registrate per il riconoscimento vocale locale

    location / {
        proxy_pass http://127.0.0.1:$PORTA;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        # Le risposte di Jarvis arrivano a pezzi (streaming): niente buffer, altrimenti parla in ritardo.
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
FINE_NGINX
  if [ "$FREELLM" = 1 ]; then
  scrivi /etc/nginx/conf.d/jarvis-freellmapi.conf 644 <<FINE_NGFL
# Pannello di FreeLLMAPI: stessa porta d'ingresso sicura di Jarvis (HTTPS + stessa password), porta 3443.
server {
    listen 3443 ssl;
    listen [::]:3443 ssl;
    server_name $NOME_HOST;

    ssl_certificate     $CERT;
    ssl_certificate_key $CHIAVE;
    ssl_protocols TLSv1.2 TLSv1.3;

$AUTH_FL
    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
}
FINE_NGFL
fi
  if [ "$HA" = 1 ]; then
  scrivi /etc/nginx/conf.d/jarvis-homeassistant.conf 644 <<FINE_NGHA
# Home Assistant: stessa porta d'ingresso sicura di Jarvis (HTTPS), porta 8443. Servono i WebSocket.
map \$http_upgrade \$jarvis_ha_connessione {
    default upgrade;
    ''      close;
}
server {
    listen 8443 ssl;
    listen [::]:8443 ssl;
    server_name $NOME_HOST;

    ssl_certificate     $CERT;
    ssl_certificate_key $CHIAVE;
    ssl_protocols TLSv1.2 TLSv1.3;
    client_max_body_size 64m;

$AUTH_FL
    location / {
        proxy_pass http://127.0.0.1:8123;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$jarvis_ha_connessione;
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
FINE_NGHA
fi
if [ "$FAMIGLIA" = debian ] && [ -e /etc/nginx/sites-enabled/default ]; then
    avviso "Disattivo il sito di prova di nginx (/etc/nginx/sites-enabled/default)."
    esegui rm -f /etc/nginx/sites-enabled/default
  fi
  if [ "$SENZA_PASSWORD" = 1 ]; then
    # Garanzia: nessuna password, neanche se è rimasta da un'installazione precedente.
    if [ "$PROVA" = 1 ]; then printf '  [prova] toglierei ogni auth_basic da /etc/nginx/conf.d/jarvis*.conf e cancellerei htpasswd\n'
    else
      for f in /etc/nginx/conf.d/jarvis*.conf; do [ -f "$f" ] && sed -i '/auth_basic/d' "$f"; done
      rm -f "$CONFIG_DIR/htpasswd" "$CONFIG_DIR/accesso.txt"
    fi
  fi
  esegui nginx -t
  esegui systemctl enable nginx.service

  # Red Hat: SELinux e firewall
  if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce 2>/dev/null)" = Enforcing ]; then
    esegui setsebool -P httpd_can_network_connect 1
    command -v restorecon >/dev/null 2>&1 && esegui restorecon -R "$CONFIG_DIR"
    if [ "$FREELLM" = 1 ]; then
      pacchetti_facoltativi policycoreutils-python-utils
      prova_facoltativo semanage port -a -t http_port_t -p tcp 3443
    fi
    [ "$HA" != 1 ] || prova_facoltativo semanage port -a -t http_port_t -p tcp 8443
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
    esegui firewall-cmd --permanent --add-service=https
    esegui firewall-cmd --permanent --add-service=mdns   # NOME.local (avahi)
    [ "$FREELLM" != 1 ] || esegui firewall-cmd --permanent --add-port=3443/tcp
    [ "$HA" != 1 ] || if [ "$PROXY" = 1 ]; then esegui firewall-cmd --permanent --add-port=8443/tcp; else esegui firewall-cmd --permanent --add-port=8123/tcp; fi
    [ -z "$DOMINIO" ] || esegui firewall-cmd --permanent --add-service=http
    esegui firewall-cmd --reload
  fi
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
    esegui ufw allow 443/tcp
    esegui ufw allow 5353/udp   # NOME.local (avahi)
    [ "$FREELLM" != 1 ] || esegui ufw allow 3443/tcp
    [ "$HA" != 1 ] || if [ "$PROXY" = 1 ]; then esegui ufw allow 8443/tcp; else esegui ufw allow 8123/tcp; fi
    [ -z "$DOMINIO" ] || esegui ufw allow 80/tcp
  fi
else
  ok "--no-proxy: Jarvis resta su 127.0.0.1:$PORTA (da fuori: tunnel SSH o un tuo proxy HTTPS)"
fi

# ---------------------------------------------------------------------------
dice "8/9  Extra facoltativi"
if [ "$OLLAMA" = 1 ]; then
  if command -v ollama >/dev/null 2>&1; then ok "Ollama già installato"; else
    esegui curl -fsSL -o /tmp/ollama-install.sh https://ollama.com/install.sh
    esegui sh /tmp/ollama-install.sh
    esegui rm -f /tmp/ollama-install.sh
  fi
  esegui systemctl enable --now ollama.service
  prova_facoltativo ollama pull "$MODELLO"
fi
if [ "$FREELLM" = 1 ]; then
  # FreeLLMAPI: router di AI gratuite (porta 3001, solo su questo server). Immagine ufficiale in un contenitore:
  # Docker su Debian/Ubuntu, Podman (già nei repository) su CentOS/Rocky/Alma/Fedora: stesso comando `run`.
  # I suoi dati stanno dove li cerca Jarvis (~/.config/FreeLLMAPI dell'utente jarvis, file freeapi.db):
  # così Jarvis trova da solo la chiave unica, esattamente come sul Mac con l'app.
  if ! scegli_contenitori; then
    avviso "FreeLLMAPI saltato: nessun Docker/Podman utilizzabile. Il resto dell'installazione continua. Risolvi e rilancia con --freellmapi."
    FREELLM=0
  fi
fi
if [ "$FREELLM" = 1 ]; then
  FL_DATI="$CARTELLA/.config/FreeLLMAPI"
  esegui mkdir -p "$FL_DATI"
  esegui chown -R "$UTENTE:$UTENTE" "$CARTELLA/.config"
  if [ "$PROVA" = 1 ]; then FL_UID="UID:GID"; else FL_UID="$(id -u "$UTENTE"):$(id -g "$UTENTE")"; fi
  if [ "$PROVA" != 1 ] && [ -f "$CONFIG_DIR/freellmapi.env" ]; then
    ok "$CONFIG_DIR/freellmapi.env esiste già (contiene la chiave di cifratura: non lo tocco)"
  else
    scrivi "$CONFIG_DIR/freellmapi.env" 600 <<FINE_FL
# Chiave che cifra le chiavi dei fornitori dentro FreeLLMAPI. SE LA PERDI devi reinserire tutte le chiavi: tienine una copia.
ENCRYPTION_KEY=$(openssl rand -hex 32 2>/dev/null || echo cambiami)
NODE_ENV=production
PORT=3001
FREEAPI_DB_PATH=/data/freeapi.db
FINE_FL
  fi
  scrivi /etc/systemd/system/freellmapi.service 644 <<FINE_FS
[Unit]
Description=FreeLLMAPI (cervello gratuito di Jarvis)
After=network-online.target
Wants=network-online.target

[Service]
Restart=always
RestartSec=5
ExecStartPre=-/usr/bin/env $RUNTIME rm -f freellmapi
ExecStart=/usr/bin/env $RUNTIME run --rm --name freellmapi --user $FL_UID -p 127.0.0.1:3001:3001 --env-file $CONFIG_DIR/freellmapi.env -v $FL_DATI:/data$VOLZ ghcr.io/tashfeenahmed/freellmapi:$FREELLM_VERSIONE
ExecStop=/usr/bin/env $RUNTIME stop freellmapi

[Install]
WantedBy=multi-user.target
FINE_FS
  # Indirizzo del pannello che Jarvis mostra nella sua pagina di configurazione (raggiungibile dal tuo computer).
  if [ "$PROXY" = 1 ] && [ "$PROVA" != 1 ]; then
    sed -i '/^FREELLM_DASHBOARD=/d' "$CONFIG_DIR/jarvis.env"
    printf 'FREELLM_DASHBOARD=https://%s:3443\n' "$INDIRIZZO" >>"$CONFIG_DIR/jarvis.env"
  fi
  esegui systemctl daemon-reload
  esegui systemctl enable --now freellmapi.service
  FREELLM_FATTO=1
fi
if [ "$HA" = 1 ]; then
  # Home Assistant (contenitore ufficiale, rete dell'host, porta 8123) + integrazione «Alexa Media Player».
  # Jarvis manda le frasi a Home Assistant e lui le gira ad Alexa «dietro le quinte», senza parlare ad alta voce.
  if ! scegli_contenitori; then
    avviso "Home Assistant saltato: nessun Docker/Podman utilizzabile. Risolvi e rilancia con --homeassistant."
    HA=0
  fi
fi
if [ "$HA" = 1 ]; then
  HA_DIR=/var/lib/homeassistant
  FUSO="$(timedatectl show -p Timezone --value 2>/dev/null || true)"; [ -n "$FUSO" ] || FUSO="Europe/Rome"
  esegui mkdir -p "$HA_DIR/custom_components"
  # Con nginx davanti, Home Assistant ascolta solo in locale (127.0.0.1:8123) e si fida di nginx per l'indirizzo vero del client.
  if [ "$PROXY" = 1 ]; then
    HA_HTTP="http:
  server_host: 127.0.0.1
  use_x_forwarded_for: true
  trusted_proxies:
    - 127.0.0.1
    - ::1"
    HA_URL_PUB="https://${INDIRIZZO:-$(hostname).local}:8443"
  else
    HA_HTTP=""
    HA_URL_PUB="http://$(ip_principale):8123"
  fi
  # Link diretto che Jarvis mostra nella sua pagina di configurazione.
  if [ "$PROVA" != 1 ] && [ -f "$CONFIG_DIR/jarvis.env" ]; then
    sed -i '/^HA_DASHBOARD=/d' "$CONFIG_DIR/jarvis.env"
    printf 'HA_DASHBOARD=%s\n' "$HA_URL_PUB" >>"$CONFIG_DIR/jarvis.env"
  fi
  if [ "$PROVA" = 1 ] || [ ! -f "$HA_DIR/configuration.yaml" ]; then
    scrivi "$HA_DIR/configuration.yaml" 644 <<FINE_HACFG
# Home Assistant — configurazione base creata da J.A.R.V.I.S.
default_config:

$HA_HTTP
FINE_HACFG
  elif [ -n "$HA_HTTP" ] && ! grep -q use_x_forwarded_for "$HA_DIR/configuration.yaml"; then
    printf '\n%s\n' "$HA_HTTP" >>"$HA_DIR/configuration.yaml"
    prova_facoltativo systemctl restart homeassistant.service
  fi
  if [ "$PROVA" = 1 ] || [ ! -d "$HA_DIR/custom_components/alexa_media" ]; then
    # Integrazione «Alexa Media Player» (alandtse/alexa_media_player, Apache-2.0): comanda gli Echo da Home Assistant.
    esegui curl -fsSL -o /tmp/alexa_media.tar.gz https://github.com/alandtse/alexa_media_player/archive/HEAD.tar.gz
    esegui tar -xzf /tmp/alexa_media.tar.gz -C "$HA_DIR/custom_components" --strip-components=2 --wildcards '*/custom_components/alexa_media'
    esegui rm -f /tmp/alexa_media.tar.gz
  fi
  scrivi /etc/systemd/system/homeassistant.service 644 <<FINE_HAS
[Unit]
Description=Home Assistant (per Jarvis e Alexa)
After=network-online.target
Wants=network-online.target

[Service]
Restart=always
RestartSec=5
TimeoutStartSec=600
ExecStartPre=-/usr/bin/env $RUNTIME rm -f homeassistant
ExecStart=/usr/bin/env $RUNTIME run --rm --name homeassistant --network host -e TZ=$FUSO -v $HA_DIR:/config$VOLZ ghcr.io/home-assistant/home-assistant:$HA_VERSIONE
ExecStop=/usr/bin/env $RUNTIME stop -t 30 homeassistant

[Install]
WantedBy=multi-user.target
FINE_HAS
  esegui systemctl daemon-reload
  esegui systemctl enable --now homeassistant.service

  # Attende che Home Assistant sia pronto (il primo avvio scarica e prepara tutto: anche 2-5 minuti).
  HA_PRONTO=0
  if [ "$PROVA" = 1 ]; then printf '  [prova] attenderei Home Assistant su http://127.0.0.1:8123 (fino a 5 minuti)\n'; HA_PRONTO=1
  else
    for _ in $(seq 1 150); do
      if curl -fsS -o /dev/null http://127.0.0.1:8123/api/onboarding 2>/dev/null; then HA_PRONTO=1; break; fi
      sleep 2
    done
  fi
  if [ "$HA_PRONTO" = 1 ]; then
    IP_HA="$(ip_principale)"
    esegui mkdir -p "$CARTELLA/data"
    if [ "$PROVA" = 1 ]; then
      printf '  [prova] node deploy/ha-link.mjs (crea utente, completa la configurazione e collega Jarvis)\n'
    else
      ESITO_HA="$("$NODE_BIN" "$CARTELLA/deploy/ha-link.mjs" --url http://127.0.0.1:8123 --client-url "$HA_URL_PUB" --secrets "$CARTELLA/data/secrets.json" 2>&1 || true)"
      chown "$UTENTE:$UTENTE" "$CARTELLA/data/secrets.json" 2>/dev/null || true
      HA_OK="$(printf '%s' "$ESITO_HA" | "$NODE_BIN" -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const j=JSON.parse(d.trim().split("\n").pop());console.log(j.ok?"si":"no:"+(j.motivo||""))}catch{console.log("no:risposta illeggibile")}})')"
      case "$HA_OK" in
        si) ok "Home Assistant collegato a Jarvis"
            HA_PASS="$(printf '%s' "$ESITO_HA" | "$NODE_BIN" -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{console.log(JSON.parse(d.trim().split("\n").pop()).password||"")}catch{}})')"
            if [ -n "$HA_PASS" ]; then
              printf 'Home Assistant — %s\nUtente:   jarvis\nPassword: %s\n' "$HA_URL_PUB" "$HA_PASS" >"$CONFIG_DIR/homeassistant.txt"
              chmod 600 "$CONFIG_DIR/homeassistant.txt"
            fi
            # Dalla rete di casa si entra senza password: «reti fidate» di Home Assistant, legate all'utente jarvis.
            HA_UID="$("$NODE_BIN" -e 'try{const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const u=(d.data.users||[]).find(x=>x.name==="Jarvis"&&!x.system_generated);console.log(u?u.id:"")}catch{}' "$HA_DIR/.storage/auth")"
            if [ -n "$HA_UID" ]; then
              cat >"$HA_DIR/configuration.yaml" <<FINE_HAAUTH
# Home Assistant — configurazione creata da J.A.R.V.I.S.
default_config:

$HA_HTTP

homeassistant:
  auth_providers:
    - type: trusted_networks
      trusted_networks:
        - 127.0.0.1
        - 10.0.0.0/8
        - 172.16.0.0/12
        - 192.168.0.0/16
      trusted_users:
        127.0.0.1: $HA_UID
        10.0.0.0/8: $HA_UID
        172.16.0.0/12: $HA_UID
        192.168.0.0/16: $HA_UID
      allow_bypass_login: true
    - type: homeassistant
FINE_HAAUTH
              systemctl restart homeassistant.service || true
              ok "accesso senza password dalla rete di casa"
            else
              avviso "Non ho trovato l'utente in Home Assistant: l'accesso senza password non è attivo (usa $CONFIG_DIR/homeassistant.txt)."
            fi ;;
        *) avviso "Collegamento a Home Assistant non riuscito (${HA_OK#no:}). Guida: ARCHITECTURE.md §16.3" ;;
      esac
    fi
    # Elenco di esempio delle frasi per Alexa, se non c'è ancora.
    if [ "$PROVA" != 1 ] && [ ! -f "$CARTELLA/data/alexa.json" ] && [ -f "$SORGENTE/data/alexa.esempio.json" ]; then
      cp "$SORGENTE/data/alexa.esempio.json" "$CARTELLA/data/alexa.json"
      chown "$UTENTE:$UTENTE" "$CARTELLA/data/alexa.json"
    fi
    HA_FATTO=1
  else
    avviso "Home Assistant non è ancora pronto (il primo avvio può durare qualche minuto). Controlla:  sudo journalctl -u homeassistant -n 30  e rilancia lo script."
  fi
fi
if [ "$TELEFONO" = 1 ]; then
  pacchetti_facoltativi bluez ofono
  prova_facoltativo systemctl enable --now bluetooth.service
  prova_facoltativo systemctl enable --now ofono.service
  avviso "Telefono: l'audio della chiamata esce dalle casse/microfono DEL SERVER, non dal tuo browser. Vedi ARCHITECTURE.md §6.13 e §16."
fi
if [ "$BACKUP" = 1 ]; then
  scrivi /etc/systemd/system/jarvis-backup.service 644 <<FINE_BK
[Unit]
Description=Backup dei dati di Jarvis

[Service]
Type=oneshot
Environment=CARTELLA=$CARTELLA
Environment=BACKUP_DIR=$BACKUP_DIR
ExecStart=$CARTELLA/deploy/standalone/backup.sh
FINE_BK
  scrivi /etc/systemd/system/jarvis-backup.timer 644 <<'FINE_TM'
[Unit]
Description=Backup giornaliero dei dati di Jarvis

[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
RandomizedDelaySec=10min

[Install]
WantedBy=timers.target
FINE_TM
  esegui systemctl daemon-reload
  esegui systemctl enable --now jarvis-backup.timer
fi
esegui chmod +x "$CARTELLA"/deploy/standalone/*.sh

# ---------------------------------------------------------------------------
dice "9/9  Avvio"
esegui systemctl restart jarvis.service
if [ "$PROXY" = 1 ]; then esegui systemctl restart nginx.service; fi
if [ "$PROXY" = 1 ] && [ "$SENZA_PASSWORD" = 1 ] && [ "$PROVA" != 1 ]; then
  for porta_https in 443 3443; do
    [ "$porta_https" = 3443 ] && [ "$FREELLM_FATTO" != 1 ] && continue
    if [ "$(curl -ks -o /dev/null -w '%{http_code}' "https://127.0.0.1:$porta_https/" 2>/dev/null)" = 401 ]; then
      avviso "La porta $porta_https chiede ancora una password! Controlla: grep -rn auth_basic /etc/nginx/"
    fi
  done
fi
if attendi_jarvis; then ok "Jarvis risponde su 127.0.0.1:$PORTA"; else
  avviso "Jarvis non risponde ancora. Guarda:  sudo journalctl -u jarvis -n 50 --no-pager"
fi

# Certificato vero (facoltativo): Let's Encrypt, metodo «webroot» (nginx resta acceso)
if [ "$PROXY" = 1 ] && [ -n "$DOMINIO" ]; then
  dice "Certificato Let's Encrypt per $DOMINIO"
  if [ "$FAMIGLIA" = debian ]; then pacchetti certbot; else pacchetti certbot; fi
  esegui mkdir -p /var/www/html
  scrivi /etc/nginx/conf.d/jarvis-http.conf 644 <<FINE_HTTP
server {
    listen 80;
    listen [::]:80;
    server_name $DOMINIO;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 301 https://\$host\$request_uri; }
}
FINE_HTTP
  esegui nginx -t
  esegui systemctl reload nginx.service
  if esegui certbot certonly --webroot -w /var/www/html -d "$DOMINIO" -m "$EMAIL" --agree-tos -n \
       --deploy-hook "systemctl reload nginx"; then
    if [ "$PROVA" != 1 ]; then
      sed -i "s#^\([[:space:]]*ssl_certificate[[:space:]]*\).*#\1/etc/letsencrypt/live/$DOMINIO/fullchain.pem;#; s#^\([[:space:]]*ssl_certificate_key[[:space:]]*\).*#\1/etc/letsencrypt/live/$DOMINIO/privkey.pem;#" /etc/nginx/conf.d/jarvis.conf
      for _c in jarvis-homeassistant; do [ ! -f /etc/nginx/conf.d/$_c.conf ] || sed -i "s#^\([[:space:]]*ssl_certificate[[:space:]]*\).*#\1/etc/letsencrypt/live/$DOMINIO/fullchain.pem;#; s#^\([[:space:]]*ssl_certificate_key[[:space:]]*\).*#\1/etc/letsencrypt/live/$DOMINIO/privkey.pem;#" /etc/nginx/conf.d/$_c.conf; done
      [ ! -f /etc/nginx/conf.d/jarvis-freellmapi.conf ] || sed -i "s#^\([[:space:]]*ssl_certificate[[:space:]]*\).*#\1/etc/letsencrypt/live/$DOMINIO/fullchain.pem;#; s#^\([[:space:]]*ssl_certificate_key[[:space:]]*\).*#\1/etc/letsencrypt/live/$DOMINIO/privkey.pem;#" /etc/nginx/conf.d/jarvis-freellmapi.conf
      nginx -t && systemctl reload nginx
    fi
    ok "Certificato installato (si rinnova da solo)"
  else
    avviso "Let's Encrypt non è riuscito (il dominio punta a questo server? La porta 80 è aperta?). Resta il certificato autofirmato."
  fi
fi

# ---------------------------------------------------------------------------
printf '\n%sFATTO.%s\n\n' "$NEGRETTO" "$FINE"
if [ "$PROXY" = 1 ]; then
  if [ -z "$DOMINIO" ]; then
    printf '  Apri da qui:   https://%s.local     (consigliato: YouTube incorpora i video solo se la pagina ha un nome)\n' "$NOME_HOST"
    printf '  oppure:        https://%s\n' "$IP_PRINCIPALE"
    printf '  Nessuna password.\n'
    printf '\n  Il browser avvisa che il certificato non è fidato (è un certificato creato dal server stesso).\n'
    printf '  Per far sparire il messaggio su un dispositivo, UNA volta: copia %s/tls/jarvis.crt e rendilo attendibile\n' "$CONFIG_DIR"
    printf '  (Mac: doppio clic → Portachiavi di sistema → Fiducia → Considera sempre attendibile).\n'
    printf '  Con --domain NOME --email TUA@EMAIL il certificato è vero e non serve fare nulla sui dispositivi.\n'
  else
    printf '  Apri: https://%s   (certificato vero, nessuna password)\n' "$DOMINIO"
  fi
  [ "$SENZA_PASSWORD" = 1 ] || printf '  Utente: jarvis   Password: vedi %s/accesso.txt\n' "$CONFIG_DIR"
else
  printf '  Dal tuo computer:  ssh -L %s:localhost:%s utente@server   poi apri  http://localhost:%s\n' "$PORTA" "$PORTA" "$PORTA"
fi
if [ "$FREELLM_FATTO" = 1 ]; then
  printf '\n  CERVELLO GRATUITO (FreeLLMAPI) — una volta sola, dal tuo computer, senza tunnel:\n'
  if [ "$PROXY" = 1 ]; then
    printf '   1. apri  https://%s:3443   (come Jarvis)\n' "${INDIRIZZO:-<indirizzo-del-server>}"
  else
    printf '   1. (senza nginx) il pannello è solo sul server: http://127.0.0.1:3001\n'
  fi
  if [ "$PROVA" = 1 ]; then CODICE_SETUP="(comparirà nel log)"; else
    sleep 6
    CODICE_SETUP="$(journalctl -u freellmapi --no-pager 2>/dev/null | grep -i 'setup code' | tail -n1 | sed 's/^.*[Ss]etup [Cc]ode[: ]*//')"
    [ -n "$CODICE_SETUP" ] || CODICE_SETUP="(non ancora visibile: sudo journalctl -u freellmapi | grep -i 'setup code')"
  fi
  printf '      il primo accesso chiede un codice di configurazione: %s\n' "$CODICE_SETUP"
  printf '   2. in «Keys» incolla almeno una chiave gratuita (Google, Groq, Cerebras…). Fatto: Jarvis trova da solo la chiave unica,\n'
  printf '      come sul Mac. Se così non fosse, copiala da «Unified API key» e incollala nella pagina di Jarvis.\n'
fi
if [ "$HA_FATTO" = 1 ]; then
  printf '\n  HOME ASSISTANT + ALEXA — una volta sola (il collegamento ad Amazon lo puoi fare solo tu):\n'
  printf '   1. apri  %s   (dalla rete di casa entra senza password; il browser avvisa del certificato: Avanzate → Procedi)\n' "${HA_URL_PUB:-http://$(ip_principale):8123}"
  printf '   2. Impostazioni → Dispositivi e servizi → «Aggiungi integrazione» → cerca «Alexa Media Player»\n'
  printf '   3. Accedi con il tuo account Amazon (amazon.it), conferma il codice a due passaggi; come indirizzo pubblico di Home Assistant\n'
  printf '      scrivi  %s\n' "${HA_URL_PUB:-http://$(ip_principale):8123}"
  printf '   4. Dopo il login compaiono i tuoi Echo. Poi scrivi le frasi in %s/data/alexa.json (c è già un esempio).\n' "$CARTELLA"
  printf '      Guida: ARCHITECTURE.md §16.3\n'
fi
printf '\n  Stato:       sudo %s/deploy/standalone/check.sh\n' "$CARTELLA"
printf '  Log:         sudo journalctl -u jarvis -f\n'
printf '  Aggiorna:    sudo %s/deploy/standalone/update.sh /percorso/nuova/versione\n' "$CARTELLA"
printf '  Al primo accesso la pagina ti guida: cervello (FreeLLMAPI/Ollama/OpenAI), voce e calendario.\n\n'
