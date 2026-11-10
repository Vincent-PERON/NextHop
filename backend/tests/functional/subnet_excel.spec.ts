import { test } from '@japa/runner'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import CustomField from '#models/custom_field'
import AuditLog from '#models/audit_log'
import { buildWorkbook } from '#services/subnet_excel'
import { listCustomFields } from '#services/custom_fields'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('import / export Excel des adresses IP', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkAdmin = () => User.create({ email: `a${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser: true })
  const mkUser = () => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser: false })
  const grant = async (user: User, types: string[], actions: string[]) => {
    const perm = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: types, actions, constraints: null, enabled: true })
    const g = await Group.create({ name: `g${uniq()}` })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([perm.id])
  }
  async function mkSubnet() {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    // 198.51.100.0/24
    return Subnet.create({ siteId: site.id, version: 4, mask: 24, networkStart: 3325256704n, networkEnd: 3325256959n } as any)
  }
  const ip = (n: number) => `198.51.100.${n}`
  const addr = (n: number) => 3325256704n + BigInt(n)

  /** Écrit un classeur (en-têtes + lignes) dans un fichier temporaire et renvoie son chemin. */
  async function xlsx(headers: string[], rows: (string | number)[][], sheet = 'Adresses IP') {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(sheet)
    ws.addRow(headers)
    for (const r of rows) ws.addRow(r)
    const dir = mkdtempSync(join(tmpdir(), 'nh-xlsx-'))
    const path = join(dir, 'import.xlsx')
    writeFileSync(path, Buffer.from(await wb.xlsx.writeBuffer()))
    return path
  }

  test('export : un classeur lisible avec les adresses et les champs personnalisés', async ({ client, assert }) => {
    const admin = await mkAdmin()
    const subnet = await mkSubnet()
    const tag = uniq()
    await CustomField.create({ name: `baie_${tag}`, label: `Baie ${tag}`, type: 'text', required: false, visible: true, position: 0 } as any)
    await IpAddress.create({ subnetId: subnet.id, address: addr(10), hostname: 'srv-01', mac: 'aa:bb:cc:dd:ee:ff', state: 'reserved', customFields: { [`baie_${tag}`]: 'R12' } } as any)
    await IpAddress.create({ subnetId: subnet.id, address: addr(11), hostname: '=cmd|calc', state: 'active' } as any)

    const res = await client.get(`/api/subnets/${subnet.id}/export`).loginAs(admin)
    res.assertStatus(200)
    assert.include(res.header('content-disposition'), '.xlsx')
    assert.include(res.header('content-type'), 'spreadsheetml')
    const rows = await IpAddress.query().where('subnet_id', subnet.id).orderBy('address')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await buildWorkbook(subnet, rows, await listCustomFields())) as any)
    const ws = wb.getWorksheet('Adresses IP')!
    assert.equal(ws.getRow(1).getCell(1).value, 'Adresse IP')
    assert.equal(ws.getRow(2).getCell(1).value, ip(10))
    assert.equal(ws.getRow(2).getCell(6).value, 'Réservé')
    const col = (ws.getRow(1).values as any[]).indexOf(`Baie ${tag}`)
    assert.isAbove(col, 0)
    assert.equal(ws.getRow(2).getCell(col).value, 'R12')
    // une valeur « formule » reste un texte
    assert.equal(ws.getRow(3).getCell(2).value, '=cmd|calc')
  })

  test('import : simulation, puis écriture (création, mise à jour, inchangé) avec historique', async ({ client, assert }) => {
    const admin = await mkAdmin()
    const subnet = await mkSubnet()
    await IpAddress.create({ subnetId: subnet.id, address: addr(10), hostname: 'ancien', state: 'active' } as any)
    await IpAddress.create({ subnetId: subnet.id, address: addr(12), hostname: 'stable', state: 'active', owner: 'IT' } as any)
    const path = await xlsx(
      ['Adresse IP', "Nom d'hôte", 'État', 'Adresse MAC', 'Propriétaire'],
      [
        [ip(10), 'nouveau', 'Réservé', 'AA-BB-CC-DD-EE-FF', 'Réseau'],
        [ip(11), 'cree', 'DHCP', '', ''],
        [ip(12), 'stable', 'Actif', '', 'IT'],
      ]
    )

    const dry = await client.post(`/api/subnets/${subnet.id}/import`).file('file', path).loginAs(admin).withCsrfToken()
    dry.assertStatus(200)
    assert.deepInclude(dry.body(), { applied: false, created: 1, updated: 1, unchanged: 1, error_count: 0 })
    const count = async () => Number((await IpAddress.query().where('subnet_id', subnet.id).count('* as n'))[0].$extras.n)
    assert.equal(await count(), 2) // la simulation n'écrit rien

    const done = await client.post(`/api/subnets/${subnet.id}/import`).file('file', path).fields({ apply: '1' }).loginAs(admin).withCsrfToken()
    done.assertStatus(200)
    assert.isTrue(done.body().applied)
    assert.equal(await count(), 3)
    const a = await IpAddress.query().where('subnet_id', subnet.id).where('address', addr(10).toString()).firstOrFail()
    assert.equal(a.hostname, 'nouveau')
    assert.equal(a.state, 'reserved')
    assert.equal(a.mac, 'aa:bb:cc:dd:ee:ff')
    const c = await IpAddress.query().where('subnet_id', subnet.id).where('address', addr(11).toString()).firstOrFail()
    assert.equal(c.state, 'dhcp')
    const logs = await AuditLog.query().where('subnet_id', subnet.id)
    assert.isAtLeast(logs.filter((l) => l.entityType === 'ip_address').length, 2)
    assert.isTrue(logs.some((l) => l.action === 'import'))
  })

  test('import : une erreur refuse tout (adresse hors réseau, état inconnu, doublon)', async ({ client, assert }) => {
    const admin = await mkAdmin()
    const subnet = await mkSubnet()
    const path = await xlsx(
      ['Adresse IP', 'État'],
      [
        [ip(20), 'Actif'],
        ['10.9.9.9', 'Actif'],
        [ip(21), 'Bizarre'],
        [ip(20), 'Actif'],
      ]
    )
    const dry = await client.post(`/api/subnets/${subnet.id}/import`).file('file', path).loginAs(admin).withCsrfToken()
    dry.assertStatus(200)
    assert.equal(dry.body().error_count, 3)
    assert.deepEqual(dry.body().errors.map((e: any) => e.row), [3, 4, 5])
    ;(await client.post(`/api/subnets/${subnet.id}/import`).file('file', path).fields({ apply: '1' }).loginAs(admin).withCsrfToken()).assertStatus(422)
    assert.isNull(await IpAddress.query().where('subnet_id', subnet.id).first())
  })

  test('import : fichier non Excel et colonne Adresse IP absente refusés', async ({ client }) => {
    const admin = await mkAdmin()
    const subnet = await mkSubnet()
    const dir = mkdtempSync(join(tmpdir(), 'nh-xlsx-'))
    const bad = join(dir, 'faux.xlsx')
    writeFileSync(bad, 'ceci est un faux classeur')
    ;(await client.post(`/api/subnets/${subnet.id}/import`).file('file', bad).loginAs(admin).withCsrfToken()).assertStatus(422)
    const noIp = await xlsx(['Nom'], [['x']])
    ;(await client.post(`/api/subnets/${subnet.id}/import`).file('file', noIp).loginAs(admin).withCsrfToken()).assertStatus(422)
  })

  test('droits : lecture seule refusée à l’import ; ajout seul ne permet pas de modifier', async ({ client }) => {
    const subnet = await mkSubnet()
    await IpAddress.create({ subnetId: subnet.id, address: addr(10), hostname: 'a', state: 'active' } as any)
    const reader = await mkUser()
    const adder = await mkUser()
    await grant(adder, ['ip_address'], ['add'])
    const createOnly = await xlsx(['Adresse IP'], [[ip(30)]])
    const touchExisting = await xlsx(['Adresse IP', "Nom d'hôte"], [[ip(10), 'b']])
    ;(await client.post(`/api/subnets/${subnet.id}/import`).file('file', createOnly).loginAs(reader).withCsrfToken()).assertStatus(403)
    ;(await client.post(`/api/subnets/${subnet.id}/import`).file('file', createOnly).loginAs(adder).withCsrfToken()).assertStatus(200)
    ;(await client.post(`/api/subnets/${subnet.id}/import`).file('file', touchExisting).loginAs(adder).withCsrfToken()).assertStatus(403)
    // la lecture seule peut exporter
    ;(await client.get(`/api/subnets/${subnet.id}/export`).loginAs(reader)).assertStatus(200)
  })
})
