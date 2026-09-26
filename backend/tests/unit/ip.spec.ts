import { test } from '@japa/runner'
import { cidrString, formatIp, parseCidr, parseIp, splitCidr, subnetSize, usableRange, overlaps } from '#services/ip'

test.group('ip service', () => {
  test('parse/format IPv4', ({ assert }) => {
    const p = parseIp('192.168.1.10')!
    assert.equal(p.version, 4)
    assert.equal(formatIp(p.value, 4), '192.168.1.10')
    assert.isNull(parseIp('256.1.1.1'))
    assert.isNull(parseIp('abc'))
  })

  test('parse/format IPv6', ({ assert }) => {
    for (const s of ['2001:db8::1', '::1', '::', 'fe80::1:2', '2001:db8:0:0:1::']) {
      const p = parseIp(s)!
      assert.equal(formatIp(p.value, 6), s)
    }
    assert.equal(formatIp(parseIp('2001:0db8:0000:0000:0000:0000:0000:0001')!.value, 6), '2001:db8::1')
    assert.equal(formatIp(parseIp('::ffff:1.2.3.4')!.value, 6), '::ffff:102:304')
  })

  test('CIDR', ({ assert }) => {
    const c = parseCidr('10.0.0.0/24')!
    assert.equal(subnetSize(c), 256n)
    assert.equal(cidrString(c), '10.0.0.0/24')
    assert.isNull(parseCidr('10.0.0.1/24'))
    assert.isNull(parseCidr('10.0.0.0/33'))
    assert.isNull(parseCidr('10.0.0.0'))
    const u = usableRange(c)
    assert.equal(formatIp(u.first, 4), '10.0.0.1')
    assert.equal(formatIp(u.last, 4), '10.0.0.254')
    assert.equal(parseCidr('2001:db8::/64')!.mask, 64)
  })

  test('split & overlap', ({ assert }) => {
    const c = parseCidr('10.0.0.0/24')!
    const parts = splitCidr(c, 26)
    assert.deepEqual(parts.map(cidrString), ['10.0.0.0/26', '10.0.0.64/26', '10.0.0.128/26', '10.0.0.192/26'])
    assert.isTrue(overlaps(c, parts[1]))
    assert.isFalse(overlaps(parts[0], parts[1]))
  })
})
