export const stateLabels: Record<string, string> = { active: 'Actif', reserved: 'Réservé', offline: 'Hors ligne', dhcp: 'DHCP' }
export const stateClasses: Record<string, string> = {
  active: 'bg-green-100 text-green-800',
  reserved: 'bg-amber-100 text-amber-800',
  offline: 'bg-slate-200 text-slate-700',
  dhcp: 'bg-sky-100 text-sky-800',
}
export const siteStatusLabels: Record<string, string> = {
  active: 'Actif', planned: 'Planifié', staging: 'Préparation', decommissioning: 'Démantèlement', retired: 'Retiré',
}
/** « Initiales - Nom du site » (initiales facultatives). */
export const siteLabel = (s: { name?: string; initials?: string | null } | null | undefined): string =>
  s ? (s.initials ? `${s.initials} - ${s.name}` : (s.name ?? '')) : ''
export const rackStatusLabels: Record<string, string> = {
  active: 'Actif', planned: 'Planifié', reserved: 'Réservé', available: 'Disponible', deprecated: 'Obsolète',
}
export const deviceStatusLabels: Record<string, string> = {
  active: 'Actif', planned: 'Planifié', staged: 'En préparation', preproduction: 'Préproduction', lab: 'Test / lab', inventory: 'En stock / spare', failed: 'En panne', decommissioning: 'Démantèlement', offline: 'Hors service',
}
export const barColor = (p: number) => (p >= 90 ? 'bg-red-500' : p >= 70 ? 'bg-amber-500' : 'bg-green-500')
export const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleString('fr-FR') : '—')
