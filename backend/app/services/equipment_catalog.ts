import { DateTime } from 'luxon'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { slugify } from '#services/text'

/**
 * Référentiels livrés avec l'application : types d'équipement (ce qu'EST l'équipement) et rôles (sa FONCTION dans
 * l'infrastructure). Le statut (actif, spare…) est une troisième notion, portée par `devices.status`, jamais ici.
 * Les mêmes données servent à la migration (bases déjà déployées) et au seeder (installations neuves, relance).
 */

export const KIND_CATEGORIES: Record<string, { color: string; items: string[] }> = {
  Réseau: {
    color: '2563eb',
    items: ['Switch', 'Routeur', 'Pare-feu', 'Contrôleur Wi-Fi', 'Point d\'accès Wi-Fi', 'Load balancer', 'Routeur opérateur / box', 'Convertisseur de média'],
  },
  Brassage: { color: 'f97316', items: ['Panneau de brassage cuivre', 'Tiroir optique', 'Passe-câbles', 'Bandeau de brassage téléphonique'] },
  Serveurs: { color: 'f0b429', items: ['Serveur rack', 'Châssis lames', 'Serveur lame', 'Appliance'] },
  Stockage: { color: '8b5cf6', items: ['Baie SAN', 'NAS', 'Switch SAN (Fibre Channel)', 'Librairie de bandes'] },
  Énergie: { color: 'dc2626', items: ['Onduleur (UPS)', 'Extension de batteries', 'PDU', 'ATS'] },
  Administration: {
    color: '64748b',
    items: ['KVM', 'Console rack', 'Serveur de consoles', 'Sonde environnementale', 'Détecteur (fumée/eau)', 'Capteur d\'ouverture de porte'],
  },
  'Téléphonie et sûreté': {
    color: '0d9488',
    items: ['IPBX', 'Passerelle téléphonique (SIP/GSM)', 'NVR / enregistreur vidéo', 'Centrale d\'alarme / contrôle d\'accès'],
  },
  Accessoires: { color: '9ca3af', items: ['Étagère / tablette', 'Panneau obturateur', 'Ventilation', 'Barre de terre', 'Autre'] },
}

export const ROLE_CATEGORIES: Record<string, { color: string; items: string[] }> = {
  Réseau: {
    color: '1e3a8a',
    items: ['Cœur de réseau', 'Distribution / agrégation', 'Accès', 'Bordure (edge)', 'Interconnexion WAN / SD-WAN', 'Spine', 'Leaf', "Réseau d'administration (OOB)"],
  },
  Sécurité: {
    color: 'b91c1c',
    items: ['Pare-feu périmétrique', 'Pare-feu interne / segmentation', 'Concentrateur VPN', 'Proxy / filtrage web', "Bastion d'administration", 'Sonde IDS/IPS'],
  },
  'Serveurs et services': {
    color: 'd97706',
    items: [
      'Hyperviseur', 'Contrôleur de domaine', 'Serveur de fichiers', 'Serveur applicatif', 'Base de données', 'Serveur web / reverse proxy',
      'DNS / DHCP', 'Messagerie', 'Impression', 'Supervision', 'Déploiement (PXE/WDS)',
    ],
  },
  'Stockage et sauvegarde': { color: '7c3aed', items: ['Stockage primaire', 'Stockage secondaire / archivage', 'Sauvegarde', 'Réplication / PRA'] },
  Énergie: { color: 'ea580c', items: ['Alimentation voie A', 'Alimentation voie B', 'Supervision environnementale'] },
  Administration: { color: '475569', items: ['Console / accès hors bande', 'Management'] },
  'Services spécifiques': { color: '0f766e', items: ['Téléphonie', 'Vidéosurveillance', "Contrôle d'accès", 'Wi-Fi'] },
}

const now = () => DateTime.now().toSQL({ includeOffset: false })

/**
 * Upsert sur le slug, sans jamais écraser une valeur déjà présente : une ligne existante (même personnalisée) est
 * laissée telle quelle, seule une catégorie encore vide est renseignée sur un rôle existant.
 */
export async function syncEquipmentCatalog(db: QueryClientContract): Promise<{ kinds: number; roles: number }> {
  let kinds = 0
  let roles = 0
  for (const [category, { color, items }] of Object.entries(KIND_CATEGORIES)) {
    for (const name of items) {
      const slug = slugify(name)
      if (await db.from('equipment_kinds').where('slug', slug).first()) continue
      await db.table('equipment_kinds').insert({ name, slug, category, color, created_at: now() })
      kinds++
    }
  }
  for (const [category, { color, items }] of Object.entries(ROLE_CATEGORIES)) {
    for (const name of items) {
      const slug = slugify(name)
      const existing = await db.from('device_roles').where('slug', slug).first()
      if (existing) {
        if (!existing.category) await db.from('device_roles').where('id', existing.id).update({ category })
        continue
      }
      await db.table('device_roles').insert({ name, slug, category, color, created_at: now() })
      roles++
    }
  }
  return { kinds, roles }
}

/** Fabricants courants (nom, domaine repris en description). Chacun n'apparaît qu'une fois, sous son domaine principal. */
export const MANUFACTURERS: [string, string][] = [
  // Réseau et sécurité
  ['Cisco', 'Réseau, sécurité, téléphonie'], ['Juniper Networks', 'Réseau, sécurité'], ['Aruba', 'Réseau, Wi-Fi (HPE)'], ['Arista', 'Réseau datacenter'],
  ['Extreme Networks', 'Réseau, Wi-Fi'], ['Huawei', 'Réseau, serveurs, stockage'], ['Ubiquiti', 'Réseau, Wi-Fi'], ['MikroTik', 'Réseau'],
  ['Netgear', 'Réseau'], ['D-Link', 'Réseau'], ['TP-Link', 'Réseau, Wi-Fi'], ['Zyxel', 'Réseau, pare-feu, Wi-Fi'], ['Allied Telesis', 'Réseau'],
  ['Ruckus', 'Wi-Fi, réseau'], ['LANCOM Systems', 'Réseau, VPN, Wi-Fi'], ['Fortinet', 'Pare-feu, sécurité, réseau'], ['Palo Alto Networks', 'Pare-feu, sécurité'],
  ['Check Point', 'Pare-feu, sécurité'], ['Sophos', 'Pare-feu, sécurité'], ['WatchGuard', 'Pare-feu, sécurité'], ['SonicWall', 'Pare-feu, sécurité'],
  ['Stormshield', 'Pare-feu, sécurité'], ['Barracuda Networks', 'Sécurité, sauvegarde'], ['F5', 'Load balancer, sécurité applicative'],
  ['Netgate', 'Pare-feu (pfSense)'], ['Citrix', 'Load balancer, virtualisation'], ['Kemp', 'Load balancer'], ['Teltonika', 'Routeurs 4G/5G, IoT'],
  ['Peplink', 'Routeurs multi-WAN'], ['DrayTek', 'Routeurs, VPN'],
  // Serveurs
  ['Dell Technologies', 'Serveurs, stockage, réseau'], ['HPE', 'Serveurs, stockage, réseau'], ['Lenovo', 'Serveurs, stockage'], ['Supermicro', 'Serveurs'],
  ['Fujitsu', 'Serveurs, stockage'], ['Inspur', 'Serveurs'], ['Gigabyte', 'Serveurs'], ['IBM', 'Serveurs, stockage'], ['Oracle', 'Serveurs, stockage'],
  // Stockage et sauvegarde
  ['NetApp', 'Stockage'], ['Pure Storage', 'Stockage'], ['Hitachi Vantara', 'Stockage'], ['Synology', 'NAS'], ['QNAP', 'NAS'],
  ['Western Digital', 'Stockage'], ['Seagate', 'Stockage'], ['Brocade', 'Switchs SAN Fibre Channel'], ['Quantum', 'Librairies de bandes, stockage'],
  ['Veeam', 'Sauvegarde'], ['Infortrend', 'Stockage'], ['Overland-Tandberg', 'Sauvegarde sur bande'],
  // Énergie
  ['APC', 'Onduleurs, PDU (Schneider Electric)'], ['Eaton', 'Onduleurs, PDU'], ['Vertiv', 'Onduleurs, refroidissement'], ['Socomec', 'Onduleurs'],
  ['Riello UPS', 'Onduleurs'], ['Legrand', 'Onduleurs, brassage, PDU'], ['Raritan', 'PDU, KVM'], ['Tripp Lite', 'Onduleurs, PDU'], ['CyberPower', 'Onduleurs, PDU'],
  ['Schneider Electric', 'Énergie, datacenter'], ['Delta', 'Onduleurs'], ['Ever', 'Onduleurs'], ['Salicru', 'Onduleurs'],
  // Brassage et baies
  ['CommScope', 'Brassage, câblage'], ['Panduit', 'Brassage, câblage'], ['Nexans', 'Câblage'], ['Rittal', 'Baies, refroidissement'],
  ['Reichle & De-Massari', 'Brassage, câblage'], ['Corning', 'Fibre optique'], ['Brand-Rex', 'Câblage'], ['Excel Networks', 'Câblage'],
  ['Hubbell', 'Câblage'], ['Siemon', 'Câblage'], ['Draka', 'Câblage'], ['Netrack', 'Baies'], ['Conteg', 'Baies'],
  // Administration, KVM et consoles
  ['Avocent', 'KVM, serveurs de consoles (Vertiv)'], ['Lantronix', 'Serveurs de consoles'], ['Opengear', 'Serveurs de consoles'], ['Black Box', 'KVM, accessoires'],
  ['StarTech.com', 'Accessoires, convertisseurs'], ['Digi International', 'Serveurs de consoles, IoT'], ['Aten', 'KVM'], ['Rose Electronics', 'KVM'],
  ['Geist', 'Sondes environnementales (Vertiv)'], ['AKCP', 'Sondes environnementales'], ['Comet System', 'Sondes environnementales'],
  // Téléphonie
  ['Mitel', 'IPBX, téléphonie'], ['Avaya', 'IPBX, téléphonie'], ['Alcatel-Lucent Enterprise', 'IPBX, réseau'], ['Yeastar', 'IPBX, passerelles'],
  ['Grandstream', 'IPBX, passerelles, téléphones'], ['Patton', 'Passerelles téléphoniques'], ['Ribbon', 'Passerelles, SBC'], ['AudioCodes', 'Passerelles, SBC'],
  ['3CX', 'IPBX logiciel'], ['Snom', 'Téléphones IP'], ['Yealink', 'Téléphones IP'], ['Poly', 'Téléphones, visioconférence'], ['Gigaset', 'Téléphonie'],
  ['Unify', 'IPBX, téléphonie'], ['Wildix', 'IPBX'], ['Swyx', 'IPBX'],
  // Vidéosurveillance, alarme et contrôle d'accès
  ['Axis Communications', 'Vidéosurveillance'], ['Hikvision', 'Vidéosurveillance, contrôle d\'accès'], ['Dahua', 'Vidéosurveillance'], ['Hanwha Vision', 'Vidéosurveillance'],
  ['Milestone', 'Vidéosurveillance logicielle'], ['Bosch', 'Vidéosurveillance, alarme'], ['Honeywell', 'Alarme, contrôle d\'accès'],
  ['Vanderbilt', 'Alarme, contrôle d\'accès'], ['Paxton', 'Contrôle d\'accès'], ['Genetec', 'Vidéosurveillance, contrôle d\'accès'],
  ['Mobotix', 'Vidéosurveillance'], ['Vivotek', 'Vidéosurveillance'], ['Uniview', 'Vidéosurveillance'], ['Risco', 'Alarme'], ['Ajax Systems', 'Alarme'],
  // Autre
  ['Autre', 'Fabricant non listé'],
]

/** Même règle que le reste du catalogue : insertion seulement, jamais de modification d'un fabricant existant (par slug ou par nom). */
export async function syncManufacturers(db: QueryClientContract): Promise<number> {
  let created = 0
  for (const [name, description] of MANUFACTURERS) {
    const slug = slugify(name)
    if (await db.from('manufacturers').where('slug', slug).orWhere('name', name).first()) continue
    await db.table('manufacturers').insert({ name, slug, description, created_at: now() })
    created++
  }
  return created
}
