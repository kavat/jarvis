#!/usr/bin/env bash
# ============================================================================
# deploy/standalone/update.sh — mette sul server una nuova versione di Jarvis
# ============================================================================
#   sudo /opt/jarvis/deploy/standalone/update.sh /percorso/della/nuova/versione
#   sudo /opt/jarvis/deploy/standalone/update.sh            (se /opt/jarvis è un clone git: fa git pull)
#
# 1. salva i dati (backup) e il vecchio codice, 2. copia la nuova versione senza toccare data/,
# 3. riallinea i moduli, 4. riavvia e controlla che risponda.
# Se qualcosa va storto, il vecchio codice è in /var/backups/jarvis/codice-*.tar.gz (vedi messaggio finale).
# ============================================================================
set -eu
QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$QUI/../common.sh"

case "${1:-}" in --dry-run|--prova) PROVA=1; shift ;; esac
[ -d "$CARTELLA" ] || errore "Jarvis non è installato in $CARTELLA (usa install.sh)."
serve_root "$@"

SORGENTE="${1:-}"
AQUI="$(cd "$CARTELLA" && pwd)"
if [ -z "$SORGENTE" ] || [ "$(cd "$SORGENTE" 2>/dev/null && pwd)" = "$AQUI" ]; then
  if [ -d "$CARTELLA/.git" ]; then
    dice "Scarico la nuova versione (git pull)"
    esegui git -C "$CARTELLA" pull --ff-only
    SORGENTE="$CARTELLA"
  else
    errore "Indica la cartella con la nuova versione:  sudo $0 /percorso/nuova/versione"
  fi
fi
[ -f "$SORGENTE/server.mjs" ] || errore "$SORGENTE non sembra una cartella di Jarvis (manca server.mjs)."

dice "Backup di dati e codice"
esegui "$QUI/backup.sh"
CODICE="$BACKUP_DIR/codice-$(date +%Y%m%d-%H%M).tar.gz"
esegui mkdir -p "$BACKUP_DIR"
esegui tar -czf "$CODICE" -C "$CARTELLA" --exclude=./data --exclude=./node_modules --exclude=./.venv --exclude=./.config --exclude=./.npm .

if [ "$SORGENTE" != "$CARTELLA" ]; then
  dice "Copio la nuova versione"
  copia_codice "$SORGENTE"
fi

dice "Moduli e ambiente"
NODE_BIN="$(command -v node || echo /usr/bin/node)"
come_utente "$NODE_BIN" "$CARTELLA/setup.mjs"
esegui chmod +x "$CARTELLA"/deploy/standalone/*.sh

dice "Riavvio"
esegui systemctl daemon-reload
esegui systemctl restart jarvis.service
if attendi_jarvis; then
  ok "Jarvis aggiornato e in funzione"
else
  avviso "Jarvis non risponde dopo l'aggiornamento."
  avviso "Log:      sudo journalctl -u jarvis -n 50 --no-pager"
  avviso "Torna indietro:  sudo tar -xzf $CODICE -C $CARTELLA && sudo systemctl restart jarvis"
  exit 1
fi
