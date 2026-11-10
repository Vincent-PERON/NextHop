import { test } from '@japa/runner'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import { imageSize } from '#services/image'

const PASSWORD = 'Un-mot-de-passe-solide-1'

/** En-têtes minimaux (seules les dimensions et la signature sont lues par le serveur, l'image n'est jamais décodée). */
const png = (w: number, h: number) => {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(w, 16)
  b.writeUInt32BE(h, 20)
  return b
}
const jpeg = (w: number, h: number) => {
  const b = Buffer.alloc(2 + 2 + 16 + 2 + 17)
  b[0] = 0xff
  b[1] = 0xd8
  b[2] = 0xff // APP0 factice de 16 octets
  b[3] = 0xe0
  b.writeUInt16BE(16, 4)
  const p = 2 + 2 + 16
  b[p] = 0xff
  b[p + 1] = 0xc0 // SOF0
  b.writeUInt16BE(17, p + 2)
  b[p + 4] = 8
  b.writeUInt16BE(h, p + 5)
  b.writeUInt16BE(w, p + 7)
  return b
}
const webpX = (w: number, h: number) => {
  const b = Buffer.alloc(30)
  b.write('RIFF', 0, 'ascii')
  b.write('WEBP', 8, 'ascii')
  b.write('VP8X', 12, 'ascii')
  b.writeUIntLE(w - 1, 24, 3)
  b.writeUIntLE(h - 1, 27, 3)
  return b
}
const file = (data: Buffer, name = 'logo.png') => {
  const path = join(mkdtempSync(join(tmpdir(), 'nh-logo-')), name)
  writeFileSync(path, data)
  return path
}

test.group('dimensions des images', () => {
  test('PNG, JPEG et WebP : dimensions lues dans l’en-tête', ({ assert }) => {
    assert.deepEqual(imageSize(png(160, 40)), { width: 160, height: 40 })
    assert.deepEqual(imageSize(jpeg(120, 30)), { width: 120, height: 30 })
    assert.deepEqual(imageSize(webpX(100, 25)), { width: 100, height: 25 })
  })

  test('en-têtes tronqués ou inconnus : null', ({ assert }) => {
    assert.isNull(imageSize(Buffer.from('pas une image')))
    assert.isNull(imageSize(png(10, 10).subarray(0, 20)))
  })
})

test.group('logo de la société', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser: boolean) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })
  const up = (client: any, user: User, data: Buffer, name?: string) => client.put('/api/admin/company/logo').file('logo', file(data, name)).loginAs(user).withCsrfToken()

  test('envoi dans la limite 160 × 40, lecture par tout utilisateur connecté, suppression', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const res = await up(client, admin, png(160, 40))
    res.assertStatus(200)
    assert.isTrue(res.body().has_logo)
    assert.isNumber(res.body().logo_version)
    assert.notProperty(res.body(), 'logo')

    const img = await client.get('/api/company/logo').loginAs(await mkUser(false))
    img.assertStatus(200)
    assert.equal(img.header('content-type'), 'image/png')
    ;(await client.get('/api/company')).assertStatus(401)
    assert.isTrue((await client.get('/api/company').loginAs(admin)).body().has_logo)

    const del = await client.delete('/api/admin/company/logo').loginAs(admin).withCsrfToken()
    del.assertStatus(200)
    assert.isFalse(del.body().has_logo)
    ;(await client.get('/api/company/logo').loginAs(admin)).assertStatus(404)
  })

  test('trop grand, format inconnu, faux fichier : refusés', async ({ client }) => {
    const admin = await mkUser(true)
    ;(await up(client, admin, png(161, 40))).assertStatus(422)
    ;(await up(client, admin, png(160, 41))).assertStatus(422)
    ;(await up(client, admin, jpeg(300, 100), 'logo.jpg')).assertStatus(422)
    ;(await up(client, admin, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'logo.svg')).assertStatus(422)
    ;(await up(client, admin, Buffer.from('MZ pas une image'), 'logo.png')).assertStatus(422)
    ;(await up(client, admin, jpeg(160, 40), 'logo.jpg')).assertStatus(200)
  })

  test('réservé aux super-utilisateurs', async ({ client }) => {
    const user = await mkUser(false)
    ;(await up(client, user, png(100, 30))).assertStatus(403)
    ;(await client.delete('/api/admin/company/logo').loginAs(user).withCsrfToken()).assertStatus(403)
  })

  test('les coordonnées enregistrées ensuite ne font pas disparaître le logo', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await up(client, admin, png(120, 30))
    const put = await client.put('/api/admin/company').loginAs(admin).withCsrfToken().json({ name: 'ACME' })
    put.assertStatus(200)
    assert.isTrue(put.body().has_logo)
    ;(await client.get('/api/company/logo').loginAs(admin)).assertStatus(200)
  })
})
