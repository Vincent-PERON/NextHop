#!/usr/bin/env node
// Vérifie un manifeste signé avec une clé publique (contrôle avant/après publication).
//   node tools/release/verify-manifest.mjs <manifeste.signed.json> <release-public-key.pem>
import { readFileSync } from 'node:fs'
import { verifyEnvelope } from './lib.mjs'

const [file, pub] = process.argv.slice(2)
if (!file || !pub) {
  console.error('Usage : node tools/release/verify-manifest.mjs <manifeste.signed.json> <release-public-key.pem>')
  process.exit(1)
}
try {
  const envelope = JSON.parse(readFileSync(file, 'utf8'))
  const p = verifyEnvelope(envelope, readFileSync(pub, 'utf8'))
  console.log(`Signature valide (clé ${envelope.kid}) · émis ${p.issued_at} · expire ${p.expires_at} · ${p.releases?.length ?? 0} version(s)`)
  if (Date.parse(p.expires_at) <= Date.now()) {
    console.error('ATTENTION : ce manifeste est expiré, les applications le refuseront.')
    process.exit(2)
  }
} catch (e) {
  console.error(`Vérification échouée : ${e.message}`)
  process.exit(1)
}
