#!/usr/bin/env node
// Renouvelle la signature d'un manifeste DÉJÀ publié, sans en changer le contenu : nouvelles dates d'émission / d'expiration.
//
//   node tools/release/renew-manifest.mjs --current maj.json --pub release-public-key.pem --key release-private-key.pem \
//        --kid release-1 --out maj.signed.json [--valid-days 90]
//
// Le fichier courant doit porter une signature VALIDE de la clé publique donnée (une expiration dépassée est tolérée : c'est
// justement le cas à rattraper). Aucune version n'est ajoutée ni retirée ici : on ne peut donc pas, par un renouvellement,
// annoncer une version qui n'a pas été publiée avec ses images.
import { createPrivateKey, createPublicKey } from 'node:crypto'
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
for (const need of ['current', 'pub', 'key', 'kid', 'out']) if (!args[need]) fail('Usage : --current <signé.json> --pub <clé publique> --key <clé privée> --kid <id> --out <fichier> [--valid-days 90]')
const days = args['valid-days'] === undefined ? 90 : Number(args['valid-days'])
if (!Number.isInteger(days) || days < 1 || days > MAX_VALID_DAYS) fail(`--valid-days doit être un entier entre 1 et ${MAX_VALID_DAYS}.`)
if (statSync(args.key).mode & 0o077) fail(`Refus : ${args.key} est lisible par d'autres utilisateurs (chmod 600).`)

let content
try {
  content = verifyEnvelope(JSON.parse(readFileSync(args.current, 'utf8')), readFileSync(args.pub, 'utf8'))
} catch (e) {
  fail(`Le manifeste courant n'est pas authentique, il n'est pas renouvelé : ${e.message}`)
}
if (content?.schema !== 1 || !Array.isArray(content.releases) || content.releases.length === 0) fail('Manifeste courant invalide.')

const { issued_at: _i, expires_at: _e, ...source } = content
const now = new Date()
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')
const payload = { ...source, issued_at: iso(now), expires_at: iso(new Date(now.getTime() + days * 86_400_000)) }
const privatePem = readFileSync(args.key, 'utf8')
const envelope = signEnvelope(payload, privatePem, args.kid)
verifyEnvelope(envelope, createPublicKey(createPrivateKey(privatePem)).export({ type: 'spki', format: 'pem' }))
writeFileSync(args.out, JSON.stringify(envelope, null, 2) + '\n')
console.log(`Manifeste renouvelé : ${payload.releases.length} version(s), émis ${payload.issued_at}, expire ${payload.expires_at}`)
