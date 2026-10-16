import { defineStore } from 'pinia'
import { api } from '@/api/client'
import { toast } from '@/composables/useUi'
import type { UpdaterSummary, UpdateStatus } from '@/composables/updateInfo'

const DISMISS_KEY = 'nexthop-update-dismissed'
const SEEN_KEY = 'nexthop-last-seen-version'
const DISMISS_HOURS = 24
const MIN_REFRESH_MS = 10 * 60 * 1000

// Stockage local = simple confort d'affichage (jamais de logique de sécurité) : s'il est indisponible, le bandeau reste affiché.
const read = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* ignoré */
  }
}

/** État du module de mise à jour, réservé aux super-utilisateurs : alimente le bandeau, la pastille de menu et l'écran dédié. */
export const useUpdates = defineStore('updates', {
  state: () => ({ status: null as UpdateStatus | null, loadedAt: 0, dismissedUntil: 0, dismissedVersion: '' }),
  getters: {
    update: (s) => (s.status?.state === 'available' ? s.status.update : null),
    // Une mise à jour de sécurité ne se masque pas ; les autres, 24 h par version.
    bannerVisible(): boolean {
      const u = this.update
      if (!u) return false
      if (u.security) return true
      return !(this.dismissedVersion === u.target && Date.now() < this.dismissedUntil)
    },
  },
  actions: {
    restoreDismissal() {
      const raw = read(DISMISS_KEY)
      const [version, until] = (raw ?? '').split('|')
      this.dismissedVersion = version ?? ''
      this.dismissedUntil = Number(until) || 0
    },
    dismiss() {
      const target = this.update?.target
      if (!target) return
      this.dismissedVersion = target
      this.dismissedUntil = Date.now() + DISMISS_HOURS * 3600 * 1000
      write(DISMISS_KEY, `${target}|${this.dismissedUntil}`)
    },
    /** Charge l'état ; sans `force`, au plus une fois toutes les 10 minutes (appelé à chaque ouverture de l'application). */
    async refresh(force = false) {
      if (!force && this.status && Date.now() - this.loadedAt < MIN_REFRESH_MS) return
      try {
        this.status = await api.get<UpdateStatus>('/admin/updates')
        this.loadedAt = Date.now()
        this.announceInstalled()
      } catch {
        /* le module ne doit jamais gêner l'application : pas de bandeau si l'état est indisponible */
      }
    },
    /** Demande la mise à jour automatique (mot de passe du compte exigé). L'avancement se suit ensuite avec `pollProgress`. */
    async apply(password: string, target: string) {
      const res = await api.post<{ request_id: string; updater: UpdaterSummary }>('/admin/updates/apply', { password, target })
      if (this.status) this.status.updater = res.updater
      return res.request_id
    },
    /** Relit seulement l'avancement (requête légère, sans appel sortant du serveur). */
    async pollProgress() {
      const updater = await api.get<UpdaterSummary>('/admin/updates/progress')
      if (this.status) this.status.updater = updater
      return updater
    },
    async check() {
      this.status = await api.post<UpdateStatus>('/admin/updates/check', {})
      this.loadedAt = Date.now()
    },
    async saveSettings(enabled: boolean, manifestUrl: string | null) {
      this.status = await api.put<UpdateStatus>('/admin/updates/settings', { enabled, manifest_url: manifestUrl })
      this.loadedAt = Date.now()
    },
    /** Signale une fois, par navigateur, qu'une mise à jour a été appliquée depuis la dernière visite. */
    announceInstalled() {
      const current = this.status?.current_version
      if (!current) return
      const previous = read(SEEN_KEY)
      if (previous && previous !== current) toast(`NextHop a été mis à jour : ${previous} → ${current}.`)
      write(SEEN_KEY, current)
    },
  },
})
