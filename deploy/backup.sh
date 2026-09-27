#!/bin/sh
# Sauvegarde de la base NextHop : dump compressé, daté, avec rotation. À lancer depuis n'importe où (cron possible).
#   ./backup.sh                      -> ./backups/ipam-AAAAMMJJTHHMMSSZ.sql.gz (14 derniers conservés)
#   BACKUP_DIR=/srv/sauvegardes BACKUP_KEEP=30 ./backup.sh
# Le mot de passe root MariaDB est lu DANS le conteneur : il n'apparaît ni dans la ligne de commande ni dans l'environnement de l'hôte.
# Penser à sauvegarder AUSSI le fichier .env (APP_KEY !) et à copier les dumps hors du serveur.
set -eu
cd "$(dirname "$0")"

DEST="${BACKUP_DIR:-./backups}"
KEEP="${BACKUP_KEEP:-14}"
umask 077
mkdir -p "$DEST"
FILE="$DEST/ipam-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"

docker compose exec -T db sh -c 'mariadb-dump -uroot -p"$MARIADB_ROOT_PASSWORD" --single-transaction --routines --databases ipam' | gzip > "$FILE"

# un dump vide ou tronqué ne doit jamais passer pour une sauvegarde valide
if [ "$(gzip -dc "$FILE" | grep -c 'CREATE TABLE')" -lt 1 ]; then
  rm -f "$FILE"
  echo "ERREUR : sauvegarde invalide, fichier supprimé." >&2
  exit 1
fi

# rotation : on ne garde que les $KEEP plus récentes
ls -1t "$DEST"/ipam-*.sql.gz | tail -n +"$((KEEP + 1))" | xargs -r rm -f
echo "Sauvegarde créée : $FILE ($(du -h "$FILE" | cut -f1))"
