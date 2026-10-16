# Signature des manifestes de mises à jour (éditeur)

Le fichier de mises à jour que les installations NextHop téléchargent doit être **signé** (Ed25519). Une installation refuse tout
fichier non signé, modifié, signé par une autre clé, expiré ou plus ancien que le dernier reçu — et n'affiche alors aucune
notification. Quiconque contrôle l'adresse du fichier ne peut donc pas faire afficher de fausses versions ou de faux liens.

Ces scripts ne contiennent aucune clé. **La clé privée vit hors de ce dépôt** (sur la machine de l'éditeur, sauvegardée hors ligne) ;
seule la clé **publique** est dans l'application (`backend/app/services/release_keys.ts`). La paire est **distincte** de celle des
licences (`../nexthop-license-tool`) : la compromission de l'une n'affecte pas l'autre.

## Publication automatique (chemin normal)

Tout part de **notes de version** versionnées dans le dépôt (`releases/X.Y.Z.md`, voir `releases/README.md`). Plus aucun JSON à écrire à la main.

```bash
node tools/release/new-release.mjs 1.1.0     # brouillon des notes + version par défaut de docker-compose.client.yml
# relire/réécrire releases/1.1.0.md, commiter, fusionner dans main, puis :
git tag v1.1.0 && git push origin v1.1.0
```

Le tag déclenche `.github/workflows/release.yml` :

1. **Contrôles** : tag sur `main`, notes présentes, tests de l'outillage, fichier de mises à jour constructible, tests du module.
2. **Approbation manuelle** (environnement `release`) : c'est le seul clic. Les secrets de signature ne sont lisibles qu'ensuite.
3. **Images** `nexthop-backend` / `nexthop-web` construites en `linux/amd64` avec le numéro de version **posé dans l'image**, poussées sur ghcr.io, puis contrôle qu'elles ne sont pas lisibles anonymement.
4. **Fichier de mises à jour** fabriqué depuis `releases/`, **signé** (Ed25519, validité 90 jours), vérifié avec la clé publique de l'application, puis publié dans le dépôt public d'hébergement.

Ce que l'automatisation décide à votre place, et pourquoi :

- **Modification de la base** : détectée en comparant les migrations entre deux étiquettes. Déclarer `requires_migration: false` alors que des migrations ont été ajoutées fait échouer la publication (on ne minimise pas un risque pour l'administrateur).
- **Une version n'est annoncée qu'une fois publiée** : seules les versions dont l'étiquette `vX.Y.Z` existe apparaissent. Une version retirée (`withdrawn: true`) disparaît au prochain `manifest` (mode `build`).
- **Renouvellement** : `.github/workflows/manifest.yml` re-signe chaque mois le fichier **déjà publié** (mode `renew`), sans en changer le contenu : on ne peut pas, par ce biais, annoncer une version non publiée. Il demande aussi votre approbation ; validité de 90 jours, donc deux occasions de l'approuver avant expiration.

### Mise en place (une seule fois)

1. **Dépôt public d'hébergement** (ne contient que le fichier signé, aucun secret) : par exemple `Vincent-PERON/nexthop-updates`, avec GitHub Pages activé sur `main`. Adresse à donner aux clients : `https://vincent-peron.github.io/nexthop-updates/maj.json` (c'est la valeur de `NEXTHOP_UPDATE_URL`).
2. **Clé de déploiement** : `ssh-keygen -t ed25519 -f nexthop-updates-deploy -N ""`, clé publique ajoutée au dépôt d'hébergement (Settings › Deploy keys, **avec écriture**), clé privée dans le secret `UPDATES_DEPLOY_KEY` ci-dessous. Elle n'a accès qu'à ce dépôt.
3. **Environnement `release`** (dépôt NextHop › Settings › Environments) : *Required reviewers* = vous ; *Deployment branches and tags* = tags `v*` et branche `main` uniquement. Secrets de l'environnement :
   - `RELEASE_SIGNING_KEY` : contenu de `release-private-key.pem` (la clé privée de l'éditeur ; **elle ne quitte plus GitHub ensuite** : gardez-en une copie hors ligne) ;
   - `UPDATES_DEPLOY_KEY` : la clé privée de déploiement ;
   - `GHCR_USER` / `GHCR_TOKEN` : compte et jeton (classic, **seul** scope `write:packages`) qui poussent les images.
   Variable de l'environnement : `UPDATES_REPO` = `git@github.com:Vincent-PERON/nexthop-updates.git`.
4. **Protection de `main`** (Settings › Branches) : pull request obligatoire. Qui peut modifier les workflows peut demander une signature : c'est cette protection, plus l'approbation, qui garde la clé.

Publication manuelle de secours (hors GitHub) : voir ci-dessous.

## Publication manuelle (secours)

### Première utilisation (une seule fois)

```bash
node tools/release/generate-keypair.mjs ../nexthop-release-keys release-1
```

Écrit `release-private-key.pem` (mode 600) et `release-public-key.pem` dans un dossier **hors de tout dépôt git** (le script refuse sinon).
Ajoutez la clé publique affichée dans `RELEASE_KEYS` (`release_keys.ts`) **et** dans `tools/release/public-keys/<kid>.pem`
(un test vérifie que les deux sont identiques), reconstruisez et publiez l'image du backend.

### Publier une version

```bash
node tools/release/build-manifest.mjs --out maj.json            # depuis releases/ (ajoutez --all pour ignorer les étiquettes)
node tools/release/sign-manifest.mjs --in maj.json --key ../nexthop-release-keys/release-private-key.pem --kid release-1 --out maj.signed.json
node tools/release/verify-manifest.mjs maj.signed.json tools/release/public-keys/release-1.pem
```

Publiez **`maj.signed.json`** (jamais la clé) à l'adresse configurée.

## Validité : à re-signer régulièrement

Le manifeste porte une date d'émission et d'expiration (60 jours par défaut, 180 au maximum — `--valid-days`). Les installations refusent un
manifeste expiré : c'est ce qui empêche de leur resservir un ancien fichier (authentique) qui cacherait une version corrective de sécurité.
**Re-signez donc régulièrement**, même sans nouvelle version : c'est ce que fait `manifest.yml` chaque mois (mode `renew`). Si vous oubliez, les administrateurs voient
« Manifeste expiré » dans Administration › Mises à jour — aucune fausse notification, mais plus aucune vraie non plus.

## Changer de clé (rotation) ou clé compromise

- **Rotation prévue** : générer une nouvelle paire (`release-2`), ajouter sa clé publique à `RELEASE_KEYS` **à côté** de l'ancienne, publier une version de
  l'application, puis signer avec `--kid release-2`. Retirer l'ancienne clé une version plus tard.
- **Clé privée compromise** : retirer la clé de `RELEASE_KEYS` (`release_keys.ts`), publier une version, et prévenir les clients qu'ils doivent la déployer manuellement
  (un manifeste signé avec la clé compromise ne doit plus être cru, mais le correctif qui la retire ne peut pas arriver par ce canal).

## Format (référence : `backend/app/services/manifest_signature.ts`)

```json
{ "format": "nexthop-manifest/1", "kid": "release-1", "payload": "<base64url du JSON>", "signature": "<base64url>" }
```

Signature Ed25519 sur `"nexthop-manifest/1\n" || octets exacts du payload`. Le payload contient le manifeste plus `issued_at` et `expires_at`.
