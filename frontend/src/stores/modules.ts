import { defineStore } from 'pinia'
import { api } from '@/api/client'
import type { ModuleKey } from '@/navigation'

interface ModuleFlags {
  pabx_circuit_enabled: boolean
  fiber_circuit_enabled: boolean
}

const DEFAULT_FLAGS: ModuleFlags = { pabx_circuit_enabled: false, fiber_circuit_enabled: false }

/** Modules optionnels (Administration → Modules) : masqués dans la navigation quand désactivés. */
export const useModules = defineStore('modules', {
  state: () => ({ flags: { ...DEFAULT_FLAGS }, ready: false }),
  getters: {
    pabxEnabled: (s) => s.flags.pabx_circuit_enabled,
    fiberEnabled: (s) => s.flags.fiber_circuit_enabled,
    enabledModules: (s): Record<ModuleKey, boolean> => ({ pabx_circuit: s.flags.pabx_circuit_enabled, fiber_circuit: s.flags.fiber_circuit_enabled }),
  },
  actions: {
    async init() {
      try {
        this.flags = await api.get<ModuleFlags>('/modules')
      } catch {
        this.flags = { ...DEFAULT_FLAGS }
      }
      this.ready = true
    },
    async refresh() {
      this.flags = await api.get<ModuleFlags>('/modules')
    },
  },
})
