#!/usr/bin/env bash
# ============================================================================
# deploy/standalone/stop.sh — spegne i servizi dell'installazione diretta (standalone)
# ============================================================================
# Serve prima di passare a Docker Compose (deploy/compose/install.sh): le porte 443, 3443, 8443, 3943 e 4173
# devono essere libere, altrimenti i contenitori non partono. Ferma E disattiva all'avvio:
#   jarvis · nginx · freellmapi · homeassistant · voicestudio · ollama     (servizi di sistema)
#   e gli eventuali contenitori singoli «freellmapi», «homeassistant», «voicestudio», «omnivoice»
# NON cancella niente: dati, chiavi e account restano dove sono (si possono portare nello stack Compose).
#
#   sudo ./deploy/standalone/stop.sh              ferma e disattiva
#   sudo ./deploy/standalone/stop.sh --restore    riaccende e riattiva (per tornare indietro)
#   sudo ./deploy/standalone/stop.sh --dry-run    mostra cosa farebbe, senza fare niente
#   sudo ./deploy/standalone/stop.sh --keep-nginx lascia acceso nginx (se serve ad altri siti: ma libera 443 a mano)
# ============================================================================
set -eu
QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$QUI/../common.sh"

RIPRISTINA=0; TIENI_NGINX=0
for a in "$@"; do
  case "$a" in
    --dry-run|--prova) PROVA=1 ;;
    --restore|--ripristina) RIPRISTINA=1 ;;
    --keep-nginx) TIENI_NGINX=1 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) errore "Opzione sconosciuta: $a  (vedi --help)" ;;
  esac
done
serve_root
[ "$PROVA" != 1 ] || printf '\n  *** MODALITÀ PROVA: non viene eseguito nulla ***\n'

UNITA="jarvis freellmapi homeassistant voicestudio ollama nginx"
[ "$TIENI_NGINX" != 1 ] || UNITA="jarvis freellmapi homeassistant voicestudio ollama"
CONTENITORI="freellmapi homeassistant voicestudio omnivoice"

esiste_unita() { systemctl list-unit-files "$1.service" 2>/dev/null | grep -q "^$1\.service"; }

if [ "$RIPRISTINA" = 1 ]; then
  dice "Riaccendo i servizi dell'installazione diretta"
  for u in $UNITA; do
    if esiste_unita "$u"; then prova_facoltativo systemctl enable --now "$u.service"; ok "$u riacceso"; fi
  done
  exit 0
fi

dice "Spengo i servizi di sistema"
TROVATO=0
for u in $UNITA; do
  if esiste_unita "$u"; then
    TROVATO=1
    prova_facoltativo systemctl disable --now "$u.service"
    ok "$u spento e disattivato all'avvio"
  fi
done
[ "$TROVATO" = 1 ] || ok "nessun servizio di sistema da spegnere"

dice "Spengo gli eventuali contenitori singoli (Docker / Podman)"
TROVATO=0
for rt in docker podman; do
  command -v "$rt" >/dev/null 2>&1 || continue
  ATTIVI="$("$rt" ps --format '{{.Names}}' 2>/dev/null || true)"
  for c in $CONTENITORI; do
    if printf '%s\n' "$ATTIVI" | grep -qx "$c"; then
      TROVATO=1
      prova_facoltativo "$rt" stop "$c"
      ok "contenitore $c fermato ($rt)"
    fi
  done
done
[ "$TROVATO" = 1 ] || ok "nessun contenitore singolo da fermare"

dice "Controllo che le porte siano libere"
if [ "$PROVA" = 1 ]; then printf '  [prova] ss -ltn: porte 443 3443 8443 3943 4173\n'; exit 0; fi
OCCUPATE=""
for p in 443 3443 8443 3943 4173; do
  if command -v ss >/dev/null 2>&1 && ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$p$"; then OCCUPATE="$OCCUPATE $p"; fi
done
if [ -z "$OCCUPATE" ]; then
  ok "porte libere: ora puoi lanciare  sudo ./deploy/compose/install.sh"
else
  avviso "Ancora occupate:$OCCUPATE  →  chi le usa:  sudo ss -ltnp | grep -E ':(443|3443|8443|3943|4173) '"
  avviso "Spegni quel programma (o riavvia il server) e rilancia questo script."
fi
printf '\n  Per tornare indietro:  sudo %s --restore\n' "$0"
