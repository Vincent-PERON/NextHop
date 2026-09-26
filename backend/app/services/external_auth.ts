/** Erreur d'authentification externe : `code` est destiné au journal et à l'interface, jamais un détail technique. */
export type ExternalAuthCode =
  | 'invalid' // identifiants refusés / identité inconnue de l'annuaire
  | 'unavailable' // annuaire ou fournisseur injoignable
  | 'no_email' // l'identité ne fournit pas d'adresse e-mail exploitable
  | 'not_provisioned' // aucun compte IPAM et création automatique désactivée
  | 'inactive' // compte IPAM désactivé
  | 'denied' // refus côté fournisseur (annulation, consentement, domaine non autorisé)
  | 'failed' // échec de validation (état, nonce, jeton…)
  | 'disabled' // fournisseur désactivé ou non configuré

export class ExternalAuthError extends Error {
  constructor(
    readonly code: ExternalAuthCode,
    detail?: string
  ) {
    super(detail ?? code)
  }
}

/** Identité vérifiée renvoyée par un fournisseur. */
export interface ExternalIdentity {
  subject: string
  email: string
  firstName: string | null
  lastName: string | null
}

export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/
