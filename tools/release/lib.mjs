// Format du manifeste signé (« nexthop-manifest/1 ») — partagé par les scripts de l'éditeur.
// Doit rester strictement identique à backend/app/services/manifest_signature.ts (qui est la référence côté application).
//
// Fichier publié (enveloppe) :
//   { "format": "nexthop-manifest/1", "kid": "<identifiant de clé>", "payload": "<base64url du JSON>", "signature": "<base64url Ed25519>" }
// La signature porte sur  CONTEXT || octets exacts du payload  : aucune re-sérialisation, donc aucune ambiguïté d'interprétation.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'

export const FORMAT = 'nexthop-manifest/1'
export const CONTEXT = Buffer.from('nexthop-manifest/1\n', 'utf8')
export const MAX_VALID_DAYS = 180

export const b64u = (buf) => Buffer.from(buf).toString('base64url')

export function signEnvelope(payloadObject, privateKeyPem, kid) {
  const privateKey = createPrivateKey(privateKeyPem)
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('La clé privée doit être une clé Ed25519.')
  const payload = Buffer.from(JSON.stringify(payloadObject), 'utf8')
  const signature = sign(null, Buffer.concat([CONTEXT, payload]), privateKey)
  return { format: FORMAT, kid, payload: b64u(payload), signature: b64u(signature) }
}

/** Vérifie une enveloppe avec une clé publique ; renvoie le payload décodé ou lève une Error. */
export function verifyEnvelope(envelope, publicKeyPem) {
  if (!envelope || envelope.format !== FORMAT) throw new Error('Format inconnu.')
  const payload = Buffer.from(envelope.payload, 'base64url')
  const ok = verify(null, Buffer.concat([CONTEXT, payload]), createPublicKey(publicKeyPem), Buffer.from(envelope.signature, 'base64url'))
  if (!ok) throw new Error('Signature invalide.')
  return JSON.parse(payload.toString('utf8'))
}
