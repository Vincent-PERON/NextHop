#!/usr/bin/env node
// Signe le manifeste de mises à jour (voir update-manifest.example.json) pour publication.
//
//   node tools/release/sign-manifest.mjs --in maj.json --key <release-private-key.pem> --kid release-1 --out maj.signed.json [--valid-days 60]
//
// Le fichier d'entrée reste lisible et modifiable : seul le fichier signé (--out) est publié. `issued_at` et `expires_at`
// sont posés ici (ceux du fichier d'entrée sont ignorés). L'application refuse un manifeste expiré et un manifeste plus
// ancien que le dernier reçu : republiez (re-signez) donc avant l'expiration, même sans nouvelle version.
import { createPublicKey, createPrivateKey } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { MAX_VALID_DAYS, signEnvelope, verifyEnvelope } from './lib.mjs'

const args = {}
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i]
  if (!k?.startsWith('--') || process.argv[i + 1] === undefined) fail(`Argument inattendu : ${k}`)
  args[k.slice(2)] = process.argv[i + 1]
}
function fail(msg) {
  console.error(msg)
  process.exit(1)
}
for (const need of ['in', 'key', 'kid', 'out']) if (!args[need]) fail('Usage : --in <manifeste.json> --key <clé privée.pem> --kid <identifiant> --out <manifeste.signed.json> [--valid-days 60]')
if (!/^[A-Za-z0-9._-]{1,64}$/.test(args.kid)) fail('Identifiant de clé invalide.')
const days = args['valid-days'] === undefined ? 60 : Number(args['valid-days'])
if (!Number.isInteger(days) || days < 1 || days > MAX_VALID_DAYS) fail(`--valid-days doit être un entier entre 1 et ${MAX_VALID_DAYS}.`)

// Une clé privée lisible par d'autres utilisateurs de la machine est une clé à considérer comme exposée.
if (statSync(args.key).mode & 0o077) fail(`Refus : ${args.key} est lisible par d'autres utilisateurs (faites : chmod 600 "${args.key}").`)

let source
try {
  source = JSON.parse(readFileSync(args.in, 'utf8'))
} catch (e) {
  fail(`${args.in} n'est pas un JSON valide : ${e.message}`)
}
if (source?.schema !== 1 || !Array.isArray(source.releases) || source.releases.length === 0) fail('Le manifeste doit contenir « schema »: 1 et au moins une version dans « releases ».')

const now = new Date()
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')
const payload = { ...source, issued_at: iso(now), expires_at: iso(new Date(now.getTime() + days * 86_400_000)) }

const privatePem = readFileSync(args.key, 'utf8')
const envelope = signEnvelope(payload, privatePem, args.kid)

// Contrôle de bout en bout avant de rien écrire : le fichier produit doit être vérifiable avec la clé publique dérivée.
const publicPem = createPublicKey(createPrivateKey(privatePem)).export({ type: 'spki', format: 'pem' })
verifyEnvelope(envelope, publicPem)

writeFileSync(args.out, JSON.stringify(envelope, null, 2) + '\n')
console.log(`Manifeste signé : ${args.out}`)
console.log(`  clé ${args.kid} · ${payload.releases.length} version(s) · émis ${payload.issued_at} · expire ${payload.expires_at}`)
console.log('Publiez ce fichier à l\'adresse configurée (NEXTHOP_UPDATE_URL).')
