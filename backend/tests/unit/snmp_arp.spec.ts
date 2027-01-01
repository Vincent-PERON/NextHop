import { test } from '@japa/runner'
import snmp from 'net-snmp'
import { snmpArpTable } from '#services/scan_service'

/**
 * Agent SNMP de test (v2c + v3) exposant une ipNetToMediaTable comme le ferait un pare-feu ou un cœur de réseau.
 * Vérifie la lecture de la table ARP, le filtre des entrées invalides et l'authentification SNMP v3.
 */
const ENTRIES: [number, string, number][] = [
  [10, '10.20.30.5', 3], // dynamique
  [10, '10.20.30.6', 4], // statique
  [10, '10.20.30.7', 2], // invalide : ignorée
]
const macOf = (ip: string) => Buffer.from([0x00, 0x1a, 0x2b, 0x3c, 0x4d, Number(ip.split('.')[3])])

function startAgent(port: number): Promise<{ close: () => void }> {
  return new Promise((resolve, reject) => {
    const agent = (snmp as any).createAgent({ port, address: '127.0.0.1', disableAuthorization: false }, (err: Error | null) => {
      if (err) reject(err)
    })
    const auth = agent.getAuthorizer()
    auth.addCommunity('public')
    auth.addUser({
      name: 'nexthop',
      level: snmp.SecurityLevel.authPriv,
      authProtocol: snmp.AuthProtocols.sha,
      authKey: 'auth-key-12345',
      privProtocol: snmp.PrivProtocols.aes,
      privKey: 'priv-key-12345',
    })
    const mib = agent.getMib()
    mib.registerProvider({
      name: 'ipNetToMediaEntry',
      type: snmp.MibProviderType.Table,
      oid: '1.3.6.1.2.1.4.22.1',
      maxAccess: snmp.MaxAccess['not-accessible'],
      tableColumns: [
        { number: 1, name: 'ipNetToMediaIfIndex', type: snmp.ObjectType.Integer, maxAccess: snmp.MaxAccess['read-only'] },
        { number: 2, name: 'ipNetToMediaPhysAddress', type: snmp.ObjectType.OctetString, maxAccess: snmp.MaxAccess['read-only'] },
        { number: 3, name: 'ipNetToMediaNetAddress', type: snmp.ObjectType.IpAddress, maxAccess: snmp.MaxAccess['read-only'] },
        { number: 4, name: 'ipNetToMediaType', type: snmp.ObjectType.Integer, maxAccess: snmp.MaxAccess['read-only'] },
      ],
      tableIndex: [{ columnName: 'ipNetToMediaIfIndex' }, { columnName: 'ipNetToMediaNetAddress' }],
      handler: (req: any) => req.done?.(),
    })
    for (const [ifIndex, ip, type] of ENTRIES) mib.addTableRow('ipNetToMediaEntry', [ifIndex, macOf(ip), ip, type])
    setTimeout(() => resolve({ close: () => agent.close() }), 100)
  })
}

test.group('lecture de la table ARP par SNMP', (group) => {
  let agent: { close: () => void }
  const port = 20000 + Math.floor(Math.random() * 20000)
  group.setup(async () => {
    agent = await startAgent(port)
    return () => agent.close()
  })
  group.each.timeout(20_000)

  const expected = { '10.20.30.5': '00:1a:2b:3c:4d:05', '10.20.30.6': '00:1a:2b:3c:4d:06' }

  test('SNMP v2c : lit les MAC et ignore les entrées invalides', async ({ assert }) => {
    const table = await snmpArpTable({ host: '127.0.0.1', version: '2c', community: 'public' }, port)
    assert.deepEqual(Object.fromEntries(table), expected)
  })

  test('SNMP v3 authPriv (SHA + AES) : lit la même table', async ({ assert }) => {
    const table = await snmpArpTable(
      { host: '127.0.0.1', version: '3', username: 'nexthop', level: 'authPriv', authProtocol: 'sha', authKey: 'auth-key-12345', privProtocol: 'aes', privKey: 'priv-key-12345' },
      port
    )
    assert.deepEqual(Object.fromEntries(table), expected)
  })

  test('SNMP v3 avec une mauvaise clé : erreur explicite, sans fuite de secret', async ({ assert }) => {
    await assert.rejects(
      () =>
        snmpArpTable(
          { host: '127.0.0.1', version: '3', username: 'nexthop', level: 'authPriv', authProtocol: 'sha', authKey: 'mauvaise-cle-123', privProtocol: 'aes', privKey: 'priv-key-12345' },
          port
        ),
      /SNMP/
    )
  })

  test('mauvaise communauté : message de délai explicite', async ({ assert }) => {
    await assert.rejects(() => snmpArpTable({ host: '127.0.0.1', version: '2c', community: 'faux' }, port), /Aucune réponse SNMP/)
  })
})
