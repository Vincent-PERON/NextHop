import app from '@adonisjs/core/services/app'
import env from '#start/env'
import { DEFAULT_ADMIN_EMAIL, DEFAULT_ADMIN_PASSWORD } from '#services/default_admin'

/**
 * Identifiants du compte administrateur initial.
 *  - Développement : ceux par défaut (voir default_admin.ts), bloqués côté serveur jusqu'à leur remplacement.
 *  - Production : ADMIN_INITIAL_PASSWORD est OBLIGATOIRE (12 caractères minimum) — jamais de mot de passe connu de tous
 *    sur un serveur exposé. ADMIN_INITIAL_EMAIL est facultatif. Le mot de passe reste à changer à la première connexion.
 */
export function initialAdmin() {
  const email = env.get('ADMIN_INITIAL_EMAIL')?.trim().toLowerCase() || DEFAULT_ADMIN_EMAIL
  const password = env.get('ADMIN_INITIAL_PASSWORD') || DEFAULT_ADMIN_PASSWORD
  if (password === DEFAULT_ADMIN_PASSWORD && app.inProduction) {
    throw new Error("ADMIN_INITIAL_PASSWORD est obligatoire en production (12 caractères minimum) : le mot de passe par défaut est interdit.")
  }
  if (password !== DEFAULT_ADMIN_PASSWORD && password.length < 12) throw new Error('ADMIN_INITIAL_PASSWORD doit faire 12 caractères minimum.')
  return { email, password }
}
