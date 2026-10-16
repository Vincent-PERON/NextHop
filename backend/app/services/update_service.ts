import { DateTime } from 'luxon'
import env from '#start/env'
import logger from '@adonisjs/core/services/logger'
import UpdateSetting from '#models/update_setting'
import UpdateHistory from '#models/update_history'
import { fetchText, parseHttpsUrl, SafeFetchError } from '#services/safe_fetch'
import { assess, ManifestError, parseManifest, parseSemver, type Assessment, type Manifest } from '#services/update_version'

/**
 * Module de mise à jour (phase 1 : assistée). L'application détecte les nouvelles versions et accompagne l'administrateur,
 * mais n'applique rien elle-même : elle n'a (volontairement) aucun accès à Docker. La procédure reste celle de
 * deploiment.md, présentée pas à pas dans Administration › Mises à jour.
 *
 * Seul appel sortant : la lecture du manifeste JSON publié par l'éditeur, désactivée tant qu'un super-utilisateur ne l'a
 * pas activée. La requête n'envoie que la version installée (en-tête User-Agent) — aucun identifiant, aucune donnée métier.
 */

const STALE_AFTER_HOURS = 12
const RETRY_AFTER_ERROR_HOURS = 1
const HISTORY_LIMIT = 20

export interface UpdateDeps {
  fetchText: (url: string, userAgent: string) => Promise<string>
  /** Dérogation de développement local (voir allowLocalManifest). */
  allowLocal: () => boolean
  now: () => DateTime
  currentVersion: () => string | null
  defaultManifestUrl: () => string | null
}

/**
 * Dérogation DÉVELOPPEMENT UNIQUEMENT : un manifeste en http, servi par un conteneur voisin, sans les contrôles d'adresse. Ignorée
 * dès que NODE_ENV n'est pas « development » (donc jamais en production, quelle que soit la variable).
 */
export const allowLocalManifest = (): boolean => env.get('NODE_ENV') === 'development' && env.get('UPDATE_ALLOW_LOCAL_MANIFEST', false) === true

const defaultDeps: UpdateDeps = {
  fetchText: (url, userAgent) => fetchText(url, { userAgent, allowLocal: allowLocalManifest() }),
  allowLocal: allowLocalManifest,
  now: () => DateTime.now(),
  currentVersion: () => env.get('APP_VERSION')?.trim() || null,
  defaultManifestUrl: () => env.get('UPDATE_MANIFEST_URL')?.trim() || null,
}
let deps: UpdateDeps = defaultDeps

/** Pour les tests : remplace tout ou partie des dépendances (réseau, horloge, version). */
export const setUpdateDeps = (d: Partial<UpdateDeps>): void => {
  deps = { ...deps, ...d }
}
export const resetUpdateDeps = (): void => {
  deps = defaultDeps
}

async function loadSettings(): Promise<UpdateSetting> {
  const existing = await UpdateSetting.find(1)
  if (existing) return existing
  const row = new UpdateSetting()
  row.id = 1
  row.enabled = false
  await row.save()
  return row
}

const effectiveUrl = (row: UpdateSetting) => row.manifestUrl ?? deps.defaultManifestUrl()

function readCache(row: UpdateSetting): Manifest | null {
  if (!row.cachedManifest) return null
  try {
    return parseManifest(JSON.parse(row.cachedManifest))
  } catch {
    return null
  }
}

/** Une vérification à la fois : plusieurs écrans ouverts ne doivent pas multiplier les appels sortants. */
let inflight: Promise<UpdateSetting> | null = null

export function checkNow(): Promise<UpdateSetting> {
  inflight ??= doCheck().finally(() => (inflight = null))
  return inflight
}

async function doCheck(): Promise<UpdateSetting> {
  const row = await loadSettings()
  const url = effectiveUrl(row)
  if (!row.enabled || !url) return row

  try {
    const body = await deps.fetchText(url, `NextHop/${deps.currentVersion() ?? 'dev'}`)
    let json: unknown
    try {
      json = JSON.parse(body)
    } catch {
      throw new ManifestError("Manifeste invalide : le fichier n'est pas du JSON valide.")
    }
    parseManifest(json) // valide (lève ManifestError) ; on garde le JSON d'origine, relu et revalidé à chaque lecture du cache
    row.cachedManifest = JSON.stringify(json)
    row.lastError = null
  } catch (e) {
    // Messages des erreurs prévues (réseau, format) affichés tels quels ; toute autre erreur reste dans les journaux.
    if (e instanceof SafeFetchError || e instanceof ManifestError) row.lastError = e.message.slice(0, 300)
    else {
      logger.error({ err: e }, 'vérification des mises à jour : erreur inattendue')
      row.lastError = 'La vérification a échoué.'
    }
  }
  row.lastCheckedAt = deps.now()
  await row.save()
  return row
}

/** Compare la version courante à celle mémorisée : un changement = une mise à jour appliquée. */
async function reconcileInstalled(row: UpdateSetting) {
  const current = deps.currentVersion()
  if (!current || row.installedVersion === current) return
  await UpdateHistory.create({ fromVersion: row.installedVersion, toVersion: current, appliedAt: deps.now() })
  row.installedVersion = current
  await row.save()
}

function isStale(row: UpdateSetting): boolean {
  const now = deps.now()
  if (!row.lastCheckedAt) return true
  const hours = now.diff(row.lastCheckedAt, 'hours').hours
  return hours >= (row.lastError ? RETRY_AFTER_ERROR_HOURS : STALE_AFTER_HOURS)
}

export interface UpdateStatus {
  current_version: string | null
  /** Version au format X.Y.Z : comparaison possible (faux pour une installation de développement). */
  version_known: boolean
  enabled: boolean
  manifest_url: string | null
  default_manifest_url: string | null
  last_checked_at: string | null
  last_error: string | null
  state: 'disabled' | 'unknown_version' | 'not_checked' | 'up_to_date' | 'available' | 'unreachable'
  update: Assessment | null
  history: { from_version: string | null; to_version: string; applied_at: string }[]
}

export async function getStatus(opts: { refresh?: boolean } = {}): Promise<UpdateStatus> {
  let row = await loadSettings()
  await reconcileInstalled(row)

  const url = effectiveUrl(row)
  if (opts.refresh !== false && row.enabled && url && isStale(row)) row = await checkNow()

  const current = deps.currentVersion()
  const known = !!parseSemver(current)
  const manifest = readCache(row)
  const assessment = manifest ? assess(current, manifest) : null

  let state: UpdateStatus['state']
  if (!row.enabled || !url) state = 'disabled'
  else if (!known) state = 'unknown_version'
  else if (!assessment) state = 'not_checked'
  else state = assessment.state

  const history = await UpdateHistory.query().orderBy('id', 'desc').limit(HISTORY_LIMIT)
  return {
    current_version: current,
    version_known: known,
    enabled: row.enabled,
    manifest_url: row.manifestUrl,
    default_manifest_url: deps.defaultManifestUrl(),
    last_checked_at: row.lastCheckedAt?.toISO() ?? null,
    last_error: row.lastError,
    state,
    update: assessment && assessment.state !== 'up_to_date' ? assessment : null,
    history: history.map((h) => ({ from_version: h.fromVersion, to_version: h.toVersion, applied_at: h.appliedAt.toISO()! })),
  }
}

export async function saveSettings(input: { enabled: boolean; manifestUrl: string | null }): Promise<{ before: Record<string, unknown>; after: Record<string, unknown> }> {
  const row = await loadSettings()
  const manifestUrl = input.manifestUrl ? parseHttpsUrl(input.manifestUrl, { allowLocal: deps.allowLocal() }).toString() : null
  const before = { enabled: row.enabled, manifest_url: row.manifestUrl }
  const urlChanged = manifestUrl !== row.manifestUrl
  row.enabled = input.enabled
  row.manifestUrl = manifestUrl
  // Autre source = autre manifeste : l'ancien résultat ne doit pas être présenté comme celui de la nouvelle adresse.
  if (urlChanged) {
    row.cachedManifest = null
    row.lastCheckedAt = null
    row.lastError = null
  }
  await row.save()
  return { before, after: { enabled: row.enabled, manifest_url: row.manifestUrl } }
}
