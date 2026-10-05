import { test } from '@japa/runner'
import { createCipheriv, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { makeVerifier, type LicensePayload } from '../../app/services/license_core.js'

// Clés de test propres à ce fichier : la vraie clé privée n'existe jamais dans le dépôt.
const aesKeyHex = randomBytes(32).toString('hex')
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const verifyRaw = makeVerifier(publicKey.export({ type: 'spki', format: 'pem' }).toString(), aesKeyHex)

const INSTANCE_A = '3f2b8c1e-5d4a-4b7e-9c10-2a6f8d0e1b34'
const INSTANCE_B = '9a1c7d02-6e3b-4f58-8d21-7b0e5c4a9f10'

function makeLicense(overrides: Partial<LicensePayload> = {}): string {
  const payload = { id: 'lic-1', customerName: 'ACME', features: ['modules'], issuedAt: '2026-01-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z', ...overrides }
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(aesKeyHex, 'hex'), iv)
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  const sig = sign(null, Buffer.concat([iv, ciphertext, authTag]), privateKey)
  const envelope = { v: 1, iv: iv.toString('base64'), ciphertext: ciphertext.toString('base64'), authTag: authTag.toString('base64'), sig: sig.toString('base64') }
  return Buffer.from(JSON.stringify(envelope)).toString('base64url')
}

test.group('cœur de licence — liaison à l\'installation', () => {
  test('licence liée : acceptée par la bonne installation', ({ assert }) => {
    const r = verifyRaw(makeLicense({ instanceId: INSTANCE_A }), INSTANCE_A)
    assert.isTrue(r.valid)
  })

  test('licence liée : refusée par une autre installation, même correctement signée', ({ assert }) => {
    const r = verifyRaw(makeLicense({ instanceId: INSTANCE_A }), INSTANCE_B)
    assert.isFalse(r.valid)
    if (!r.valid) assert.match(r.reason, /autre installation/)
  })

  test('licence non liée (ancien format) : acceptée partout', ({ assert }) => {
    assert.isTrue(verifyRaw(makeLicense(), INSTANCE_A).valid)
    assert.isTrue(verifyRaw(makeLicense(), INSTANCE_B).valid)
  })

  test("identifiant d'installation de type invalide : refusé", ({ assert }) => {
    const r = verifyRaw(makeLicense({ instanceId: 42 as unknown as string }), INSTANCE_A)
    assert.isFalse(r.valid)
  })
})

test.group('cœur de licence — signature', () => {
  test('licence signée par une autre clé : refusée', ({ assert }) => {
    const other = generateKeyPairSync('ed25519')
    const verifyOther = makeVerifier(other.publicKey.export({ type: 'spki', format: 'pem' }).toString(), aesKeyHex)
    const r = verifyOther(makeLicense({ instanceId: INSTANCE_A }), INSTANCE_A)
    assert.isFalse(r.valid)
    if (!r.valid) assert.match(r.reason, /Signature invalide/)
  })

  test("modifier l'identifiant d'installation dans le fichier invalide la signature", ({ assert }) => {
    const raw = makeLicense({ instanceId: INSTANCE_A })
    const env = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    const bytes = Buffer.from(env.ciphertext, 'base64')
    bytes[0] ^= 1
    env.ciphertext = bytes.toString('base64')
    const r = verifyRaw(Buffer.from(JSON.stringify(env)).toString('base64url'), INSTANCE_A)
    assert.isFalse(r.valid)
  })

  test('contenu illisible ou vide : refusé sans exception', ({ assert }) => {
    for (const raw of ['', 'pas-une-licence', Buffer.from('null').toString('base64url'), Buffer.from('{}').toString('base64url')]) {
      assert.isFalse(verifyRaw(raw, INSTANCE_A).valid, raw)
    }
  })
})
