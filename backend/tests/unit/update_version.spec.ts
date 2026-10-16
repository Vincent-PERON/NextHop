import { test } from '@japa/runner'
import { assess, compareSemver, ManifestError, parseManifest, parseSemver, updateTypeBetween } from '../../app/services/update_version.js'

const rel = (version: string, extra: Record<string, unknown> = {}) => ({ version, summary: `Version ${version}`, ...extra })
const manifest = (releases: unknown[]) => parseManifest({ schema: 1, releases })

test.group('versions — comparaison et type de mise à jour', () => {
  test('X.Y.Z strict (un « v » initial toléré), tout le reste est refusé', ({ assert }) => {
    assert.deepEqual(parseSemver('1.2.3'), { major: 1, minor: 2, patch: 3 })
    assert.deepEqual(parseSemver('v10.0.5'), { major: 10, minor: 0, patch: 5 })
    for (const bad of ['dev', '1.2', '1.2.3-beta', '1.2.3+build', '1.2.3.4', '', ' ', 'a.b.c', '-1.0.0']) assert.isNull(parseSemver(bad), bad)
    assert.isNull(parseSemver(null))
  })

  test('ordre numérique (1.10.0 > 1.9.0) et type déduit des numéros', ({ assert }) => {
    const v = (s: string) => parseSemver(s)!
    assert.isAbove(compareSemver(v('1.10.0'), v('1.9.0')), 0)
    assert.equal(updateTypeBetween(v('1.2.3'), v('1.2.4')), 'patch')
    assert.equal(updateTypeBetween(v('1.2.3'), v('1.3.0')), 'minor')
    assert.equal(updateTypeBetween(v('1.2.3'), v('2.0.0')), 'major')
    assert.equal(updateTypeBetween(v('1.9.9'), v('2.0.1')), 'major')
  })
})

test.group('manifeste — validation', () => {
  test('valide et normalise : valeurs par défaut, version normalisée, clés inconnues ignorées', ({ assert }) => {
    const m = parseManifest({ schema: 1, extra: 'x', releases: [{ version: 'v1.1.0', summary: ' Nouveautés ', inconnu: true }] })
    assert.deepEqual(m.releases[0], {
      version: '1.1.0', releasedAt: null, summary: 'Nouveautés', notes: [], security: false,
      requiresMigration: false, downtime: 'short', breaking: [], requiresFrom: null, notesUrl: null,
    })
  })

  test('refuse un manifeste malformé avec un message lisible', ({ assert }) => {
    const bad: [unknown, RegExp][] = [
      [null, /objet JSON/],
      [[], /objet JSON/],
      [{ schema: 2, releases: [rel('1.0.0')] }, /schema/],
      [{ schema: 1 }, /releases/],
      [{ schema: 1, releases: [] }, /releases/],
      [{ schema: 1, releases: [rel('1.0')] }, /X\.Y\.Z/],
      [{ schema: 1, releases: [rel('1.0.0'), rel('1.0.0')] }, /deux fois/],
      [{ schema: 1, releases: [{ version: '1.0.0' }] }, /summary/],
      [{ schema: 1, releases: [{ version: '1.0.0', summary: '   ' }] }, /summary/],
      [{ schema: 1, releases: [rel('1.0.0', { downtime: 'beaucoup' })] }, /downtime/],
      [{ schema: 1, releases: [rel('1.0.0', { security: 'oui' })] }, /security/],
      [{ schema: 1, releases: [rel('1.0.0', { released_at: '2026/01/01' })] }, /released_at/],
      [{ schema: 1, releases: [rel('1.0.0', { notes: 'pas une liste' })] }, /notes/],
      [{ schema: 1, releases: [rel('1.0.0', { notes_url: 'http://exemple.fr/notes' })] }, /https/],
      [{ schema: 1, releases: [rel('1.0.0', { notes_url: 'https://user:pass@exemple.fr/' })] }, /identifiants/],
      [{ schema: 1, releases: [rel('1.0.0', { requires_from: 'ancienne' })] }, /requires_from/],
      [{ schema: 1, releases: [rel('1.0.0', { summary: 'x'.repeat(501) })] }, /summary/],
    ]
    for (const [input, pattern] of bad) {
      try {
        parseManifest(input)
        assert.fail(`refus attendu : ${JSON.stringify(input)}`)
      } catch (e) {
        assert.instanceOf(e, ManifestError)
        assert.match((e as Error).message, pattern)
      }
    }
  })
})

test.group('évaluation — que propose-t-on à l\'administrateur ?', () => {
  test('à jour, ou version installée inconnue (développement) : rien à signaler', ({ assert }) => {
    const m = manifest([rel('1.0.0'), rel('1.1.0')])
    assert.equal(assess('1.1.0', m)!.state, 'up_to_date')
    assert.equal(assess('1.2.0', m)!.state, 'up_to_date') // installée plus récente que le manifeste
    assert.isNull(assess('dev', m))
    assert.isNull(assess(null, m))
  })

  test('correctif : type patch, sans migration ni rupture', ({ assert }) => {
    const a = assess('1.0.0', manifest([rel('1.0.0'), rel('1.0.1', { downtime: 'none' })]))!
    assert.equal(a.state, 'available')
    assert.equal(a.target, '1.0.1')
    assert.equal(a.type, 'patch')
    assert.isFalse(a.requiresMigration)
    assert.equal(a.downtime, 'none')
    assert.isFalse(a.stepwise)
  })

  test('plusieurs versions en retard : le type est celui du saut total, les alertes sont cumulées', ({ assert }) => {
    const a = assess('1.0.0', manifest([
      rel('1.0.1', { security: true }),
      rel('1.1.0', { requires_migration: true, downtime: 'short' }),
      rel('2.0.0', { breaking: ['Ancienne API retirée'], downtime: 'long' }),
    ]))!
    assert.equal(a.target, '2.0.0')
    assert.equal(a.type, 'major')
    assert.isTrue(a.security)
    assert.isTrue(a.requiresMigration)
    assert.equal(a.downtime, 'long')
    assert.deepEqual(a.breaking, [{ version: '2.0.0', text: 'Ancienne API retirée' }])
    assert.deepEqual(a.releases.map((r) => [r.version, r.type]), [['2.0.0', 'major'], ['1.1.0', 'minor'], ['1.0.1', 'patch']])
  })

  test('le type vient des numéros de version, jamais du manifeste', ({ assert }) => {
    const a = assess('1.4.2', manifest([rel('2.0.0', { type: 'patch', downtime: 'none' })]))!
    assert.equal(a.type, 'major')
  })

  test('« requires_from » : mise à jour en plusieurs étapes, on propose la dernière version atteignable', ({ assert }) => {
    const m = manifest([rel('1.5.0'), rel('2.0.0', { requires_from: '1.5.0' })])
    const fromOld = assess('1.0.0', m)!
    assert.equal(fromOld.target, '1.5.0')
    assert.equal(fromOld.latest, '2.0.0')
    assert.isTrue(fromOld.stepwise)
    assert.equal(fromOld.type, 'minor')
    const fromReady = assess('1.5.0', m)!
    assert.equal(fromReady.target, '2.0.0')
    assert.isFalse(fromReady.stepwise)
  })

  test('aucune version atteignable directement : signalé, pas de cible', ({ assert }) => {
    const a = assess('1.0.0', manifest([rel('3.0.0', { requires_from: '2.0.0' })]))!
    assert.equal(a.state, 'unreachable')
    assert.isNull(a.target)
    assert.equal(a.latest, '3.0.0')
  })
})
