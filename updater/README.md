# Agent de mise à jour NextHop

Permet à un super-utilisateur de lancer la mise à jour **depuis l'interface** (Administration › Mises à jour › *Mettre à jour maintenant*).
Sans agent installé, rien ne change : le bouton n'apparaît pas et la procédure manuelle reste proposée.

## Principe (et pourquoi c'est conçu ainsi)

L'application **n'a aucun accès à Docker** (un conteneur qui contrôle Docker contrôle tout le serveur). Elle ne fait que **déposer une demande**
dans un dossier partagé (`updates/`). Un petit service installé **sur le serveur**, hors de tout conteneur, l'exécute :

1. il déplace la demande dans un dossier qui lui est propre, puis la fait **revérifier par l'image NextHop en cours**, sans réseau ni droits
   (`backend/scripts/verify-update-request.mjs`) : signature de l'éditeur sur le manifeste joint, version proposée **depuis la version réellement
   installée** (celle de l'image), demande de moins de 30 minutes. Une application compromise ne peut donc, au pire, que provoquer la mise à jour
   vers une version authentique que l'éditeur propose déjà ;
2. il **sauvegarde la base** (`./backup.sh`) puis **télécharge** les nouvelles images : si l'une de ces étapes échoue, rien n'a été modifié ;
3. il change `NEXTHOP_VERSION` dans `.env`, relance les conteneurs et attend que l'application soit saine **et** à la bonne version ;
4. en cas d'échec : **retour arrière automatique** si la mise à jour ne modifiait pas la base ; sinon il s'arrête et indique la sauvegarde à
   restaurer (relancer l'ancienne version sur une base modifiée est plus dangereux que de s'arrêter).

## Installation (une fois, par l'éditeur, lors de la mise en service)

Prérequis : `docker compose` v2, systemd, et l'utilisateur qui lance `docker compose` (celui qui a fait `docker login ghcr.io`).

```bash
cd /opt/nexthop            # dossier d'installation (docker-compose.yml, .env, backup.sh)
updater/install.sh --print # voir le service qui sera installé
updater/install.sh         # crée updates/, installe et démarre nexthop-updater.service (demande sudo)
```

Puis, dans `docker-compose.yml` (version livrée récente : déjà en place) : `UPDATER_DIR: /updates` et le volume `./updates:/updates` du service `backend`.
Redémarrez le backend une fois : `docker compose up -d`.

Le dossier `updates/` appartient à l'utilisateur de l'agent, groupe `1000` (utilisateur `node` du conteneur), mode `2770` : personne d'autre n'y accède.

## Exploitation

| | |
|---|---|
| Journal de l'agent | `updates/update.log` (jamais de secret : les valeurs de `.env` n'y figurent pas) |
| État du service | `systemctl status nexthop-updater` |
| Dernier état | `updates/status.json` |
| Essai sans interface | déposer une demande n'est pas possible à la main (elle doit porter un manifeste signé) : utilisez le bouton |
| Arrêt | `sudo systemctl disable --now nexthop-updater` : l'interface repasse en procédure manuelle sous 2 minutes |

L'agent lui-même ne se met pas à jour : une nouvelle version de l'agent (rare) est livrée avec les fichiers d'installation. Le protocole
(demande / état) est versionné : une version incompatible rend le bouton indisponible plutôt que de risquer un comportement imprévu.

## Après un échec

- **Retour arrière automatique** (`Mise à jour annulée`) : l'ancienne version tourne ; consultez `updates/update.log`, corrigez la cause, relancez.
- **Échec avec modification possible de la base** : suivez le guide de déploiement, § « Restauration », avec la sauvegarde indiquée à l'écran
  (dossier `backups/`), puis remettez l'ancienne valeur de `NEXTHOP_VERSION` dans `.env` et `docker compose up -d`.

## Essais

```bash
updater/test/run.sh        # agent complet avec un « docker » factice : succès, refus, échecs, retour arrière, demandes hostiles
dev/fake-agent.sh          # agent factice branché sur l'environnement de test (docker-compose.dev.yml), pour voir l'écran
```
