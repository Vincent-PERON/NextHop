import { test } from '@japa/runner'
import { trustedProxies } from '#services/trusted_proxies'

test.group('proxys de confiance', () => {
  test('mots-clés, CIDR, adresses et IPv4 mappée en IPv6', ({ assert }) => {
    const t = trustedProxies('loopback, uniquelocal, 203.0.113.0/24, 198.51.100.7')
    for (const ok of ['127.0.0.1', '::1', '172.18.0.3', '::ffff:172.18.0.3', '10.1.2.3', '192.168.1.1', '203.0.113.99', '198.51.100.7']) assert.isTrue(t(ok), ok)
    for (const ko of ['8.8.8.8', '172.32.0.1', '203.0.114.1', '198.51.100.8', '2001:db8::1', 'pas-une-ip', '']) assert.isFalse(t(ko), ko)
    assert.isFalse(trustedProxies('loopback')('172.18.0.3'))
  })
  test('une entrée invalide fait échouer le démarrage (pas de confiance implicite)', ({ assert }) => {
    assert.throws(() => trustedProxies('loopback, n-importe-quoi'), /entrée invalide/)
  })
})
