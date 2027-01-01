/**
 * Modèle d'accès :
 *  1. Lecture seule par défaut : tout utilisateur actif peut CONSULTER les types marqués `baseline`
 *     (sites, sous-réseaux, adresses IP, racks, équipements — y compris leurs photos — et leurs données de référence).
 *  2. Des autorisations (groupes / utilisateurs) ajoutent des droits d'écriture sur les types `grantable`.
 *  3. Tout le reste (écriture sur les autres types, comptes, groupes, autorisations, SMTP, journal d'audit,
 *     champs personnalisés…) est réservé aux super-utilisateurs, via l'espace Administration.
 *
 * Les utilisateurs, groupes, autorisations et le SMTP ne figurent volontairement pas ici : sinon quiconque pourrait
 * modifier une autorisation pourrait s'octroyer tous les droits.
 */
export const BASE_ACTIONS = ['view', 'add', 'change', 'delete'] as const
export type BaseAction = (typeof BASE_ACTIONS)[number]

export const BASE_ACTION_LABELS: Record<BaseAction, string> = {
  view: 'Consulter',
  add: 'Ajouter',
  change: 'Modifier',
  delete: 'Supprimer',
}

export interface ObjectTypeDef {
  key: string
  label: string
  group: string
  /** Consultation accordée d'office à tout utilisateur actif (lecture seule par défaut). */
  baseline?: boolean
  /** Actions attribuables par une autorisation (absent = aucune : réservé aux super-utilisateurs). */
  grantable?: readonly string[]
  extraActions?: { key: string; label: string }[]
  /** Colonnes utilisables dans les contraintes (liste blanche). */
  constraintFields: string[]
}

export const OBJECT_TYPES: ObjectTypeDef[] = [
  { key: 'site_group', label: 'Groupe de sites', group: 'Sites', baseline: true, constraintFields: ['id', 'parent_id'] },
  { key: 'site', label: 'Site', group: 'Sites', baseline: true, constraintFields: ['id', 'site_group_id', 'status'] },

  {
    key: 'subnet',
    label: 'Sous-réseau',
    group: 'IPAM',
    baseline: true,
    grantable: ['add', 'change', 'delete', 'scan', 'scan_advanced'],
    constraintFields: ['id', 'site_id', 'vlan_id', 'version'],
    extraActions: [
      { key: 'scan', label: 'Scanner par ping ICMP (scan d’état et découverte ping, import des hôtes)' },
      { key: 'scan_advanced', label: 'Scans avancés (nmap, SNMP, ping + ARP SNMP) — peuvent charger le réseau' },
    ],
  },
  { key: 'ip_address', label: 'Adresse IP', group: 'IPAM', baseline: true, grantable: ['add', 'change', 'delete'], constraintFields: ['id', 'subnet_id', 'state', 'device_id'] },
  { key: 'vlan', label: 'VLAN', group: 'IPAM', baseline: true, constraintFields: ['id', 'vid'] },
  { key: 'custom_field', label: 'Champ personnalisé', group: 'IPAM', constraintFields: ['id'] },
  { key: 'snmp_device', label: 'Équipement de découverte SNMP', group: 'IPAM', constraintFields: ['id'] },
  { key: 'pabx_circuit', label: 'Équipements PABX', group: 'IPAM', baseline: true, grantable: ['add', 'change', 'delete'], constraintFields: ['id'] },
  { key: 'sda_number', label: 'SDA (numéro de téléphonie)', group: 'IPAM', baseline: true, grantable: ['add', 'change', 'delete'], constraintFields: ['id', 'site_id'] },
  { key: 'fiber_circuit', label: 'Circuit fibre', group: 'IPAM', baseline: true, grantable: ['add', 'change', 'delete'], constraintFields: ['id'] },

  { key: 'rack', label: 'Baie', group: 'Baies', baseline: true, grantable: ['add', 'change', 'delete'], constraintFields: ['id', 'site_id', 'status', 'role_id'] },
  { key: 'rack_reservation', label: "Réservation d'unités", group: 'Baies', baseline: true, grantable: ['add', 'delete'], constraintFields: ['id', 'rack_id'] },
  { key: 'rack_role', label: 'Rôle de baie', group: 'Baies', baseline: true, constraintFields: ['id'] },
  // équipements : consultation (fiche, photos) en lecture seule par défaut comme le reste ; gestion complète
  // (ajout/modification/suppression) depuis la vue élévation d'une baie, à accorder explicitement
  { key: 'device', label: 'Équipement', group: 'Baies', baseline: true, grantable: ['add', 'change', 'delete'], constraintFields: ['id', 'site_id', 'rack_id', 'role_id', 'kind_id', 'manufacturer_id', 'status'] },
  { key: 'manufacturer', label: 'Fabricant', group: 'Baies', baseline: true, constraintFields: ['id'] },
  { key: 'device_role', label: "Rôle d'équipement", group: 'Baies', baseline: true, constraintFields: ['id'] },
  { key: 'equipment_kind', label: "Type d'équipement (classe)", group: 'Baies', baseline: true, constraintFields: ['id'] },

  // Les plannings (rack_inspection_schedule) et les destinataires du compte-rendu (rack_inspection_report_setting)
  // ne figurent volontairement pas ici : réglages d'administration pure, réservés aux super-utilisateurs (comme SMTP).
  { key: 'rack_inspection_checklist_item', label: 'Item de checklist de ronde', group: 'Rondes de baies', baseline: true, constraintFields: ['id'] },
  {
    key: 'rack_inspection_round',
    label: 'Ronde de baies',
    group: 'Rondes de baies',
    baseline: true,
    // `cancel` est une permission dédiée, distincte de `change` : saisir une ronde n'autorise pas à l'annuler.
    grantable: ['add', 'change', 'cancel'],
    constraintFields: ['id', 'site_id', 'status'],
    extraActions: [{ key: 'cancel', label: 'Annuler une ronde (elle reste visible, étiquetée « annulée »)' }],
  },

  // Module Exploitation : registre des modifications réseau et incidents. La consultation n'est PAS
  // accordée d'office : les configurations et analyses d'incident sont sensibles, on les réserve à ceux à qui on les confie.
  // Pas de suppression attribuable : un registre ne s'efface pas (un changement s'annule, il ne disparaît pas) ; seul un
  // super-utilisateur peut supprimer, et l'audit en garde la trace.
  { key: 'network_change', label: 'Changement réseau', group: 'Exploitation', grantable: ['view', 'add', 'change'], constraintFields: ['id', 'site_id', 'type', 'status', 'reason'] },
  { key: 'network_incident', label: 'Incident réseau', group: 'Exploitation', grantable: ['view', 'add', 'change'], constraintFields: ['id', 'site_id', 'status'] },
]

export const TYPE_BY_KEY = new Map(OBJECT_TYPES.map((t) => [t.key, t]))

/** Actions qu'une autorisation peut accorder sur ce type. */
export const actionsOf = (t: ObjectTypeDef): string[] => [...(t.grantable ?? [])]
export const isGrantable = (t: ObjectTypeDef | undefined) => !!t && actionsOf(t).length > 0

// ---- contraintes -----------------------------------------------------------------------------------------------

export type ConstraintSet = Record<string, unknown>
export type ConstraintScalar = string | number | boolean | null

const MAX_SETS = 20
const MAX_KEYS = 20
const MAX_VALUES = 100
const isScalar = (v: unknown): v is ConstraintScalar =>
  v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 100)
const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Normalise les contraintes stockées : `null` = aucune restriction ; sinon une liste d'ensembles combinés par OU
 * (les clés d'un même ensemble sont combinées par ET). Toute forme inattendue donne une liste vide = rien n'est autorisé.
 */
export function normalizeConstraints(raw: unknown): ConstraintSet[] | null {
  if (raw === null || raw === undefined) return null
  const list = Array.isArray(raw) ? raw : [raw]
  if (!list.length) return []
  const sets: ConstraintSet[] = []
  for (const s of list) {
    if (!isPlainObject(s)) return []
    if (!Object.keys(s).length) return null // ensemble vide = pas de restriction
    sets.push(s)
  }
  return sets
}

/** Valide des contraintes saisies : renvoie un message d'erreur, ou null si tout est correct. */
export function validateConstraints(raw: unknown, typeKeys: string[]): string | null {
  if (raw === null || raw === undefined) return null
  const list = Array.isArray(raw) ? raw : [raw]
  if (!list.length) return 'Les contraintes ne peuvent pas être une liste vide (laissez le champ vide pour ne pas restreindre).'
  if (list.length > MAX_SETS) return `Au plus ${MAX_SETS} ensembles de contraintes.`
  const allowed = typeKeys.map((k) => new Set(TYPE_BY_KEY.get(k)?.constraintFields ?? []))
  for (const s of list) {
    if (!isPlainObject(s)) return 'Les contraintes doivent être un objet JSON (ou une liste d’objets).'
    const keys = Object.keys(s)
    if (keys.length > MAX_KEYS) return `Au plus ${MAX_KEYS} clés par ensemble.`
    for (const k of keys) {
      const bad = typeKeys.filter((_, i) => !allowed[i].has(k))
      if (bad.length) {
        const labels = bad.map((b) => TYPE_BY_KEY.get(b)?.label ?? b).join(', ')
        return `La clé « ${k} » n'est pas filtrable pour : ${labels}.`
      }
      const v = s[k]
      if (Array.isArray(v)) {
        if (v.length > MAX_VALUES || !v.every(isScalar)) return `Valeurs invalides pour « ${k} ».`
      } else if (!isScalar(v)) return `Valeur invalide pour « ${k} » (texte, nombre, booléen, null ou liste de ces valeurs).`
    }
  }
  return null
}

/** Un objet (décrit par un accesseur de colonne) satisfait-il au moins un ensemble de contraintes ? */
export function matchesConstraints(sets: ConstraintSet[] | null, type: string, get: (column: string) => unknown): boolean {
  if (sets === null) return true
  const allowed = new Set(TYPE_BY_KEY.get(type)?.constraintFields ?? [])
  return sets.some((set) =>
    Object.entries(set).every(([k, expected]) => {
      if (!allowed.has(k)) return false
      const actual = get(k)
      const norm = (x: unknown) => (x === null || x === undefined ? null : String(x))
      return (Array.isArray(expected) ? expected : [expected]).some((e) => norm(e) === norm(actual))
    })
  )
}

/** Restreint une requête Lucid/Knex aux lignes autorisées par les contraintes (fail-closed). */
export function applyConstraints(query: any, table: string, type: string, sets: ConstraintSet[] | null) {
  if (sets === null) return query
  const allowed = new Set(TYPE_BY_KEY.get(type)?.constraintFields ?? [])
  const valid = sets.filter((s) => Object.keys(s).every((k) => allowed.has(k)))
  query.where((w: any) => {
    if (!valid.length) return w.whereRaw('1 = 0')
    for (const set of valid) {
      w.orWhere((s: any) => {
        for (const [k, v] of Object.entries(set)) {
          const col = `${table}.${k}`
          if (Array.isArray(v)) {
            const nonNull = v.filter((x) => x !== null)
            s.where((g: any) => {
              g.whereIn(col, nonNull as any)
              if (nonNull.length !== v.length) g.orWhereNull(col)
            })
          } else if (v === null) s.whereNull(col)
          else s.where(col, v as any)
        }
      })
    }
  })
  return query
}
