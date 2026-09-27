import { test } from '@japa/runner'
import { normalizeMac, lookupMacVendor } from '#services/mac_vendor'

test.group('mac_vendor', () => {
  test('normalise les séparateurs et rejette les longueurs invalides', ({ assert }) => {
    assert.equal(normalizeMac('E8:0A:B9:11:22:33'), 'E80AB9112233')
    assert.equal(normalizeMac('e8-0a-b9-11-22-33'), 'E80AB9112233')
    assert.equal(normalizeMac('e80a.b911.2233'), 'E80AB9112233')
    assert.equal(normalizeMac('E80AB9'), 'E80AB9')
    assert.isNull(normalizeMac('12345'))
    assert.isNull(normalizeMac(''))
    assert.isNull(normalizeMac('gg:hh:ii:jj:kk:ll'))
  })

  test('retrouve le fabricant à partir du préfixe OUI (registre IEEE)', ({ assert }) => {
    const r = lookupMacVendor('E8:0A:B9:11:22:33')
    assert.isNotNull(r)
    assert.equal(r!.oui, 'E80AB9')
    assert.equal(r!.vendor, 'Cisco Systems, Inc')
    assert.isFalse(r!.locallyAdministered)
  })

  test('préfixe inconnu du registre : vendor null', ({ assert }) => {
    // FF-FF-FE n'est assigné à aucun fabricant dans le registre IEEE.
    const r = lookupMacVendor('FF:FF:FE:00:00:00')
    assert.isNotNull(r)
    assert.isNull(r!.vendor)
  })

  test('adresse administrée localement (bit U/L) : jamais un vrai fabricant', ({ assert }) => {
    // 02 = 0000 0010 : bit U/L positionné (MAC générée, ex. Docker/VM/anonymisation).
    const r = lookupMacVendor('02:00:00:11:22:33')
    assert.isNotNull(r)
    assert.isTrue(r!.locallyAdministered)
    assert.isNull(r!.vendor)
  })

  test('entrée invalide : null', ({ assert }) => {
    assert.isNull(lookupMacVendor('pas une mac'))
  })
})
