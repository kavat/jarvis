#!/usr/bin/env bash
# ============================================================================
# deploy/common.sh — funzioni condivise dagli script di installazione di Jarvis
# ============================================================================
# Non si lancia da solo: lo caricano install.sh, update.sh, backup.sh ecc.
# Regole: bash semplice (niente array associativi), nessuna distribuzione "preferita":
# Debian, Ubuntu, CentOS Stream, Rocky, AlmaLinux, RHEL e Fedora passano dallo stesso codice.
# Con PROVA=1 (opzione --dry-run) NIENTE viene eseguito né scritto: si stampa solo cosa succederebbe.
# ============================================================================

PROVA="${PROVA:-0}"
UTENTE="${UTENTE:-jarvis}"
CARTELLA="${CARTELLA:-/opt/jarvis}"
CONFIG_DIR="${CONFIG_DIR:-/etc/jarvis}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/jarvis}"
PORTA="${PORTA:-4173}"

if [ -t 1 ]; then NEGRETTO=$'\033[1m'; FINE=$'\033[0m'; else NEGRETTO=""; FINE=""; fi
dice()    { printf '\n%s==> %s%s\n' "$NEGRETTO" "$*" "$FINE"; }
ok()      { printf '  ✓ %s\n' "$*"; }
avviso()  { printf '  ! %s\n' "$*" >&2; }
errore()  { printf '  ✗ %s\n' "$*" >&2; exit 1; }

# Esegue un comando (o lo stampa soltanto in modalità prova).
esegui() {
  if [ "$PROVA" = 1 ]; then printf '  [prova] %s\n' "$*"; else "$@"; fi
}
# Come esegui, ma un fallimento è solo un avviso (pacchetti facoltativi).
prova_facoltativo() {
  if [ "$PROVA" = 1 ]; then printf '  [prova] %s   (facoltativo)\n' "$*"; return 0; fi
  "$@" || { avviso "non riuscito (non è indispensabile): $*"; return 0; }
}
# Esegue un comando come utente del servizio (non root).
come_utente() {
  if [ "$PROVA" = 1 ]; then printf '  [prova] (come %s) %s\n' "$UTENTE" "$*"; return 0; fi
  if command -v runuser >/dev/null 2>&1; then
    runuser -u "$UTENTE" -- env HOME="$CARTELLA" "$@"
  else
    su -s /bin/sh "$UTENTE" -c "cd '$CARTELLA' && HOME='$CARTELLA' $*"
  fi
}
# Scrive su un file il testo che arriva da stdin (mai niente in modalità prova).
# uso: scrivi /percorso modo <<'X' ... X
scrivi() {
  local dest="$1" modo="${2:-644}"
  if [ "$PROVA" = 1 ]; then
    printf '  [prova] scriverei %s (modo %s)\n' "$dest" "$modo"; cat >/dev/null; return 0
  fi
  mkdir -p "$(dirname "$dest")"
  cat >"$dest"
  chmod "$modo" "$dest"
}

serve_root() {
  [ "$PROVA" = 1 ] && return 0
  [ "$(id -u)" = 0 ] || errore "Servono i permessi di amministratore: rilancia con sudo"
}

# ---------------------------------------------------------------------------
# Riconoscimento del sistema → FAMIGLIA = debian | rhel
# JARVIS_OS_RELEASE permette ai test di fingere un altro sistema.
# ---------------------------------------------------------------------------
riconosci_sistema() {
  local f="${JARVIS_OS_RELEASE:-/etc/os-release}"
  [ -r "$f" ] || errore "Non riesco a leggere $f: non so che sistema sia."
  OS_ID="$(. "$f"; printf '%s' "${ID:-}")"
  OS_LIKE="$(. "$f"; printf '%s' "${ID_LIKE:-}")"
  OS_VERSIONE="$(. "$f"; printf '%s' "${VERSION_ID:-}")"
  OS_NOME="$(. "$f"; printf '%s' "${PRETTY_NAME:-$ID}")"
  OS_MAGGIORE="${OS_VERSIONE%%.*}"
  case " $OS_ID $OS_LIKE " in
    *" debian "*|*" ubuntu "*) FAMIGLIA=debian ;;
    *" rhel "*|*" centos "*|*" fedora "*) FAMIGLIA=rhel ;;
    *) errore "Sistema non supportato: $OS_NOME. Funziona su Debian, Ubuntu, CentOS Stream, Rocky, AlmaLinux, RHEL e Fedora." ;;
  esac
  if [ "$FAMIGLIA" = rhel ]; then
    if command -v dnf >/dev/null 2>&1 || [ "${JARVIS_OS_RELEASE:-}" != "" ]; then PKG=dnf; else PKG=yum; fi
  fi
  ok "Sistema: $OS_NOME  (famiglia $FAMIGLIA)"
}

# Installa pacchetti obbligatori / facoltativi con il gestore giusto.
pacchetti() {
  if [ "$FAMIGLIA" = debian ]; then
    esegui env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$@"
  else
    esegui "$PKG" install -y "$@"
  fi
}
pacchetti_facoltativi() {
  local p
  for p in "$@"; do
    if [ "$FAMIGLIA" = debian ]; then
      prova_facoltativo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$p"
    else
      prova_facoltativo "$PKG" install -y "$p"
    fi
  done
}

versione_node() {  # stampa il numero maggiore di Node, o 0
  if command -v node >/dev/null 2>&1; then node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; else echo 0; fi
}

# Sceglie il Python più recente ≥ 3.9 (serve alla voce neurale).
scegli_python() {
  PYTHON_BIN=""
  local c v
  for c in python3.13 python3.12 python3.11 python3.10 python3.9 python3; do
    command -v "$c" >/dev/null 2>&1 || continue
    v="$("$c" -c 'import sys; print(1 if sys.version_info >= (3, 9) else 0)' 2>/dev/null || echo 0)"
    if [ "$v" = 1 ]; then PYTHON_BIN="$(command -v "$c")"; return 0; fi
  done
  return 1
}

# Aspetta che Jarvis risponda (al massimo ~40 secondi).
attendi_jarvis() {
  [ "$PROVA" = 1 ] && { printf '  [prova] attenderei che http://127.0.0.1:%s risponda\n' "$PORTA"; return 0; }
  local i
  for i in $(seq 1 40); do
    if curl -fsS -o /dev/null "http://127.0.0.1:${PORTA}/" 2>/dev/null; then return 0; fi
    sleep 1
  done
  return 1
}

# Copia il codice di Jarvis in $CARTELLA senza toccare dati, moduli installati e ambiente Python.
copia_codice() {
  local sorgente="$1"
  esegui mkdir -p "$CARTELLA"
  if command -v rsync >/dev/null 2>&1; then
    esegui rsync -a --delete \
      --exclude '/data' --exclude '/node_modules' --exclude '/.venv' --exclude '/.git' --exclude '/.config' --exclude '/.npm' \
      --exclude '__pycache__' --exclude '.DS_Store' "$sorgente"/ "$CARTELLA"/
  else
    avviso "rsync non c'è: uso tar (i file tolti dalla nuova versione resteranno)."
    esegui sh -c "cd '$sorgente' && tar --exclude=./data --exclude=./node_modules --exclude=./.venv --exclude=./.git --exclude=./.config --exclude=./.npm -cf - . | tar -xf - -C '$CARTELLA'"
  fi
  esegui mkdir -p "$CARTELLA/data"
  esegui chown -R "$UTENTE:$UTENTE" "$CARTELLA"
}

# Indirizzo IP principale del server (quello che usa per uscire in rete), non il nome della macchina.
ip_principale() {
  local ip=""
  if command -v ip >/dev/null 2>&1; then
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}')"
  fi
  [ -n "$ip" ] || ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  [ -n "$ip" ] || ip="127.0.0.1"
  printf '%s' "$ip"
}

# Sceglie il programma per i contenitori (Docker o Podman) e lo mette in RUNTIME; ritorna 1 se non c'è e non si installa.
# Si usa quello che c'è già (anche il Docker ufficiale «docker-ce»). Se manca tutto: Debian/Ubuntu → docker.io, ma se c'è
# containerd.io (Docker ufficiale) senza il comando docker si usa Podman, che non va in conflitto. Red Hat → Podman.
scegli_contenitori() {
  RUNTIME="${RUNTIME:-}"
  if [ -z "$RUNTIME" ]; then
    if command -v docker >/dev/null 2>&1; then RUNTIME=docker; ok "Docker già presente: lo uso"
    elif command -v podman >/dev/null 2>&1; then RUNTIME=podman; ok "Podman già presente: lo uso"
    elif [ "$FAMIGLIA" = debian ] && [ "$PROVA" != 1 ] && dpkg -s containerd.io >/dev/null 2>&1; then
      avviso "C'è containerd.io (Docker ufficiale) ma non il comando docker: uso Podman per non creare conflitti."
      pacchetti podman && RUNTIME=podman || avviso "Podman non installato."
    elif [ "$FAMIGLIA" = debian ]; then pacchetti docker.io && RUNTIME=docker || avviso "Docker non installato."
    else pacchetti podman && RUNTIME=podman || avviso "Podman non installato."; fi
    if [ "$PROVA" = 1 ] && [ -z "$RUNTIME" ]; then RUNTIME=docker; fi
  fi
  [ -n "$RUNTIME" ] || return 1
  VOLZ=""; [ "$RUNTIME" != podman ] || VOLZ=":Z"   # Podman su Red Hat: etichetta SELinux del volume
  [ "$RUNTIME" != docker ] || prova_facoltativo systemctl enable --now docker.service
  return 0
}
