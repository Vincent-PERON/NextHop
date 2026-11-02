# NextHop — plateforme IPAM & DCIM auto-hébergée (AdonisJS + Vue 3 + MariaDB)

**NextHop** gère à la fois l'adressage IP (sites, sous-réseaux, adresses, VLAN) et l'infrastructure
physique (racks, équipements, circuits PABX et liaisons fibre), avec autorisations fines, connexion
LDAP/SSO et un système de licence pour les modules optionnels. Les racks/équipements s'inspirent de
NetBox ; les sous-réseaux, adresses IP et la recherche globale s'inspirent de phpIPAM — avec un
outil d'import direct depuis une base phpIPAM existante pour en migrer les données.

- **Backend** : AdonisJS 6 (API JSON, sessions par cookie, Lucid ORM) — `backend/`
- **Frontend** : Vue 3 + Vite + TypeScript + Tailwind CSS 4 + Pinia — `frontend/` (identité visuelle NextHop, polices IBM Plex Sans et IBM Plex Mono hébergées localement). **Deux thèmes**, clair (gris froid, cartes blanches) et sombre (noir bleuté), avec une barre latérale sombre, le teal comme couleur d'action et le même logo ; choix Clair / Sombre / Système dans **Mon compte › Apparence**, mémorisé dans le navigateur, thème du système par défaut
- **Base de données** : MariaDB 11.4 (Docker) — `docker-compose.yml`

## Fonctionnalités

| Domaine                                               | Détail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sites                                                 | Groupes de sites hiérarchiques › sites (remplacent les « sections » de phpIPAM)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sous-réseaux                                          | Bloc « Subnet Usage » (IP utilisées / libres / %), passerelle et VLAN (choisi dans une liste déroulante), IPv4/IPv6, **aucun chevauchement possible** (contrôle sur tous les sites : un /24 dans un /23 existant est refusé), découpage qui remplace le sous-réseau par ses parties (IP reportées), utilisation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Adresses IP                                           | CRUD, états (actif/réservé/hors ligne/DHCP), MAC, propriétaire, « première IP libre », carte d'occupation affichée sous le tableau                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Scans (roue dentée)                                   | **Scan d'état** : ping des adresses enregistrées (en ligne / hors ligne, met à jour la dernière détection). **Scan de découverte** : ping, nmap ou SNMP (table ARP) pour trouver de nouveaux hôtes, avec timeline et décompte en temps réel, import des hôtes découverts, historique                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Racks (façon NetBox)                                  | Racks, rôles, réservations d'unités, fabricants, types d'équipement obligatoires (catégories), équipements montés (hauteur en U et profondeur propres à chaque équipement), vue élévation SVG avant/arrière avec détection de collisions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Circuits PABX et liaisons fibre                       | Modules optionnels (voir « Licence & Modules ») : circuits nommés avec chemin de câblage (chaîne de « sauts » baie/port), recherchables globalement, soumis aux mêmes autorisations granulaires que le reste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Licence & Modules                                     | Administration › Licence & Modules : active les modules optionnels (Circuits PABX, Liaison fibre, Import phpIPAM) et la connexion LDAP/SSO via un fichier de licence annuel (jeton signé Ed25519 + chiffré AES-256-GCM, vérifié hors ligne avec une clé publique embarquée — la clé privée d'émission reste chez l'éditeur). Sans licence valide, ces fonctionnalités restent masquées et bloquées côté serveur ; la connexion e-mail/mot de passe n'est **jamais** concernée                                                                                                                                                                                                                                                                                                                                       |
| Import de données phpIPAM                             | Administration › Import/Export (module optionnel) : dépose un export SQL (`mysqldump`) d'une base phpIPAM, aperçu avant import (comptages, avertissements, correspondance des états et des champs personnalisés détectés), puis import transactionnel de sites, sous-réseaux, adresses IP, VLAN, équipements et champs personnalisés. Le dump est uniquement lu comme texte, jamais exécuté                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Outils                                                 | Calculateur de masque de sous-réseau, recherche de fabricant par adresse MAC (registre IEEE, hors ligne)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Espace Administration                                 | Bouton « Administration » en bas de la sidebar (visible si le compte a accès à au moins une page d'admin), qui affiche une sidebar dédiée : **IPAM** (menu déroulant : Sites & groupes de sites, création des sous-réseaux, **VLAN** — numéro 802.1Q 1-4094 unique, un VLAN utilisé ne peut pas être supprimé —, **Champs personnalisés**), **Import/Export** (Import phpIPAM), **Licence & Modules**, **Racks** (menu déroulant : Équipements, Types d'équipement, Fabricants, Rôles), **Utilisateurs** (menu déroulant : Utilisateurs, Groupes, Autorisations), **Connexion (LDAP / SSO)**, **Paramètres e-mails** (serveur et compte SMTP, e-mail de test), **Journal d'audit**. Chaque entrée n'apparaît que si le compte a le droit correspondant (et, pour les modules optionnels, une licence valide) |
| Champs personnalisés (façon phpIPAM)                  | Administration › IPAM › Champs personnalisés : champs supplémentaires des **adresses IP** (texte, texte long, entier, oui/non, date, liste de choix), obligatoires ou non, ordonnés, et affichables en **colonnes du tableau des adresses** du sous-réseau. Saisis dans le formulaire d'ajout/modification d'une IP ; chaque changement apparaît champ par champ dans le changelog. Aucun nom technique à saisir (clé interne générée à partir du libellé) ; le type est définitif ; supprimer un champ efface ses valeurs                                                                                                                                                                                                                                                                                              |
| Connexion externe (LDAP, Microsoft, Google Workspace) | Administration › Connexion (LDAP / SSO) : trois fournisseurs à activer séparément, avec test de configuration. **LDAP / Active Directory** (ldaps:// ou STARTTLS, compte de service, DN de base, filtre complémentaire, attributs e-mail / nom), **Microsoft Entra ID** et **Google Workspace** (OpenID Connect : code + PKCE, un seul locataire / domaine autorisé). Les boutons apparaissent sur la page de connexion ; la connexion locale reste disponible en secours. Comptes rapprochés par e-mail, ou créés automatiquement (option, désactivée par défaut) en **lecture seule**, avec un groupe par défaut facultatif                                                                                                                                                                                           |
| Utilisateurs, groupes, autorisations (façon NetBox)   | **Lecture seule par défaut** : tout utilisateur peut consulter sites, sous-réseaux, adresses IP, racks, **équipements (y compris leurs photos)** et leurs données de référence. Des **autorisations** (attribuées à des **groupes**, ou directement à un utilisateur) ajoutent des droits d'écriture _granulaires_ : types d'objets (liste double) × actions × **contraintes JSON** facultatives (ex. `{"subnet_id": [1, 2]}`), activables/désactivables. Attribuables : sous-réseaux (ajouter/modifier/supprimer/scanner/découper), adresses IP (ajouter/modifier/supprimer), racks (ajouter/modifier/supprimer), réservations d'unités (ajouter/supprimer), équipements (ajouter/modifier/supprimer), circuits PABX et liaisons fibre (ajouter/modifier/supprimer). Tout le reste, y compris **tout l'espace Administration**, est réservé aux **super-utilisateurs** (le bouton « Administration » n'apparaît pas pour les autres) |
| Changelog                                             | Onglet par sous-réseau : ajouts, modifications (avant → après) et suppressions d'adresses IP, avec utilisateur et date (import de scan inclus)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Recherche globale (façon phpIPAM) | Le champ de l'en-tête ouvre une **page de résultats** : sous-réseaux, adresses IP (regroupées par sous-réseau, champs personnalisés en colonnes), VLAN, sites, racks, équipements. Accepte une adresse exacte (renvoie les sous-réseaux qui la contiennent), un **préfixe** (`192.168`, `10.20.`), un **bloc CIDR** (`10.0.0.0/24`), un nom d'hôte, une MAC, un propriétaire, une valeur de champ personnalisé, un numéro ou nom de VLAN… Cases à cocher par catégorie, filtre et pagination locaux, **export CSV** (formules neutralisées), 500 résultats maximum par catégorie (signalé). Limitée aux catégories et au périmètre que le compte peut consulter |
| Transverse | Journal d'audit, tableau de bord |

Non repris volontairement : module Rack de phpIPAM (remplacé par l'approche NetBox), VRF, NAT.

## Docker Compose (essai local et production)

Une seule pile Docker (`docker-compose.yml`, à la racine) sert les deux usages : **Caddy** (HTTPS automatique) + API + **MariaDB**, avec conteneurs durcis, base isolée, sauvegarde (`backup.sh`). `docker-compose.override.yml` est chargé automatiquement en plus par `docker compose` (publie le port MariaDB sur `127.0.0.1`, pour un essai local ou le développement natif ci-dessous) ; il n'est pas chargé avec `docker compose -f docker-compose.yml ...`, à utiliser en production. Guide complet de déploiement, pas à pas : **[deploiment.md](deploiment.md)**.

Par défaut, Caddy obtient et renouvelle automatiquement un certificat public (Let's Encrypt). Si
votre organisation dispose de sa propre PKI interne, deux options prêtes à décommenter dans le
`Caddyfile` : un certificat déjà émis par cette PKI, ou une autorité interne qui parle ACME (step-ca,
Vault PKI, ADCS + plugin ACME…) — voir **[deploiment.md §9.4](deploiment.md#94-utiliser-une-pki-interne-au-lieu-de-lets-encrypt)**.

Les données de MariaDB — **y compris les photos d'équipements** (baies), stockées en base — vivent dans `data/mariadb/` à la racine du projet (répertoire réel, pas un volume Docker nommé) : visibles, sauvegardables et déplaçables directement depuis l'hôte, jamais commitées (`.gitignore`). Ne sauvegardez pas ce répertoire par simple copie pendant que la base tourne (fichiers incohérents) : utilisez `./backup.sh` (dump SQL cohérent), voir plus bas.

### Essayer l'application (Docker, en local)

Fait tourner toute la pile (interface, API, base) en local, sans nom de domaine ni certificat public — utile pour découvrir l'application ou vérifier un changement avant de le déployer.

```bash
cp .env.example .env
# éditer .env : laisser DOMAIN=localhost, renseigner APP_KEY (openssl rand -hex 32), les mots de passe MariaDB
# (openssl rand -hex 24) et ADMIN_INITIAL_PASSWORD (12 caractères minimum)
docker compose up -d --build
docker compose ps                # attendre que backend et db soient « healthy »
```

Ouvrez **https://localhost** : Caddy présente un certificat local auto-signé, que le navigateur signale comme non
fiable (normal en local — l'accepter manuellement). Connexion avec `ADMIN_INITIAL_EMAIL` (ou `admin@domain.com`
par défaut) et `ADMIN_INITIAL_PASSWORD` ; voir « Première connexion » ci-dessous.

```bash
docker compose down          # arrêter (les données restent dans data/mariadb et les volumes caddy-*)
docker compose down -v       # arrêter et supprimer les volumes caddy-* (certificats) ; data/mariadb n'est PAS touché
```

Pour repartir d'une base vide, supprimez vous-même `data/mariadb/` (après un arrêt propre : `docker compose down`).

### Déploiement en production

```bash
cp .env.example .env   # renseigner .env (domaine public réel, secrets, mot de passe initial)
docker compose -f docker-compose.yml up -d --build
```

## Mises à jour (notification et procédure assistée)

NextHop prévient les super-utilisateurs quand une nouvelle version est publiée et les guide pour la mettre à jour proprement : **Administration › Mises à jour**, un bandeau en haut des pages et une pastille sur le bouton « Administration ». Cette première phase est **assistée** : l'application détecte, explique et propose la sauvegarde, mais n'applique rien elle-même — elle n'a (volontairement) aucun accès à Docker, qui équivaudrait à un accès `root` au serveur. La procédure à lancer reste celle de [deploiment.md](deploiment.md) (§ « Mettre à jour »). Un conteneur « updater » isolé, optionnel, pour le un-clic est la suite prévue.

**Ce que voit l'administrateur** : la version proposée, son **type** (déduit des numéros de version `X.Y.Z`, jamais du fichier publié, pour qu'une majeure ne puisse pas passer pour un correctif), les alertes (sécurité, modification de la base de données et retour arrière par restauration, indisponibilité estimée, ruptures annoncées), les notes de chaque version intermédiaire, puis trois étapes : **sauvegarder** (téléchargement d'un dump SQL compressé et **chiffré** produit par l'application, après confirmation du mot de passe du compte et choix d'une phrase secrète ; une fois déchiffré, il se restaure comme celui de `backup.sh`), **appliquer** (commandes à copier ; pour une majeure, une migration ou des ruptures, elles ne s'affichent qu'après confirmation d'avoir lu les notes) et **vérifier** (le changement de version est détecté au redémarrage et ajouté à l'historique).

| Type | Exemple | Ce que cela signifie |
|---|---|---|
| Correctif | 1.2.3 → 1.2.4 | corrections seulement, redémarrage rapide |
| Mise à jour mineure | 1.2.3 → 1.3.0 | nouveautés compatibles ; migration de base possible |
| Mise à jour majeure | 1.2.3 → 2.0.0 | changements importants : lire les notes, prévoir une fenêtre de maintenance |

**Publier une version (éditeur).**

1. Construire les deux images avec le numéro de version intégré (le backend le compare au manifeste) puis les pousser : `docker build --build-arg APP_VERSION=1.1.0 -t ghcr.io/vincent-peron/nexthop-backend:1.1.0 backend` (et l'image `web`, sans argument).
2. Ajouter la version à votre **fichier de mises à jour** (JSON, hébergé en https, par exemple GitHub Pages) : voir [update-manifest.example.json](update-manifest.example.json) ; ce fichier source est ensuite **signé** (`node tools/release/sign-manifest.mjs …`, voir [tools/release/README.md](tools/release/README.md)) et c'est le fichier signé qui est publié. Par version : `version` (`X.Y.Z`), `summary` (obligatoire), et facultativement `released_at` (`AAAA-MM-JJ`), `notes`, `notes_url` (https), `security`, `requires_migration`, `downtime` (`none` / `short` / `long`), `breaking` (liste) et `requires_from` (version minimale déjà installée pour y passer directement : sinon la mise à jour se fait en plusieurs étapes). Les clés inconnues sont ignorées ; un fichier invalide ou non signé est refusé avec un message lisible dans l'écran du client, qui garde le dernier fichier valide. Le manifeste expire (60 jours par défaut) : le re-signer au moins une fois par mois.
3. Chaque installation lit ce fichier **si un super-utilisateur l'a activé** (Administration › Mises à jour, ou `NEXTHOP_UPDATE_URL` dans `.env` pour pré-remplir l'adresse ; la vérification elle-même reste à activer). Tant que `APP_VERSION` est vide (image de développement), rien n'est comparé ni notifié.

**Vie privée et sécurité.** La lecture du manifeste est le **seul appel sortant** de l'application : désactivée par défaut, elle n'envoie que la version installée (en-tête `User-Agent: NextHop/X.Y.Z`), aucun identifiant ni donnée métier. L'adresse doit être en **https** sans identifiants ; la cible est contrôlée **au moment de la connexion** (réseaux privés, boucle locale, lien local, `169.254.169.254`… refusés, y compris derrière un nom DNS), aucune redirection n'est suivie, délai et taille de réponse sont bornés. **Le manifeste est signé (Ed25519)** : l'application le vérifie avec les clés publiques de l'éditeur embarquées (`manifest_keys.ts`) et refuse tout fichier non signé, modifié, signé par une autre clé, expiré (durée de validité plafonnée à 180 jours) ou **plus ancien que le dernier reçu** (anti-rejeu : un ancien fichier authentique ne peut pas masquer un correctif de sécurité). Le cache est revérifié à chaque lecture. La clé privée reste hors de ce dépôt et de toute image ; la paire est distincte de celle des licences. Le contenu du manifeste n'est affiché qu'en texte (jamais en HTML). La sauvegarde utilise `mariadb-dump` (livré dans l'image) avec le mot de passe passé par l'environnement du processus, est diffusée sans écriture sur disque, et coupe la réponse si le dump échoue (jamais de fichier tronqué présenté comme valide). Elle contient toutes vos données et les hachages de mots de passe, donc : route réservée aux super-utilisateurs, **ré-authentification par le mot de passe du compte** (requête POST : rien dans l'adresse), limitée à 3 essais par 10 minutes, journalisée sans aucun secret, et **chiffrée AES-256-GCM** par blocs authentifiés avec une phrase secrète de 12 caractères au moins (différente du mot de passe du compte), dérivée par scrypt (N = 2^17). Le serveur **ne conserve jamais** cette phrase (elle est irrécupérable) ni la sauvegarde. Toute modification, permutation ou **troncature** du fichier est détectée au déchiffrement, qui ne produit aucun octet avant de l'avoir authentifié. Format et script de déchiffrement autonome (sans dépendance, livré dans l'image) : `backend/scripts/decrypt-backup.mjs`, restauration au § 7.5 de [deploiment.md](deploiment.md).

## Démarrage (développement natif)

Prérequis : Node.js ≥ 22, Docker.

```bash
# 1. Base de données seule (backend/frontend tournent nativement, ci-dessous)
cp .env.example .env          # remplacer les mots de passe MariaDB (openssl rand -hex 24) ; DOMAIN/APP_KEY/etc. inutiles ici
docker compose up -d db

# 2. Backend
cd backend
cp .env.example .env          # renseigner DB_PASSWORD (= MARIADB_PASSWORD)
node ace generate:key          # colle la sortie dans APP_KEY si absent
npm install
node ace migration:run
node ace db:seed               # crée le compte admin par défaut (admin@domain.com / password)
npm run dev                    # http://localhost:3333

# 3. Frontend
cd ../frontend
npm install
npm run dev                    # http://127.0.0.1:5173 (proxy /api -> :3333)
```

### Première connexion

Le seeder crée le compte **`admin@domain.com` / `password`**. À la première connexion, l'application redirige
automatiquement vers une page qui impose de choisir **une nouvelle adresse e-mail de connexion** et **un nouveau mot de passe**
(12 caractères minimum, différent du mot de passe par défaut). Ce blocage est appliqué **côté serveur** : tant que le changement
n'est pas fait, toute l'API métier répond `403 E_CREDENTIALS_CHANGE_REQUIRED` (seuls `auth/me`, `auth/logout` et
`auth/credentials` restent accessibles). Le changement peut ensuite être refait depuis « Mon compte ». Un compte créé par un administrateur doit lui aussi remplacer son mot de passe initial à sa première connexion (son adresse e-mail est conservée).

### Licence & Modules

Administration › Licence & Modules : colle ou importe un fichier `.lic` pour activer les modules
optionnels (Circuits PABX, Liaison fibre, Import phpIPAM) et la connexion LDAP/SSO. Une licence est
un jeton opaque, signé (Ed25519) puis chiffré (AES-256-GCM), valable un an ; le serveur le vérifie
hors ligne avec une **clé publique embarquée dans l'application** — la clé privée qui sert à en
émettre n'existe jamais dans ce dépôt ni dans l'image déployée (outil de génération séparé, gardé
par l'éditeur). Sans licence valide (absente, altérée ou expirée), les modules et la connexion
LDAP/SSO sont **masqués dans le menu et bloqués côté serveur**, y compris pour un super-utilisateur.
**La connexion e-mail/mot de passe locale n'est jamais affectée.** Chaque module a aussi son propre
interrupteur (activable seulement si la licence le couvre) : un module peut être licencié mais
désactivé, jamais l'inverse.

**Liaison à l'installation.** Chaque installation génère au premier besoin un identifiant aléatoire
(UUID, conservé en base) affiché en haut de la page Licence & Modules. Pour une licence liée, le client
communique cet identifiant à l'éditeur, qui l'intègre à la licence (`--instance`, voir l'outil de
génération) : le fichier `.lic` est alors refusé par toute autre installation, même correctement signé.
Une licence sans identifiant (ancien format, ou émise avec `--unbound`) reste valable partout. Si la base
est perdue, l'identifiant l'est aussi : la licence est à réémettre.

### Connexion externe (LDAP / SSO)

Administration › Connexion (LDAP / SSO) *(nécessite une licence couvrant la connexion LDAP/SSO, voir ci-dessus)* : renseigner le fournisseur, **enregistrer**, **tester**, puis activer. Les secrets (mot de passe du compte de service, secret client) sont chiffrés avec `APP_KEY` et jamais réaffichés.

- **LDAP** : `ldaps://hôte:636` (ou `ldap://` + STARTTLS ; `ldap://` sans chiffrement est refusé). Le compte de service (lecture seule) retrouve l'utilisateur par l'attribut d'identifiant (`uid`, `sAMAccountName`…) sous le DN de base, puis le mot de passe est vérifié par une connexion au nom de l'utilisateur. Le certificat du serveur est toujours vérifié ; une autorité privée peut être fournie (PEM). L'adresse e-mail de l'annuaire est obligatoire (elle identifie le compte NextHop).
- **Microsoft (Entra ID)** : inscrire une application (plateforme _Web_), copier l'ID du locataire et de l'application, créer un secret client, déclarer l'**URI de redirection** affichée dans la page (`<URL publique>/api/auth/sso/microsoft/callback`).
- **Google Workspace** : créer un ID client OAuth (application Web), déclarer l'**URI de redirection** (`<URL publique>/api/auth/sso/google/callback`) ; seul le domaine Workspace configuré est accepté (les comptes Gmail personnels sont refusés).
- **URL publique** : l'adresse à laquelle les utilisateurs ouvrent NextHop (https ; http uniquement pour localhost / 127.0.0.1). En local (`http://127.0.0.1:5173`), Google accepte cette adresse ; Microsoft n'accepte `http` que pour `localhost` (ouvrir alors IPAM via `http://localhost:5173`).
- **Comptes** : à la première connexion, l'identité est liée au compte NextHop de même e-mail. Sans compte correspondant : refus, ou création automatique en utilisateur classique (lecture seule, jamais super-utilisateur, groupe par défaut facultatif) si l'option est cochée. Les droits d'écriture viennent toujours des groupes. Un compte désactivé ne peut pas se connecter.

### Utilisateurs et autorisations

Les comptes existants sont devenus **super-utilisateurs** à la migration. Un utilisateur créé dans Administration › Utilisateurs est un utilisateur « classique » : **lecture seule** sur sites, sous-réseaux, adresses IP et racks, sans accès à l'Administration. On lui ajoute des droits en le plaçant dans un **groupe** portant des autorisations (ou en lui en donnant directement). Exemple : un groupe « Exploitation IP » avec l'autorisation _Adresse IP : ajouter, modifier, supprimer_ et rien sur les racks → il gère les IP mais reste en lecture seule sur les racks.

Règles : un utilisateur cumule les autorisations **activées** de ses groupes et ses autorisations directes ; les contraintes de plusieurs autorisations sur un même type s'additionnent (OU), une autorisation sans contrainte lève la restriction. La lecture par défaut est **toujours** accordée : une autorisation ne peut pas la retirer, et ses contraintes ne limitent que l'écriture. Écrire hors périmètre est refusé (403). Les contraintes ne portent que sur les colonnes listées pour le type (indiquées dans le formulaire). Les sites, VLAN, champs personnalisés, catalogue (types, fabricants, rôles), les comptes, groupes, autorisations, le SMTP, la licence/les modules, l'import phpIPAM et le journal d'audit sont **réservés aux super-utilisateurs**.

Mot de passe oublié (accès local au serveur) : `cd backend && npm run admin:reset` remet le compte aux identifiants par défaut,
avec changement obligatoire à la connexion suivante (en Docker : voir deploiment.md ; le script ne fait rien sans `ADMIN_RESET=1`).

### Paramètres e-mails (SMTP)

Administration › Paramètres e-mails : hôte, port, chiffrement (STARTTLS / TLS implicite / aucun), identifiant et mot de passe du compte, adresse et nom d'expédition, activation, puis « e-mail de test ». Le mot de passe est **chiffré en base** (clé `APP_KEY`), en écriture seule. L'authentification sans chiffrement est refusée, et le certificat TLS du serveur est toujours vérifié. L'application n'envoie pas encore d'e-mails automatiques : ces paramètres préparent les futures notifications.

Le scan nmap nécessite `nmap` sur la machine du backend (`brew install nmap`). Le scan ping utilise le binaire `ping` système.

## Tests

```bash
cd backend && node ace test && npm run typecheck   # unitaires + fonctionnels (transaction annulée, base de dev intacte)
cd frontend && npm run typecheck
```

## Points de sécurité

**Mis en place**

- Mots de passe hachés avec **argon2id** ; pas d'inscription publique (les comptes sont créés par un super-utilisateur, mot de passe initial à remplacer à la première connexion).
- **Autorisations vérifiées côté serveur à chaque requête**, avant même la validation de la charge utile (le masquage des boutons n'est qu'un confort). Refus par défaut : sans autorisation, tout est refusé ; un test parcourt **toutes les routes de l'API** avec un compte sans droit et exige 403. Recherche globale et tableau de bord ne renvoient que ce que le compte peut consulter ; le journal d'audit est réservé aux super-utilisateurs.
- **Anti-élévation de privilèges** : la gestion des utilisateurs, groupes, autorisations, SMTP et journal d'audit est réservée aux super-utilisateurs et n'existe pas dans les types d'objets attribuables ; même une ancienne autorisation en base ne peut pas accorder une action non attribuable (sinon un droit « modifier les autorisations » équivaudrait à tous les droits). Un super-utilisateur ne peut ni se désactiver, ni se rétrograder, ni se supprimer. Un compte désactivé perd l'accès immédiatement (même session ouverte) et reçoit le message générique « Identifiants invalides ».
- **Contraintes fail-closed** : une contrainte malformée ou portant sur une colonne non autorisée ne donne accès à rien. Les clés sont en liste blanche par type, les valeurs sont des scalaires ou listes de scalaires, et les requêtes restent paramétrées.
- Champs personnalisés : définitions faisant foi côté serveur (clés inconnues, types, options de liste et champs obligatoires vérifiés), affichage en interpolation Vue (pas de `v-html`), suppression d'un champ via requête paramétrée.
- Compte par défaut `admin@domain.com` / `password` **inutilisable tant qu'il n'est pas changé** (verrou serveur, voir « Première connexion »).
- Session par **cookie chiffré** `httpOnly`, `sameSite=strict`, `secure` en production ; **aucun token dans le localStorage**.
- **CSRF** (Shield) : cookie `XSRF-TOKEN` + en-tête `X-XSRF-TOKEN` exigé sur POST/PUT/PATCH/DELETE ; réponse 403 JSON sinon.
- **Rate limiting** : 600 req/min/IP global, 10 scans/min, **5 échecs de connexion / 15 min** par couple IP+e-mail (blocage 30 min), stocké en base.
- Validation **côté serveur** de toutes les entrées (VineJS) ; requêtes SQL uniquement via Lucid/Knex (paramétrées, jokers LIKE échappés).
- En-têtes : CSP `default-src 'none'` sur l'API, `X-Frame-Options: DENY`, HSTS, `nosniff`. CORS en liste blanche (`CORS_ORIGINS`, vide par défaut).
- Erreurs génériques côté client (SQL/pile masqués hors développement), détails dans les logs serveur uniquement. Le journal d'audit masque les champs sensibles.
- Scans : jamais de shell (`execFile`), l'adresse cible est reconstruite depuis un entier validé (pas de chaîne utilisateur), plafond d'hôtes (`SCAN_MAX_HOSTS`), un seul scan actif par sous-réseau.
- Communauté SNMP et mot de passe SMTP **chiffrés au repos** (clé `APP_KEY`), en écriture seule (jamais renvoyés par l'API). SMTP : STARTTLS obligatoire quand choisi (pas de repli en clair), TLS ≥ 1.2, certificat vérifié, délais de connexion bornés, test d'envoi limité à 5 par minute.
- MariaDB : utilisateur applicatif dédié (droits limités à sa base), port lié à `127.0.0.1` uniquement.
- Aucun secret en dur : `.env` ignoré par git, `.env.example` fournis.
- **Licence** : la protection contre la falsification vient d'une **signature asymétrique Ed25519** (clé privée jamais présente dans ce dépôt ni dans l'image déployée, outil de génération séparé) — le chiffrement AES-256-GCM n'apporte que la confidentialité du contenu, pas la protection anti-contrefaçon. Signature vérifiée **avant** tout déchiffrement. Stockée en base, jamais sur disque. Le gain d'un module (licence/réglage) exige toujours la licence ; sa perte (désactivation, suppression) reste toujours possible.
- **Protection de l'image livrée** : la logique de vérification de licence (clés, signature, liaison à l'installation) est isolée dans `license_core` et compilée en **bytecode V8** (`license_core.jsc`, sans source JavaScript lisible dans l'image — `npm run build:protected` / Dockerfile, voir `backend/scripts/protect-build.mjs`) ; **aucune sourcemap** n'est livrée (backend supprimées au build, frontend désactivées avec un garde-fou dans le Dockerfile). Le bytecode dépend de la version exacte de Node et de l'architecture : image construite et exécutée avec la même image de base Node. En production, l'absence du bytecode empêche le démarrage (pas de repli silencieux).

- **Connexion externe** : OpenID Connect en code + **PKCE (S256)** avec `state` et `nonce`, signature/émetteur/audience du jeton vérifiés, locataire Microsoft (`tid`) et domaine Google (`hd`, e-mail vérifié) imposés ; émetteur construit côté serveur (aucune URL de découverte libre). Le cookie de session étant `SameSite=Strict`, il n'est pas envoyé au retour du fournisseur : le serveur remet un **billet à usage unique (60 s, haché en base)**, lié au navigateur par un cookie chiffré `SameSite=Lax` limité à `/api/auth/sso`, échangé par un appel même site contre la session. LDAP : identifiant **échappé** dans le filtre (pas d'injection), mot de passe vide refusé (bind anonyme), résultat unique exigé, TLS ≥ 1.2 et certificat vérifiés, délais bornés, 5 échecs / 15 min par identifiant et 30 par IP (les pannes d'annuaire ne comptent pas), même message pour tout échec.

**Risques restants**

- `npm audit` (backend) : 21 alertes (6 modérées, 15 élevées — en hausse par rapport aux versions précédentes de ce document, l'arbre de dépendances AdonisJS s'est étoffé), toutes rattachées à trois paquets racine, aucune corrigible sans changement majeur (`npm audit fix` seul ne propose rien ; `--force` impose AdonisJS 6→7). Revérifié manuellement, aucun n'est exploitable dans le code de NextHop :
  - `@adonisjs/http-server` (redirection ouverte) : les 4 appels à `response.redirect()` du code (connexion invité, retour SSO, billet SSO) utilisent tous une cible fixe ou générée côté serveur, jamais une URL fournie par le client.
  - `@faker-js/faker` (exécution de code via `helpers.fake`) : dépendance de Lucid pour ses « factories » de test ; le code applicatif n'utilise jamais les factories ni faker (seuls les tests, qui ne tournent pas dans l'image déployée).
  - `braces` (déni de service par motif imbriqué) : dépendance de `@adonisjs/assembler`, l'outillage de compilation/rechargement à chaud — jamais sollicité par le serveur compilé en production (`node bin/server.js`).

  Migration vers AdonisJS 7 à planifier malgré tout (changement majeur, nécessite une campagne de tests complète) pour rester sur une ligne maintenue.
- **SNMP v1/v2c** transmet la communauté en clair sur le réseau (SNMPv3 non implémenté).
- Rapprochement d'un compte existant **par adresse e-mail** à la première connexion externe : ne faites confiance qu'à un annuaire / locataire dont vous maîtrisez les adresses (un utilisateur qui peut modifier son propre attribut `mail` pourrait viser un autre compte). Le compte local peut toujours se connecter avec son mot de passe : désactivez-le ou changez son mot de passe si vous voulez le réserver au SSO. Pas de correspondance automatique groupes de l'annuaire → groupes NextHop.
- Le certificat TLS de l'annuaire n'a été validé qu'avec les vérifications de la bibliothèque (test réel LDAP sans TLS ; ldaps:// / STARTTLS à essayer avec votre annuaire via « Tester la connexion »).
- Un client qui contrôle entièrement son propre serveur (auto-hébergement) pourrait en théorie patcher le code pour contourner la vérification de licence — limite structurelle de tout système de licence pour logiciel auto-hébergé fermé. La signature Ed25519 empêche la **falsification/prolongation** d'une licence, pas le contournement du code par quelqu'un ayant les sources et les droits serveur. Le bytecode et la liaison à l'installation relèvent le coût du contournement sans l'empêcher : le bytecode n'est pas du chiffrement (la clé publique et les messages restent lisibles dedans, et le reste du backend, y compris les appels à `hasFeature`, reste du JavaScript lisible) ; l'identifiant d'installation est une ligne de la base, modifiable par quiconque la contrôle. Ils empêchent le partage ordinaire d'un fichier `.lic`, pas un contournement délibéré — le contrat de licence reste la protection de fond.
- Pas d'authentification multifacteur propre à NextHop (celle du fournisseur SSO s'applique). Les droits sont vérifiés à chaque requête, mais une session déjà ouverte n'est pas révoquée individuellement avant son expiration (sauf désactivation du compte, effective immédiatement).
- Les contraintes d'autorisation portent sur les colonnes propres à l'objet (ex. `site_id` d'un sous-réseau) ; pas de contrainte transversale (ex. « les adresses IP d'un site » : à exprimer avec `subnet_id`). L'historique (changelog) d'un sous-réseau n'est pas disponible avec une autorisation restreinte sur les adresses IP.
- **Identifiants par défaut connus de tous** (`admin@domain.com` / `password`) : entre le démarrage et la première connexion, quiconque atteint l'application peut prendre le compte et fixer ses propres identifiants. Ne jamais exposer l'application (réseau, internet) avant d'avoir fait ce premier changement ; le rate limiting (5 essais / 15 min) limite seulement le brute-force.
- Les cookies de session sont stockés côté client (chiffrés, 2 h) : pas de révocation serveur individuelle avant expiration.

**Déjà fait par défaut** (`docker-compose.yml` + `Caddyfile` fournis à la racine — rien à faire si vous déployez avec cette pile telle quelle)

- HTTPS sur une **même origine** (UI + `/api` relayés par Caddy, Let's Encrypt automatique ou PKI interne — voir plus haut), `NODE_ENV=production` figé dans `docker-compose.yml` (active les cookies `secure`).
- En-têtes de sécurité posés par Caddy sur chaque réponse : CSP stricte sur l'interface (`default-src 'self'`…), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`, en-tête `Server` masqué.
- Conteneurs non-root (`USER node` dans l'image backend), systèmes de fichiers en **lecture seule**, capacités Linux réduites au strict nécessaire (`NET_RAW` pour ping/nmap, `NET_BIND_SERVICE` pour Caddy, rien de plus), `no-new-privileges`.

**Toujours à votre charge** (secrets et données propres à votre déploiement — ne peut pas être automatisé)

- Générer un `APP_KEY` unique et fort (`openssl rand -hex 32`) et le **sauvegarder à part** : il chiffre les sessions, les communautés SNMP et les secrets SMTP/LDAP/SSO — sa perte les rend tous illisibles.
- Mots de passe MariaDB forts dans `.env` ; sauvegardes **chiffrées et testées** du répertoire `data/mariadb` (voir `backup.sh`).
- Si vous ne déployez pas avec le `docker-compose.yml` / `Caddyfile` fournis (reverse proxy ou orchestrateur différent) : reproduire vous-même l'origine unique HTTPS et les en-têtes ci-dessus.
