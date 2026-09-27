import { test } from '@japa/runner'
import { searchRange } from '#controllers/search_controller'
import { parseIp } from '#services/ip'

test.group('recherche : interprétation de la saisie', () => {
  const v4 = (s: string) => parseIp(s)!.value

  test('adresse exacte, bloc CIDR (même non aligné) et préfixe IPv4', ({ assert }) => {
    assert.deepEqual(searchRange('192.168.1.1'), { version: 4, start: v4('192.168.1.1'), end: v4('192.168.1.1') })
    assert.deepEqual(searchRange('192.168.1.0/24'), { version: 4, start: v4('192.168.1.0'), end: v4('192.168.1.255') })
    assert.deepEqual(searchRange('192.168.1.77/28'), { version: 4, start: v4('192.168.1.64'), end: v4('192.168.1.79') }) // aligné sur le bloc
    assert.deepEqual(searchRange('192.168'), { version: 4, start: v4('192.168.0.0'), end: v4('192.168.255.255') })
    assert.deepEqual(searchRange('10.20.'), { version: 4, start: v4('10.20.0.0'), end: v4('10.20.255.255') })
    assert.deepEqual(searchRange('192.168.1'), { version: 4, start: v4('192.168.1.0'), end: v4('192.168.1.255') })
    assert.deepEqual(searchRange('10.'), { version: 4, start: v4('10.0.0.0'), end: v4('10.255.255.255') })
    assert.equal(searchRange('2001:db8::/32')?.version, 6)
  })

  test('saisies qui ne sont pas des plages', ({ assert }) => {
    for (const q of ['10', '20', 'serveur', '300.1', '192.168.1.1.1', '10.0.0.0/33', '::zz', '1.2.3.4/x', '']) assert.isNull(searchRange(q), q)
  })
})
