import ModuleSetting from '#models/module_setting'

export const MODULE_KEYS = ['pabx_circuit', 'fiber_circuit'] as const
export type ModuleKey = (typeof MODULE_KEYS)[number]

/** Désactivé par défaut tant qu'aucune ligne n'existe en base (ligne créée au premier enregistrement). */
export async function moduleFlags(): Promise<Record<ModuleKey, boolean>> {
  const row = await ModuleSetting.find(1)
  return { pabx_circuit: row?.pabxCircuitEnabled ?? false, fiber_circuit: row?.fiberCircuitEnabled ?? false }
}

export async function isModuleEnabled(key: ModuleKey): Promise<boolean> {
  return (await moduleFlags())[key]
}
