import { DateTime } from 'luxon'
import { conflict, unprocessable } from '#exceptions/unprocessable'
import { secretMessage } from '#services/secret_scan'

/**
 * Registre des modifications réseau (module Exploitation) — règles métier, indépendantes de HTTP.
 * Le registre est DÉCLARATIF : il consigne ce que l'administrateur dit avoir fait ; rien n'y est écrit automatiquement.
 */
export const CHANGE_TYPES = ['vlan', 'route', 'firewall_rule', 'interface', 'nat', 'vpn', 'firmware', 'other'] as const
export type ChangeType = (typeof CHANGE_TYPES)[number]

export const CHANGE_STATUSES = ['planned', 'done', 'cancelled', 'rolled_back'] as const
export type ChangeStatus = (typeof CHANGE_STATUSES)[number]

export const CHANGE_REASONS = ['planned', 'incident'] as const
export type ChangeReason = (typeof CHANGE_REASONS)[number]

export const INCIDENT_STATUSES = ['open', 'resolved'] as const
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number]

/** planifié → réalisé | annulé ; réalisé → retour arrière. Annulé et retour arrière sont définitifs. */
const TRANSITIONS: Record<ChangeStatus, ChangeStatus[]> = {
  planned: ['done', 'cancelled'],
  done: ['rolled_back'],
  cancelled: [],
  rolled_back: [],
}
export const canTransition = (from: ChangeStatus, to: ChangeStatus) => TRANSITIONS[from].includes(to)

/** Un changement annulé ou annulé par retour arrière est figé : le registre garde la trace telle quelle. */
export const isFrozen = (status: string) => status === 'cancelled' || status === 'rolled_back'
export function assertNotFrozen(status: string): void {
  if (isFrozen(status)) conflict('Ce changement est clos (annulé ou retour arrière effectué) : il ne peut plus être modifié.')
}

const pad = (n: number, width = 4) => String(n).padStart(width, '0')
export const changeReference = (id: number) => `CHG-${pad(id)}`
export const incidentReference = (id: number) => `INC-${pad(id)}`

/** « CHG-0142 », « chg142 » ou « 142 » → 142 (recherche par référence) ; null sinon. */
export function parseReferenceId(q: string, prefix: 'CHG' | 'INC'): number | null {
  const m = new RegExp(`^(?:${prefix}-?)?(\\d{1,9})$`, 'i').exec(q.trim())
  return m ? Number(m[1]) : null
}

/** Date ISO 8601 saisie (avec ou sans fuseau) → DateTime UTC ; 422 si illisible ; null/absent → null. */
export function parseDate(value: unknown, field: string): DateTime | null {
  if (value === undefined || value === null || value === '') return null
  const d = typeof value === 'string' ? DateTime.fromISO(value, { setZone: true }) : null
  if (!d?.isValid) return unprocessable(`« ${field} » n'est pas une date valide.`)
  return d.toUTC()
}

/** Refuse les secrets dans les champs de configuration (voir secret_scan.ts) ; lève 422 avec le champ concerné. */
export function assertNoSecrets(fields: Record<string, string | null | undefined>): void {
  for (const [label, text] of Object.entries(fields)) {
    const msg = secretMessage(label, text)
    if (msg) unprocessable(msg)
  }
}

/** Nom affichable d'un utilisateur dans le registre : nom complet, sinon la partie locale de l'e-mail (jamais l'adresse entière). */
export function displayName(u: { firstName?: string | null; lastName?: string | null; email?: string | null } | null | undefined): string | null {
  if (!u) return null
  const full = `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim()
  return full || (u.email ? u.email.split('@')[0] : null)
}
