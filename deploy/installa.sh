#!/usr/bin/env bash
# ============================================================================
# deploy/installa.sh — installa J.A.R.V.I.S. su un server Linux
# ============================================================================
# Funziona su Debian (anche 12 «bookworm»), Ubuntu, CentOS Stream, Rocky, AlmaLinux, RHEL, Fedora.
# Si può rilanciare quante volte vuoi: aggiorna il codice e NON tocca i tuoi dati (cartella data/).
#
#   sudo ./deploy/installa.sh                       installazione normale
#   sudo ./deploy/installa.sh --prova               mostra cosa farebbe, senza fare niente
#   sudo ./deploy/installa.sh --ollama              installa anche Ollama (cervello locale) e scarica il modello
#   sudo ./deploy/installa.sh --dominio jarvis.miosito.it --email me@miosito.it    certificato Let's Encrypt
#
# Opzioni:
#   --prova               non esegue nulla, stampa i passi
#   --porta N             porta interna di Jarvis (predefinita 4173)
#   --cartella DIR        dove installarlo (predefinita /opt/jarvis)
#   --utente NOME         utente di sistema che lo esegue (predefinito jarvis)
#   --password PW         password d'accesso alla pagina (altrimenti ne genera una)
#   --con-password        metti una password (utente jarvis) davanti a Jarvis; di serie NON c'è: solo HTTPS, per reti di casa di cui ti fidi
#   --dominio NOME        nome pubblico del server: certificato vero con Let's Encrypt (serve la porta 80 raggiungibile)
#   --email INDIRIZZO     email per Let's Encrypt (obbligatoria con --dominio)
#   --senza-proxy         non installa nginx: Jarvis resta solo su 127.0.0.1 (usa un tuo proxy o un tunnel SSH)
#   --whisper             riconoscimento vocale locale di riserva (~200 MB)
#   --piper               voce italiana locale velocissima (~25 MB)
#   --ollama              installa Ollama e scarica il modello (vedi --modello)
#   --modello NOME        modello Ollama (predefinito gemma3:1b)
#   --freellmapi          installa il cervello gratuito FreeLLMAPI sul server (contenitore Docker/Podman); il suo pannello si apre da https://server:3443
#   --telefono            installa Bluetooth e oFono per le telefonate (vedi ARCHITECTURE.md §6.13)
#   --senza-backup        non attiva il backup automatico giornaliero
# ============================================================================
set -eu

QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SORGENTE="$(cd "$QUI/.." && pwd)"
# shellcheck source=deploy/comune.sh
. "$QUI/comune.sh"

SENZA_PASSWORD=1; PASSWORD=""; DOMINIO=""; EMAIL=""; PROXY=1; WHISPER=0; PIPER=0; OLLAMA=0; MODELLO="gemma3:1b"; TELEFONO=0; BACKUP=1; FREELLM=0; FREELLM_VERSIONE="v0.16.16"

while [ $# -gt 0 ]; do
  case "$1" in
    --prova) PROVA=1 ;;
    --porta) PORTA="${2:?manca il numero}"; shift ;;
    --cartella) CARTELLA="${2:?manca la cartella}"; shift ;;
    --utente) UTENTE="${2:?manca il nome}"; shift ;;
    --password) PASSWORD="${2:?manca la password}"; SENZA_PASSWORD=0; shift ;;
    --dominio) DOMINIO="${2:?manca il dominio}"; shift ;;
    --email) EMAIL="${2:?manca lemail}"; shift ;;
    --senza-proxy) PROXY=0 ;;
    --con-password) SENZA_PASSWORD=0 ;;
    --senza-password) SENZA_PASSWORD=1 ;;
    --whisper) WHISPER=1 ;;
    --piper) PIPER=1 ;;
    --ollama) OLLAMA=1 ;;
    --modello) MODELLO="${2:?manca il modello}"; shift ;;
    --freellmapi) FREELLM=1 ;;
    --freellmapi-versione) FREELLM_VERSIONE="${2:?manca la versione}"; shift ;;
    --telefono) TELEFONO=1 ;;
    --senza-backup) BACKUP=0 ;;
    -h|--help) sed -n '2,31p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) errore "Opzione sconosciuta: $1  (usa --help)" ;;
  esac
  shift
done
export PROVA UTENTE CARTELLA PORTA

case "$PORTA" in ''|*[!0-9]*) errore "La porta deve essere un numero." ;; esac
[ -z "$DOMINIO" ] || [ -n "$EMAIL" ] || errore "Con --dominio serve anche --email (per gli avvisi di scadenza del certificato)."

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
    AUTH_JARVIS="    # nessuna password (di serie; per averla usa --con-password)"
    AUTH_FL="    # nessuna password (di serie; per averla usa --con-password)"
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
    ok "nessuna password richiesta (di serie; per averla usa --con-password)"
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
# Generato da deploy/installa.sh. Fa da porta d'ingresso a Jarvis: HTTPS (serve per il microfono) + password.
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
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
    esegui firewall-cmd --permanent --add-service=https
    [ "$FREELLM" != 1 ] || esegui firewall-cmd --permanent --add-port=3443/tcp
    [ -z "$DOMINIO" ] || esegui firewall-cmd --permanent --add-service=http
    esegui firewall-cmd --reload
  fi
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
    esegui ufw allow 443/tcp
    [ "$FREELLM" != 1 ] || esegui ufw allow 3443/tcp
    [ -z "$DOMINIO" ] || esegui ufw allow 80/tcp
  fi
else
  ok "--senza-proxy: Jarvis resta su 127.0.0.1:$PORTA (da fuori: tunnel SSH o un tuo proxy HTTPS)"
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
  # Si usa quello che c'è già (Docker anche ufficiale «docker-ce», o Podman). Se manca tutto:
  # Debian/Ubuntu → docker.io, tranne quando è già installato containerd.io (di Docker ufficiale), che va in
  # conflitto con docker.io: allora si usa Podman, che non c'entra con containerd. Red Hat → Podman.
  RUNTIME=""
  if command -v docker >/dev/null 2>&1; then RUNTIME=docker; ok "Docker già presente: lo uso"
  elif command -v podman >/dev/null 2>&1; then RUNTIME=podman; ok "Podman già presente: lo uso"
  elif [ "$FAMIGLIA" = debian ] && [ "$PROVA" != 1 ] && dpkg -s containerd.io >/dev/null 2>&1; then
    avviso "C'è containerd.io (Docker ufficiale) ma non il comando docker: uso Podman per non creare conflitti."
    pacchetti podman && RUNTIME=podman || avviso "Podman non installato."
  elif [ "$FAMIGLIA" = debian ]; then pacchetti docker.io && RUNTIME=docker || avviso "Docker non installato."
  else pacchetti podman && RUNTIME=podman || avviso "Podman non installato."; fi
  if [ "$PROVA" = 1 ] && [ -z "$RUNTIME" ]; then RUNTIME=docker; fi
  if [ -z "$RUNTIME" ]; then
    avviso "FreeLLMAPI saltato: nessun Docker/Podman utilizzabile. Il resto dell'installazione continua. Risolvi e rilancia con --freellmapi."
    FREELLM=0
  fi
fi
if [ "$FREELLM" = 1 ]; then
  [ "$RUNTIME" != docker ] || prova_facoltativo systemctl enable --now docker.service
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
ExecStart=/usr/bin/env $RUNTIME run --rm --name freellmapi --user $FL_UID -p 127.0.0.1:3001:3001 --env-file $CONFIG_DIR/freellmapi.env -v $FL_DATI:/data ghcr.io/tashfeenahmed/freellmapi:$FREELLM_VERSIONE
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
ExecStart=$CARTELLA/deploy/backup.sh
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
esegui chmod +x "$CARTELLA"/deploy/*.sh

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
    printf '  Con --dominio NOME --email TUA@EMAIL il certificato è vero e non serve fare nulla sui dispositivi.\n'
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
printf '\n  Stato:       sudo %s/deploy/controlla.sh\n' "$CARTELLA"
printf '  Log:         sudo journalctl -u jarvis -f\n'
printf '  Aggiorna:    sudo %s/deploy/aggiorna.sh /percorso/nuova/versione\n' "$CARTELLA"
printf '  Al primo accesso la pagina ti guida: cervello (FreeLLMAPI/Ollama/OpenAI), voce e calendario.\n\n'
