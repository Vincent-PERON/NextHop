# NextHop — interface web

Interface web de **NextHop** (gestion d'adresses IP, VLAN, baies et équipements), servie par
Caddy : fichiers statiques, **HTTPS automatique** (Let's Encrypt ou PKI interne) et relais de
`/api` vers l'image `v1nc3nt29/nexthop-backend`.

Cette image ne fonctionne qu'avec l'API et la base de données : elle se déploie avec le fichier
`docker-compose.client.yml` fourni aux clients de NextHop.

## Tags

| Tag | Contenu |
|---|---|
| `1.0.0` | Version figée : à privilégier en production |
| `latest` | Dernière version publiée |

Architecture : `linux/amd64` uniquement. Doit rester à la même version que `nexthop-backend`.

## Configuration

- `DOMAIN` et `ACME_EMAIL` (variables d'environnement), `Caddyfile` monté en lecture seule.
- Ports 80 et 443 (TCP) et 443 (UDP, HTTP/3).

NextHop est un logiciel sous licence commerciale : voir `nexthop-backend`.

© Vincent Peron — tous droits réservés.
