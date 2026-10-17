# Déploiement de NextHop chez un client (Docker Compose, images privées)

Ce document explique, pas à pas, comment installer **NextHop** (gestion d'adresses IP, sous-réseaux, sites et racks) sur un serveur Linux (VPS ou machine virtuelle du client) avec Docker Compose, l'exploiter (mises à jour, sauvegardes, dépannage) et le sécuriser.

NextHop est livré sous forme d'**images Docker pré-construites** tirées d'un registre privé : le client ne reçoit **jamais** le code source. Les sections 1 à 12 décrivent l'installation et l'exploitation, quel que soit celui qui les réalise ; la section 13 décrit le déroulé complet d'une livraison, avec **qui fait quoi** : l'**éditeur** (celui qui édite NextHop et l'installe chez le client) et le **client** (l'organisation qui l'héberge et l'utilise). Une check-list finale de mise en production figure en §9.6.

- [1. Vue d'ensemble](#1-vue-densemble)
- [2. Prérequis](#2-prérequis)
- [3. Préparer le serveur](#3-préparer-le-serveur)
- [4. Installer NextHop](#4-installer-nexthop)
- [5. Première connexion et configuration](#5-première-connexion-et-configuration)
- [6. Exploitation courante](#6-exploitation-courante)
- [7. Sauvegardes et restauration](#7-sauvegardes-et-restauration)
- [8. Scans réseau depuis Docker](#8-scans-réseau-depuis-docker)
- [9. Sécurité](#9-sécurité)
- [10. Dépannage](#10-dépannage)
- [11. Référence des variables](#11-référence-des-variables)
- [12. Désinstallation](#12-désinstallation)
- [13. Livraison chez un client : qui fait quoi](#13-livraison-chez-un-client--qui-fait-quoi)

---

## 1. Vue d'ensemble

```
                Internet
                   │  80 / 443 (HTTPS : Let's Encrypt ou PKI interne)
            ┌──────▼───────┐
            │   web        │  Caddy : sert l'interface (fichiers statiques)
            │   (Caddy)    │  et relaie /api vers l'API
            └──────┬───────┘            réseau « edge »
                   │
            ┌──────▼───────┐
            │   backend    │  API AdonisJS (Node.js), non-root, système de fichiers en lecture seule
            │   (API)      │  migrations + compte initial au démarrage
            └──────┬───────┘            réseau « data » (interne : sans accès à Internet)
                   │
            ┌──────▼───────┐
            │   db         │  MariaDB 11.4, jamais exposée
            └──────────────┘
```

| Service | Rôle | Exposé ? | Données persistantes |
|---|---|---|---|
| `web` | HTTPS, interface Vue, proxy `/api` | **80 et 443** uniquement | volume `caddy-data` (certificats) |
| `backend` | API, scans (ping, nmap, SNMP), LDAP / SSO / SMTP | non (réseau Docker privé) | aucune |
| `db` | MariaDB | non | `data/mariadb/` (**toutes vos données, y compris les photos d'équipements**) |

Le client reçoit quatre fichiers, placés dans un même dossier (`/opt/nexthop`) : `docker-compose.yml`, `Caddyfile`, `.env.example` et `backup.sh`. Les images `backend` et `web` sont tirées de `ghcr.io/vincent-peron/` (registre privé, voir §13).

`data/mariadb/` est un répertoire du dossier d'installation (pas un volume Docker nommé) : visible et déplaçable directement depuis
l'hôte. Les photos d'équipements (baies) n'ont pas de stockage séparé : elles sont
enregistrées en BLOB dans MariaDB, donc déjà incluses dans ce répertoire et dans les sauvegardes de `backup.sh`.

> ℹ️ **Nom technique.** L'application s'appelle NextHop : le projet Compose et les images (`nexthop-backend`, `nexthop-web`) portent ce nom. Par compatibilité, quelques identifiants plus profonds restent `ipam` (nom de la base de données et de l'utilisateur MariaDB, préfixe des fichiers de sauvegarde `ipam-*.sql.gz`) : cela n'a aucune incidence pour les utilisateurs et n'a pas à être modifié.

---

## 2. Prérequis

**Serveur (VPS)**
- Linux **64 bits x86_64 (amd64)** : Ubuntu 22.04 / 24.04 ou Debian 12 (autres distributions possibles). Les images ne sont pas publiées pour ARM.
- Ressources : **2 vCPU, 2 Go de RAM, 20 Go de disque** suffisent pour démarrer. Prévoir davantage si vous scannez de grands réseaux.
- Une adresse IPv4 fixe (publique pour Let's Encrypt ; privée possible avec une PKI interne, voir ci-dessous).

**Nom de domaine**
- Un nom de domaine ou sous-domaine dédié (ex. `nexthop.exemple.fr`) dont l'enregistrement DNS **A** (et **AAAA** si IPv6) pointe vers l'adresse du serveur **avant** le premier démarrage : Caddy en a besoin pour obtenir le certificat HTTPS.
- **Serveur interne sans accès depuis Internet** (cas fréquent chez un client) : Let's Encrypt ne peut pas valider le domaine. Utilisez le certificat de la **PKI interne** du client (§9.4) : prévoyez de le demander (certificat + clé + chaîne) avant l'installation.

**Réseau**
- Ports **80** et **443** (TCP, et 443 UDP pour HTTP/3) ouverts vers Internet. Le port 80 sert à la validation Let's Encrypt et à la redirection vers HTTPS.
- Le port 22 (SSH) pour l'administration.
- **Accès sortant** vers `ghcr.io` (443) pour télécharger les images, au moins à l'installation et à chaque mise à jour. Un proxy ou un pare-feu sortant doit l'autoriser.
- Pour les scans, les sorties vers vos réseaux (voir §8) ; pour le SSO, vers `login.microsoftonline.com` / `accounts.google.com`.

**Logiciels**
- Docker Engine et le plugin Docker Compose **v2** (commande `docker compose`, pas `docker-compose`). Voir l'étape 3.

---

## 3. Préparer le serveur

Connectez-vous en SSH puis suivez ces étapes (exemple Ubuntu / Debian).

### 3.1 Mises à jour et utilisateur d'administration

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y unattended-upgrades ufw fail2ban curl
sudo dpkg-reconfigure -plow unattended-upgrades      # mises à jour de sécurité automatiques
```

Ne travaillez pas en `root` : créez un utilisateur dédié, autorisez votre clé SSH, puis désactivez la connexion SSH par mot de passe et par `root` (`PasswordAuthentication no` et `PermitRootLogin no` dans `/etc/ssh/sshd_config.d/`, puis `sudo systemctl reload ssh`). **Testez la connexion avec le nouvel utilisateur dans un second terminal avant de fermer la session.**

### 3.2 Pare-feu

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
sudo ufw status
```

> ⚠️ Docker ajoute ses propres règles `iptables` et **contourne UFW** pour les ports qu'il publie. C'est sans conséquence ici : seuls 80 et 443 sont publiés, et la base de données n'est publiée nulle part. **Ne publiez jamais de port supplémentaire** (ex. 3306) sans avoir compris ce point.

### 3.3 Installer Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"      # puis se déconnecter / reconnecter
docker --version && docker compose version
```

> Appartenir au groupe `docker` équivaut à disposer des droits `root` sur le serveur : ne l'accordez qu'aux administrateurs.

---

## 4. Installer NextHop

### 4.1 Récupérer les fichiers et se connecter au registre

Créez le dossier d'installation et placez-y les quatre fichiers livrés (`docker-compose.yml`, `Caddyfile`, `.env.example`, `backup.sh`) :

```bash
sudo mkdir -p /opt/nexthop && sudo chown "$USER": /opt/nexthop
cd /opt/nexthop && chmod 700 backup.sh
```

Connectez-vous ensuite au registre privé avec le **compte et le jeton en lecture seule** que l'éditeur vous a remis (le jeton n'a que le droit `read:packages` et se révoque à tout moment) :

```bash
docker login ghcr.io -u <compte-fourni>      # mot de passe = le jeton (collé, jamais écrit dans un fichier ni un historique)
```

> 🔐 Docker conserve ce jeton dans `~/.docker/config.json` de l'utilisateur. Une fois les images téléchargées (§4.3), vous pouvez lancer `docker logout ghcr.io` ; il faudra vous reconnecter pour les mises à jour. Ne partagez pas ce jeton : il est lié à votre installation.

### 4.2 Configurer l'environnement

```bash
cd /opt/nexthop
cp .env.example .env
chmod 600 .env
```

Générez des secrets robustes (l'hexadécimal évite tout problème de caractères spéciaux) :

```bash
echo "MARIADB_ROOT_PASSWORD=$(openssl rand -hex 24)"
echo "MARIADB_PASSWORD=$(openssl rand -hex 24)"
echo "APP_KEY=$(openssl rand -hex 32)"
echo "ADMIN_INITIAL_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=')"
```

Éditez ensuite `.env` (`nano .env`) et renseignez :

| Variable | À renseigner |
|---|---|
| `DOMAIN` | votre nom de domaine, ex. `nexthop.exemple.fr` |
| `ACME_EMAIL` | une adresse e-mail valide (alertes d'expiration Let's Encrypt) |
| `MARIADB_ROOT_PASSWORD`, `MARIADB_PASSWORD` | les valeurs générées ci-dessus |
| `APP_KEY` | la valeur générée ci-dessus — **à sauvegarder impérativement** (voir §7) |
| `ADMIN_INITIAL_PASSWORD` | mot de passe temporaire du premier compte (12 caractères minimum) |
| `ADMIN_INITIAL_EMAIL` | (facultatif) adresse du premier compte ; défaut `admin@domain.com` |

> 🔐 **Ne partagez jamais `.env`** (ni par e-mail, ni dans un dépôt Git). `APP_KEY` chiffre les sessions et les secrets enregistrés dans l'application (mot de passe SMTP, compte de service LDAP, secrets SSO). **Si vous la perdez ou la changez, ces secrets deviennent illisibles** et il faudra les ressaisir ; les sessions ouvertes sont invalidées.

### 4.3 Démarrer

```bash
cd /opt/nexthop
docker compose pull                       # télécharge les images (version fixée par NEXTHOP_VERSION, 1.0.0 par défaut)
docker compose up -d
```

Au premier démarrage, MariaDB s'initialise, puis l'API applique automatiquement les **migrations** et crée le **compte administrateur initial** (uniquement si la base est vide). Suivi :

```bash
docker compose ps                 # les trois services doivent être « Up » (backend et db « healthy »)
docker compose logs -f backend    # Ctrl+C pour quitter
docker compose logs -f web        # obtention du certificat HTTPS
```

Ouvrez `https://nexthop.exemple.fr` : la page de connexion s'affiche avec un certificat valide. Si le certificat n'est pas encore émis, patientez une minute ou consultez §10.

---

## 5. Première connexion et configuration

1. Connectez-vous avec `ADMIN_INITIAL_EMAIL` (ou `admin@domain.com`) et `ADMIN_INITIAL_PASSWORD`.
2. L'application impose immédiatement de **choisir un nouveau mot de passe** (12 caractères minimum) et, si vous avez gardé `admin@domain.com`, **une nouvelle adresse e-mail**. Toute l'API reste bloquée tant que ce changement n'est pas fait.
3. Vous pouvez ensuite retirer `ADMIN_INITIAL_PASSWORD` de votre historique shell et **le remplacer dans `.env` par une valeur sans importance** : il n'est utilisé qu'à la création du compte (et pour la réinitialisation d'urgence, §10).

**Activer la licence.** Dans **Administration › Licence & Modules**, l'**identifiant de cette installation** (un UUID) s'affiche en haut de la page. Communiquez-le à l'éditeur : il émet un fichier `.lic` lié à cette installation, que vous importez ensuite sur la même page. Une licence liée est refusée par toute autre installation. Sans licence, l'application fonctionne mais les modules optionnels et la connexion LDAP/SSO restent inactifs. Conservez le fichier `.lic` avec vos sauvegardes.

Configuration recommandée, dans **Administration** :

| Où | Pourquoi |
|---|---|
| **Utilisateurs / Groupes / Autorisations** | Créer des comptes nominatifs. Par défaut un utilisateur est en **lecture seule** ; les droits d'écriture viennent des groupes. Réservez le statut super-utilisateur à peu de personnes. |
| **Paramètres généraux › Paramètres e-mails** | Serveur SMTP (STARTTLS ou TLS ; l'authentification sans chiffrement est refusée). Le serveur doit être joignable depuis le VPS. |
| **Paramètres généraux › Connexion (LDAP / SSO)** | Connexion par annuaire, Microsoft Entra ID ou Google Workspace. |

**LDAP / SSO derrière ce déploiement**
- Dans les formulaires Microsoft et Google, l'**URL publique** est `https://nexthop.exemple.fr` (https obligatoire).
- L'**URI de redirection** à déclarer chez le fournisseur est affichée dans la page (`https://nexthop.exemple.fr/api/auth/sso/microsoft/callback`, ou `…/google/callback`).
- Depuis le VPS, l'API doit atteindre `login.microsoftonline.com` / `accounts.google.com` (sortie Internet, autorisée par défaut) et votre annuaire LDAP (port 636 ou 389 + STARTTLS). Un annuaire situé dans un réseau privé nécessite un accès réseau depuis le VPS (VPN site-à-site, WireGuard…).
- Testez avec le bouton « Tester la connexion » avant d'activer, et gardez toujours un compte local super-utilisateur en secours.

---

## 6. Exploitation courante

Toutes les commandes se lancent depuis `/opt/nexthop`.

```bash
docker compose ps                        # état des services
docker compose logs --tail 100 backend   # derniers journaux de l'API (idem : web, db)
docker compose restart backend           # redémarrer un service
docker compose stop                      # arrêter (les données sont conservées)
docker compose up -d                     # redémarrer
```

Les services redémarrent automatiquement (`restart: unless-stopped`) après un redémarrage du serveur ou un incident. Les journaux sont limités en taille (5 fichiers de 10 Mo par service).

### 6.1 Mettre à jour NextHop

L'éditeur vous annonce une nouvelle version (ex. `1.1.0`) et les éventuelles étapes particulières.

```bash
cd /opt/nexthop
./backup.sh                                          # 1. sauvegarde AVANT toute mise à jour
docker login ghcr.io -u <compte-fourni>              # 2. si vous vous étiez déconnecté
nano .env                                            # 3. NEXTHOP_VERSION=1.1.0 (le tag doit être le même pour backend et web)
docker compose pull && docker compose up -d          # 4. télécharge, redémarre ; les migrations s'appliquent seules
docker compose logs --tail 30 backend                # 5. vérifier : « Migrated » / « Already up to date », puis « started HTTP server »
docker image prune -f                                # 6. (facultatif) supprimer les anciennes images
```

La coupure est de quelques secondes (redémarrage de l'API). Les migrations sont **appliquées automatiquement mais jamais annulées automatiquement** : pour revenir en arrière après une mise à jour qui a modifié la base, remettez l'ancienne valeur de `NEXTHOP_VERSION` **et** restaurez la sauvegarde faite à l'étape 1 (§7.3). Utilisez toujours un numéro de version précis en production, pas `latest`.

#### Être prévenu des nouvelles versions

Dans **Administration › Mises à jour**, un super-utilisateur peut activer la vérification des nouvelles versions : NextHop lit alors de temps en temps le fichier de mises à jour publié par l'éditeur (adresse fournie avec votre livraison, éventuellement déjà pré-remplie par `NEXTHOP_UPDATE_URL` dans `.env`). Quand une version est disponible, un bandeau et une pastille préviennent les super-utilisateurs ; la page indique le **type** de mise à jour (correctif, mineure ou majeure), les alertes (sécurité, modification de la base de données, interruption prévue, changements pouvant affecter l'utilisation), les notes de version, permet de **télécharger une sauvegarde de la base**, et affiche les commandes ci-dessus, déjà complétées avec la bonne version. L'application ne se met pas à jour seule : ces commandes restent à lancer par un administrateur du serveur.

**Mise à jour en un clic (facultative).** Si l'**agent de mise à jour** est installé sur le serveur (`updater/install.sh`, voir `updater/README.md`), la page propose en plus un bouton *Mettre à jour maintenant* : l'agent sauvegarde la base, télécharge les images, relance NextHop et vérifie son démarrage, avec retour arrière automatique si la base n'a pas été modifiée. L'application elle-même n'a toujours aucun accès à Docker : elle ne fait que déposer une demande que l'agent revérifie (signature de l'éditeur, version proposée) avant d'agir.

La vérification est **désactivée par défaut** et c'est le seul appel sortant de l'application : elle n'envoie que la version installée, aucune donnée de votre base. Sans réseau sortant, ou si vous préférez, laissez-la désactivée : la procédure manuelle ci-dessus reste valable.

### 6.2 Mettre à jour les images de base (sécurité)

L'image `mariadb` reçoit des correctifs de sécurité ; ceux de Caddy et de Node sont **inclus dans les images NextHop** : ils arrivent avec chaque nouvelle version publiée par l'éditeur (demandez-lui une version régulièrement, et en cas d'alerte de sécurité). Une fois par mois environ :

```bash
cd /opt/nexthop
./backup.sh
docker compose pull db                   # nouvelle version de MariaDB (mêmes numéro majeur/mineur : 11.4)
docker compose up -d
```

### 6.3 Surveillance

- Le service `backend` a un contrôle de santé (`docker compose ps` affiche « healthy »). Surveillez `https://nexthop.exemple.fr/api/health` (réponse `{"status":"ok"}`) avec un service externe (UptimeRobot, Uptime Kuma…).
- Surveillez l'espace disque (`df -h`, `docker system df`) et l'expiration du certificat (renouvellement automatique par Caddy).

---

## 7. Sauvegardes et restauration

### 7.1 Que sauvegarder ?

| Élément | Importance | Comment |
|---|---|---|
| **Base de données** (sites, sous-réseaux, IP, utilisateurs, audit…) | critique | `./backup.sh` |
| **`.env`** (dont **`APP_KEY`**) | critique | copie chiffrée, hors du serveur (gestionnaire de mots de passe, coffre) |
| Fichier de **licence** `.lic` | important | à conserver avec les sauvegardes (l'éditeur peut aussi le réémettre) |
| Volume `caddy-data` (certificats) | facultatif | Caddy réémet les certificats ; utile seulement pour éviter les limites Let's Encrypt |

### 7.2 Sauvegarde

```bash
cd /opt/nexthop
./backup.sh                                     # → backups/ipam-AAAAMMJJTHHMMSSZ.sql.gz
BACKUP_DIR=/srv/sauvegardes BACKUP_KEEP=30 ./backup.sh
```

Le script produit un dump compressé, refuse un dump vide, et ne conserve que les N plus récents (14 par défaut). Automatisez-le (cron, tous les jours à 02:30) :

```bash
crontab -e
30 2 * * *  /opt/nexthop/backup.sh >> /var/log/nexthop-backup.log 2>&1
```

> ⚠️ Une sauvegarde qui reste **sur le même serveur** ne protège pas d'une perte du VPS. Copiez-les régulièrement ailleurs (autre serveur, stockage objet), de préférence **chiffrées** (`age`, `gpg`, `restic`, `borg`…), par exemple :
> `rsync -av /opt/nexthop/backups/ sauvegarde@autre-serveur:/sauvegardes/nexthop/`

### 7.3 Restauration

À faire sur un serveur où la pile est démarrée (`docker compose up -d`) avec le **même `APP_KEY`** que celui de la sauvegarde.

```bash
cd /opt/nexthop
docker compose stop web backend                       # plus d'écritures pendant la restauration
docker compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" \
  -e "DROP DATABASE IF EXISTS ipam; CREATE DATABASE ipam CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ipam.* TO ipam@\"%\";"'
gzip -dc backups/ipam-AAAAMMJJTHHMMSSZ.sql.gz | \
  docker compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" ipam'
docker compose start backend web
```

L'identifiant d'installation (et donc la licence) est stocké **dans la base** : restaurer une sauvegarde sur un nouveau serveur conserve la licence valide. Repartir d'une **base vide** génère un nouvel identifiant : la licence doit alors être réémise par l'éditeur.

Vérifiez ensuite la connexion et quelques données. **Faites un essai de restauration sur un serveur de test avant d'en avoir besoin.**

### 7.4 Reprendre des données depuis un environnement de développement

Faites un dump de la base de développement (`mariadb-dump`), restaurez-le comme ci-dessus, et **réutilisez le même `APP_KEY`** si vous voulez conserver les secrets déjà saisis (SMTP, LDAP, SSO) ; sinon ressaisissez-les dans l'interface.

### 7.5 Sauvegarde téléchargée depuis l'application (chiffrée)

La sauvegarde proposée par **Administration › Mises à jour** est **chiffrée** (AES-256-GCM) avec la phrase secrète choisie au téléchargement. NextHop ne la conserve pas : **sans elle, la sauvegarde est irrécupérable**. Notez-la dans un gestionnaire de mots de passe, copiez le fichier `.sql.gz.enc` hors du serveur, et supprimez-le de l'ordinateur qui l'a reçu une fois la mise à jour réussie.

Pour la restaurer, déchiffrez-la d'abord (la phrase est demandée au clavier ; le fichier produit n'apparaît qu'une fois **toute** la sauvegarde vérifiée, une sauvegarde modifiée ou tronquée est refusée) :

```bash
cd /opt/nexthop
docker compose run --rm --no-deps --user "$(id -u):$(id -g)" --entrypoint node -v "$PWD:/restore" backend \
  scripts/decrypt-backup.mjs /restore/nexthop-sauvegarde-AAAAMMJJTHHMMSSZ.sql.gz.enc /restore/sauvegarde.sql.gz
```

Puis restaurez `sauvegarde.sql.gz` exactement comme au § 7.3 (en remplaçant le fichier de `gzip -dc`). Le même script existe dans le dépôt (`backend/scripts/decrypt-backup.mjs`, Node.js 18+, aucune dépendance) pour déchiffrer sur un poste sans Docker. Pensez à supprimer le `.sql.gz` déchiffré après la restauration.

> Le téléchargement demande le **mot de passe local** du compte. Un super-utilisateur qui se connecte uniquement par LDAP/SSO n'en a pas de connu : définissez-lui-en un (Administration › Utilisateurs) avant d'en avoir besoin.

---

## 8. Scans réseau depuis Docker

Les scans (état, découverte ping / nmap / SNMP) partent **du conteneur `backend`**, donc du réseau du VPS :

- Ils n'atteignent que les réseaux **routables depuis le VPS**. Pour scanner un réseau d'entreprise privé, reliez le VPS à ce réseau (VPN WireGuard / IPsec sur l'hôte) : le conteneur passe par les routes de l'hôte.
- **Ping** : fonctionne (sockets ICMP non privilégiés). **nmap** : le conteneur ne s'exécute pas en root, nmap utilise donc des sondes TCP plutôt qu'ICMP/ARP ; les résultats sont moins complets qu'un scan ARP local. Pour la découverte, préférez le mode **ping**, ou **SNMP** (lecture de la table ARP d'un routeur / switch).
- **SNMP** : le trafic UDP sortant du conteneur est translaté (NAT) ; les réponses reviennent normalement. Autorisez l'IP du VPS côté équipements.
- La découverte de gros sous-réseaux est bornée par `SCAN_MAX_HOSTS` (1024 par défaut) et `SCAN_CONCURRENCY`, réglables dans `.env`.

Ne scannez que des réseaux qui vous appartiennent ou pour lesquels vous avez une autorisation écrite.

---

## 9. Sécurité

### 9.1 Ce que le déploiement met en place

- **HTTPS partout** : certificat Let's Encrypt automatique et renouvelé, redirection HTTP → HTTPS, HSTS, TLS moderne (Caddy).
- **Un seul point d'entrée** : seuls 80 / 443 sont publiés. L'API et la base ne sont pas joignables depuis Internet ; la base est de plus sur un réseau Docker **interne** (sans accès sortant).
- **Conteneurs durcis** : API non-root, systèmes de fichiers en lecture seule, toutes les capacités Linux retirées (sauf le strict nécessaire), `no-new-privileges`, journaux bornés.
- **En-têtes de sécurité** : CSP stricte pour l'interface, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- **IP réelle des clients** : l'API ne fait confiance à `X-Forwarded-For` que s'il vient du proxy Caddy ; un client ne peut donc pas usurper son IP pour contourner les limites de tentatives (5 échecs de connexion / 15 min, etc.).
- **Aucun secret dans les images** : tout passe par `.env` (droits 600). Les images ne contiennent pas le code source ; l'accès au registre se fait par un jeton en lecture seule, révocable par l'éditeur.
- **Pas de mot de passe connu** : en production, le compte initial exige un mot de passe fourni par vous (12 caractères minimum), à changer à la première connexion.
- Cookies de session `Secure`, `HttpOnly`, `SameSite=Strict` ; protection CSRF ; mots de passe hachés avec argon2id.

### 9.2 À faire de votre côté

- [ ] SSH par clé uniquement, `root` désactivé, pare-feu actif (§3), `fail2ban`, mises à jour automatiques.
- [ ] Sauvegardes **hors serveur**, chiffrées, et **testées** (§7). `APP_KEY` sauvegardée séparément.
- [ ] Mises à jour régulières : système (`apt`), images Docker (§6.2), application (§6.1).
- [ ] Comptes nominatifs, super-utilisateurs en petit nombre ; le compte initial remplacé et son mot de passe changé.
- [ ] Surveillance de disponibilité et de l'expiration des certificats.
- [ ] Ne jamais publier de port supplémentaire ; n'ajouter au groupe `docker` que des administrateurs de confiance.
- [ ] Le jeton du registre n'est ni partagé ni commité ; `docker logout ghcr.io` après l'installation si vous ne mettez pas à jour tout de suite.

### 9.3 Restreindre l'accès à certaines adresses (recommandé si possible)

Si l'application n'est utilisée que depuis votre entreprise / un VPN, limitez l'accès par IP dans `Caddyfile`, juste après la ligne `{$DOMAIN} {` :

```caddyfile
	@interdit not remote_ip 203.0.113.0/24 198.51.100.7
	respond @interdit "Accès refusé" 403
```

puis `docker compose restart web`. (Remplacez par vos plages ; `remote_ip` voit l'IP réelle du client, sans passer par un CDN.)

### 9.4 Utiliser une PKI interne au lieu de Let's Encrypt

Par défaut, Caddy obtient et renouvelle automatiquement un certificat public (Let's Encrypt). Si votre
organisation dispose de sa propre PKI (autorité de certification interne), deux options — **une seule
à la fois** :

**Option A — certificat déjà émis (la plus courante)**, quand votre PKI ne parle pas ACME (export
manuel, Microsoft ADCS, OpenSSL interne…) :

1. Placez le certificat (avec sa chaîne complète) et sa clé privée dans `./certs/` à la racine du
   dépôt (créé par vous, jamais commité — voir `.gitignore`), par exemple `certs/fullchain.pem` et
   `certs/privkey.pem`.
2. Dans `docker-compose.yml`, service `web`, décommentez `- ./certs:/certs:ro`.
3. Dans `Caddyfile`, décommentez `tls /certs/fullchain.pem /certs/privkey.pem` (bloc « PKI interne,
   option A »), sous la ligne `{$DOMAIN} {`.
4. `docker compose up -d web` (pas besoin de `DOMAIN`/`ACME_EMAIL` valides pour l'émission
   publique, mais ces variables restent requises par le fichier `.env`).

Caddy sert alors directement ce certificat et ne contacte plus Let's Encrypt pour ce domaine.
**Pensez au renouvellement** avant son expiration : remplacez les fichiers dans `certs/` puis
`docker compose restart web` (ou automatisez via une tâche cron côté hôte).

**Option B — PKI interne qui parle ACME** (step-ca, HashiCorp Vault PKI, ADCS avec le plugin ACME…) :
Caddy peut alors continuer à renouveler automatiquement, mais auprès de votre autorité au lieu de
Let's Encrypt.

1. Dans `Caddyfile`, bloc global (tout en haut), décommentez et adaptez `acme_ca` avec l'URL du
   répertoire ACME de votre autorité.
2. Si cette autorité n'est pas dans le magasin de confiance de l'image Caddy (cas courant pour une
   PKI interne), placez son certificat racine dans `./certs/ca-interne.pem`, montez `./certs:/certs:ro`
   comme pour l'option A, et décommentez `acme_ca_root /certs/ca-interne.pem`.
3. `docker compose up -d web`, puis `docker compose logs -f web` pour vérifier l'émission.

### 9.5 Limites connues

- Pas d'authentification multifacteur propre à NextHop (utilisez celle de votre fournisseur SSO).
- Une session déjà ouverte reste valable jusqu'à son expiration (2 h) ; la désactivation d'un compte, elle, est immédiate.
- Les dépendances de l'API (AdonisJS 6) signalent des alertes `npm audit` connues (voir `README.md`) ; leur correction passe par une migration vers AdonisJS 7.

### 9.6 Check-list de mise en production

Avant de déclarer l'installation en production, vérifiez chaque point :

- [ ] `.env` en droits **600**, secrets générés par vous (`openssl rand`), `APP_KEY` **sauvegardée hors du serveur**.
- [ ] Le certificat HTTPS est valide dans le navigateur (`curl -I https://DOMAINE` répond sans erreur) et HSTS est présent.
- [ ] `docker compose ps` : `db` et `backend` « healthy », `web` « Up » ; seuls 80 et 443 sont publiés (`docker compose ps`, `ss -tlnp`) — **jamais 3306 ni 3333**.
- [ ] Le compte initial a été remplacé (nouvel e-mail et mot de passe) ; `ADMIN_INITIAL_PASSWORD` du `.env` remplacé par une valeur sans importance ; des comptes nominatifs existent.
- [ ] La **licence** est importée et affichée « Valide » dans Administration › Licence & Modules.
- [ ] SMTP testé (e-mail de test) ; LDAP/SSO testé avec « Tester la connexion », avec un compte local super-utilisateur gardé en secours.
- [ ] Une **sauvegarde** a été faite, copiée **hors du serveur**, et une **restauration** a été essayée sur un serveur de test.
- [ ] Cron de sauvegarde en place (§7.2), surveillance de `/api/health` et de l'expiration du certificat.
- [ ] SSH par clé, `root` désactivé, UFW + `fail2ban`, mises à jour automatiques (§3).
- [ ] L'accès par IP est restreint si l'application n'est utilisée que depuis le réseau du client (§9.3).

---

### 9.7 Collecte automatique des configurations (module Exploitation, facultatif)

Le module Exploitation peut lire lui-même la configuration des équipements (Administration › Exploitation › Collecte des configurations) et créer un changement dans le journal quand il détecte l'ajout ou la modification d'une interface VLAN de niveau 3, la modification d'un trunk 802.1Q ou l'ajout d'une règle de pare-feu.

- **Flux réseau** : le conteneur `backend` doit pouvoir joindre les équipements en **SSH (22)** ou, pour un FortiGate, en **HTTPS (443)** (API REST). Ouvrez ces flux depuis le serveur NextHop uniquement. Aucune variable d'environnement supplémentaire.
- **Comptes en lecture seule** : créez sur chaque équipement un compte dédié à NextHop, limité à la lecture de la configuration (FortiGate : administrateur API avec profil lecture seule). NextHop enregistre ce secret **chiffré** (clé `APP_KEY`) ; sauvegardez donc `.env` comme indiqué plus haut.
- **Empreinte** : avant la première connexion, un super-utilisateur compare et **approuve** l'empreinte du serveur SSH / du certificat. Une empreinte différente interrompt la collecte (équipement remplacé… ou usurpation) jusqu'à nouvelle approbation.
- **Adresses refusées** : boucle locale, lien local (dont le service de métadonnées des clouds), multidiffusion et adresses réservées ; les réseaux privés sont permis.
- NextHop ne conserve **jamais la configuration brute** : seulement un modèle réduit (VLAN L3, trunks, règles) dont les extraits sont expurgés des mots de passe, clés et communautés SNMP.

## 10. Dépannage

| Symptôme | Cause probable | Que faire |
|---|---|---|
| `docker compose up` s'arrête sur « définir XXX dans .env » | variable obligatoire manquante | compléter `.env` |
| Le navigateur affiche une erreur de certificat | DNS pas encore propagé, ports 80/443 fermés, ou certificat en cours d'émission | `dig +short nexthop.exemple.fr` doit renvoyer l'IP du VPS ; vérifier UFW et le pare-feu du fournisseur ; `docker compose logs web` |
| Caddy : « too many certificates » / limite Let's Encrypt | trop de tentatives récentes | attendre (limite horaire / hebdomadaire) ; ne pas supprimer le volume `caddy-data` inutilement |
| Erreur 502 / « Bad Gateway » | l'API n'est pas prête ou a planté | `docker compose ps` et `docker compose logs --tail 100 backend` |
| `backend` redémarre en boucle : « ADMIN_INITIAL_PASSWORD est obligatoire » | base vide et variable absente ou trop courte | renseigner `ADMIN_INITIAL_PASSWORD` (≥ 12 caractères) dans `.env`, puis `docker compose up -d` |
| `backend` : « Access denied for user 'ipam' » | `MARIADB_PASSWORD` modifié **après** le premier démarrage (MariaDB ne relit ces variables qu'à l'initialisation de `data/mariadb`) | remettre l'ancien mot de passe, ou : `docker compose exec db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" -e "ALTER USER ipam@\"%\" IDENTIFIED BY \"NOUVEAU\""'` avec la même valeur dans `.env` |
| Connexion impossible / « Jeton CSRF invalide » | accès en HTTP ou par une autre adresse que `DOMAIN` | utiliser l'URL `https://DOMAIN` ; vider les cookies du site |
| Secrets SMTP / LDAP / SSO « illisibles » | `APP_KEY` modifiée | remettre l'ancienne clé, sinon ressaisir les secrets dans l'interface |
| Trop de tentatives de connexion (429) | limite anti-force brute atteinte | attendre 30 min, ou redémarrer l'API : `docker compose restart backend` (compteurs en base : `docker compose exec db …`) |
| Un scan nmap trouve peu d'hôtes | nmap sans privilèges (sondes TCP) | utiliser le scan **ping** ou **SNMP** (§8) |
| `docker compose pull` : « denied » / « unauthorized » | jeton absent, expiré, ou compte non autorisé sur les paquets | `docker login ghcr.io -u <compte>` avec le jeton `read:packages` ; sinon demander à l'éditeur de vérifier l'accès |
| `exec format error` au démarrage d'un conteneur | serveur non x86_64 (images amd64 uniquement) | utiliser un serveur amd64 |
| Licence refusée : « émise pour une autre installation » | licence émise pour un autre identifiant (base recréée, autre serveur) | communiquer à l'éditeur l'identifiant affiché dans Licence & Modules pour obtenir une licence réémise |
| `backend` : « Module de licence protégé introuvable » | image incomplète ou modifiée | `docker compose pull` puis `docker compose up -d` ; ne pas modifier le contenu des images |
| Manque d'espace disque | images / journaux / sauvegardes | `docker system df`, `docker image prune -f`, réduire `BACKUP_KEEP` |

### Mot de passe du super-utilisateur perdu

Depuis le serveur (accès `docker`), la commande suivante remet **le premier super-utilisateur** aux identifiants `ADMIN_INITIAL_EMAIL` / `ADMIN_INITIAL_PASSWORD` du `.env` (avec changement obligatoire à la prochaine connexion) :

```bash
cd /opt/nexthop
docker compose exec -e ADMIN_RESET=1 backend node ace db:seed --files database/seeders/admin_reset_seeder.js
```

Choisissez d'abord un nouveau `ADMIN_INITIAL_PASSWORD` dans `.env` puis `docker compose up -d backend` pour qu'il soit pris en compte. Elle n'est jamais exécutée automatiquement : sans `ADMIN_RESET=1`, le script ne fait rien.

### Commandes utiles

```bash
docker compose exec db sh -c 'mariadb -uipam -p"$MARIADB_PASSWORD" ipam'   # console SQL (lecture / diagnostic)
docker compose exec backend sh                                              # shell dans l'API
docker compose config                                                       # configuration finale interprétée
curl -I https://nexthop.exemple.fr                                             # en-têtes de sécurité
```

---

## 11. Référence des variables

Fichier `.env` :

| Variable | Obligatoire | Description |
|---|:-:|---|
| `DOMAIN` | ✔ | nom de domaine public (certificat HTTPS) |
| `ACME_EMAIL` | ✔ | e-mail de contact Let's Encrypt |
| `MARIADB_ROOT_PASSWORD` | ✔ | mot de passe root de MariaDB (sauvegardes, maintenance) |
| `MARIADB_PASSWORD` | ✔ | mot de passe de l'utilisateur applicatif `ipam` (droits limités à sa base) |
| `APP_KEY` | ✔ | clé de chiffrement de l'application (`openssl rand -hex 32`) — **à sauvegarder** |
| `ADMIN_INITIAL_PASSWORD` | ✔ | mot de passe temporaire du compte initial (≥ 12 caractères) |
| `ADMIN_INITIAL_EMAIL` | | e-mail du compte initial (défaut `admin@domain.com`) |
| `NEXTHOP_VERSION` | | version des images NextHop (défaut `1.0.0`) ; à fixer sur un numéro précis en production |
| `LOG_LEVEL` | | `info` (défaut), `warn`, `debug`… |
| `SCAN_MAX_HOSTS` | | nombre maximal d'hôtes par scan (défaut 1024) |
| `SCAN_CONCURRENCY` | | sondes simultanées (défaut 32) |
| `HTTP_PORT`, `HTTPS_PORT` | | ports publiés sur l'hôte (80 / 443) — à ne changer que pour un essai local |

Variables gérées par `docker-compose.yml` (à ne pas modifier sans raison) : `NODE_ENV=production`, `SESSION_DRIVER=cookie`, `LIMITER_STORE=database`, `TRUSTED_PROXIES` (proxys autorisés à fournir `X-Forwarded-For`), `DB_*`.

**Essai en local** (sans domaine) : dans `.env`, mettre `DOMAIN=localhost`, `HTTP_PORT=8080`, `HTTPS_PORT=8443`, puis ouvrir `https://localhost:8443` (Caddy émet un certificat local que le navigateur signalera comme non fiable).

---

## 12. Désinstallation

```bash
cd /opt/nexthop
docker compose down          # arrête et supprime les conteneurs ; data/mariadb et les volumes caddy-* sont conservés
docker compose down -v       # supprime aussi les volumes caddy-* (certificats) ; data/mariadb n'est PAS touché (ce
                              # n'est pas un volume Docker, voir §1) : à supprimer vous-même si voulu (rm -rf data/mariadb)
```

Faites une sauvegarde (§7.2) avant toute suppression de données.

## 13. Livraison chez un client : qui fait quoi

Cette section décrit une livraison de bout en bout. Deux rôles :

| Rôle | Qui | Ce qu'il fait |
|---|---|---|
| **Éditeur** | vous : publie les images, émet les licences, **installe NextHop chez le client** | §13.1 (publier), puis les phases A, C, D et E du §13.2 |
| **Client** | l'organisation qui héberge et utilise NextHop | fournit le serveur et les accès (phase B), valide l'installation, puis exploite (phase D) |

Chaque étape du §13.2 porte l'étiquette **[ÉDITEUR]** ou **[CLIENT]**. On ne livre **jamais** le dépôt : uniquement des images Docker tirées d'un registre privé (GitHub Container Registry, `ghcr.io/vincent-peron/`).

### 13.1 Publier une version **[ÉDITEUR]** (en `linux/amd64`)

**Chemin normal : automatique.** Rédigez les notes de version (`node tools/release/new-release.mjs X.Y.Z`, fichier `releases/X.Y.Z.md`), fusionnez dans `main`, puis posez le tag :

```bash
git tag vX.Y.Z && git push origin vX.Y.Z
```

La chaîne `.github/workflows/release.yml` construit et publie les images (numéro de version posé dans l'image), puis signe et publie le fichier de mises à jour que voient les clients dans Administration › Mises à jour. Un seul clic de votre part : l'approbation de l'environnement `release`. Mise en place et détails : `tools/release/README.md`.

**Secours : manuel, depuis votre poste.** Le numéro de version doit être passé à la construction (`--build-arg APP_VERSION=X.Y.Z`), faute de quoi l'installation se croit « de développement » et ne reçoit aucune notification :

```bash
gh auth refresh -h github.com -s write:packages      # une seule fois
gh auth token | docker login ghcr.io -u Vincent-PERON --password-stdin
docker build --platform linux/amd64 --build-arg APP_VERSION=X.Y.Z -t ghcr.io/vincent-peron/nexthop-backend:X.Y.Z ./backend
docker build --platform linux/amd64 -t ghcr.io/vincent-peron/nexthop-web:X.Y.Z ./frontend
docker push ghcr.io/vincent-peron/nexthop-backend:X.Y.Z && docker push ghcr.io/vincent-peron/nexthop-web:X.Y.Z
```

- Poussez toujours un tag précis ; avec zsh, écrivez `${r}` avec accolades dans les boucles (`$r:latest` est interprété comme un modificateur).
- Les paquets sont privés par défaut. Vérifiez après chaque premier push qu'un accès **anonyme** est refusé (HTTP 401/403/404, jamais 200) :

```bash
T=$(curl -s "https://ghcr.io/token?scope=repository:vincent-peron/nexthop-backend:pull" | node -pe "JSON.parse(require('fs').readFileSync(0)).token")
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $T" -H "Accept: application/vnd.oci.image.index.v1+json" https://ghcr.io/v2/vincent-peron/nexthop-backend/manifests/X.Y.Z
```

- N'ajoutez **pas** l'étiquette `org.opencontainers.image.source` aux images : elle lie le paquet au dépôt de code et peut lui faire hériter ses accès.
- Le bytecode de licence dépend de la version de Node et de l'architecture : ne construisez pas pour une autre architecture sans refaire la vérification. `docker-compose.client.yml` référence `${NEXTHOP_VERSION:-1.0.0}` : la valeur par défaut est mise à jour par `new-release.mjs` ; en publication manuelle, pensez à la changer.

### 13.2 Mise en place chez un client, étape par étape

#### Phase A — Préparer la livraison **[ÉDITEUR, depuis votre poste, avant de vous déplacer]**

1. **Contrat.** Faites signer le contrat de licence (interdiction de rétro-ingénierie, de copie et de redistribution) **avant** toute livraison.
2. **Compte de registre du client.** Créez un compte GitHub **dédié à ce client** (un par client : c'est ce qui permet de lui retirer l'accès seul). Ajoutez-le en **lecture** sur les deux paquets : github.com › Packages › `nexthop-backend` puis `nexthop-web` › Package settings › Manage access.
3. **Jeton du client.** Connecté à ce compte, créez un jeton (classic) avec le **seul** scope `read:packages` et une **expiration** (par exemple un an, alignée sur la licence). Gardez compte et jeton dans votre gestionnaire de mots de passe : ils sont à vous tant que vous ne les remettez pas (phase D).
4. **Dossier de livraison.** (L'agent de mise à jour facultatif, dossier `updater/`, s'installe à part à la phase D : `updater/install.sh`.) Rassemblez, sur une clé de confiance ou dans un transfert chiffré, **quatre fichiers et rien d'autre** : `docker-compose.client.yml` **renommé** `docker-compose.yml`, `Caddyfile`, `.env.example`, `backup.sh`. Aucun secret, aucun `.env` rempli, aucun code source.
5. **Outil de licence.** Gardez `nexthop-license-tool` (clé privée comprise) sur **votre** poste : il ne va jamais chez le client.

#### Phase B — Prérequis à obtenir du client **[CLIENT, avant l'intervention]**

Envoyez cette liste au client et ne vous déplacez que lorsque tout est prêt :

- [ ] Un serveur ou une VM Linux **x86_64 (amd64)** : Ubuntu 22.04/24.04 ou Debian 12, 2 vCPU, 2 Go de RAM, 20 Go de disque, **à jour**.
- [ ] Un **accès SSH** pour l'éditeur (compte nominatif avec `sudo`, idéalement par clé), valable pendant l'intervention.
- [ ] Un **nom de domaine** (ex. `nexthop.client.fr`) dont le DNS pointe vers ce serveur.
- [ ] Pour un serveur **sans accès depuis Internet** : un **certificat de la PKI interne** du client (certificat + chaîne + clé privée, §9.4). Sinon : ports 80 et 443 ouverts depuis Internet (Let's Encrypt, §2).
- [ ] Le pare-feu du client autorise la **sortie** vers `ghcr.io` (443), et vers les réseaux à scanner, le SMTP et l'annuaire LDAP/SSO si utilisés.
- [ ] Un **interlocuteur administrateur** du client, présent à l'installation : il choisira lui-même son mot de passe et recevra les secrets (phase D).
- [ ] Si utilisés : paramètres SMTP, LDAP ou SSO du client (serveur, compte de service, URL publique).

#### Phase C — Installation sur site **[ÉDITEUR, avec l'administrateur du client]**

1. **Sécuriser le serveur** (§3) : SSH par clé uniquement, `root` désactivé, UFW (22, 80, 443), `fail2ban`, mises à jour automatiques, installation de Docker.
2. **Copier le dossier de livraison** dans `/opt/nexthop` (§4.1).
3. **Se connecter au registre** avec le compte et le jeton du client (étapes A2-A3) :
   `docker login ghcr.io -u <compte-du-client>`, mot de passe = le jeton, **collé** (jamais écrit dans un fichier ni une commande).
4. **Générer les secrets sur le serveur** (§4.2) : `MARIADB_ROOT_PASSWORD`, `MARIADB_PASSWORD`, `APP_KEY`, `ADMIN_INITIAL_PASSWORD`, avec `openssl rand`. Renseignez `DOMAIN`, `ACME_EMAIL` (adresse du client), `ADMIN_INITIAL_EMAIL` (adresse de l'administrateur du client), et `NEXTHOP_VERSION` sur un **numéro précis** (jamais `latest`). `chmod 600 .env`. **Ne copiez pas ces secrets sur votre poste.**
5. **HTTPS** : Let's Encrypt par défaut, ou PKI interne (§9.4).
6. **Démarrer** : `docker compose pull && docker compose up -d`, puis `docker compose ps` : `db` et `backend` « healthy » (§4.3).
7. **Première connexion** (§5) : l'**administrateur du client** se connecte avec `ADMIN_INITIAL_EMAIL` et `ADMIN_INITIAL_PASSWORD`, et **choisit lui-même** son nouveau mot de passe. L'éditeur ne doit jamais connaître le mot de passe définitif.
8. **Licence** :
   - l'administrateur du client ouvre Administration › Licence & Modules et vous lit l'**identifiant d'installation** (UUID) ;
   - **[ÉDITEUR, sur votre poste]** vous émettez la licence : `node generate-license.mjs --customer "Nom du client" --features modules,ldap_sso --instance <identifiant> --key license-private-key.pem --out client.lic` ;
   - vous transmettez le `.lic` par un canal sûr, et l'administrateur du client l'**importe** dans la même page. Elle doit s'afficher « Valide ».
9. **Configuration** (§5) : comptes nominatifs, SMTP (e-mail de test), LDAP/SSO (« Tester la connexion », avec un compte local super-utilisateur gardé en secours).
10. **Sauvegarde** : lancez `./backup.sh`, copiez la sauvegarde **hors du serveur**, et mettez le cron en place (§7.2). Essayez une restauration sur un serveur de test.
11. **Recette** : parcourez ensemble la check-list §9.6.

#### Phase D — Remise et retrait de l'éditeur **[ÉDITEUR remet, CLIENT reçoit]**

Le client devient responsable de l'exploitation. Avant de partir :

1. **[ÉDITEUR → CLIENT]** Remettez à l'administrateur du client, **en main propre ou via son gestionnaire de mots de passe**, jamais par e-mail :
   - le contenu du fichier `.env` — **surtout `APP_KEY`**, sans laquelle les secrets SMTP/LDAP/SSO enregistrés sont perdus. Faites-le copier par l'administrateur du client **directement depuis le serveur** dans son gestionnaire de mots de passe : ces secrets ne passent pas par votre poste ;
   - le fichier `.lic` ;
   - le compte GitHub du client et son jeton `read:packages` (nécessaires aux mises à jour), avec sa date d'expiration.
2. **[CLIENT]** Il vérifie qu'il peut se connecter, qu'il a bien reçu ces éléments, et qu'il comprend §6 (mises à jour), §7 (sauvegardes, restauration) et §10 (dépannage).
3. **[ÉDITEUR]** Retirez votre propre accès : supprimez votre clé et votre compte SSH du serveur (sauf contrat de support prévoyant un accès distant, alors documenté), videz l'historique shell de la session, et `docker logout ghcr.io` si vous ne laissez pas le client faire ses mises à jour.
4. **[ÉDITEUR]** Conservez de votre côté : le numéro de version installé, la date d'expiration de la licence, l'identifiant d'installation, et la date d'expiration du jeton du client.

#### Phase E — Suivi **[ÉDITEUR et CLIENT]**

| Quand | Qui | Action |
|---|---|---|
| Nouvelle version | **ÉDITEUR** publie (§13.1) et prévient le client | **CLIENT** (ou l'éditeur sous contrat) met à jour (§6.1) : sauvegarde, `NEXTHOP_VERSION`, `docker compose pull && docker compose up -d` |
| Alerte de sécurité | **ÉDITEUR** publie une version corrigée | **CLIENT** met à jour sans attendre |
| Licence bientôt expirée (un an) | **ÉDITEUR** émet la nouvelle licence (même `--instance`) | **CLIENT** l'importe dans Licence & Modules |
| Jeton du registre bientôt expiré | **ÉDITEUR** en crée un nouveau sur le compte du client | **CLIENT** refait `docker login ghcr.io` |
| Perte de la base (donc de l'identifiant) | **ÉDITEUR** réémet la licence avec le nouvel identifiant | **CLIENT** l'importe |
| Fin de contrat ou fuite du jeton | **ÉDITEUR** retire le compte du client des deux paquets (Manage access) | **CLIENT** ne peut plus télécharger de nouvelles images |
