import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { signEnvelope, verifyEnvelope } from '../lib.mjs'

const here = (f) => new URL(`../${f}`, import.meta.url).pathname
const node = (script, ...a) => execFileSync(process.execPath, [here(script), ...a], { stdio: 'pipe' })
const pair = () => {
  const p = generateKeyPairSync('ed25519')
  return { priv: p.privateKey.export({ type: 'pkcs8', format: 'pem' }), pub: p.publicKey.export({ type: 'spki', format: 'pem' }) }
}

test('renouvellement : même contenu, nouvelles dates, signature valide', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nh-ren-'))
  const k = pair()
  const keyFile = join(dir, 'priv.pem')
  writeFileSync(keyFile, k.priv, { mode: 0o600 })
  writeFileSync(join(dir, 'pub.pem'), k.pub)
  const source = { schema: 1, releases: [{ version: '1.0.0', summary: 'x', downtime: 'short' }] }
  // un manifeste déjà EXPIRÉ doit pouvoir être renouvelé
  const old = signEnvelope({ ...source, issued_at: '2026-01-01T00:00:00Z', expires_at: '2026-02-01T00:00:00Z' }, k.priv, 'release-1')
  writeFileSync(join(dir, 'cur.json'), JSON.stringify(old))
  node('renew-manifest.mjs', '--current', join(dir, 'cur.json'), '--pub', join(dir, 'pub.pem'), '--key', keyFile, '--kid', 'release-1', '--out', join(dir, 'new.json'))
  const p = verifyEnvelope(JSON.parse(readFileSync(join(dir, 'new.json'), 'utf8')), k.pub)
  assert.deepEqual(p.releases, source.releases)
  assert.ok(Date.parse(p.expires_at) > Date.now() + 80 * 86_400_000)
  assert.ok(Date.parse(p.issued_at) > Date.parse('2026-02-01'))
})

test('renouvellement : refuse un manifeste signé par une autre clé ou modifié', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nh-ren-'))
  const good = pair()
  const evil = pair()
  const keyFile = join(dir, 'priv.pem')
  writeFileSync(keyFile, good.priv, { mode: 0o600 })
  chmodSync(keyFile, 0o600)
  writeFileSync(join(dir, 'pub.pem'), good.pub)
  const forged = signEnvelope({ schema: 1, releases: [{ version: '9.9.9' }], issued_at: '2026-10-01T00:00:00Z', expires_at: '2026-12-01T00:00:00Z' }, evil.priv, 'release-1')
  writeFileSync(join(dir, 'cur.json'), JSON.stringify(forged))
  assert.throws(() => node('renew-manifest.mjs', '--current', join(dir, 'cur.json'), '--pub', join(dir, 'pub.pem'), '--key', keyFile, '--kid', 'release-1', '--out', join(dir, 'new.json')), /pas authentique|Command failed/)
})

test('la clé publique du dépôt correspond à celle embarquée dans l\'application', () => {
  const src = readFileSync(new URL('../../../backend/app/services/release_keys.ts', import.meta.url), 'utf8')
  const m = /kid: 'release-1',\s*pem: `([^`]+)`/.exec(src)
  assert.ok(m, 'clé release-1 introuvable dans release_keys.ts')
  assert.equal(readFileSync(here('public-keys/release-1.pem'), 'utf8').trim(), m[1].trim())
})
