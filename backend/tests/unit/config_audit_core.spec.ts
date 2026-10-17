import { test } from '@japa/runner'
import { canonicalVlans, emptyModel, expandVlans, formatVlanSet, maskToPrefix, parseVlanList, readModel, toCidr, type ConfigModel } from '#services/config_audit/model'
import { redactSecrets, safeBlock } from '#services/config_audit/redact'
import { detect } from '#services/config_audit/diff'

const model = (over: Partial<ConfigModel> = {}): ConfigModel => ({ ...emptyModel(), ...over })
const svi = (vlan: number, addresses: string[], shutdown = false) => ({ vlan, interface: `Vlan${vlan}`, addresses, shutdown, block: `interface Vlan${vlan}` })
const trunk = (port: string, tagged: string, native: number | null = null) => ({ port, tagged, native, block: `interface ${port}` })
const rule = (id: string) => ({ id, name: null, summary: 'lan → wan2 · accept', block: `edit ${id}` })

test.group('configuration réseau — listes de VLAN et adresses', () => {
  test('listes de VLAN : plages, « to », all, formes invalides', ({ assert }) => {
    assert.deepEqual([...(parseVlanList('10,20,30-32') as Set<number>)], [10, 20, 30, 31, 32])
    assert.deepEqual([...(parseVlanList('1 10 20 30 to 32') as Set<number>)], [1, 10, 20, 30, 31, 32])
    assert.equal(parseVlanList('ALL'), 'all')
    for (const bad of ['', 'abc', '0', '4095', '20-10', '1,,x']) assert.isNull(parseVlanList(bad), bad)
  })

  test('forme canonique : tri, regroupement, « all » pour 1-4094', ({ assert }) => {
    assert.equal(canonicalVlans('30,10,11,12,40'), '10-12,30,40')
    assert.equal(canonicalVlans('1-4094'), 'all')
    assert.equal(formatVlanSet(new Set()), '')
    assert.equal(expandVlans('all').size, 4094)
    assert.deepEqual([...expandVlans('1-3,7')], [1, 2, 3, 7])
  })

  test('masques et CIDR', ({ assert }) => {
    assert.equal(maskToPrefix('255.255.255.0'), 24)
    assert.equal(maskToPrefix('255.255.255.255'), 32)
    assert.equal(maskToPrefix('0.0.0.0'), 0)
    assert.isNull(maskToPrefix('255.0.255.0'))
    assert.equal(toCidr('10.10.120.1', '255.255.255.0'), '10.10.120.1/24')
    assert.equal(toCidr('10.10.120.1', '/24'), '10.10.120.1/24')
    assert.isNull(toCidr('300.1.1.1', '24'))
    assert.isNull(toCidr('10.0.0.1', 'dhcp'))
  })

  test('relecture d\'un modèle enregistré : forme validée', ({ assert }) => {
    assert.isNull(readModel(null))
    assert.isNull(readModel({ schema: 2 }))
    assert.isNotNull(readModel(emptyModel()))
  })
})

test.group('configuration réseau — expurgation des secrets', () => {
  test('masque ce qui suit un mot-clé sensible, quel que soit le format', ({ assert }) => {
    const out = redactSecrets(
      ['username admin privilege 15 secret 9 $9$abc$def', 'set psksecret ENC SuperSecret', 'snmp-server community PUBLIC RO', 'ip ospf message-digest-key 1 md5 7 0822455D0A16', 'git https://admin:Sup3r@git.exemple.fr/x', 'password: hunter2'].join('\n')
    )
    for (const leaked of ['$9$abc', 'SuperSecret', 'PUBLIC', '0822455D0A16', 'Sup3r', 'hunter2']) assert.notInclude(out, leaked)
    assert.include(out, 'username admin privilege 15 secret ***')
  })

  test('laisse intactes les lignes sans secret (communauté BGP, password-expire, valeurs déjà masquées)', ({ assert }) => {
    const text = ['set password-expire 90', 'route-map X permit 10', ' set community 65000:100', 'set psksecret ***', 'ip address 10.10.120.1 255.255.255.0'].join('\n')
    assert.equal(redactSecrets(text), text)
  })

  test('clé privée PEM retirée ; safeBlock ne laisse jamais passer un secret', ({ assert }) => {
    const pem = ['a', '-----BEGIN RSA PRIVATE KEY-----', 'MIIB', '-----END RSA PRIVATE KEY-----', 'b'].join('\n')
    assert.notInclude(redactSecrets(pem), 'MIIB')
    assert.notInclude(safeBlock('set psksecret ENC abc'), 'abc')
  })
})

test.group('configuration réseau — détection des changements', () => {
  test('rien ne change : aucun événement', ({ assert }) => {
    const m = model({ l3Vlans: { '120': svi(120, ['10.10.120.1/24']) }, trunks: { 'Gi1/0/24': trunk('Gi1/0/24', '10,20') }, rules: { '1': rule('1') } })
    assert.deepEqual(detect(m, JSON.parse(JSON.stringify(m))), [])
  })

  test('interface VLAN L3 : ajout, changement d\'adresse, arrêt ; inchangée ou retirée = rien de plus', ({ assert }) => {
    const prev = model({ l3Vlans: { '120': svi(120, ['10.10.120.1/24']), '130': svi(130, ['10.10.130.1/24']), '140': svi(140, ['10.10.140.1/24']) } })
    const next = model({ l3Vlans: { '120': svi(120, ['10.10.120.1/24', '10.10.121.1/24']), '130': svi(130, ['10.10.130.1/24'], true), '150': svi(150, ['10.10.150.1/24']) } })
    const ev = detect(prev, next)
    assert.deepEqual(ev.map((e) => e.kind + ':' + (e as any).vlan), ['l3_vlan_modified:120', 'l3_vlan_modified:130', 'l3_vlan_added:150'])
  })

  test('trunk : VLAN ajoutés / retirés, VLAN natif, port devenu ou ayant cessé d\'être trunk', ({ assert }) => {
    const prev = model({ trunks: { 'Gi1/0/1': trunk('Gi1/0/1', '10,20'), 'Gi1/0/2': trunk('Gi1/0/2', '10', 1), 'Gi1/0/3': trunk('Gi1/0/3', 'all') } })
    const next = model({ trunks: { 'Gi1/0/1': trunk('Gi1/0/1', '10,20,30'), 'Gi1/0/2': trunk('Gi1/0/2', '10', 5), 'Gi1/0/10': trunk('Gi1/0/10', '100') } })
    const ev = detect(prev, next) as any[]
    assert.deepEqual(ev.map((e) => e.port), ['Gi1/0/1', 'Gi1/0/2', 'Gi1/0/3', 'Gi1/0/10'])
    assert.deepEqual(ev[0].added, [30])
    assert.deepEqual(ev[0].removed, [])
    assert.isTrue(ev[1].nativeChanged)
    assert.isNull(ev[2].after) // n'est plus trunk
    assert.isNull(ev[3].before) // devient trunk
    assert.deepEqual(ev[3].added, [100])
  })

  test('pare-feu : seule l\'AJOUT d\'une règle est détecté (modifier ou retirer ne produit rien)', ({ assert }) => {
    const prev = model({ rules: { '1': rule('1'), '2': rule('2') } })
    const next = model({ rules: { '1': { ...rule('1'), block: 'modifiée' }, '3': rule('3'), '10': rule('10') } })
    const ev = detect(prev, next)
    assert.deepEqual(ev.map((e) => e.kind + ':' + (e as any).rule.id), ['firewall_rule_added:3', 'firewall_rule_added:10'])
  })
})
