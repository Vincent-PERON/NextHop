#!/usr/bin/env node
// Fabrique le manifeste SOURCE (non signé) à partir des notes de version releases/X.Y.Z.md.
//
//   node tools/release/build-manifest.mjs [--releases releases] [--repo .] [--out maj.json] [--all]
//
// Sans --all, seules les versions dont l'étiquette git vX.Y.Z existe sont annoncées (voir releases.mjs). Les migrations de base
// sont détectées entre étiquettes. Étape suivante : sign-manifest.mjs --in <ce fichier>.
import { writeFileSync } from 'node:fs'
import { ReleaseError, buildManifestSource, loadReleases } from './releases.mjs'

const args = { releases: 'releases', repo: '.', out: 'maj.json' }
let all = false
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i]
  if (k === '--all') all = true
  else if (['--releases', '--repo', '--out'].includes(k) && process.argv[i + 1] !== undefined) args[k.slice(2)] = process.argv[++i]
  else {
    console.error(`Argument inattendu : ${k}\nUsage : build-manifest.mjs [--releases dossier] [--repo dépôt] [--out fichier] [--all]`)
    process.exit(1)
  }
}
try {
  const manifest = buildManifestSource(loadReleases(args.releases), { repo: args.repo, onlyTagged: !all })
  writeFileSync(args.out, JSON.stringify(manifest, null, 2) + '\n')
  console.log(`${args.out} : ${manifest.releases.length} version(s) annoncée(s) — ${manifest.releases.map((r) => r.version + (r.requires_migration ? ' (base)' : '') + (r.security ? ' (sécurité)' : '')).join(', ')}`)
} catch (e) {
  if (!(e instanceof ReleaseError)) throw e
  console.error(`Erreur : ${e.message}`)
  process.exit(1)
}
