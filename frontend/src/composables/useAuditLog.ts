// Rend le journal d'audit lisible par un humain : le serveur ne stocke que du JSON brut (label/diff/values,
// voir backend/app/services/audit.ts), on le traduit ici en résumé + détail structuré pour l'affichage.

export const auditActionLabels: Record<string, string> = {
  create: 'Création', update: 'Modification', delete: 'Suppression', scan: 'Scan', login: 'Connexion', logout: 'Déconnexion',
}

// Traduction des noms de champs les plus courants (toutes entités confondues) ; à défaut, on humanise la clé brute
// (« autre_champ » -> « Autre champ ») plutôt que de l'afficher telle quelle.
const FIELD_LABELS: Record<string, string> = {
  name: 'Nom', description: 'Description', label: 'Libellé', email: 'E-mail', status: 'Statut',
  site_id: 'Site', site_group_id: 'Groupe de sites', rack_id: 'Baie', vlan_id: 'VLAN', subnet_id: 'Sous-réseau',
  device_id: 'Équipement', is_full_depth: 'Pleine profondeur', role_id: 'Rôle', kind_id: "Type d'équipement", device_role_id: 'Rôle',
  manufacturer_id: 'Fabricant', group_id: 'Groupe', user_id: 'Utilisateur',
  is_active: 'Actif', is_superuser: 'Super-utilisateur', enabled: 'Activé', must_change_credentials: 'Changement de mot de passe requis',
  cidr: 'Plage CIDR', address: 'Adresse', ip: 'Adresse IP', mac: 'Adresse MAC', hostname: "Nom d'hôte",
  owner: 'Propriétaire', comments: 'Commentaires', notes: 'Notes', note: 'Note', vid: 'VLAN ID',
  pabx_port: 'Port PABX', source_port: 'Port source', endpoint_label: 'Terminaison', rack_label: 'Baie',
  port: 'Port', connector: 'Connecteur', fiber_type: 'Type de fibre', equipment_type: "Type d'équipement",
  u_height: 'Hauteur (U)', width: 'Largeur', position: 'Position', starting_unit: 'Première unité',
  desc_units: 'Numérotation décroissante', weight: 'Poids', serial: 'N° de série', asset_tag: "Étiquette d'inventaire",
  facility_id: 'ID installation', location: 'Localisation', form_factor: 'Type', units: 'Unités',
  auto_create: 'Création automatique', actions: 'Actions', object_types: "Types d'objet", constraints: 'Contraintes',
  password: 'Mot de passe', email_changed: 'E-mail modifié', source: 'Source', type: 'Type',
  mask: 'Masque', from: 'Depuis', split_into: 'Sous-réseaux créés', deleted_addresses: 'Adresses supprimées',
}
const humanizeKey = (k: string) => FIELD_LABELS[k] ?? k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

const fmtValue = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'Oui' : 'Non'
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

export interface AuditDiffRow { key: string; label: string; before: string; after: string }
export interface AuditInfoRow { key: string; label: string; value: string }
export interface AuditDetail { label: string | null; diff: AuditDiffRow[]; values: AuditInfoRow[]; extra: AuditInfoRow[] }

export function auditDetailOf(l: any): AuditDetail {
  const c = l.changes
  if (!c || typeof c !== 'object') return { label: null, diff: [], values: [], extra: [] }
  const label = typeof c.label === 'string' ? c.label : null
  const diff: AuditDiffRow[] = c.diff
    ? Object.entries(c.diff as Record<string, [unknown, unknown]>).map(([k, [before, after]]) => ({ key: k, label: humanizeKey(k), before: fmtValue(before), after: fmtValue(after) }))
    : []
  const values: AuditInfoRow[] = c.values
    ? Object.entries(c.values as Record<string, unknown>)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => ({ key: k, label: humanizeKey(k), value: fmtValue(v) }))
    : []
  const extra: AuditInfoRow[] = Object.entries(c)
    .filter(([k]) => !['label', 'diff', 'values'].includes(k))
    .map(([k, v]) => ({ key: k, label: humanizeKey(k), value: fmtValue(v) }))
  return { label, diff, values, extra }
}

export function auditSummaryOf(l: any): string {
  const d = auditDetailOf(l)
  const parts: string[] = []
  if (d.label) parts.push(d.label)
  if (d.diff.length) parts.push(`${d.diff.length} champ${d.diff.length > 1 ? 's' : ''} modifié${d.diff.length > 1 ? 's' : ''}`)
  if (!parts.length && (d.values.length || d.extra.length)) {
    parts.push([...d.values, ...d.extra].slice(0, 3).map((r) => `${r.label} : ${r.value}`).join(' · '))
  }
  return parts.join(' — ') || '—'
}

export function auditHasDetail(l: any): boolean {
  const d = auditDetailOf(l)
  return !!(d.diff.length || d.values.length || d.extra.length)
}
