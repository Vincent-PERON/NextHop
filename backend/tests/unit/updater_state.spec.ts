import { test } from '@japa/runner'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import env from '#start/env'
import { UpdaterBusyError, readProgress, summary, writeRequest } from '#services/updater_state'
import { buildApplyRequest } from '#services/update_request'

const NOW = DateTime.fromISO('2026-11-01T08:00:00Z', { zone: 'utc' })
const put = (dir: string, name: string, v: unknown) => writeFileSync(join(dir, name), typeof v === 'string' ? v : JSON.stringify(v))
const beat = (dir: string, at: DateTime, protocol = 1) => put(dir, 'agent.json', { protocol, version: '1', at: at.toISO() })
const status = (over: Record<string, unknown> = {}) => ({
  protocol: 1, id: 'abc', from: '1.0.0', target: '1.1.0', phase: 'backup', message: 'Sauvegarde…',
  started_at: NOW.toISO(), updated_at: NOW.toISO(), backup_file: 'ipam-20261101T080000Z.sql.gz', ...over,
})

test.group('état de l\'agent de mise à jour', (group) => {
  let dir: string
  group.each.setup(() => {
    dir = mkdtempSync(join(tmpdir(), 'nh-upd-'))
    env.set('UPDATER_DIR', dir)
    return () => env.set('UPDATER_DIR', '')
  })

  test('sans dossier partagé : indisponible', ({ assert }) => {
    env.set('UPDATER_DIR', '')
    assert.deepEqual(summary(NOW), { available: false, busy: false, progress: null })
  })

  test('disponible seulement si l\'agent a donné signe de vie récemment', ({ assert }) => {
    assert.isFalse(summary(NOW).available) // aucun fichier
    beat(dir, NOW.minus({ seconds: 30 }))
    assert.isTrue(summary(NOW).available)
    beat(dir, NOW.minus({ seconds: 300 }))
    assert.isFalse(summary(NOW).available)
    beat(dir, NOW.minus({ seconds: 5 }), 2)
    assert.isFalse(summary(NOW).available) // protocole inconnu
    put(dir, 'agent.json', 'pas du json')
    assert.isFalse(summary(NOW).available)
  })

  test('occupé tant qu\'une demande attend ou qu\'une phase n\'est pas finale', ({ assert }) => {
    beat(dir, NOW)
    assert.isFalse(summary(NOW).busy)
    put(dir, 'status.json', status({ phase: 'pull' }))
    assert.isTrue(summary(NOW).busy)
    put(dir, 'status.json', status({ phase: 'done' }))
    const s = summary(NOW)
    assert.isFalse(s.busy)
    assert.isTrue(s.progress?.final)
    put(dir, 'request.json', '{}')
    assert.isTrue(summary(NOW).busy)
  })

  test('le statut est filtré : valeurs hors liste, trop longues ou piégées ignorées', ({ assert }) => {
    put(dir, 'status.json', status({ phase: 'rm -rf' }))
    assert.isNull(readProgress(dir))
    put(dir, 'status.json', status({ target: '1.1.0; id' }))
    assert.isNull(readProgress(dir))
    put(dir, 'status.json', status({ message: 'x'.repeat(301), backup_file: '../../etc/passwd', rollback: 'peut-être' }))
    const p = readProgress(dir)!
    assert.equal(p.message, '') // trop long → ignoré
    assert.isNull(p.backup_file)
    assert.isNull(p.rollback)
    put(dir, 'status.json', 'x'.repeat(20_000))
    assert.isNull(readProgress(dir))
  })

  test('la demande est écrite en une fois, lisible par l\'agent, et une seule à la fois', ({ assert }) => {
    const req = buildApplyRequest({ target: '1.1.0', manifest: '{"a":1}', now: NOW })
    writeRequest(req)
    const file = join(dir, 'request.json')
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), req)
    assert.equal(statSync(file).mode & 0o777, 0o664)
    assert.throws(() => writeRequest(req), '') // déjà en attente
    assert.instanceOf((() => { try { writeRequest(req) } catch (e) { return e } })(), UpdaterBusyError)
    assert.isFalse(existsSync(join(dir, `.request.${process.pid}.tmp`)))
  })
})
