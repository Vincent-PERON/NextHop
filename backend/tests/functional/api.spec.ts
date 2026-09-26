import { createServer, type Server } from 'node:net'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Site from '#models/site'
import Subnet from '#models/subnet'
import SmtpSetting from '#models/smtp_setting'
import Vlan from '#models/vlan'

// Chaque test s'exécute dans une transaction annulée : la base de développement n'est pas modifiée.
test.group('api', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const mkUser = (mustChange = false) =>
    User.create({ email: `t${Math.random().toString(36).slice(2)}@exemple.fr`, password: 'Un-mot-de-passe-solide-1', mustChangeCredentials: mustChange, isSuperuser: true })
  const mkSite = async () => {
    await Subnet.query().delete() // écarte les données de dev (annulé avec la transaction)
    return Site.create({ name: 'FT', slug: 'ft', status: 'active' })
  }

  test('non authentifié : 401', async ({ client }) => {
    const res = await client.get('/api/sites')
    res.assertStatus(401)
  })

  test('identifiants par défaut non changés : toute l\'API métier est bloquée', async ({ client }) => {
    const user = await mkUser(true)
    const res = await client.get('/api/sites').loginAs(user)
    res.assertStatus(403)
    res.assertBodyContains({ code: 'E_CREDENTIALS_CHANGE_REQUIRED' })
    const me = await client.get('/api/auth/me').loginAs(user)
    me.assertStatus(200)
  })

  test('POST sans jeton CSRF : 403', async ({ client }) => {
    const user = await mkUser()
    const res = await client.post('/api/sites').loginAs(user).json({ name: 'X', status: 'active' })
    res.assertStatus(403)
  })

  test('refuse un /24 dans un /23 existant (HTTP 409)', async ({ client, assert }) => {
    const user = await mkUser()
    const site = await mkSite()
    const a = await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '203.0.112.0/23' })
    a.assertStatus(201)
    const b = await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '203.0.113.0/24' })
    b.assertStatus(409)
    assert.match(b.body().message, /empiète sur 203\.0\.112\.0\/23/)
  })

  test('passerelle et VLAN : validation, usage libre/pris', async ({ client, assert }) => {
    const user = await mkUser()
    const site = await mkSite()
    const bad = await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '203.0.112.0/24', gateway: '203.0.113.1' })
    bad.assertStatus(422)
    const unknownVlan = await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '203.0.112.0/24', vlan_id: 999999 })
    unknownVlan.assertStatus(422)
    await Vlan.query().delete()
    const vlan = (await client.post('/api/vlans').loginAs(user).withCsrfToken().json({ vid: 100, name: 'Servers' })).body()
    const ok = await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '203.0.112.0/24', gateway: '203.0.112.1', vlan_id: vlan.id })
    ok.assertStatus(201)
    assert.equal(ok.body().gateway, '203.0.112.1')
    assert.equal(ok.body().vlan.vid, 100)
    assert.equal(ok.body().vlan.name, 'Servers')

    await client.post('/api/ip-addresses').loginAs(user).withCsrfToken().json({ subnet_id: ok.body().id, ip: '203.0.112.10', state: 'active' })
    const show = await client.get(`/api/subnets/${ok.body().id}`).loginAs(user)
    assert.equal(show.body().usage.used, 1)
    assert.equal(show.body().usage.free, '253')
    assert.equal(show.body().usage.total, '254')
  })

  test('changelog : ajout, modification, suppression d\'IP avec utilisateur et date', async ({ client, assert }) => {
    const user = await mkUser()
    const site = await mkSite()
    const sub = (await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '203.0.112.0/24' })).body()

    const created = (await client.post('/api/ip-addresses').loginAs(user).withCsrfToken().json({ subnet_id: sub.id, ip: '203.0.112.10', hostname: 'web1', state: 'active' })).body()
    const upd = await client.put(`/api/ip-addresses/${created.id}`).loginAs(user).withCsrfToken().json({ subnet_id: sub.id, ip: '203.0.112.10', hostname: 'web2', state: 'reserved' })
    upd.assertStatus(200)
    const del = await client.delete(`/api/ip-addresses/${created.id}`).loginAs(user).withCsrfToken()
    del.assertStatus(204)

    const res = await client.get(`/api/subnets/${sub.id}/changelog`).loginAs(user)
    res.assertStatus(200)
    const rows = res.body().data
    assert.deepEqual(rows.map((r: any) => r.action), ['delete', 'update', 'create'])
    assert.equal(rows[0].user, user.email)
    assert.isOk(rows[0].created_at)
    assert.equal(rows[2].changes.label, '203.0.112.10')
    assert.equal(rows[2].changes.values.hostname, 'web1')
    assert.deepEqual(rows[1].changes.diff, { hostname: ['web1', 'web2'], state: ['active', 'reserved'] })
    assert.equal(rows[0].changes.values.hostname, 'web2')
  })

  test('VLAN : CRUD, unicité du numéro, bornes, suppression refusée si utilisé', async ({ client, assert }) => {
    const user = await mkUser()
    const site = await mkSite()
    await Vlan.query().delete() // écarte les VLAN réels de la base de dev (annulé avec la transaction)
    const post = (body: object) => client.post('/api/vlans').loginAs(user).withCsrfToken().json(body)

    ;(await post({ vid: 0, name: 'x' })).assertStatus(422)
    ;(await post({ vid: 4095, name: 'x' })).assertStatus(422)
    ;(await post({ vid: 10 })).assertStatus(422)
    const a = await post({ vid: 10, name: 'Users', description: 'Postes' })
    a.assertStatus(201)
    ;(await post({ vid: 10, name: 'Doublon' })).assertStatus(409)

    const upd = await client.put(`/api/vlans/${a.body().id}`).loginAs(user).withCsrfToken().json({ vid: 10, name: 'Users-2' })
    upd.assertStatus(200)
    assert.equal(upd.body().name, 'Users-2')

    const sub = (await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '203.0.112.0/24', vlan_id: a.body().id })).body()
    const list = await client.get('/api/vlans').loginAs(user)
    assert.equal(list.body().data.find((v: any) => v.id === a.body().id).subnet_count, 1)

    const del = await client.delete(`/api/vlans/${a.body().id}`).loginAs(user).withCsrfToken()
    del.assertStatus(409)
    assert.match(del.body().message, /utilisé par 1 sous-réseau/)

    // retirer le VLAN du sous-réseau puis supprimer
    ;(await client.put(`/api/subnets/${sub.id}`).loginAs(user).withCsrfToken().json({ vlan_id: null })).assertStatus(200)
    ;(await client.delete(`/api/vlans/${a.body().id}`).loginAs(user).withCsrfToken()).assertStatus(204)
  })

  // Faux serveur SMTP minimal (sans TLS) pour vérifier l'envoi réel.
  const fakeSmtp = () =>
    new Promise<{ server: Server; port: number; received: string[] }>((resolve) => {
      const received: string[] = []
      const server = createServer((sock) => {
        let data = false
        let buf = ''
        sock.write('220 fake ESMTP\r\n')
        sock.on('data', (chunk) => {
          buf += chunk.toString()
          if (data) {
            if (buf.includes('\r\n.\r\n')) {
              received.push(buf)
              buf = ''
              data = false
              sock.write('250 queued\r\n')
            }
            return
          }
          for (const line of buf.split('\r\n').filter(Boolean)) {
            const cmd = line.slice(0, 4).toUpperCase()
            if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250 fake\r\n')
            else if (cmd === 'DATA') { data = true; sock.write('354 go\r\n') }
            else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end() }
            else sock.write('250 OK\r\n')
          }
          if (!data) buf = ''
        })
      })
      server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as any).port, received }))
    })

  const smtpBody = (over: object = {}) => ({ enabled: true, host: '127.0.0.1', port: 2525, security: 'none', from_email: 'ipam@exemple.fr', from_name: 'IPAM', ...over })

  test('SMTP : refuse l\'authentification sans chiffrement', async ({ client }) => {
    const user = await mkUser()
    const res = await client.put('/api/admin/smtp').loginAs(user).withCsrfToken().json(smtpBody({ username: 'u', password: 'p' }))
    res.assertStatus(422)
    res.assertBodyContains({ message: "L'authentification SMTP sans chiffrement (TLS ou STARTTLS) est refusée : les identifiants circuleraient en clair." })
  })

  test('SMTP : mot de passe chiffré en base, jamais renvoyé, conservé/effacé à la demande', async ({ client, assert }) => {
    const user = await mkUser()
    const put = (body: object) => client.put('/api/admin/smtp').loginAs(user).withCsrfToken().json(smtpBody({ security: 'starttls', username: 'compte@exemple.fr', ...body }))

    const a = await put({ password: 'Mot-de-passe-SMTP-secret' })
    a.assertStatus(200)
    assert.isTrue(a.body().has_password)
    assert.notProperty(a.body(), 'password')
    assert.notInclude(JSON.stringify(a.body()), 'Mot-de-passe-SMTP-secret')

    const row = await SmtpSetting.findOrFail(1)
    assert.isOk(row.passwordEnc)
    assert.notInclude(row.passwordEnc!, 'Mot-de-passe-SMTP-secret')

    ;(await put({ port: 587 })).assertStatus(200) // sans champ password : inchangé
    assert.isTrue((await client.get('/api/admin/smtp').loginAs(user)).body().has_password)

    const cleared = await put({ password: null })
    assert.isFalse(cleared.body().has_password)
  })

  test('SMTP : test refusé sans configuration, puis erreur claire si le serveur est injoignable', async ({ client, assert }) => {
    const user = await mkUser()
    const post = () => client.post('/api/admin/smtp/test').loginAs(user).withCsrfToken().json({ to: 'dest@exemple.fr' })
    const none = await post()
    none.assertStatus(422)
    assert.match(none.body().message, /Enregistrez d'abord/)

    await client.put('/api/admin/smtp').loginAs(user).withCsrfToken().json(smtpBody({ port: 1 }))
    const down = await post()
    down.assertStatus(422)
    assert.match(down.body().message, /Connexion refusée/)
  })

  test('SMTP : envoi de test réel vers un serveur local', async ({ client, assert }) => {
    const user = await mkUser()
    const fake = await fakeSmtp()
    try {
      await client.put('/api/admin/smtp').loginAs(user).withCsrfToken().json(smtpBody({ port: fake.port }))
      const res = await client.post('/api/admin/smtp/test').loginAs(user).withCsrfToken().json({ to: 'dest@exemple.fr' })
      res.assertStatus(200)
      assert.lengthOf(fake.received, 1)
      assert.include(fake.received[0], 'dest@exemple.fr')
      assert.include(fake.received[0], 'ipam@exemple.fr')
    } finally {
      fake.server.close()
    }
    ;(await client.post('/api/admin/smtp/test').loginAs(user).withCsrfToken().json({ to: 'pas-un-email' })).assertStatus(422)
  })
})
