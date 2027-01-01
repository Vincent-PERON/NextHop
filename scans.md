# Scans réseau

Depuis la page d'un sous-réseau, la roue dentée lance les scans. Ils envoient du trafic réel sur votre réseau : ils sont
**réservés à des rôles** et encadrés par des **plafonds anti-flood appliqués côté serveur**.

> Ne scannez que des réseaux qui vous appartiennent ou pour lesquels vous avez une autorisation écrite. Les scans partent du
> serveur NextHop : ils n'atteignent que les réseaux joignables depuis lui. Les sous-réseaux IPv6 ne sont pas scannables.

## Les méthodes

| Méthode | Ce qu'elle fait | Droit requis |
|---|---|---|
| **Scan d'état** | Ping des adresses *déjà enregistrées* : en ligne / hors ligne, mise à jour de la dernière détection. | `scan` |
| **Découverte : Ping (ICMP)** | Ping de chaque adresse du sous-réseau pour trouver de nouveaux hôtes. | `scan` |
| **Découverte : Nmap** | Balayage `nmap -sn` (nmap est inclus dans l'image Docker). | `scan` + `scan_advanced` |
| **Découverte : SNMP** | Lit la table ARP de l'équipement de découverte (IP et MAC), sans pinger les hôtes. | `scan` + `scan_advanced` |
| **Découverte : Ping + ARP SNMP** | Ping de chaque adresse, puis lecture de la table ARP de l'équipement de découverte : toutes les MAC, y compris pour les hôtes qui ne répondent pas au ping. | `scan` + `scan_advanced` |

## Ajout automatique des hôtes détectés

En cochant **Ajouter automatiquement les hôtes détectés** au lancement d'une découverte, le scan enregistre lui-même ce
qu'il trouve, sans étape de sélection :

- les **nouveaux hôtes** deviennent des adresses IP à l'état *Actif*, avec leur **adresse IP**, leur **MAC** et leur **nom d'hôte** ;
- pour les adresses **déjà enregistrées**, la MAC et le nom d'hôte **vides** sont complétés ;
- **une valeur déjà saisie n'est jamais remplacée** ;
- chaque ajout ou complément est inscrit au **journal d'audit**, avec l'utilisateur qui a lancé le scan.

L'option respecte les droits de l'utilisateur : elle exige le droit **Ajouter** sur les adresses IP (vérifié dès le lancement) ;
compléter les adresses existantes exige en plus **Modifier**. Sans l'option, la sélection manuelle et le bouton *Importer* restent
disponibles.

## Sous-réseaux routés (interface VLAN portée par un pare-feu ou un cœur de réseau)

Quand l'interface VLAN est portée par un pare-feu (FortiGate…) ou un cœur de réseau (Extreme…), les hôtes ne sont pas sur le même
réseau local que le serveur NextHop : un ping seul ne donne aucune MAC. La table ARP de l'équipement qui porte le VLAN, elle,
connaît tous les hôtes. Utilisez donc **Ping + ARP SNMP** :

1. Créez l'équipement dans **Administration › IPAM › Équipements de découverte SNMP** (adresse, version SNMP v1 / v2c / v3). Les
   secrets (communauté, clés v3) sont chiffrés et jamais réaffichés.
2. Dans les paramètres du sous-réseau, choisissez-le comme **équipement de découverte SNMP**.
3. Lancez la découverte **Ping + ARP SNMP**.

Côté réseau : le serveur NextHop doit joindre les VLAN en routé (règle autorisant l'ICMP) et être autorisé à interroger SNMP sur
l'équipement (FortiGate : activer SNMP, autoriser `snmp` en accès administratif sur l'interface jointe, déclarer NextHop comme
hôte SNMP). Les entrées ARP marquées invalides sont ignorées.

## Qui peut scanner ? Les rôles

Aucun scan n'est ouvert à tout le monde. Les droits se donnent dans **Administration › Autorisations**, sur le type
**Sous-réseau**, puis s'attribuent à des groupes :

- **Scanner par ping ICMP** (`scan`) : scan d'état, découverte par ping, import des hôtes ;
- **Scans avancés** (`scan_advanced`) : nmap, SNMP et ping + ARP SNMP. Il **s'ajoute** à `scan` : seul, il ne suffit pas.

Les super-utilisateurs ont tous les droits. Le contrôle est fait **par le serveur**, pas seulement par l'interface : masquer un
bouton ne protège pas, un refus 403 intervient avant tout trafic réseau.

## Protection anti-flood

Même un utilisateur autorisé ne peut pas saturer le réseau. Toutes ces protections sont appliquées **côté serveur, avant
d'envoyer le moindre paquet** ; un plafond atteint renvoie un refus HTTP 429 explicite.

| Plafond | Par défaut | Variable (`.env`) | S'applique à |
|---|---|---|---|
| Scans **simultanés** sur tout le serveur | 3 | `SCAN_MAX_CONCURRENT` | tous, super-utilisateurs compris |
| Scans simultanés d'**un même utilisateur** | 1 | `SCAN_USER_MAX_ACTIVE` | tous, super-utilisateurs compris |
| Scans **par heure** et par utilisateur | 30 | `SCAN_USER_PER_HOUR` | hors super-utilisateurs |
| **Délai minimal** entre deux scans d'un même sous-réseau | 30 s | `SCAN_SUBNET_COOLDOWN` | hors super-utilisateurs |
| Adresses sondées par scan (scan d'état compris) | 1024 | `SCAN_MAX_HOSTS` | tous |
| Sondes simultanées pendant un scan | 32 | `SCAN_CONCURRENCY` | tous |

En complément :

- **un seul scan actif par sous-réseau** (refus 409) : deux personnes ne peuvent pas doubler la charge sur le même réseau ;
- **une seule requête ICMP par adresse**, avec délai maximal ; les résolutions DNS inverses sont elles aussi bornées (2,5 s par hôte) ;
- au plus **10 lancements par minute et par adresse IP** d'origine ;
- les vérifications et la création du scan sont faites **en une seule étape indivisible** : envoyer plusieurs demandes
  simultanées ne contourne pas les plafonds ;
- chaque lancement est inscrit au **journal d'audit** ;
- un scan resté « en cours » depuis plus de 30 minutes (serveur redémarré) est considéré comme abandonné et ne bloque plus.

Pour changer les plafonds, ajoutez les variables dans `.env` puis `docker compose up -d`.

## Limites connues

- **MAC et réseau local.** Après un ping ou un nmap, la MAC vient de la table ARP du serveur : elle n'est connue que pour les hôtes
  du **même réseau local** que lui (en Docker, le conteneur doit voir ce réseau, par exemple en `network_mode: host`). Pour un
  réseau routé, utilisez SNMP ou Ping + ARP SNMP.
- **Noms d'hôte.** Ils viennent du DNS inverse (option *Résolution DNS inverse* du sous-réseau, activée par défaut). NetBIOS et mDNS
  ne sont pas pris en charge.
- **Table ARP.** Une entrée récente d'un hôte éteint peut subsister quelques minutes.
- **Haute disponibilité** (paire FortiGate, cœurs en MLAG) : seul l'équipement actif connaît les entrées ARP ; désignez-le.
- **FortiGate multi-VDOM** : l'exposition de la table ARP des VDOM autres que root par SNMP n'a pas été vérifiée.
