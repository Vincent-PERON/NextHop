#!/usr/bin/env node
// Génère UNE FOIS la paire de clés Ed25519 qui signe les manifestes de mise à jour NextHop.
// Paire distincte de celle des licences (../nexthop-license-tool) : la compromission de l'une n'affecte pas l'autre.
//
//   node tools/release/generate-keypair.mjs <dossier-hors-dépôt> [identifiant-de-clé]
//
// La clé PRIVÉE ne doit JAMAIS se trouver dans le dépôt : ce script refuse d'écrire dans un dossier suivi par git.
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, realpathSync, rmdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const outDir = process.argv[2]
const kid = process.argv[3] ?? 'release-1'
if (!outDir) {
  console.error('Usage : node tools/release/generate-keypair.mjs <dossier-hors-dépôt> [identifiant-de-clé]')
  process.exit(1)
}
if (!/^[A-Za-z0-9._-]{1,64}$/.test(kid)) {
  console.error("Identifiant de clé invalide (lettres, chiffres, . _ - ; 64 caractères au plus).")
  process.exit(1)
}

mkdirSync(outDir, { recursive: true })
let dir = realpathSync(resolve(outDir))
for (let d = dir; ; d = dirname(d)) {
  if (existsSync(join(d, '.git'))) {
    console.error(`Refus : ${dir} est dans un dépôt git (${d}). Choisissez un dossier HORS de tout dépôt pour la clé privée.`)
    try {
      rmdirSync(dir) // retire le dossier qu'on vient de créer (échoue s'il n'est pas vide : on n'y touche pas)
    } catch {
      /* conservé */
    }
    process.exit(1)
  }
  if (dirname(d) === d) break
}

const privPath = join(dir, 'release-private-key.pem')
const pubPath = join(dir, 'release-public-key.pem')
if (existsSync(privPath) || existsSync(pubPath)) {
  console.error(`Refus : ${privPath} ou ${pubPath} existe déjà — on n'écrase jamais une paire de clés existante.`)
  process.exit(1)
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const pub = publicKey.export({ type: 'spki', format: 'pem' })
writeFileSync(privPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
writeFileSync(pubPath, pub, { mode: 0o644, flag: 'wx' })

console.log(`Clé privée  : ${privPath} (mode 600) — à sauvegarder hors ligne, jamais dans git ni dans une image.`)
console.log(`Clé publique: ${pubPath}\n`)
console.log(`À ajouter dans backend/app/services/manifest_keys.ts (RELEASE_KEYS), puis à rebuild/redéployer :\n`)
console.log(`  { kid: '${kid}', pem: \`${pub.trim()}\` },`)
