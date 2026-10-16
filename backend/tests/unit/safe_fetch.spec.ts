import { test } from '@japa/runner'
import dns from 'node:dns'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { fetchText, guardedLookup, isPrivateAddress, parseHttpsUrl, SafeFetchError } from '../../app/services/safe_fetch.js'

test.group('adresses non publiques (protection contre le détournement vers le réseau interne)', () => {
  test('IPv4 : privées, boucle locale, lien local, CGNAT, réservées → refusées', ({ assert }) => {
    for (const ip of ['0.0.0.0', '10.1.2.3', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254',
      '172.16.0.1', '172.31.255.255', '192.168.1.1', '192.0.2.5', '198.18.0.1', '203.0.113.9', '224.0.0.1', '240.0.0.1', '255.255.255.255']) {
      assert.isTrue(isPrivateAddress(ip), ip)
    }
  })

  test('IPv4 publiques → acceptées (y compris juste en dehors des plages privées)', ({ assert }) => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '169.253.0.1', '193.0.0.1', '185.199.108.153']) {
      assert.isFalse(isPrivateAddress(ip), ip)
    }
  })

  test('IPv6 : ::1, ::, fc00::/7, fe80::/10, multidiffusion, documentation → refusées', ({ assert }) => {
    for (const ip of ['::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf::1', 'ff02::1', '2001:db8::1']) assert.isTrue(isPrivateAddress(ip), ip)
  })

  test('IPv6 : une IPv4 privée déguisée (mappée ou NAT64) est refusée, une publique acceptée', ({ assert }) => {
    assert.isTrue(isPrivateAddress('::ffff:127.0.0.1'))
    assert.isTrue(isPrivateAddress('::ffff:10.0.0.1'))
    assert.isTrue(isPrivateAddress('::ffff:7f00:1'))
    assert.isTrue(isPrivateAddress('64:ff9b::a00:1'))
    assert.isFalse(isPrivateAddress('::ffff:8.8.8.8'))
    assert.isFalse(isPrivateAddress('2606:4700:4700::1111'))
    assert.isFalse(isPrivateAddress('2a00:1450:4007:80f::200e'))
  })

  test('ce qui n\'est pas une adresse IP valide est refusé (jamais présumé public)', ({ assert }) => {
    for (const bad of ['', 'localhost', 'example.com', '999.1.1.1', '1.2.3', ':::']) assert.isTrue(isPrivateAddress(bad), bad)
  })
})

test.group('adresse du manifeste', () => {
  test('https obligatoire, sans identifiants, sans cible interne en clair', ({ assert }) => {
    assert.equal(parseHttpsUrl(' https://exemple.fr/maj.json ').hostname, 'exemple.fr')
    const bad: [string, RegExp][] = [
      ['http://exemple.fr/maj.json', /https/],
      ['ftp://exemple.fr/x', /https/],
      ['exemple.fr/maj.json', /valide/],
      ['https://user:pass@exemple.fr/x', /identifiants/],
      ['https://127.0.0.1/x', /interne/],
      ['https://[::1]/x', /interne/],
      ['https://169.254.169.254/latest/meta-data', /interne/],
      ['https://192.168.0.10:8443/x', /interne/],
    ]
    for (const [url, pattern] of bad) {
      try {
        parseHttpsUrl(url)
        assert.fail(`refus attendu : ${url}`)
      } catch (e) {
        assert.instanceOf(e, SafeFetchError, url)
        assert.match((e as Error).message, pattern, url)
      }
    }
  })

  test('résolution DNS contrôlée à la connexion : un nom qui pointe vers une adresse interne est refusé', async ({ assert }) => {
    const resolver = ((_host: string, _opts: any, cb: any) => cb(null, [{ address: '10.0.0.5', family: 4 }])) as unknown as typeof dns.lookup
    const err = await new Promise<Error | null>((resolve) => guardedLookup(resolver)('maj.exemple.fr', {}, (e) => resolve(e)))
    assert.instanceOf(err, SafeFetchError)
  })

  test('une seule adresse non publique suffit à refuser (réponse DNS mixte)', async ({ assert }) => {
    const resolver = ((_host: string, _opts: any, cb: any) => cb(null, [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }])) as unknown as typeof dns.lookup
    const err = await new Promise<Error | null>((resolve) => guardedLookup(resolver)('maj.exemple.fr', { all: true }, (e) => resolve(e)))
    assert.instanceOf(err, SafeFetchError)
  })

  test('adresses publiques : acceptées, au format attendu (all ou simple)', async ({ assert }) => {
    const resolver = ((_host: string, _opts: any, cb: any) => cb(null, [{ address: '185.199.108.153', family: 4 }])) as unknown as typeof dns.lookup
    const one = await new Promise<any>((resolve) => guardedLookup(resolver)('maj.exemple.fr', {}, (e, a, f) => resolve({ e, a, f })))
    assert.isNull(one.e)
    assert.equal(one.a, '185.199.108.153')
    assert.equal(one.f, 4)
    const many = await new Promise<any>((resolve) => guardedLookup(resolver)('maj.exemple.fr', { all: true }, (e, a) => resolve({ e, a })))
    assert.deepEqual(many.a, [{ address: '185.199.108.153', family: 4 }])
  })
})

test.group('dérogation de développement local (manifeste servi par un conteneur voisin)', () => {
  test('par défaut : http et adresses internes refusés (rien ne change pour la production)', ({ assert }) => {
    for (const url of ['http://manifest:8080/maj.json', 'http://127.0.0.1:8088/maj.json', 'https://10.0.0.5/maj.json']) {
      assert.throws(() => parseHttpsUrl(url), SafeFetchError as any)
      assert.throws(() => parseHttpsUrl(url, { allowLocal: false }), SafeFetchError as any)
    }
  })

  test('autorisée : http et réseau interne acceptés, mais jamais d\'identifiants ni d\'autre protocole', ({ assert }) => {
    for (const url of ['http://manifest:8080/maj.json', 'http://127.0.0.1:8088/maj.json', 'https://10.0.0.5/maj.json']) {
      assert.equal(parseHttpsUrl(url, { allowLocal: true }).toString(), new URL(url).toString())
    }
    for (const url of ['ftp://manifest/maj.json', 'file:///etc/passwd', 'http://user:pass@manifest/maj.json', 'javascript:alert(1)']) {
      assert.throws(() => parseHttpsUrl(url, { allowLocal: true }), SafeFetchError as any)
    }
  })

  test('lecture réelle d\'un petit serveur http local ; la même adresse est refusée sans la dérogation', async ({ assert }) => {
    let agent = ''
    const server = http.createServer((req, res) => {
      agent = String(req.headers['user-agent'])
      if (req.url === '/redirige') {
        res.writeHead(302, { Location: 'http://127.0.0.1:1/' }).end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"schema":1}')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      assert.equal(await fetchText(`${base}/maj.json`, { userAgent: 'NextHop/1.0.0', allowLocal: true }), '{"schema":1}')
      assert.equal(agent, 'NextHop/1.0.0')
      const refused = await fetchText(`${base}/maj.json`, { userAgent: 'NextHop/1.0.0' }).then(() => null, (e: Error) => e)
      assert.instanceOf(refused, SafeFetchError)
      // même en développement, une redirection n'est jamais suivie
      const redirected = await fetchText(`${base}/redirige`, { userAgent: 'NextHop/1.0.0', allowLocal: true }).then(() => null, (e: Error) => e)
      assert.match(redirected?.message ?? '', /redirig/)
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })
})
