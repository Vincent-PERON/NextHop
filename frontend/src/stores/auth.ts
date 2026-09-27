import { defineStore } from 'pinia'
import { api, setUnauthorizedHandler, setCredentialsRequiredHandler } from '@/api/client'
import router from '@/router'

interface User {
  id: number
  email: string
  first_name: string | null
  last_name: string | null
  full_name: string | null
  must_change_credentials: boolean
  must_change_email: boolean
  is_superuser: boolean
  /** type d'objet → actions accordées (indicatif : le serveur contrôle chaque requête) */
  permissions: Record<string, string[]>
}

export type Requirement = [action: string, type: string]

export const useAuth = defineStore('auth', {
  state: () => ({ user: null as User | null, ready: false }),
  getters: {
    isSuperuser: (s) => !!s.user?.is_superuser,
    /** Sert uniquement à masquer ce que le serveur refuserait de toute façon. */
    can: (s) => (action: string, type: string) => !!s.user && (s.user.is_superuser || !!s.user.permissions?.[type]?.includes(action)),
  },
  actions: {
    canAll(reqs: Requirement[] = []) {
      return reqs.every(([a, t]) => this.can(a, t))
    },
    async init() {
      try {
        this.user = await api.get<User>('/auth/me')
      } catch {
        this.user = null
      }
      this.ready = true
      setUnauthorizedHandler(() => {
        this.user = null
        router.push({ name: 'login' })
      })
      setCredentialsRequiredHandler(() => {
        if (this.user) this.user.must_change_credentials = true
        router.push({ name: 'first-login' })
      })
    },
    async login(email: string, password: string) {
      this.user = await api.post<User>('/auth/login', { email, password })
    },
    async loginLdap(username: string, password: string) {
      this.user = await api.post<User>('/auth/ldap/login', { username, password })
    },
    /** Échange le billet remis au retour du SSO contre une session (appel même site, cookie de liaison inclus). */
    async completeSso(ticket: string) {
      this.user = await api.post<User>('/auth/sso/exchange', { ticket })
    },
    // `currentPassword` est facultatif : non exigé après une réinitialisation par un administrateur, où
    // l'utilisateur vient de le prouver en se connectant (voir AuthController.changeCredentials).
    async changeCredentials(newPassword: string, newEmail?: string, currentPassword?: string) {
      this.user = await api.post<User>('/auth/credentials', {
        ...(currentPassword ? { current_password: currentPassword } : {}),
        new_password: newPassword,
        ...(newEmail ? { new_email: newEmail } : {}),
      })
    },
    async logout() {
      await api.post('/auth/logout').catch(() => {})
      this.user = null
      router.push({ name: 'login' })
    },
  },
})
