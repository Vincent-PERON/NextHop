import { defineStore } from 'pinia'
import { api, ApiError, setUnauthorizedHandler, setCredentialsRequiredHandler } from '@/api/client'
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

const CACHE_KEY = 'nexthop-auth-cache'

function readCache(): User | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? (JSON.parse(raw) as User) : null
  } catch {
    return null
  }
}
function writeCache(user: User | null) {
  try {
    if (user) localStorage.setItem(CACHE_KEY, JSON.stringify(user))
    else localStorage.removeItem(CACHE_KEY)
  } catch {
    /* stockage indisponible (navigation privée…) : pas de reprise hors-ligne possible, sans impact en ligne */
  }
}

export const useAuth = defineStore('auth', {
  state: () => ({ user: null as User | null, ready: false, offline: false }),
  getters: {
    isSuperuser: (s) => !!s.user?.is_superuser,
    /** Sert uniquement à masquer ce que le serveur refuserait de toute façon. */
    can: (s) => (action: string, type: string) => !!s.user && (s.user.is_superuser || !!s.user.permissions?.[type]?.includes(action)),
  },
  actions: {
    canAll(reqs: Requirement[] = []) {
      return reqs.every(([a, t]) => this.can(a, t))
    },
    setUser(user: User | null) {
      this.user = user
      writeCache(user)
    },
    async init() {
      this.offline = false
      try {
        this.setUser(await api.get<User>('/auth/me'))
      } catch (e) {
        if (e instanceof ApiError) {
          // Le serveur a répondu (401...) : la session est réellement absente ou expirée.
          this.setUser(null)
        } else {
          // Panne réseau pure (hors-ligne) : on garde le dernier profil connu plutôt que de bloquer
          // une ronde des baies en cours (voir @/offline) — le serveur revérifie tout à la synchronisation.
          const cached = readCache()
          this.user = cached
          this.offline = !!cached
        }
      }
      this.ready = true
      setUnauthorizedHandler(() => {
        this.setUser(null)
        router.push({ name: 'login' })
      })
      setCredentialsRequiredHandler(() => {
        if (this.user) this.user.must_change_credentials = true
        router.push({ name: 'first-login' })
      })
    },
    async login(email: string, password: string) {
      this.setUser(await api.post<User>('/auth/login', { email, password }))
    },
    async loginLdap(username: string, password: string) {
      this.setUser(await api.post<User>('/auth/ldap/login', { username, password }))
    },
    /** Échange le billet remis au retour du SSO contre une session (appel même site, cookie de liaison inclus). */
    async completeSso(ticket: string) {
      this.setUser(await api.post<User>('/auth/sso/exchange', { ticket }))
    },
    // `currentPassword` est facultatif : non exigé après une réinitialisation par un administrateur, où
    // l'utilisateur vient de le prouver en se connectant (voir AuthController.changeCredentials).
    async changeCredentials(newPassword: string, newEmail?: string, currentPassword?: string) {
      this.setUser(
        await api.post<User>('/auth/credentials', {
          ...(currentPassword ? { current_password: currentPassword } : {}),
          new_password: newPassword,
          ...(newEmail ? { new_email: newEmail } : {}),
        })
      )
    },
    async logout() {
      await api.post('/auth/logout').catch(() => {})
      this.setUser(null)
      router.push({ name: 'login' })
    },
  },
})
