#!/usr/bin/env bash
# ============================================================================
# deploy/standalone/uninstall.sh — toglie Jarvis dal server
# ============================================================================
#   sudo ./uninstall.sh                 toglie servizio e configurazione, TIENE i dati (/opt/jarvis/data) e i backup
#   sudo ./uninstall.sh --delete-data  toglie anche i dati e i backup (non si torna indietro!)
# Non disinstalla nginx, Node, Python, Ollama: potrebbero servire ad altro.
# ============================================================================
set -eu
QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$QUI/../common.sh"
ELIMINA=0
for a in "$@"; do
  case "$a" in --dry-run|--prova) PROVA=1 ;; --delete-data|--elimina-dati) ELIMINA=1 ;; *) errore "Opzione sconosciuta: $a" ;; esac
done
serve_root "$@"

dice "Fermo e tolgo i servizi"
for s in jarvis-backup.timer jarvis-backup.service jarvis.service freellmapi.service homeassistant.service; do
  prova_facoltativo systemctl disable --now "$s"
done
esegui rm -f /etc/systemd/system/jarvis.service /etc/systemd/system/jarvis-backup.service /etc/systemd/system/jarvis-backup.timer /etc/systemd/system/freellmapi.service /etc/systemd/system/homeassistant.service
esegui systemctl daemon-reload
dice "Tolgo la porta d'ingresso nginx"
esegui rm -f /etc/nginx/conf.d/jarvis.conf /etc/nginx/conf.d/jarvis-http.conf /etc/nginx/conf.d/jarvis-freellmapi.conf /etc/nginx/conf.d/jarvis-homeassistant.conf
command -v nginx >/dev/null 2>&1 && prova_facoltativo systemctl reload nginx.service

dice "Cartelle"
if [ "$ELIMINA" = 1 ]; then
  esegui rm -rf "$CARTELLA" "$CONFIG_DIR" "$BACKUP_DIR" /var/lib/homeassistant
  prova_facoltativo userdel "$UTENTE"
  ok "Tutto eliminato, dati compresi."
else
  esegui rm -rf "$CARTELLA/node_modules" "$CARTELLA/.venv"
  ok "Dati tenuti in $CARTELLA/data, configurazione in $CONFIG_DIR, backup in $BACKUP_DIR."
  ok "Per cancellare anche quelli: sudo $0 --delete-data"
fi
