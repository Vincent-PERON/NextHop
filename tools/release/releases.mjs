// Notes de version → manifeste de mises à jour (source), sans dépendance externe.
//
// Chaque version publiée a UN fichier  releases/X.Y.Z.md  :
//
//   ---
//   date: 2026-11-02
//   summary: Nouveau module et améliorations du journal d'audit.
//   security: false              # facultatif (défaut : false)
//   downtime: short              # none | short | long (défaut : short)
//   requires_migration: true     # facultatif : détecté automatiquement (voir detectMigration), jamais sous-estimé
//   requires_from: 1.0.0         # facultatif : version minimale pour y accéder directement
//   notes_url: https://exemple.fr/notes/1.1.0   # facultatif, https
//   withdrawn: false             # true = version retirée : n'est plus annoncée
//   breaking:                    # facultatif : changements pouvant affecter l'utilisation
//     - Les anciens jetons d'API ne sont plus acceptés.
//   ---
//   - Journal d'audit : détail avant / après
//   - Export PDF des baies
//
// Le numéro de version vient du NOM du fichier (pas du contenu) ; les puces du corps sont les « notes ».
// Les règles de validation reproduisent backend/app/services/update_version.ts (parseManifest), qui reste la référence
// côté application : un fichier accepté ici l'est aussi par l'application.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export class ReleaseError extends Error {}
const fail = (msg) => {
  throw new ReleaseError(msg)
}

const SEMVER = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/
const DOWNTIMES = ['none', 'short', 'long']
const KEYS = new Set(['date', 'summary', 'security', 'downtime', 'requires_migration', 'requires_from', 'notes_url', 'withdrawn', 'breaking'])

export const parseVersion = (v) => {
  const m = typeof v === 'string' ? SEMVER.exec(v) : null
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
export const compareVersions = (a, b) => {
  const x = parseVersion(a)
  const y = parseVersion(b)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

/** « "texte" » (JSON) ou texte brut sur une ligne ; commentaire de fin de ligne « # … » accepté pour le texte brut. */
function scalar(raw, where) {
  const v = raw.trim()
  if (v.startsWith('"')) {
    try {
      const parsed = JSON.parse(v)
      if (typeof parsed !== 'string') throw new Error()
      return parsed
    } catch {
      return fail(`${where} : texte entre guillemets invalide.`)
    }
  }
  return v.replace(/\s+#.*$/, '').trim()
}

const bool = (raw, where) => {
  const v = scalar(raw, where)
  if (v === 'true') return true
  if (v === 'false') return false
  return fail(`${where} : « true » ou « false » attendu.`)
}

/** Analyse le contenu d'un fichier de version ; `version` vient du nom du fichier. */
export function parseReleaseFile(version, text) {
  const where = `releases/${version}.md`
  if (!parseVersion(version)) fail(`${where} : le nom du fichier doit être X.Y.Z.md.`)
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (lines[0] !== '---') fail(`${where} : le fichier doit commencer par « --- ».`)
  const end = lines.indexOf('---', 1)
  if (end < 0) fail(`${where} : l'en-tête n'est pas fermé par « --- ».`)

  const meta = {}
  let listKey = null
  for (const [i, line] of lines.slice(1, end).entries()) {
    const at = `${where}, ligne ${i + 2}`
    if (!line.trim() || line.trim().startsWith('#')) continue
    const item = /^\s+-\s+(.*)$/.exec(line)
    if (item) {
      if (listKey !== 'breaking') fail(`${at} : puce inattendue.`)
      meta.breaking.push(scalar(item[1], at))
      continue
    }
    const kv = /^([a-z_]+):(?:\s+(.*))?$/.exec(line)
    if (!kv) fail(`${at} : ligne non reconnue.`)
    const [, key, value = ''] = kv
    if (!KEYS.has(key)) fail(`${at} : clé inconnue « ${key} ».`)
    if (key in meta) fail(`${at} : clé « ${key} » en double.`)
    listKey = null
    if (key === 'breaking') {
      if (value.trim() && !value.trim().startsWith('#')) fail(`${at} : « breaking » est une liste (une puce « - » par ligne).`)
      meta.breaking = []
      listKey = 'breaking'
    } else if (key === 'security' || key === 'withdrawn' || key === 'requires_migration') meta[key] = bool(value, at)
    else meta[key] = scalar(value, at)
  }

  const notes = []
  for (const [i, line] of lines.slice(end + 1).entries()) {
    if (!line.trim()) continue
    const bullet = /^[-*]\s+(.+)$/.exec(line)
    if (!bullet) fail(`${where}, ligne ${end + 2 + i} : seules les puces « - » sont admises dans le corps (une note par puce).`)
    notes.push(bullet[1].trim())
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date ?? '') || Number.isNaN(Date.parse(meta.date))) fail(`${where} : « date » est obligatoire, au format AAAA-MM-JJ.`)
  if (!meta.summary) fail(`${where} : « summary » est obligatoire.`)
  if (meta.summary.length > 500) fail(`${where} : « summary » dépasse 500 caractères.`)
  const downtime = meta.downtime ?? 'short'
  if (!DOWNTIMES.includes(downtime)) fail(`${where} : « downtime » doit valoir none, short ou long.`)
  if (meta.requires_from && !parseVersion(meta.requires_from)) fail(`${where} : « requires_from » doit être X.Y.Z.`)
  if (meta.requires_from && compareVersions(meta.requires_from, version) >= 0) fail(`${where} : « requires_from » doit être antérieure à la version.`)
  if (meta.notes_url) {
    let u
    try {
      u = new URL(meta.notes_url)
    } catch {
      fail(`${where} : « notes_url » n'est pas une adresse valide.`)
    }
    if (u.protocol !== 'https:' || u.username || u.password || meta.notes_url.length > 300) fail(`${where} : « notes_url » doit être une adresse https sans identifiants (300 caractères au plus).`)
  }
  const breaking = meta.breaking ?? []
  if (notes.length > 30 || notes.some((n) => n.length > 400)) fail(`${where} : 30 notes au plus, de 400 caractères au plus.`)
  if (breaking.length > 20 || breaking.some((b) => !b || b.length > 400)) fail(`${where} : 20 ruptures au plus, de 400 caractères au plus.`)

  return {
    version,
    released_at: meta.date,
    summary: meta.summary,
    security: meta.security ?? false,
    downtime,
    declaredMigration: meta.requires_migration,
    requires_from: meta.requires_from || undefined,
    notes_url: meta.notes_url || undefined,
    withdrawn: meta.withdrawn ?? false,
    breaking,
    notes,
  }
}

/** Lit tous les fichiers releases/X.Y.Z.md, triés par version croissante. */
export function loadReleases(dir) {
  const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md')
  const list = files.map((f) => parseReleaseFile(f.slice(0, -3), readFileSync(join(dir, f), 'utf8')))
  return list.sort((a, b) => compareVersions(a.version, b.version))
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const tagExists = (cwd, tag) => {
  try {
    git(cwd, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`)
    return true
  } catch {
    return false
  }
}
export const MIGRATIONS_DIR = 'backend/database/migrations'

/**
 * Une migration de base a-t-elle été AJOUTÉE entre la version précédente et celle-ci ? (comparaison des étiquettes git vX.Y.Z)
 * Renvoie true/false, ou null si la comparaison est impossible (étiquette absente : clone incomplet, première version…).
 */
export function detectMigration(repo, previous, version) {
  if (!previous) return null
  if (!tagExists(repo, `v${previous}`) || !tagExists(repo, `v${version}`)) return null
  return git(repo, 'diff', '--name-only', '--diff-filter=AMR', `v${previous}`, `v${version}`, '--', MIGRATIONS_DIR).length > 0
}

/**
 * Fabrique le manifeste source (schema 1) à partir des fichiers de version.
 *  - `onlyTagged` : n'annonce que les versions dont l'étiquette git vX.Y.Z existe (une version fusionnée mais pas encore publiée
 *    ne doit jamais être annoncée aux clients) ;
 *  - requires_migration est DÉTECTÉ ; une déclaration « false » contredite par la détection est refusée (on ne minimise pas) ;
 *  - une version retirée (withdrawn) n'est pas annoncée.
 */
export function buildManifestSource(releases, { repo, onlyTagged = true } = {}) {
  if (!releases.length) fail('Aucune version dans releases/.')
  const out = []
  releases.forEach((r, i) => {
    if (r.withdrawn) return
    if (onlyTagged && repo && !tagExists(repo, `v${r.version}`)) return
    const previous = i > 0 ? releases[i - 1].version : null
    const detected = repo ? detectMigration(repo, previous, r.version) : null
    if (detected === true && r.declaredMigration === false) fail(`releases/${r.version}.md : « requires_migration: false » mais des migrations de base ont été ajoutées depuis ${previous}.`)
    if (r.declaredMigration === undefined && detected === null && previous) {
      fail(`releases/${r.version}.md : impossible de détecter les migrations (étiquettes git v${previous} / v${r.version} absentes). Récupérez les étiquettes (git fetch --tags) ou déclarez « requires_migration » explicitement.`)
    }
    const migration = r.declaredMigration === true || detected === true
    const entry = { version: r.version, released_at: r.released_at, summary: r.summary }
    if (r.security) entry.security = true
    if (migration) entry.requires_migration = true
    entry.downtime = r.downtime
    if (r.requires_from) entry.requires_from = r.requires_from
    if (r.breaking.length) entry.breaking = r.breaking
    if (r.notes.length) entry.notes = r.notes
    if (r.notes_url) entry.notes_url = r.notes_url
    out.push(entry)
  })
  if (!out.length) fail('Aucune version publiable (aucune étiquette git correspondante, ou toutes retirées).')
  return { schema: 1, releases: out }
}
