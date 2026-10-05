# NextHop — API

API de **NextHop**, outil de gestion d'adresses IP (IPAM), de VLAN, de baies et d'équipements.
Cette image est le serveur applicatif : elle se connecte à une base MariaDB et n'est jamais
exposée directement (elle est jointe par l'image `nexthop-web`).

> **Image privée.** Distribuée aux clients de NextHop sur la base d'un contrat de licence.
> Aucun code source n'est fourni ; la rétro-ingénierie et la redistribution sont interdites.

## Utilisation

Cette image se déploie avec le fichier `docker-compose.client.yml` fourni avec votre accès
(MariaDB + API + interface HTTPS) :

```bash
docker login -u v1nc3nt29        # mot de passe : le jeton en lecture seule fourni
cp .env.example .env             # renseigner les secrets
docker compose up -d
```

Mise à jour : changer `NEXTHOP_VERSION` dans `.env`, puis `docker compose pull && docker compose up -d`.

## Tags

| Tag | Contenu |
|---|---|
| `1.0.0` | Version figée : à privilégier en production |
| `latest` | Dernière version publiée |

Architecture : `linux/amd64` uniquement.

## Prérequis

- MariaDB 11.4 (fournie par le compose client), jamais exposée à Internet.
- Variables obligatoires : `APP_KEY`, `DB_PASSWORD`, `ADMIN_INITIAL_PASSWORD` (voir `.env.example`).
- Le conteneur s'exécute sans privilèges (utilisateur non-root, système de fichiers en lecture seule).

## Licence

Les modules optionnels et la connexion LDAP/SSO nécessitent un fichier de licence, lié à votre
installation. L'identifiant d'installation s'affiche dans *Administration › Licence & Modules* :
communiquez-le à l'éditeur pour obtenir votre licence. Les fonctions de base fonctionnent sans licence.

© Vincent Peron — tous droits réservés.
