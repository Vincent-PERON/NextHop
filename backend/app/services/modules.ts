import ModuleSetting from '#models/module_setting'
import { hasFeature } from '#services/license'

export const MODULE_KEYS = ['pabx_circuit', 'fiber_circuit', 'phpipam_import', 'rack_inspection', 'exploitation'] as const
export type ModuleKey = (typeof MODULE_KEYS)[number]

/** Réglages bruts enregistrés par l'administrateur (sans tenir compte de la licence) : désactivé par défaut tant qu'aucune ligne n'existe en base. */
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

/** Licence couvrant le bloc générique « modules » (PABX, Fibre, et Import phpIPAM par défaut). */
export async function modulesLicensed(): Promise<boolean> {
  return hasFeature('modules')
}

/** L'import phpIPAM peut aussi être licencié seul (vente à l'acte), sans débloquer PABX/Fibre. */
export async function phpipamImportLicensed(): Promise<boolean> {
  if (await modulesLicensed()) return true
  return hasFeature('phpipam_import')
}

/** Licence dédiée, volontairement indépendante de `modules` (métier différent : inspection physique, pas PABX/Fibre). */
export async function rackInspectionLicensed(): Promise<boolean> {
  return hasFeature('rack_inspection')
}

/**
 * Pour les tests UNIQUEMENT : remplace la vérification de licence d'un module (une licence signée ne peut pas être fabriquée dans
 * un test : la clé privée de l'éditeur n'est jamais dans ce dépôt). L'application ne l'appelle jamais ; sans appel, la vraie
 * vérification s'applique. À remettre à `null` en fin de test.
 */
let licenseCheckOverride: ((key: ModuleKey) => Promise<boolean>) | null = null
export const setModuleLicenseCheck = (fn: ((key: ModuleKey) => Promise<boolean>) | null): void => {
  licenseCheckOverride = fn
}

/** Licence dédiée, indépendante de `modules` et de `rack_inspection` : exploitation du réseau (registre des modifications, incidents). */
export async function exploitationLicensed(): Promise<boolean> {
  if (licenseCheckOverride) return licenseCheckOverride('exploitation')
  return hasFeature('exploitation')
}

function licensedFor(key: ModuleKey): Promise<boolean> {
  if (licenseCheckOverride && key !== 'exploitation') return licenseCheckOverride(key)
  if (key === 'exploitation') return exploitationLicensed()
  if (key === 'phpipam_import') return phpipamImportLicensed()
  if (key === 'rack_inspection') return rackInspectionLicensed()
  return modulesLicensed()
}

/** État effectif (réglage ET licence) : c'est celui-ci qui doit conditionner tout accès réel. */
export async function isModuleEnabled(key: ModuleKey): Promise<boolean> {
  if (!(await licensedFor(key))) return false
  return (await moduleFlags())[key]
}
