import { defineStore } from 'pinia'
import { api, ApiError } from '@/api/client'
import type { ModuleKey } from '@/navigation'

interface ModuleFlags {
  pabx_circuit_enabled: boolean
  fiber_circuit_enabled: boolean
  phpipam_import_enabled: boolean
  rack_inspection_enabled: boolean
  exploitation_enabled: boolean
  licensed: boolean
  phpipam_import_licensed: boolean
  ldap_sso_licensed: boolean
  rack_inspection_licensed: boolean
  exploitation_licensed: boolean
}

const DEFAULT_FLAGS: ModuleFlags = {
  pabx_circuit_enabled: false,
  fiber_circuit_enabled: false,
  phpipam_import_enabled: false,
  rack_inspection_enabled: false,
  exploitation_enabled: false,
  licensed: false,
  phpipam_import_licensed: false,
  ldap_sso_licensed: false,
  rack_inspection_licensed: false,
  exploitation_licensed: false,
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

/** Modules optionnels (Administration → Licence & Modules) : masqués dans la navigation quand désactivés ou sans licence. */
export const useModules = defineStore('modules', {
  state: () => ({ flags: { ...DEFAULT_FLAGS }, ready: false }),
  getters: {
    licensed: (s) => s.flags.licensed,
    // L'import phpIPAM peut être licencié seul (vente à l'acte) ou via la licence « modules » générale.
    phpipamImportLicensed: (s) => s.flags.phpipam_import_licensed,
    ldapSsoLicensed: (s) => s.flags.ldap_sso_licensed,
    // La ronde des baies est une licence dédiée, indépendante de « modules » (métier différent du PABX/Fibre).
    rackInspectionLicensed: (s) => s.flags.rack_inspection_licensed,
    // L'exploitation (registre des modifications réseau) a elle aussi sa licence dédiée.
    exploitationLicensed: (s) => s.flags.exploitation_licensed,
    // Effectif = réglage enregistré ET licence valide : c'est ce qui conditionne la navigation.
    pabxEnabled: (s) => s.flags.pabx_circuit_enabled && s.flags.licensed,
    fiberEnabled: (s) => s.flags.fiber_circuit_enabled && s.flags.licensed,
    phpipamImportEnabled: (s) => s.flags.phpipam_import_enabled && s.flags.phpipam_import_licensed,
    rackInspectionEnabled: (s) => s.flags.rack_inspection_enabled && s.flags.rack_inspection_licensed,
    exploitationEnabled: (s) => s.flags.exploitation_enabled && s.flags.exploitation_licensed,
    enabledModules: (s): Record<ModuleKey, boolean> => ({
      pabx_circuit: s.flags.pabx_circuit_enabled && s.flags.licensed,
      fiber_circuit: s.flags.fiber_circuit_enabled && s.flags.licensed,
      phpipam_import: s.flags.phpipam_import_enabled && s.flags.phpipam_import_licensed,
      rack_inspection: s.flags.rack_inspection_enabled && s.flags.rack_inspection_licensed,
      exploitation: s.flags.exploitation_enabled && s.flags.exploitation_licensed,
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
