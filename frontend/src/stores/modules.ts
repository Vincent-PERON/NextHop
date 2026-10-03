import { defineStore } from 'pinia'
import { api } from '@/api/client'
import type { ModuleKey } from '@/navigation'

interface ModuleFlags {
  pabx_circuit_enabled: boolean
  fiber_circuit_enabled: boolean
  phpipam_import_enabled: boolean
  licensed: boolean
  phpipam_import_licensed: boolean
  ldap_sso_licensed: boolean
}

const DEFAULT_FLAGS: ModuleFlags = {
  pabx_circuit_enabled: false,
  fiber_circuit_enabled: false,
  phpipam_import_enabled: false,
  licensed: false,
  phpipam_import_licensed: false,
  ldap_sso_licensed: false,
}

/** Modules optionnels (Administration → Licence & Modules) : masqués dans la navigation quand désactivés ou sans licence. */
export const useModules = defineStore('modules', {
  state: () => ({ flags: { ...DEFAULT_FLAGS }, ready: false }),
  getters: {
    licensed: (s) => s.flags.licensed,
    // L'import phpIPAM peut être licencié seul (vente à l'acte) ou via la licence « modules » générale.
    phpipamImportLicensed: (s) => s.flags.phpipam_import_licensed,
    ldapSsoLicensed: (s) => s.flags.ldap_sso_licensed,
    // Effectif = réglage enregistré ET licence valide : c'est ce qui conditionne la navigation.
    pabxEnabled: (s) => s.flags.pabx_circuit_enabled && s.flags.licensed,
    fiberEnabled: (s) => s.flags.fiber_circuit_enabled && s.flags.licensed,
    phpipamImportEnabled: (s) => s.flags.phpipam_import_enabled && s.flags.phpipam_import_licensed,
    enabledModules: (s): Record<ModuleKey, boolean> => ({
      pabx_circuit: s.flags.pabx_circuit_enabled && s.flags.licensed,
      fiber_circuit: s.flags.fiber_circuit_enabled && s.flags.licensed,
      phpipam_import: s.flags.phpipam_import_enabled && s.flags.phpipam_import_licensed,
    }),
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
