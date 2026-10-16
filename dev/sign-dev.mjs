#!/usr/bin/env node
// Environnement de TEST : signe dev/maj.source.json avec une clé jetable (data-dev/keys/, ignoré par git) et publie le
// résultat dans dev/manifest/maj.json, servi par le conteneur « manifest ». Le backend de dev fait confiance à la clé
// publique correspondante (data-dev/trusted/, monté en lecture seule) — uniquement en NODE_ENV=development.
// Jamais la clé de l'éditeur : celle-ci vit hors du dépôt. À relancer après chaque modification du fichier source
// (et tous les 60 jours : le manifeste expire).
import { createPublicKey, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { signEnvelope } from '../tools/release/lib.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const keys = join(root, 'data-dev', 'keys')
const trusted = join(root, 'data-dev', 'trusted')
mkdirSync(keys, { recursive: true, mode: 0o700 })
mkdirSync(trusted, { recursive: true })

const priv = join(keys, 'dev-private-key.pem')
const pub = join(trusted, 'dev-public-key.pem')
if (!existsSync(priv)) {
  const pair = generateKeyPairSync('ed25519')
  writeFileSync(priv, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  writeFileSync(pub, pair.publicKey.export({ type: 'spki', format: 'pem' }))
  console.log('Clé de développement générée dans data-dev/.')
}

const source = JSON.parse(readFileSync(join(root, 'dev', 'maj.source.json'), 'utf8'))
const now = new Date()
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')
const payload = { ...source, issued_at: iso(now), expires_at: iso(new Date(now.getTime() + 60 * 86_400_000)) }
const privatePem = readFileSync(priv, 'utf8')
if (createPublicKey(privatePem).export({ type: 'spki', format: 'pem' }) !== readFileSync(pub, 'utf8')) throw new Error('Clés de développement incohérentes : supprimez data-dev/keys et data-dev/trusted.')
mkdirSync(join(root, 'dev', 'manifest'), { recursive: true })
writeFileSync(join(root, 'dev', 'manifest', 'maj.json'), JSON.stringify(signEnvelope(payload, privatePem, 'dev'), null, 2) + '\n')
console.log(`dev/manifest/maj.json signé (clé « dev », expire ${payload.expires_at}).`)
