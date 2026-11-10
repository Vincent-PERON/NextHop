import { defineStore } from 'pinia'
import { api, ApiError } from '@/api/client'
import type { ModuleKey } from '@/navigation'

interface ModuleFlags {
  pabx_circuit_enabled: boolean
  fiber_circuit_enabled: boolean
  phpipam_import_enabled: boolean
  rack_inspection_enabled: boolean
  exploitation_enabled: boolean
}

const DEFAULT_FLAGS: ModuleFlags = {
  pabx_circuit_enabled: false,
  fiber_circuit_enabled: false,
  phpipam_import_enabled: false,
  rack_inspection_enabled: false,
  exploitation_enabled: false,
}

const CACHE_KEY = 'nexthop-modules-cache'

function readCache(): ModuleFlags | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? (JSON.parse(raw) as ModuleFlags) : null
  } catch {
    return null
  }
}
function writeCache(flags: ModuleFlags) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(flags))
  } catch {
    /* stockage indisponible : sans impact en ligne, juste pas de reprise hors-ligne */
  }
}

/** Modules optionnels (Administration → Modules) : masqués dans la navigation quand désactivés. */
export const useModules = defineStore('modules', {
  state: () => ({ flags: { ...DEFAULT_FLAGS }, ready: false }),
  getters: {
    pabxEnabled: (s) => s.flags.pabx_circuit_enabled,
    fiberEnabled: (s) => s.flags.fiber_circuit_enabled,
    phpipamImportEnabled: (s) => s.flags.phpipam_import_enabled,
    rackInspectionEnabled: (s) => s.flags.rack_inspection_enabled,
    exploitationEnabled: (s) => s.flags.exploitation_enabled,
    enabledModules: (s): Record<ModuleKey, boolean> => ({
      pabx_circuit: s.flags.pabx_circuit_enabled,
      fiber_circuit: s.flags.fiber_circuit_enabled,
      phpipam_import: s.flags.phpipam_import_enabled,
      rack_inspection: s.flags.rack_inspection_enabled,
      exploitation: s.flags.exploitation_enabled,
    }),
  },
  actions: {
    async init() {
      try {
        this.flags = await api.get<ModuleFlags>('/modules')
        writeCache(this.flags)
      } catch (e) {
        if (e instanceof ApiError) {
          this.flags = { ...DEFAULT_FLAGS }
        } else {
          // Panne réseau pure (hors-ligne) : on garde les droits de module connus pour ne pas couper
          // l'accès à une ronde des baies en cours (voir @/offline).
          this.flags = readCache() ?? { ...DEFAULT_FLAGS }
        }
      }
      this.ready = true
    },
    async refresh() {
      this.flags = await api.get<ModuleFlags>('/modules')
      writeCache(this.flags)
    },
  },
})
