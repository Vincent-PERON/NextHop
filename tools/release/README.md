# Signature des manifestes de mises à jour (éditeur)

Le fichier de mises à jour que les installations NextHop téléchargent doit être **signé** (Ed25519). Une installation refuse tout
fichier non signé, modifié, signé par une autre clé, expiré ou plus ancien que le dernier reçu — et n'affiche alors aucune
notification. Quiconque contrôle l'adresse du fichier ne peut donc pas faire afficher de fausses versions ou de faux liens.

Ces scripts ne contiennent aucune clé. **La clé privée vit hors de ce dépôt** (sur la machine de l'éditeur, sauvegardée hors ligne) ;
seule la clé **publique** est dans l'application (`backend/app/services/manifest_keys.ts`). La paire est **distincte** de celle des
licences (`../nexthop-license-tool`) : la compromission de l'une n'affecte pas l'autre.

## Première utilisation (une seule fois)

```bash
node tools/release/generate-keypair.mjs ../nexthop-release-keys release-1
```

Écrit `release-private-key.pem` (mode 600) et `release-public-key.pem` dans un dossier **hors de tout dépôt git** (le script refuse sinon).
Ajoutez la clé publique affichée dans `RELEASE_KEYS` (`manifest_keys.ts`), reconstruisez et publiez l'image du backend.

## Publier une version

1. Modifier votre fichier source (voir `update-manifest.example.json` : `schema`, `releases`…), **sans** `issued_at` ni `expires_at`.
2. Signer :

```bash
node tools/release/sign-manifest.mjs --in maj.json --key ../nexthop-release-keys/release-private-key.pem --kid release-1 --out maj.signed.json
```

3. Contrôler (optionnel, le script vérifie déjà son résultat) :

```bash
node tools/release/verify-manifest.mjs maj.signed.json ../nexthop-release-keys/release-public-key.pem
```

4. Publier **`maj.signed.json`** (jamais la clé, jamais le fichier source s'il contient des notes internes) à l'adresse configurée.

## Validité : à re-signer régulièrement

Le manifeste porte une date d'émission et d'expiration (60 jours par défaut, 180 au maximum — `--valid-days`). Les installations refusent un
manifeste expiré : c'est ce qui empêche de leur resservir un ancien fichier (authentique) qui cacherait une version corrective de sécurité.
**Re-signez donc au moins une fois par mois**, même sans nouvelle version (l'idéal : une tâche planifiée). Si vous oubliez, les administrateurs voient
« Manifeste expiré » dans Administration › Mises à jour — aucune fausse notification, mais plus aucune vraie non plus.

## Changer de clé (rotation) ou clé compromise

- **Rotation prévue** : générer une nouvelle paire (`release-2`), ajouter sa clé publique à `RELEASE_KEYS` **à côté** de l'ancienne, publier une version de
  l'application, puis signer avec `--kid release-2`. Retirer l'ancienne clé une version plus tard.
- **Clé privée compromise** : retirer la clé de `RELEASE_KEYS`, publier une version, et prévenir les clients qu'ils doivent la déployer manuellement
  (un manifeste signé avec la clé compromise ne doit plus être cru, mais le correctif qui la retire ne peut pas arriver par ce canal).

## Format (référence : `backend/app/services/manifest_signature.ts`)

```json
{ "format": "nexthop-manifest/1", "kid": "release-1", "payload": "<base64url du JSON>", "signature": "<base64url>" }
```

Signature Ed25519 sur `"nexthop-manifest/1\n" || octets exacts du payload`. Le payload contient le manifeste plus `issued_at` et `expires_at`.
