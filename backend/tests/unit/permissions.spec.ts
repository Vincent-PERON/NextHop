import { test } from '@japa/runner'
import { matchesConstraints, normalizeConstraints, validateConstraints } from '#services/permissions'

test.group('permissions : contraintes', () => {
  test('normalisation : null, objet vide, objet, liste, formes invalides', ({ assert }) => {
    assert.isNull(normalizeConstraints(null))
    assert.isNull(normalizeConstraints({}))
    assert.isNull(normalizeConstraints([{ site_id: 1 }, {}])) // un ensemble vide lève la restriction
    assert.deepEqual(normalizeConstraints({ site_id: 1 }), [{ site_id: 1 }])
    assert.deepEqual(normalizeConstraints([{ site_id: 1 }, { site_id: 2 }]), [{ site_id: 1 }, { site_id: 2 }])
    // fail-closed : forme inattendue = rien d'autorisé
    assert.deepEqual(normalizeConstraints([]), [])
    assert.deepEqual(normalizeConstraints('site_id=1'), [])
    assert.deepEqual(normalizeConstraints([1]), [])
  })

  test('correspondance : ET dans un ensemble, OU entre ensembles, listes, null, clés hors liste blanche', ({ assert }) => {
    const row = (o: Record<string, unknown>) => (c: string) => o[c]
    assert.isTrue(matchesConstraints(null, 'subnet', row({})))
    assert.isTrue(matchesConstraints([{ site_id: 3 }], 'subnet', row({ site_id: 3 })))
    assert.isTrue(matchesConstraints([{ site_id: 3 }], 'subnet', row({ site_id: '3' })))
    assert.isFalse(matchesConstraints([{ site_id: 3 }], 'subnet', row({ site_id: 4 })))
    assert.isTrue(matchesConstraints([{ site_id: [3, 4] }], 'subnet', row({ site_id: 4 })))
    assert.isFalse(matchesConstraints([{ site_id: 3, version: 6 }], 'subnet', row({ site_id: 3, version: 4 })))
    assert.isTrue(matchesConstraints([{ site_id: 3, version: 6 }, { site_id: 5 }], 'subnet', row({ site_id: 5, version: 4 })))
    assert.isTrue(matchesConstraints([{ device_id: null }], 'ip_address', row({ device_id: null })))
    assert.isFalse(matchesConstraints([{ device_id: null }], 'ip_address', row({ device_id: 2 })))
    // clé non filtrable pour ce type : l'ensemble ne correspond jamais
    assert.isFalse(matchesConstraints([{ password: 'x' }], 'subnet', row({ password: 'x' })))
    assert.isFalse(matchesConstraints([], 'subnet', row({})))
  })

  test('validation à la saisie', ({ assert }) => {
    assert.isNull(validateConstraints(null, ['subnet']))
    assert.isNull(validateConstraints({ site_id: [1, 2] }, ['subnet']))
    assert.match(validateConstraints({ nom: 1 }, ['subnet'])!, /n'est pas filtrable/)
    assert.match(validateConstraints({ site_id: 1 }, ['subnet', 'ip_address'])!, /Adresse IP/) // valable pour TOUS les types
    assert.match(validateConstraints([], ['subnet'])!, /liste vide/)
    assert.match(validateConstraints('x', ['subnet'])!, /objet JSON/)
    assert.match(validateConstraints({ site_id: { $gt: 1 } }, ['subnet'])!, /Valeur invalide/)
    assert.match(validateConstraints({ site_id: [{}] }, ['subnet'])!, /invalides/)
  })
})
