#!/usr/bin/env bash
# Agent de mise à jour NextHop — s'exécute SUR LE SERVEUR (service systemd), jamais dans un conteneur.
#
# L'application ne touche pas à Docker : elle dépose une demande (updates/request.json) quand un super-utilisateur clique sur
# « Mettre à jour maintenant ». Cet agent est le seul composant privilégié, et il ne croit pas la demande sur parole :
#   1. il la copie dans un dossier qui lui est propre, puis la fait revérifier par l'image NextHop EN COURS (hors réseau,
#      sans droits) : signature de l'éditeur sur le manifeste joint, version proposée depuis la version réellement installée,
#      fraîcheur — voir backend/app/services/update_request.ts ;
#   2. sauvegarde la base (./backup.sh), télécharge les nouvelles images (rien n'est modifié si cela échoue) ;
#   3. change NEXTHOP_VERSION dans .env, relance les conteneurs, attend que l'application soit saine ;
#   4. en cas d'échec : retour arrière automatique si la base n'a pas pu être modifiée ; sinon restauration manuelle guidée.
#
#   nexthop-updater.sh            boucle de service (systemd)
#   nexthop-updater.sh --once     traite au plus une demande en attente puis s'arrête (essais, dépannage)
#
# Réglages d'essai (jamais nécessaires en production) : HEALTH_TIMEOUT, HEALTH_INTERVAL, LOOP_SECONDS.
set -uo pipefail
umask 027

AGENT_PROTOCOL=1
AGENT_VERSION=1
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="${NEXTHOP_DIR:-$(cd "$HERE/.." && pwd)}"
UPDATES="$INSTALL_DIR/updates"
WORK="$UPDATES/.work"
LOG="$UPDATES/update.log"
MAX_REQUEST_BYTES=614400
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-300}"
HEALTH_INTERVAL="${HEALTH_INTERVAL:-5}"
LOOP_SECONDS="${LOOP_SECONDS:-5}"
PULL_TIMEOUT="${PULL_TIMEOUT:-1800}"

if [[ "$(id -u)" == 0 && "${AGENT_ALLOW_ROOT:-}" != 1 ]]; then
  echo "Refus : l'agent ne doit pas tourner en root (utilisez l'utilisateur qui a fait « docker login » : voir updater/README.md)." >&2
  exit 1
fi
[[ -d "$UPDATES" ]] || { echo "Dossier $UPDATES introuvable : lancez updater/install.sh." >&2; exit 1; }

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$LOG"; }
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
with_timeout() { local s="$1"; shift; if command -v timeout >/dev/null 2>&1; then timeout "$s" "$@"; else "$@"; fi; }

# Écriture atomique : l'application ne lit jamais un fichier à moitié écrit.
atomic_write() { # $1 = fichier ; contenu sur l'entrée standard
  local tmp; tmp="$(mktemp "$1.XXXXXX")" || return 1
  cat > "$tmp" && chmod 0640 "$tmp" && mv -f "$tmp" "$1"
}

LAST_BEAT=0
heartbeat() {
  local t; t="$(date +%s)"
  (( t - LAST_BEAT < 15 )) && return 0
  LAST_BEAT="$t"
  printf '{"protocol":%s,"version":%s,"at":"%s"}\n' "$AGENT_PROTOCOL" "$AGENT_VERSION" "$(now)" | atomic_write "$UPDATES/agent.json"
}

# --- état exposé à l'application (messages rédigés ici : aucun détail technique, ceux-ci restent dans update.log)
REQ_ID="" ; REQ_FROM="" ; REQ_TARGET="" ; BACKUP_FILE="" ; STARTED=""
status() { # $1 = phase, $2 = message, $3 = retour arrière (automatic|manual|none, facultatif)
  {
    printf '{"protocol":%s,"id":"%s","from":"%s","target":"%s","phase":"%s","message":"%s","started_at":"%s","updated_at":"%s"' \
      "$AGENT_PROTOCOL" "$REQ_ID" "$REQ_FROM" "$REQ_TARGET" "$1" "$2" "${STARTED:-$(now)}" "$(now)"
    [[ -n "$BACKUP_FILE" ]] && printf ',"backup_file":"%s"' "$BACKUP_FILE"
    [[ -n "${3:-}" ]] && printf ',"rollback":"%s"' "$3"
    printf '}\n'
  } | atomic_write "$UPDATES/status.json"
  log "[$1] $2"
}

compose() { (cd "$INSTALL_DIR" && docker compose "$@"); }

# Version posée dans .env (atomique, droits conservés). Valeur déjà validée (X.Y.Z) : jamais de texte libre ici.
set_env_version() {
  local v="$1" env="$INSTALL_DIR/.env" tmp
  [[ "$v" =~ ^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$ ]] || return 1
  tmp="$(mktemp "$INSTALL_DIR/.env.XXXXXX")" || return 1
  cp -p "$env" "$tmp" && awk -v v="$v" 'BEGIN{d=0} /^NEXTHOP_VERSION=/{print "NEXTHOP_VERSION=" v; d=1; next} {print} END{if(!d) print "NEXTHOP_VERSION=" v}' "$env" > "$tmp" && mv -f "$tmp" "$env"
}

backend_container() { compose ps -q backend 2>>"$LOG" | head -n1; }

# Application saine ET à la version attendue (l'image porte son numéro de version dans APP_VERSION).
wait_healthy() { # $1 = version attendue
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT )) cid health ver
  while (( $(date +%s) < deadline )); do
    cid="$(backend_container)"
    if [[ -n "$cid" ]]; then
      health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null)"
      ver="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$cid" 2>/dev/null | sed -n 's/^APP_VERSION=//p' | head -n1)"
      [[ "$health" == healthy && "$ver" == "$1" ]] && return 0
    fi
    sleep "$HEALTH_INTERVAL"
  done
  return 1
}

process_request() {
  local req="$UPDATES/request.json" mine="$WORK/request.json" out size
  REQ_ID="" ; REQ_FROM="" ; REQ_TARGET="" ; BACKUP_FILE="" ; STARTED="$(now)"

  # Fichier ordinaire et de taille raisonnable (jamais un lien, un tube ou un fichier géant déposé par l'application).
  if [[ -L "$req" || ! -f "$req" ]]; then rm -f "$req"; log "demande ignorée : ce n'est pas un fichier ordinaire"; return 0; fi
  mkdir -p "$WORK" && chmod 0700 "$WORK"
  rm -f "$mine"
  mv -f "$req" "$mine" || return 0
  # Contrôle refait APRÈS le déplacement, dans un dossier que l'application ne peut plus modifier.
  size="$(wc -c < "$mine" 2>/dev/null | tr -d ' ')"
  if [[ -L "$mine" || ! -f "$mine" || -z "$size" || "$size" -gt "$MAX_REQUEST_BYTES" ]]; then
    log "demande ignorée : fichier invalide ou trop volumineux"; rm -f "$mine"; return 0
  fi

  # Identifiant et version lus AVANT vérification, uniquement pour rattacher l'état à la demande (formats stricts, jamais exécutés).
  REQ_ID="$(head -c "$MAX_REQUEST_BYTES" "$mine" | grep -oE '"id":"[0-9a-f-]{36}"' | head -n1 | cut -d'"' -f4)"
  REQ_TARGET="$(head -c "$MAX_REQUEST_BYTES" "$mine" | grep -oE '"target":"[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}"' | head -n1 | cut -d'"' -f4)"
  : "${REQ_ID:=00000000-0000-0000-0000-000000000000}" "${REQ_TARGET:=0.0.0}"
  status verifying "Vérification de la demande…"
  local cid image
  cid="$(backend_container)"
  image="$([[ -n "$cid" ]] && docker inspect --format '{{.Image}}' "$cid" 2>/dev/null)"
  if [[ -z "$image" ]]; then status failed "Mise à jour impossible : l'application ne tourne pas." none; rm -f "$mine"; return 0; fi

  out="$(docker run --rm -i --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 256m --pids-limit 64 \
        --user node --entrypoint node "$image" scripts/verify-update-request.mjs < "$mine" 2>>"$LOG")"
  rm -f "$mine"
  if ! grep -q '^{"ok":true,' <<<"$out"; then
    local why; why="$(sed -nE 's/.*"error":"(([^"\\]|\\.)*)".*/\1/p' <<<"$out" | head -n1)"
    log "demande refusée : ${why:-sans motif}"
    # Le motif est une ligne ASCII (accents échappés en \uXXXX) produite par notre script : on n'en garde que les caractères sûrs
    # (jamais de guillemet, de $ ni de retour à la ligne), même si l'image était remplacée par une autre.
    why="$(printf '%s' "$why" | LC_ALL=C tr -cd 'A-Za-z0-9 .,;:()'"'"'\\/_-' | cut -c1-300)"
    status failed "${why:-Demande refusée.}" none
    return 0
  fi
  REQ_ID="$(sed -nE 's/.*"id":"([0-9a-f-]{36})".*/\1/p' <<<"$out")"
  REQ_FROM="$(sed -nE 's/.*"from":"([0-9.]+)".*/\1/p' <<<"$out")"
  REQ_TARGET="$(sed -nE 's/.*"target":"([0-9.]+)".*/\1/p' <<<"$out")"
  local migration=0; grep -q '"requires_migration":true' <<<"$out" && migration=1
  if [[ -z "$REQ_ID" || -z "$REQ_FROM" || -z "$REQ_TARGET" ]]; then status failed "Réponse de vérification illisible." none; return 0; fi
  log "demande valide : $REQ_FROM -> $REQ_TARGET (migration de base : $migration)"

  status backup "Sauvegarde de la base de données…"
  local bout
  if ! bout="$( (cd "$INSTALL_DIR" && ./backup.sh) 2>>"$LOG")"; then
    status failed "La sauvegarde a échoué : rien n'a été modifié." none; return 0
  fi
  BACKUP_FILE="$(sed -nE 's/^Sauvegarde créée : ([^ ]+).*/\1/p' <<<"$bout" | head -n1)"
  BACKUP_FILE="$(basename "${BACKUP_FILE:-}")"
  [[ "$BACKUP_FILE" =~ ^[A-Za-z0-9._-]+$ ]] || BACKUP_FILE=""
  log "sauvegarde : ${BACKUP_FILE:-nom inconnu}"

  status pull "Téléchargement des nouvelles images…"
  if ! (NEXTHOP_VERSION="$REQ_TARGET" with_timeout "$PULL_TIMEOUT" docker compose --project-directory "$INSTALL_DIR" pull backend web >>"$LOG" 2>&1); then
    status failed "Le téléchargement des images a échoué : rien n'a été modifié." none; return 0
  fi

  status restart "Redémarrage de l'application…"
  if ! set_env_version "$REQ_TARGET"; then status failed "Impossible de modifier .env : rien n'a été modifié." none; return 0; fi
  compose up -d >>"$LOG" 2>&1
  local up=$?

  status health "Vérification du bon fonctionnement…"
  if [[ $up -eq 0 ]] && wait_healthy "$REQ_TARGET"; then
    status done "NextHop $REQ_TARGET est en service."
    return 0
  fi

  log "échec du démarrage de la version $REQ_TARGET"
  if (( migration )); then
    # La base a pu être modifiée : relancer l'ancienne version sur un schéma modifié est plus dangereux que de s'arrêter.
    status failed "La mise à jour a échoué après modification possible de la base. Restaurez la sauvegarde (voir le guide) avant tout autre essai." manual
    return 0
  fi
  status restart "La nouvelle version ne démarre pas : retour à la version $REQ_FROM…"
  if set_env_version "$REQ_FROM" && compose up -d >>"$LOG" 2>&1 && wait_healthy "$REQ_FROM"; then
    status rolled_back "La mise à jour a échoué : NextHop $REQ_FROM a été remis en service." automatic
  else
    status failed "La mise à jour a échoué et le retour arrière aussi : intervention manuelle nécessaire (voir le guide)." manual
  fi
  return 0
}

cleanup() { rm -f "$WORK/request.json"; }
trap cleanup EXIT

if [[ "${1:-}" == --once ]]; then
  heartbeat
  [[ -e "$UPDATES/request.json" ]] && process_request
  exit 0
fi

log "agent démarré (protocole $AGENT_PROTOCOL, dossier $INSTALL_DIR)"
while true; do
  heartbeat
  if [[ -e "$UPDATES/request.json" ]]; then process_request; LAST_BEAT=0; fi
  sleep "$LOOP_SECONDS"
done
