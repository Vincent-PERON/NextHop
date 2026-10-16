#!/usr/bin/env bash
# Fabrique (ou renouvelle), signe, vérifie puis publie le manifeste de mises à jour dans le dépôt public d'hébergement.
#
#   publish-manifest.sh build   : annonce toutes les versions étiquetées (releases/*.md) — après une publication ou un retrait
#   publish-manifest.sh renew   : re-signe le manifeste DÉJÀ publié, contenu inchangé (nouvelles dates de validité)
#
# Environnement (secrets, jamais en argument ni dans les journaux) :
#   RELEASE_SIGNING_KEY   clé privée Ed25519 (PEM) de l'éditeur
#   UPDATES_DEPLOY_KEY    clé SSH de déploiement, écriture sur le SEUL dépôt d'hébergement
#   UPDATES_REPO          ex. git@github.com:Vincent-PERON/nexthop-updates.git
# Facultatif : RELEASE_KID (défaut release-1), VALID_DAYS (défaut 90, 180 au plus), MANIFEST_FILE (défaut maj.json)
set -euo pipefail
umask 077

mode="${1:-}"
[[ "$mode" == build || "$mode" == renew ]] || { echo "Usage : $0 build|renew" >&2; exit 2; }
: "${RELEASE_SIGNING_KEY:?RELEASE_SIGNING_KEY manquant}" "${UPDATES_DEPLOY_KEY:?UPDATES_DEPLOY_KEY manquant}" "${UPDATES_REPO:?UPDATES_REPO manquant}"
kid="${RELEASE_KID:-release-1}"
days="${VALID_DAYS:-90}"
file="${MANIFEST_FILE:-maj.json}"
[[ "$kid" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || { echo "RELEASE_KID invalide" >&2; exit 2; }
[[ "$file" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || { echo "MANIFEST_FILE invalide" >&2; exit 2; }

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
pub="$here/public-keys/$kid.pem"
[[ -f "$pub" ]] || { echo "Clé publique introuvable : $pub" >&2; exit 2; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
printf '%s\n' "$RELEASE_SIGNING_KEY" > "$work/signing.pem"
printf '%s\n' "$UPDATES_DEPLOY_KEY" > "$work/deploy_key"
chmod 600 "$work/signing.pem" "$work/deploy_key"

# Empreintes SSH de GitHub récupérées par TLS auprès de l'API officielle (pas de confiance au premier contact).
curl --fail --silent --show-error --proto '=https' --tlsv1.2 https://api.github.com/meta \
  | node -e 'const m=JSON.parse(require("fs").readFileSync(0,"utf8"));if(!Array.isArray(m.ssh_keys)||!m.ssh_keys.length)process.exit(1);console.log(m.ssh_keys.map(k=>"github.com "+k).join("\n"))' > "$work/known_hosts"
export GIT_SSH_COMMAND="ssh -i $work/deploy_key -o IdentitiesOnly=yes -o UserKnownHostsFile=$work/known_hosts -o StrictHostKeyChecking=yes"

git clone --quiet --depth 1 "$UPDATES_REPO" "$work/site"

if [[ "$mode" == build ]]; then
  node "$here/build-manifest.mjs" --releases "$root/releases" --repo "$root" --out "$work/source.json"
  node "$here/sign-manifest.mjs" --in "$work/source.json" --key "$work/signing.pem" --kid "$kid" --out "$work/signed.json" --valid-days "$days"
else
  [[ -f "$work/site/$file" ]] || { echo "Aucun manifeste publié à renouveler." >&2; exit 1; }
  node "$here/renew-manifest.mjs" --current "$work/site/$file" --pub "$pub" --key "$work/signing.pem" --kid "$kid" --out "$work/signed.json" --valid-days "$days"
fi

# Contrôle final avec la clé PUBLIQUE embarquée dans l'application : ce qu'on publie doit être accepté par les installations.
node "$here/verify-manifest.mjs" "$work/signed.json" "$pub"

cp "$work/signed.json" "$work/site/$file"
cd "$work/site"
git add "$file"
if git diff --cached --quiet; then echo "Manifeste inchangé : rien à publier."; exit 0; fi
git -c user.name="nexthop-release" -c user.email="release@users.noreply.github.com" commit --quiet -m "Manifeste de mises à jour ($mode)"
git push --quiet origin HEAD
echo "Manifeste publié ($mode) dans $UPDATES_REPO"
