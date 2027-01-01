# NextHop — plateforme IPAM & DCIM auto-hébergée

**NextHop** gère l'adressage IP (sites, sous-réseaux, adresses, VLAN) et l'infrastructure physique (baies,
équipements, circuits PABX et liaisons fibre). Il se déploie avec Docker Compose : **Caddy** (HTTPS automatique) +
API + **MariaDB**.

NextHop est un **logiciel libre et entièrement gratuit**, distribué sous licence **GNU AGPL 3.0 ou ultérieure** : aucune
licence à acheter, aucune clé à activer, toutes les fonctions (dont la connexion LDAP / SSO et les modules optionnels) sont
disponibles dès l'installation. Voir [Licence](#licence).

- [Essayer l'application (Docker, en local)](#essayer-lapplication-docker-en-local)
- [Première connexion](#première-connexion)
- [Mettre à jour](#mettre-à-jour)
- [Licence](#licence)
- [Contribuer](#contribuer)

Mise en production (prérequis, certificats HTTPS et PKI interne, pare-feu, sauvegardes, mises à jour, dépannage) : **[deploiment.md](deploiment.md)**.

## Essayer l'application (Docker, en local)

Fait tourner toute la pile (interface, API, base) en local, sans nom de domaine ni certificat public.

```bash
git clone https://github.com/Vincent-PERON/NextHop.git && cd NextHop
cp .env.example .env
# éditer .env : laisser DOMAIN=localhost, renseigner APP_KEY (openssl rand -hex 32), les mots de passe MariaDB
# (openssl rand -hex 24) et ADMIN_INITIAL_PASSWORD (12 caractères minimum)
docker compose up -d --build
docker compose ps                # attendre que backend et db soient « healthy »
```

Ouvrez **https://localhost** : Caddy présente un certificat local auto-signé, que le navigateur signale comme non
fiable (normal en local : l'accepter manuellement).

Puis suivez la [première connexion](#première-connexion).

```bash
docker compose down          # arrêter (les données restent dans data/mariadb et les volumes caddy-*)
docker compose down -v       # arrêter et supprimer les volumes caddy-* (certificats) ; data/mariadb n'est PAS touché
```

Pour repartir d'une base vide, supprimez vous-même `data/mariadb/` après un arrêt propre (`docker compose down`).

## Première connexion

Au tout premier démarrage (base vide), l'API crée un **compte super-utilisateur** à partir de `.env` :

| Paramètre `.env` | Valeur |
|---|---|
| `ADMIN_INITIAL_EMAIL` | adresse de connexion ; `admin@domain.com` si laissée vide |
| `ADMIN_INITIAL_PASSWORD` | mot de passe initial, 12 caractères minimum |

1. Ouvrez l'application (`https://localhost` en local, `https://<votre domaine>` en production) et connectez-vous avec ces identifiants.
2. L'application impose aussitôt de **choisir un nouveau mot de passe** (12 caractères minimum, différent de l'initial) et, si
   vous avez gardé `admin@domain.com`, **une nouvelle adresse e-mail de connexion**. Ce blocage est appliqué côté serveur : tant que
   le changement n'est pas fait, toute l'API métier répond `403 E_CREDENTIALS_CHANGE_REQUIRED`. Il peut ensuite être refait depuis
   « Mon compte ».
3. Remplacez ensuite `ADMIN_INITIAL_PASSWORD` dans `.env` par une valeur sans importance : il n'est utilisé qu'à la création du
   compte (et pour la réinitialisation d'urgence ci-dessous).

Un compte créé ensuite par un administrateur doit lui aussi remplacer son mot de passe initial à sa première connexion (son adresse
e-mail est conservée).

**Configuration recommandée**, dans **Administration** :
- **Utilisateurs, Groupes, Autorisations** : créez des comptes nominatifs. Par défaut un utilisateur est en **lecture seule** ; les
  droits d'écriture viennent des groupes. Réservez le statut super-utilisateur à peu de personnes.
- **Paramètres généraux › Paramètres e-mails** : serveur SMTP (STARTTLS ou TLS ; l'authentification sans chiffrement est refusée).
- **Paramètres généraux › Connexion (LDAP / SSO)** : annuaire, Microsoft Entra ID ou Google Workspace. Gardez toujours un compte local
  super-utilisateur en secours.
- **Paramètres généraux › Société** : nom, logo et coordonnées, repris en en-tête de l'export PDF des baies.

**Mot de passe du super-utilisateur perdu.** Choisissez un nouveau `ADMIN_INITIAL_PASSWORD` dans `.env`, prenez-le en compte
(`docker compose up -d backend`), puis, depuis le serveur :

```bash
docker compose exec -e ADMIN_RESET=1 backend node ace db:seed --files database/seeders/admin_reset_seeder.js
```

Le premier super-utilisateur retrouve alors les identifiants du `.env`, avec changement obligatoire à la prochaine connexion. Sans
`ADMIN_RESET=1`, la commande ne fait rien.

## Mettre à jour

NextHop s'installe depuis son code source : les images Docker sont construites sur votre machine. Pour passer à une nouvelle
version, **sauvegardez la base** (`./backup.sh`), puis :

```bash
git pull --ff-only
docker compose up -d --build     # les migrations de base de données s'appliquent automatiquement
```

Détails (sauvegardes, retour arrière, images de base, dépannage) : **[deploiment.md](deploiment.md)**.

## Modules optionnels

Certaines fonctions sont des modules, désactivés par défaut et activables par un super-utilisateur dans
**Administration › Modules** : équipements PABX, liaisons fibre, import phpIPAM, ronde des baies, exploitation (registre des
modifications réseau). Ils sont tous gratuits : l'interrupteur sert seulement à masquer ce dont vous n'avez pas besoin.

## Licence

NextHop est un logiciel libre sous licence **GNU Affero General Public License v3.0 ou ultérieure** (AGPL-3.0-or-later) : le
texte complet est dans [`LICENSE`](LICENSE). Vous pouvez l'utiliser, l'étudier, le modifier et le redistribuer, y compris à des
fins commerciales, gratuitement.

En contrepartie, si vous mettez à disposition d'utilisateurs une **version modifiée** de NextHop, y compris sous forme de
**service en ligne**, vous devez leur en fournir le **code source** sous la même licence. L'interface affiche pour cela un lien
« Code source » vers ce dépôt ; si vous en publiez une version modifiée, faites-le pointer vers vos sources.

## Contribuer

Les contributions (corrections, fonctions, traductions, documentation) sont les bienvenues par *pull request* sur
[GitHub](https://github.com/Vincent-PERON/NextHop). Elles sont distribuées sous la même licence AGPL 3.0 ou ultérieure.
Avant de proposer une modification, lancez les tests de l'API (`npm test` dans `backend/`) et la vérification de types
(`npm run typecheck` dans `backend/` et dans `frontend/`).
