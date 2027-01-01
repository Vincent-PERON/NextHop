<div align="center">

<img src="frontend/public/icon-512.png" width="110" alt="NextHop" />

# NextHop

### L'IPAM & DCIM auto-hébergé pour les équipes réseau

Adresses IP · VLAN · baies et équipements · scans réseau · droits fins · audit complet<br />
**Vos données réseau ne quittent jamais votre infrastructure.**

**📖 [Mise en production](deploiment.md)** ·
**📡 [Scans réseau](scans.md)** ·
**🐛 [Signaler un bug](https://github.com/cyber-one-fr/NextHop/issues)** ·
**🤝 [Contribuer](#contribuer)**

<br />

[![Licence](https://img.shields.io/badge/licence-AGPL--3.0--or--later-24c8ff?style=for-the-badge&labelColor=0f2740)](LICENSE)
[![Gratuit](https://img.shields.io/badge/gratuit-100_%25-3fb950?style=for-the-badge&labelColor=0f2740)](#licence)
[![AdonisJS](https://img.shields.io/badge/AdonisJS-6-24c8ff?style=for-the-badge&labelColor=0f2740&logo=adonisjs&logoColor=white)](https://adonisjs.com/)
[![Vue](https://img.shields.io/badge/Vue-3-24c8ff?style=for-the-badge&labelColor=0f2740&logo=vuedotjs&logoColor=white)](https://vuejs.org/)
[![MariaDB](https://img.shields.io/badge/MariaDB-11.4-24c8ff?style=for-the-badge&labelColor=0f2740&logo=mariadb&logoColor=white)](https://mariadb.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-24c8ff?style=for-the-badge&labelColor=0f2740&logo=docker&logoColor=white)](#essayer-lapplication-docker-en-local)

</div>

---

## Sommaire

- [À propos](#à-propos)
- [À qui s'adresse NextHop](#à-qui-sadresse-nexthop)
- [Sécurité](#sécurité)
- [Fonctionnalités](#fonctionnalités)
- [Démarrer](#démarrer)
- [Documentation](#documentation)
- [Communauté](#communauté)
- [Licence](#licence)

---

## À propos

**NextHop est une plateforme IPAM & DCIM libre que vous hébergez vous-même.** Pas de compte à créer, pas de service tiers qui
détient votre cartographie réseau : une application web sur votre serveur, qui gère l'adressage IP (sites, sous-réseaux,
adresses, VLAN) et l'infrastructure physique (baies, équipements, circuits PABX et liaisons fibre), avec des droits fins par
groupe et un journal d'audit de chaque modification.

Les baies et les équipements s'inspirent de NetBox ; les sous-réseaux, les adresses IP et la recherche globale s'inspirent de
phpIPAM, dont une base existante peut être importée directement. Il se déploie avec Docker Compose : **Caddy** (HTTPS
automatique) + API + **MariaDB**.

NextHop est **entièrement gratuit** : aucune licence à acheter, aucune clé à activer, toutes les fonctions (dont la connexion
LDAP / SSO et les modules optionnels) sont disponibles dès l'installation.

<div align="center">
  <img src="docs/_media/tableau-de-bord.png" width="820" alt="Tableau de bord de NextHop" />
</div>

<details>
<summary><b>📸 Plus de captures</b></summary>
<br />

*Les captures utilisent des données fictives.*

**Un sous-réseau et ses adresses**

<img src="docs/_media/sous-reseau.png" width="820" alt="Détail d'un sous-réseau" />

**Découverte réseau et ajout automatique des hôtes**

<img src="docs/_media/scan-decouverte.png" width="420" alt="Fenêtre de découverte" />
<img src="docs/_media/scan-resultat.png" width="420" alt="Résultat d'un scan avec ajout automatique" />

**Baies et équipements**

<img src="docs/_media/baie-elevation.png" width="420" alt="Vue élévation d'une baie" />

**Recherche globale**

<img src="docs/_media/recherche.png" width="820" alt="Recherche globale" />

**Droits et autorisations**

<img src="docs/_media/autorisations.png" width="820" alt="Édition d'une autorisation" />

</details>

---

## À qui s'adresse NextHop

<table>
<tr>
<td width="33%" valign="top">

### 🏠 Petites structures & homelab

***Un IPAM sérieux, sans usine à gaz.***

- Tourne sur un petit serveur ou une VM
- Import direct depuis phpIPAM, import / export Excel
- Calculateur de masque et recherche de constructeur MAC intégrés
- Gratuit, sans inscription

</td>
<td width="33%" valign="top">

### 🛠️ Équipes réseau & exploitation

***Sachez ce qui est branché, où, et depuis quand.***

- Sous-réseaux sans chevauchement, VLAN, champs personnalisés
- Scans de découverte qui alimentent l'IPAM tout seuls
- Baies en élévation, rondes d'inspection sur mobile
- Journal des changements et incidents réseau

</td>
<td width="33%" valign="top">

### 🏛️ Entreprises multi-sites

***Des droits précis et une trace de tout.***

- Autorisations par groupe, limitables à un site ou un VLAN
- LDAP / Active Directory, Microsoft Entra ID, Google Workspace
- Journal d'audit avec l'avant / après de chaque changement
- Scans réservés à des rôles, avec protection anti-flood

</td>
</tr>
</table>

---

## Sécurité

### Lecture seule par défaut, droits donnés au cas par cas

Tout utilisateur peut **consulter** ; les droits d'écriture viennent d'**autorisations** attribuées à des groupes (types d'objets ×
actions), avec des contraintes facultatives (par exemple un seul site). Les droits sont vérifiés **côté serveur** à chaque
requête, et écrire hors de son périmètre est refusé.

- **HTTPS partout** : certificat automatique (Let's Encrypt ou PKI interne), HSTS, TLS moderne, en-têtes de sécurité
- **Sessions et mots de passe** : cookies `Secure` / `HttpOnly` / `SameSite=Strict`, protection CSRF, mots de passe hachés (argon2id), limitation des tentatives de connexion
- **Secrets chiffrés au repos** (clé `APP_KEY`) : SMTP, compte de service LDAP, secrets SSO, communautés et clés SNMP, jamais renvoyés par l'API
- **Conteneurs durcis** : API non-root, systèmes de fichiers en lecture seule, capacités Linux retirées, base de données sur un réseau Docker interne
- **Scans encadrés** : réservés à des rôles, plafonds de lancement anti-flood appliqués avant d'envoyer le moindre paquet (voir [scans.md](scans.md))
- **Traçabilité** : journal d'audit des connexions et de chaque création, modification ou suppression, secrets masqués

Le détail et la check-list de mise en production : [deploiment.md](deploiment.md#9-sécurité).

**Vous avez trouvé une faille ?** Ne la publiez pas dans une issue publique : utilisez le signalement privé de vulnérabilité de
GitHub (onglet *Security* du dépôt).

---

## Fonctionnalités

<details>
<summary><b>🌐 Adressage IP</b></summary>
<br />

- **Sites** et groupes de sites, **sous-réseaux** IPv4 et IPv6 sans chevauchement, **VLAN** (802.1Q)
- **Adresses IP** : état (actif, réservé, hors ligne, DHCP), nom d'hôte, MAC, propriétaire, note, dernière détection, **champs personnalisés**
- Cartes d'utilisation, **première IP libre**, carte des adresses d'un sous-réseau, changelog par sous-réseau
- **Import / export Excel** par sous-réseau, **import direct depuis phpIPAM** (module)
- **SDA** et numérotation téléphonique (module)

</details>

<details>
<summary><b>📡 Scans réseau</b></summary>
<br />

- **Scan d'état** (ping des adresses enregistrées) et **découverte** par ping, nmap, SNMP (table ARP) ou **ping + ARP SNMP**
- **Ajout automatique** des hôtes détectés (IP, MAC, nom) et complément des MAC / noms manquants, sans jamais écraser une valeur saisie
- Sous-réseaux routés (interface VLAN sur un pare-feu ou un cœur de réseau) : équipements de découverte **SNMP v1 / v2c / v3**
- **Rôles dédiés** (`scan` pour le ping, `scan_advanced` pour nmap et SNMP) et **protection anti-flood**

Tout est détaillé dans **[scans.md](scans.md)**.

</details>

<details>
<summary><b>🗄️ Baies et équipements</b></summary>
<br />

- **Élévation** avant / arrière : placement par clic, repositionnement par glisser-déposer, détection des collisions, réservations d'unités
- **Photos** de baies, catalogue d'équipements (types, fabricants, rôles), équipements pleine profondeur
- **Export de la baie** en PNG, JPEG, SVG ou PDF, avec les coordonnées de la société en en-tête

</details>

<details>
<summary><b>⚡ Circuits et téléphonie (modules)</b></summary>
<br />

- **Liaisons fibre** et **équipements PABX** avec leur chemin de câblage (baie, port, connecteur, type de fibre)
- Retrouvables par la recherche globale, soumis aux mêmes droits que le reste

</details>

<details>
<summary><b>📋 Ronde des baies (module)</b></summary>
<br />

- **Checklist** configurable, **planning** par site, rondes générées automatiquement
- **Saisie sur mobile, y compris hors ligne**, avec synchronisation au retour du réseau
- Photos par baie, **compte-rendu PDF** envoyé par e-mail, annulation d'une ronde avec un droit dédié

</details>

<details>
<summary><b>🛠️ Exploitation (module)</b></summary>
<br />

- **Registre des modifications réseau** : changements (commandes, configurations avant / après, retour arrière obligatoire) et **incidents** avec chronologie
- **Collecte automatique des configurations** (FortiGate par API ; Cisco IOS, HPE, Extreme EXOS / VOSS, Ubiquiti EdgeSwitch par SSH) qui crée elle-même un changement quand elle détecte une interface VLAN de niveau 3, un trunk ou une règle de pare-feu ajoutés ou modifiés
- Comptes en lecture seule, **empreinte** du serveur approuvée avant toute authentification, aucune configuration brute conservée

</details>

<details>
<summary><b>🔎 Recherche et outils</b></summary>
<br />

- **Recherche globale** : adresse IP (exacte, préfixe ou bloc CIDR), nom d'hôte, MAC, VLAN, site, baie, équipement, circuit, avec **export CSV**
- **Calculateur de masque** et **recherche de constructeur par adresse MAC** (registre embarqué, sans appel sortant)

</details>

<details>
<summary><b>🪪 Comptes, droits et audit</b></summary>
<br />

- Utilisateurs, **groupes** et **autorisations** granulaires
- Connexion locale, **LDAP / Active Directory**, **Microsoft Entra ID**, **Google Workspace** (avec un compte local de secours)
- **Journal d'audit** filtrable, envoi d'e-mails (SMTP avec STARTTLS ou TLS), thème clair et sombre

</details>

---

## Démarrer

### Prérequis

| | |
|---|---|
| **Serveur** | Linux x86_64 ; 2 vCPU, 2 Go de RAM et 20 Go de disque suffisent pour démarrer |
| **Logiciels** | Git, Docker Engine et le plugin Docker Compose **v2** |
| **Production** | un nom de domaine pointant vers le serveur (Let's Encrypt) ou un certificat de votre PKI interne |

### Essayer l'application (Docker, en local)

Fait tourner toute la pile (interface, API, base) en local, sans nom de domaine ni certificat public.

```bash
git clone https://github.com/cyber-one-fr/NextHop.git && cd NextHop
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

### Mise en production

Prérequis, durcissement du serveur, certificats HTTPS et PKI interne, reverse proxy externe (BunkerWeb, Nginx, Apache), pare-feu, sauvegardes, restauration et dépannage :
**[deploiment.md](deploiment.md)**.

### Première connexion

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
- **Modules** : activez les modules optionnels dont vous avez besoin (voir ci-dessous).

**Mot de passe du super-utilisateur perdu.** Choisissez un nouveau `ADMIN_INITIAL_PASSWORD` dans `.env`, prenez-le en compte
(`docker compose up -d backend`), puis, depuis le serveur :

```bash
docker compose exec -e ADMIN_RESET=1 backend node ace db:seed --files database/seeders/admin_reset_seeder.js
```

Le premier super-utilisateur retrouve alors les identifiants du `.env`, avec changement obligatoire à la prochaine connexion. Sans
`ADMIN_RESET=1`, la commande ne fait rien.

### Modules optionnels

Certaines fonctions sont des modules, désactivés par défaut et activables par un super-utilisateur dans
**Administration › Modules** : équipements PABX (avec SDA), liaisons fibre, import phpIPAM, ronde des baies, exploitation
(registre des modifications réseau). Ils sont tous gratuits : l'interrupteur sert seulement à masquer ce dont vous n'avez pas
besoin. Un module désactivé disparaît du menu et est refusé côté serveur.

### Mettre à jour

NextHop s'installe depuis son code source : les images Docker sont construites sur votre machine. Pour passer à une nouvelle
version, **sauvegardez la base** (`./backup.sh`), puis :

```bash
git pull --ff-only
docker compose up -d --build     # les migrations de base de données s'appliquent automatiquement
```

Détails (sauvegardes, retour arrière, images de base, dépannage) : **[deploiment.md](deploiment.md)**.

### Sous le capot

| | |
|---|---|
| **API** | AdonisJS 6 (Node.js 24), Lucid ORM |
| **Interface** | Vue 3, Vite, Tailwind CSS, installable comme application (PWA) |
| **Base de données** | MariaDB 11.4 |
| **Reverse proxy** | Caddy (HTTPS automatique, HTTP/3) |
| **Déploiement** | Docker Compose : `web` (Caddy + interface), `backend` (API), `db` (MariaDB) |

---

## Documentation

| | |
|---|---|
| 🚀 **[Mise en production](deploiment.md)** | Prérequis, installation, HTTPS, pare-feu, sauvegardes, mises à jour, dépannage |
| 📡 **[Scans réseau](scans.md)** | Méthodes, droits, ajout automatique, sous-réseaux routés, protection anti-flood |
| 🛡️ **[Sécurité](deploiment.md#9-sécurité)** | Ce que le déploiement met en place et check-list de mise en production |
| ⚖️ **[Licence](LICENSE)** | Texte complet de la GNU AGPL 3.0 |

---

## Communauté

### Contribuer

Les contributions (corrections, fonctions, traductions, documentation) sont les bienvenues : forkez le dépôt, faites vos
modifications sur une branche, puis ouvrez une *pull request* sur [GitHub](https://github.com/cyber-one-fr/NextHop). Elles sont
distribuées sous la même licence AGPL 3.0 ou ultérieure.

Avant de proposer une modification, lancez les tests de l'API (`npm test` dans `backend/`) et la vérification de types
(`npm run typecheck` dans `backend/` et dans `frontend/`).

[![Proposer une PR](https://img.shields.io/badge/Proposer_une_PR-GitHub-%23060606?style=for-the-badge&logo=github&logoColor=fff)](https://github.com/cyber-one-fr/NextHop/compare)

### Signaler un bug

Si quelque chose ne fonctionne pas comme prévu, ouvrez un ticket en précisant les étapes pour reproduire le problème, la version
du code (`git log -1`) et les journaux utiles (`docker compose logs --tail 100 backend`). **Ne collez jamais de secret** (contenu
de `.env`, mots de passe, clés) dans un ticket.

[![Ouvrir une issue](https://img.shields.io/badge/Ouvrir_une_issue-GitHub-%23060606?style=for-the-badge&logo=github&logoColor=fff)](https://github.com/cyber-one-fr/NextHop/issues/new)

---

## Licence

NextHop est un logiciel libre sous licence **[GNU Affero General Public License v3.0 ou ultérieure](LICENSE)**
(AGPL-3.0-or-later). Vous pouvez l'utiliser, l'étudier, le modifier et le redistribuer, y compris à des fins commerciales,
gratuitement.

En contrepartie, si vous mettez à disposition d'utilisateurs une **version modifiée** de NextHop, y compris sous forme de
**service en ligne**, vous devez leur en fournir le **code source** sous la même licence. L'interface affiche pour cela un lien
« Code source » vers ce dépôt ; si vous en publiez une version modifiée, faites-le pointer vers vos sources.

---

<div align="center">

**Maintenu par [cyber-one-fr](https://github.com/cyber-one-fr).**

</div>
