import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ReleaseError, buildManifestSource, compareVersions, loadReleases, parseReleaseFile } from '../releases.mjs'

const file = (extra = '', body = '- une note\n') => `---\ndate: 2026-11-02\nsummary: Un résumé.\n${extra}---\n${body}`

test('parse : valeurs par défaut et notes', () => {
  const r = parseReleaseFile('1.1.0', file())
  assert.equal(r.version, '1.1.0')
  assert.equal(r.downtime, 'short')
  assert.equal(r.security, false)
  assert.deepEqual(r.notes, ['une note'])
  assert.equal(r.declaredMigration, undefined)
})

test('parse : tous les champs, listes et commentaires', () => {
  const r = parseReleaseFile(
    '2.0.0',
    file('security: true  # urgent\ndowntime: long\nrequires_migration: true\nrequires_from: 1.1.0\nnotes_url: https://exemple.fr/n\nbreaking:\n  - Jetons à régénérer\n  - "Avec: deux-points"\n')
  )
  assert.equal(r.security, true)
  assert.equal(r.downtime, 'long')
  assert.equal(r.declaredMigration, true)
  assert.equal(r.requires_from, '1.1.0')
  assert.deepEqual(r.breaking, ['Jetons à régénérer', 'Avec: deux-points'])
})

test('parse : rejette les fichiers incorrects', () => {
  const bad = (version, text, re) => assert.throws(() => parseReleaseFile(version, text), (e) => e instanceof ReleaseError && re.test(e.message))
  bad('1.0', file(), /X\.Y\.Z/)
  bad('1.0.0', 'pas d\'en-tête', /commencer/)
  bad('1.0.0', '---\ndate: 2026-11-02\nsummary: x\n', /fermé/)
  bad('1.0.0', file('inconnue: 1\n'), /clé inconnue/)
  bad('1.0.0', file('downtime: long\ndowntime: none\n'), /double/)
  bad('1.0.0', file('downtime: parfois\n'), /downtime/)
  bad('1.0.0', file('security: oui\n'), /true/)
  bad('1.0.0', file('notes_url: http://exemple.fr\n'), /https/)
  bad('1.0.0', file('notes_url: https://u:p@exemple.fr\n'), /https/)
  bad('1.1.0', file('requires_from: 1.2.0\n'), /antérieure/)
  bad('1.0.0', file('', 'du texte libre\n'), /puces/)
  bad('1.0.0', '---\ndate: demain\nsummary: x\n---\n', /date/)
  bad('1.0.0', '---\ndate: 2026-11-02\n---\n', /summary/)
  bad('1.0.0', file('', '- ' + 'x'.repeat(401) + '\n'), /400/)
})

test('tri sémantique (pas alphabétique)', () => {
  assert.ok(compareVersions('1.10.0', '1.9.0') > 0)
  assert.ok(compareVersions('2.0.0', '1.99.99') > 0)
})

// --- dépôt git jetable : migrations et étiquettes
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'nh-rel-'))
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@t.t')
  git('config', 'user.name', 't')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'tag.gpgsign', 'false')
  mkdirSync(join(dir, 'backend/database/migrations'), { recursive: true })
  mkdirSync(join(dir, 'releases'))
  const commit = (msg, files = {}) => {
    for (const [p, c] of Object.entries(files)) writeFileSync(join(dir, p), c)
    git('add', '-A')
    git('commit', '-q', '-m', msg)
  }
  return { dir, git, commit }
}
const rel = (dir, v, extra = '') => writeFileSync(join(dir, 'releases', `${v}.md`), file(extra))

test('manifeste : migration détectée, jamais minimisée', () => {
  const { dir, git, commit } = repo()
  rel(dir, '1.0.0')
  commit('v1', { 'backend/database/migrations/001.ts': 'a' })
  git('tag', 'v1.0.0')
  rel(dir, '1.0.1')
  commit('correctif', { 'backend/x.ts': 'b' })
  git('tag', 'v1.0.1')
  rel(dir, '1.1.0')
  commit('feature', { 'backend/database/migrations/002.ts': 'c' })
  git('tag', 'v1.1.0')

  const m = buildManifestSource(loadReleases(join(dir, 'releases')), { repo: dir })
  assert.deepEqual(m.releases.map((r) => [r.version, !!r.requires_migration]), [['1.0.0', false], ['1.0.1', false], ['1.1.0', true]])

  rel(dir, '1.1.0', 'requires_migration: false\n') // tentative de minimiser
  assert.throws(() => buildManifestSource(loadReleases(join(dir, 'releases')), { repo: dir }), /migrations de base ont été ajoutées/)
})

test('manifeste : une version non étiquetée ou retirée n\'est pas annoncée', () => {
  const { dir, git, commit } = repo()
  rel(dir, '1.0.0')
  commit('v1')
  git('tag', 'v1.0.0')
  rel(dir, '1.1.0')
  commit('pas encore publié')
  let m = buildManifestSource(loadReleases(join(dir, 'releases')), { repo: dir })
  assert.deepEqual(m.releases.map((r) => r.version), ['1.0.0'])

  git('tag', 'v1.1.0')
  rel(dir, '1.1.0', 'withdrawn: true\n')
  m = buildManifestSource(loadReleases(join(dir, 'releases')), { repo: dir })
  assert.deepEqual(m.releases.map((r) => r.version), ['1.0.0'])
})

test('manifeste : détection impossible sans étiquettes → erreur explicite', () => {
  const { dir, git, commit } = repo()
  rel(dir, '1.0.0')
  rel(dir, '1.1.0')
  commit('tout')
  assert.throws(() => buildManifestSource(loadReleases(join(dir, 'releases')), { repo: dir, onlyTagged: false }), /impossible de détecter/)
  rel(dir, '1.1.0', 'requires_migration: true\n') // déclaration explicite acceptée
  const m = buildManifestSource(loadReleases(join(dir, 'releases')), { repo: dir, onlyTagged: false })
  assert.equal(m.releases[1].requires_migration, true)
  git('status')
})
