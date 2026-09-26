import type { HttpContext } from '@adonisjs/core/http'
import type User from '#models/user'
import { loadAccess } from '#services/access'
import { DEFAULT_ADMIN_EMAIL } from '#services/default_admin'

/** Profil + droits effectifs (indicatifs pour l'interface : le serveur contrôle chaque requête). */
export const presentUser = async (_ctx: HttpContext, u: User) => {
  const access = await loadAccess(u) // depuis l'utilisateur lui-même : la session vient d'être ouverte, pas encore « authentifiée »
  return {
    id: u.id,
    email: u.email,
    first_name: u.firstName,
    last_name: u.lastName,
    full_name: u.fullName,
    must_change_credentials: u.mustChangeCredentials,
    // l'adresse par défaut doit être remplacée à la première connexion ; un compte créé par un admin garde la sienne
    must_change_email: u.mustChangeCredentials && u.email === DEFAULT_ADMIN_EMAIL,
    is_superuser: u.isSuperuser,
    permissions: u.isSuperuser ? {} : access.summary(),
  }
}
