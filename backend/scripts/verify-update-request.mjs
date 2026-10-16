// Vérifie une demande de mise à jour automatique (voir app/services/update_request.ts). Lancé par l'AGENT installé sur le serveur,
// dans l'image en cours d'exécution et sans réseau :
//
//   docker run --rm -i --network none --entrypoint node -e APP_VERSION=… <image backend> scripts/verify-update-request.mjs < request.json
//
// Entrée : la demande (JSON) sur l'entrée standard. Sortie : UNE ligne JSON, {"ok":true,…} ou {"ok":false,"error":"…"} ; code 0 / 1.
// Les clés de confiance sont celles de l'image (jamais celles de la demande) ; la version installée est celle de l'image.
import { createPublicKey } from 'node:crypto'
import { DateTime } from 'luxon'

const MAX = 600 * 1024
const done = (obj, code) => {
  // ASCII seulement (accents échappés en \uXXXX) : l'agent recopie cette ligne sans avoir à l'interpréter
  process.stdout.write(JSON.stringify(obj).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n')
  process.exit(code)
}

try {
  const chunks = []
  let size = 0
  for await (const c of process.stdin) {
    size += c.length
    if (size > MAX) done({ ok: false, error: 'Demande trop volumineuse.' }, 1)
    chunks.push(c)
  }
  const { checkApplyRequest, RequestError } = await import('#services/update_request')
  const { RELEASE_KEYS } = await import('#services/release_keys')
  const keys = RELEASE_KEYS.filter((k) => {
    try {
      return createPublicKey(k.pem).asymmetricKeyType === 'ed25519'
    } catch {
      return false
    }
  })
  try {
    const r = checkApplyRequest(Buffer.concat(chunks).toString('utf8'), { currentVersion: process.env.APP_VERSION?.trim() || null, keys, now: DateTime.now() })
    done({ ok: true, id: r.id, from: r.from, target: r.target, type: r.type, security: r.security, requires_migration: r.requiresMigration }, 0)
  } catch (e) {
    if (e instanceof RequestError) done({ ok: false, error: e.message }, 1)
    throw e
  }
} catch (e) {
  // détail technique sur la sortie d'erreur (journal de l'agent) ; message générique sur la sortie standard
  console.error(e)
  done({ ok: false, error: 'Vérification impossible.' }, 1)
}
