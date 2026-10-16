/**
 * Versions et manifeste de mise à jour — logique pure (aucun accès réseau ni base), donc testable seule.
 *
 * Le manifeste est un fichier JSON publié par l'éditeur : la liste des versions disponibles avec, pour chacune, ce
 * qu'elle apporte et ce qu'elle impose à l'administrateur (migration de base, indisponibilité, ruptures).
 * Le « type » d'une mise à jour (correctif / mineure / majeure) se déduit des numéros de version (X.Y.Z), pas du fichier :
 * l'éditeur ne peut donc pas présenter une version majeure comme un simple correctif.
 */

export type UpdateType = 'patch' | 'minor' | 'major'
export type Downtime = 'none' | 'short' | 'long'

export interface Semver {
  major: number
  minor: number
  patch: number
}

// Strictement X.Y.Z (un « v » initial toléré) : pas de préversion ni de métadonnées, qui rendraient l'ordre ambigu.
const SEMVER = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/

export function parseSemver(raw: string | null | undefined): Semver | null {
  const m = typeof raw === 'string' ? SEMVER.exec(raw.trim()) : null
  return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) } : null
}

export const formatSemver = (v: Semver) => `${v.major}.${v.minor}.${v.patch}`

export function compareSemver(a: Semver, b: Semver): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch
}

/** Type de la mise à jour qui mène de `from` à `to` (to > from). */
export function updateTypeBetween(from: Semver, to: Semver): UpdateType {
  if (to.major !== from.major) return 'major'
  if (to.minor !== from.minor) return 'minor'
  return 'patch'
}

export interface ManifestRelease {
  version: string
  releasedAt: string | null
  summary: string
  notes: string[]
  security: boolean
  requiresMigration: boolean
  downtime: Downtime
  breaking: string[]
  /** Version minimale déjà installée pour passer directement à celle-ci (sinon, mise à jour en plusieurs étapes). */
  requiresFrom: string | null
  notesUrl: string | null
}

export interface Manifest {
  releases: ManifestRelease[]
}

export class ManifestError extends Error {}

const DOWNTIMES: Downtime[] = ['none', 'short', 'long']
const DOWNTIME_RANK: Record<Downtime, number> = { none: 0, short: 1, long: 2 }
const MAX_RELEASES = 200

const fail = (message: string): never => {
  throw new ManifestError(message)
}

function text(v: unknown, field: string, max: number, required = false): string | null {
  if (v === undefined || v === null || v === '') return required ? fail(`Manifeste invalide : « ${field} » est obligatoire.`) : null
  if (typeof v !== 'string' || v.length > max) return fail(`Manifeste invalide : « ${field} » doit être un texte de ${max} caractères au plus.`)
  const trimmed = v.trim()
  if (!trimmed && required) return fail(`Manifeste invalide : « ${field} » est obligatoire.`)
  return trimmed || null
}

function textList(v: unknown, field: string, maxItems: number, maxLen: number): string[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > maxItems) return fail(`Manifeste invalide : « ${field} » doit être une liste de ${maxItems} éléments au plus.`)
  return v.map((x) => text(x, field, maxLen, true) as string)
}

function bool(v: unknown, field: string): boolean {
  if (v === undefined || v === null) return false
  if (typeof v !== 'boolean') return fail(`Manifeste invalide : « ${field} » doit être vrai ou faux.`)
  return v
}

function httpsUrl(v: unknown, field: string): string | null {
  const s = text(v, field, 300)
  if (!s) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return fail(`Manifeste invalide : « ${field} » n'est pas une adresse valide.`)
  }
  if (u.protocol !== 'https:' || u.username || u.password) return fail(`Manifeste invalide : « ${field} » doit être une adresse https sans identifiants.`)
  return u.toString()
}

/** Valide et normalise un manifeste (clés inconnues ignorées). Lève ManifestError avec un message lisible. */
export function parseManifest(raw: unknown): Manifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('Manifeste invalide : un objet JSON est attendu.')
  const o = raw as Record<string, unknown>
  if (o.schema !== 1) return fail('Manifeste invalide : version de format non prise en charge (« schema » doit valoir 1).')
  if (!Array.isArray(o.releases) || o.releases.length === 0 || o.releases.length > MAX_RELEASES) {
    return fail(`Manifeste invalide : « releases » doit contenir entre 1 et ${MAX_RELEASES} versions.`)
  }

  const seen = new Set<string>()
  const releases = o.releases.map((entry, i): ManifestRelease => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return fail(`Manifeste invalide : la version n°${i + 1} n'est pas un objet.`)
    const r = entry as Record<string, unknown>
    const sv = typeof r.version === 'string' ? parseSemver(r.version) : null
    if (!sv) return fail(`Manifeste invalide : la version n°${i + 1} n'est pas au format X.Y.Z.`)
    const version = formatSemver(sv as Semver)
    if (seen.has(version)) return fail(`Manifeste invalide : la version ${version} apparaît deux fois.`)
    seen.add(version)

    const releasedAt = text(r.released_at, 'released_at', 10)
    if (releasedAt && !/^\d{4}-\d{2}-\d{2}$/.test(releasedAt)) return fail(`Manifeste invalide : « released_at » de ${version} doit être de la forme AAAA-MM-JJ.`)
    const downtimeRaw = r.downtime === undefined || r.downtime === null ? 'short' : r.downtime
    if (!DOWNTIMES.includes(downtimeRaw as Downtime)) return fail(`Manifeste invalide : « downtime » de ${version} doit valoir none, short ou long.`)
    const requiresFromRaw = text(r.requires_from, 'requires_from', 20)
    const requiresFrom = requiresFromRaw ? parseSemver(requiresFromRaw) : null
    if (requiresFromRaw && !requiresFrom) return fail(`Manifeste invalide : « requires_from » de ${version} n'est pas au format X.Y.Z.`)

    return {
      version,
      releasedAt,
      summary: text(r.summary, 'summary', 500, true) as string,
      notes: textList(r.notes, 'notes', 30, 400),
      security: bool(r.security, 'security'),
      requiresMigration: bool(r.requires_migration, 'requires_migration'),
      downtime: downtimeRaw as Downtime,
      breaking: textList(r.breaking, 'breaking', 20, 400),
      requiresFrom: requiresFrom ? formatSemver(requiresFrom) : null,
      notesUrl: httpsUrl(r.notes_url, 'notes_url'),
    }
  })
  return { releases }
}

export interface AssessedRelease extends ManifestRelease {
  /** Type de cette version par rapport à la précédente publiée. */
  type: UpdateType
}

export interface Assessment {
  state: 'up_to_date' | 'available' | 'unreachable'
  /** Version proposée (la plus récente atteignable directement depuis la version installée). */
  target: string | null
  /** Version la plus récente publiée. */
  latest: string | null
  /** Plus d'une étape est nécessaire pour atteindre la dernière version. */
  stepwise: boolean
  type: UpdateType | null
  security: boolean
  requiresMigration: boolean
  downtime: Downtime | null
  breaking: { version: string; text: string }[]
  /** Versions comprises entre la version installée (exclue) et la version proposée (incluse), la plus récente d'abord. */
  releases: AssessedRelease[]
}

const EMPTY: Assessment = {
  state: 'up_to_date', target: null, latest: null, stepwise: false, type: null, security: false,
  requiresMigration: false, downtime: null, breaking: [], releases: [],
}

/**
 * Compare la version installée au manifeste. Renvoie null quand la version installée n'est pas un X.Y.Z
 * (installation de développement) : on ne notifie alors rien plutôt que de comparer au hasard.
 */
export function assess(installed: string | null, manifest: Manifest): Assessment | null {
  const cur = parseSemver(installed)
  if (!cur) return null

  const sorted = manifest.releases
    .map((r) => ({ r, v: parseSemver(r.version) as Semver }))
    .sort((a, b) => compareSemver(a.v, b.v))
  const newer = sorted.filter((x) => compareSemver(x.v, cur) > 0)
  if (!newer.length) return { ...EMPTY }

  const latest = newer[newer.length - 1]
  // Dernière version atteignable directement : celle dont l'éventuelle exigence « requires_from » est déjà satisfaite.
  const reachable = newer.filter((x) => !x.r.requiresFrom || compareSemver(cur, parseSemver(x.r.requiresFrom) as Semver) >= 0)
  if (!reachable.length) return { ...EMPTY, state: 'unreachable', latest: latest.r.version, stepwise: true }
  const target = reachable[reachable.length - 1]

  const chain = newer.filter((x) => compareSemver(x.v, target.v) <= 0)
  const releases: AssessedRelease[] = chain
    .map((x) => {
      const idx = sorted.indexOf(x)
      const prev = idx > 0 ? sorted[idx - 1].v : cur
      return { ...x.r, type: updateTypeBetween(prev, x.v) }
    })
    .reverse()

  return {
    state: 'available',
    target: target.r.version,
    latest: latest.r.version,
    stepwise: target.r.version !== latest.r.version,
    type: updateTypeBetween(cur, target.v),
    security: chain.some((x) => x.r.security),
    requiresMigration: chain.some((x) => x.r.requiresMigration),
    downtime: chain.reduce<Downtime>((worst, x) => (DOWNTIME_RANK[x.r.downtime] > DOWNTIME_RANK[worst] ? x.r.downtime : worst), 'none'),
    breaking: chain.flatMap((x) => x.r.breaking.map((t) => ({ version: x.r.version, text: t }))),
    releases,
  }
}
