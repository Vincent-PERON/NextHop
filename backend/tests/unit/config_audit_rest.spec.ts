import { test } from '@japa/runner'
import { createHash, X509Certificate } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CollectError } from '#services/config_audit/target'
import { probeTlsFingerprint, restGet } from '#services/config_audit/transport_rest'

// Certificat auto-signé de test (openssl) : comme celui d'un FortiGate.
const dir = mkdtempSync(join(tmpdir(), 'nh-tls-'))
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=fgt-test'], { stdio: 'ignore' })
const KEY = readFileSync(join(dir, 'k.pem'))
const CERT = readFileSync(join(dir, 'c.pem'))
const fingerprint = 'SHA256:' + createHash('sha256').update(new X509Certificate(CERT).raw).digest('base64').replace(/=+$/, '')

function fakeApi(handler: (req: IncomingMessage) => { status: number; body: unknown }) {
  const seen: { auth?: string; url?: string }[] = []
  const server = https.createServer({ key: KEY, cert: CERT }, (req, res) => {
    seen.push({ auth: req.headers.authorization, url: req.url })
    const { status, body } = handler(req)
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  })
  return new Promise<{ port: number; seen: typeof seen; close: () => Promise<void> }>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as AddressInfo).port, seen, close: () => new Promise<void>((r) => server.close(() => r())) }))
  )
}

const target = (port: number, over: Record<string, unknown> = {}) => ({ address: '127.0.0.1', host: 'fgt.exemple.fr', port, token: 'JETON-SECRET-123', pinned: fingerprint, ...over })

test.group('transport API REST — certificat épinglé', (group) => {
  group.each.timeout(20_000)

  test('lit l\'empreinte du certificat sans envoyer ni requête ni jeton', async ({ assert }) => {
    const api = await fakeApi(() => ({ status: 200, body: {} }))
    try {
      assert.equal(await probeTlsFingerprint('127.0.0.1', api.port, 'fgt.exemple.fr'), fingerprint)
      assert.lengthOf(api.seen, 0)
    } finally {
      await api.close()
    }
  })

  test('empreinte approuvée : requête envoyée avec le jeton en en-tête (jamais dans l\'adresse)', async ({ assert }) => {
    const api = await fakeApi(() => ({ status: 200, body: { results: [{ name: 'x' }] } }))
    try {
      const r = await restGet(target(api.port), '/api/v2/cmdb/system/interface?vdom=root')
      assert.equal(r.status, 200)
      assert.deepEqual((r.body as any).results, [{ name: 'x' }])
      assert.equal(api.seen[0].auth, 'Bearer JETON-SECRET-123')
      assert.notInclude(api.seen[0].url!, 'JETON')
    } finally {
      await api.close()
    }
  })

  test('empreinte différente : refus AVANT d\'envoyer le jeton', async ({ assert }) => {
    const api = await fakeApi(() => ({ status: 200, body: {} }))
    try {
      const err = await restGet(target(api.port, { pinned: 'SHA256:' + 'Z'.repeat(43) }), '/api/v2/x').catch((e) => e)
      assert.instanceOf(err, CollectError)
      assert.equal(err.code, 'hostkey')
      assert.lengthOf(api.seen, 0, 'aucune requête (donc aucun jeton) n\'a atteint le serveur')
    } finally {
      await api.close()
    }
  })

  test('empreinte non approuvée : aucune connexion', async ({ assert }) => {
    const err = await restGet(target(1, { pinned: null }), '/api/v2/x').catch((e) => e)
    assert.equal(err.code, 'hostkey_unpinned')
  })

  test('statut HTTP et corps non JSON : transmis tels quels à l\'appelant', async ({ assert }) => {
    const api = await fakeApi(() => ({ status: 403, body: { error: 'forbidden' } }))
    try {
      assert.equal((await restGet(target(api.port), '/api/v2/x')).status, 403)
    } finally {
      await api.close()
    }
  })

  test('réponse trop volumineuse : interrompue ; port fermé : connexion impossible', async ({ assert }) => {
    const api = await fakeApi(() => ({ status: 200, body: { pad: 'x'.repeat(20_000) } }))
    try {
      const err = await restGet(target(api.port), '/api/v2/x', { maxBytes: 1000 }).catch((e) => e)
      assert.equal(err.code, 'too_large')
    } finally {
      await api.close()
    }
    assert.equal((await restGet(target(1), '/api/v2/x').catch((e) => e)).code, 'connect')
  })
})
