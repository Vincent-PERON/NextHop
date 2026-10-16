#!/usr/bin/env node
// Prépare une nouvelle version : crée releases/X.Y.Z.md (brouillon à relire) et aligne la version par défaut de
// docker-compose.client.yml. À lancer AVANT de poser l'étiquette git.
//
//   node tools/release/new-release.mjs 1.1.0
//
// Le brouillon reprend les titres des commits depuis la dernière étiquette et signale si des migrations de base ont été ajoutées.
// Relisez-le, réécrivez les notes pour des administrateurs (pas pour des développeurs), indiquez « security » et « breaking » si besoin.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MIGRATIONS_DIR, compareVersions, loadReleases, parseVersion } from './releases.mjs'

const version = process.argv[2]
if (!parseVersion(version)) {
  console.error('Usage : node tools/release/new-release.mjs X.Y.Z')
  process.exit(1)
}
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const file = join('releases', `${version}.md`)
if (existsSync(file)) {
  console.error(`${file} existe déjà.`)
  process.exit(1)
}
const previous = existsSync('releases') ? loadReleases('releases').map((r) => r.version).filter((v) => compareVersions(v, version) < 0).pop() : undefined
if (!previous) console.warn('Première version : aucune version précédente trouvée dans releases/.')

let subjects = []
let migration = false
if (previous) {
  try {
    subjects = git('log', '--no-merges', '--pretty=%s', `v${previous}..HEAD`).split('\n').filter(Boolean).slice(0, 30)
    migration = git('diff', '--name-only', '--diff-filter=AMR', `v${previous}`, 'HEAD', '--', MIGRATIONS_DIR).length > 0
  } catch {
    console.warn(`Étiquette v${previous} introuvable : brouillon sans historique (git fetch --tags).`)
  }
}
const today = new Date().toISOString().slice(0, 10)
const body = [
  '---',
  `date: ${today}`,
  'summary: À RÉDIGER — une phrase pour les administrateurs.',
  'security: false',
  'downtime: short',
  ...(migration ? ['requires_migration: true   # des migrations de base ont été ajoutées depuis ' + previous] : []),
  '---',
  ...(subjects.length ? subjects.map((s) => `- ${s.replace(/\s+/g, ' ').slice(0, 380)}`) : ['- À RÉDIGER']),
  '',
].join('\n')
writeFileSync(file, body)

// Version par défaut des images de l'installation client (docker-compose.client.yml).
const compose = 'docker-compose.client.yml'
if (existsSync(compose)) {
  const src = readFileSync(compose, 'utf8')
  const next = src.replace(/\$\{NEXTHOP_VERSION:-[0-9.]+\}/g, `\${NEXTHOP_VERSION:-${version}}`)
  if (next !== src) writeFileSync(compose, next)
}
console.log(`Créé : ${file}${migration ? ' (migrations de base détectées)' : ''}`)
console.log('Ensuite : relire les notes, commiter, fusionner dans main, puis  git tag v' + version + ' && git push origin v' + version)
