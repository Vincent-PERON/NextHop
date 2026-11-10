import ModuleSetting from '#models/module_setting'

export const MODULE_KEYS = ['pabx_circuit', 'fiber_circuit', 'phpipam_import', 'rack_inspection', 'exploitation'] as const
export type ModuleKey = (typeof MODULE_KEYS)[number]

/** Réglages enregistrés par l'administrateur : désactivé par défaut tant qu'aucune ligne n'existe en base. */
export async function moduleFlags(): Promise<Record<ModuleKey, boolean>> {
  const row = await ModuleSetting.find(1)
  return {
    pabx_circuit: row?.pabxCircuitEnabled ?? false,
    fiber_circuit: row?.fiberCircuitEnabled ?? false,
    phpipam_import: row?.phpipamImportEnabled ?? false,
    rack_inspection: row?.rackInspectionEnabled ?? false,
    exploitation: row?.exploitationEnabled ?? false,
  }
}

/** Un module est actif quand l'administrateur l'a activé. */
export async function isModuleEnabled(key: ModuleKey): Promise<boolean> {
  return (await moduleFlags())[key]
}
