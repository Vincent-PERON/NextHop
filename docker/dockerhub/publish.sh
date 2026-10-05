#!/bin/sh
# Publie la description (courte + longue) des dépôts Docker Hub.
# Usage : DOCKERHUB_USER=v1nc3nt29 DOCKERHUB_TOKEN=<jeton Read/Write/Delete> sh docker/dockerhub/publish.sh [--dry-run]
# Le jeton est lu dans l'environnement (jamais écrit sur disque ni affiché).
set -eu
cd "$(dirname "$0")"
USER_NAME="${DOCKERHUB_USER:?définir DOCKERHUB_USER}"
DRY="${1:-}"

SHORT_backend="NextHop – API (IPAM, VLAN, baies, équipements). Image privée, licence requise."
SHORT_web="NextHop – interface web et HTTPS (Caddy). À utiliser avec nexthop-backend."

if [ "$DRY" != "--dry-run" ]; then
  : "${DOCKERHUB_TOKEN:?définir DOCKERHUB_TOKEN}"
  JWT=$(node -e 'console.log(JSON.stringify({username:process.argv[1],password:process.env.DOCKERHUB_TOKEN}))' "$USER_NAME" \
    | curl -fsS -H 'Content-Type: application/json' -d @- https://hub.docker.com/v2/users/login \
    | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).token)')
fi

for repo in backend web; do
  eval "short=\$SHORT_$repo"
  body=$(node -e '
    const [short, file] = process.argv.slice(1)
    if (short.length > 100) { console.error("description courte > 100 caractères"); process.exit(1) }
    console.log(JSON.stringify({ description: short, full_description: require("fs").readFileSync(file, "utf8") }))
  ' "$short" "$repo.md")
  if [ "$DRY" = "--dry-run" ]; then
    echo "nexthop-$repo : OK ($(printf %s "$body" | wc -c | tr -d ' ') octets)"
  else
    printf %s "$body" | curl -fsS -X PATCH -H "Authorization: Bearer $JWT" -H 'Content-Type: application/json' -d @- \
      "https://hub.docker.com/v2/repositories/$USER_NAME/nexthop-$repo/" >/dev/null && echo "nexthop-$repo : description publiée"
  fi
done
