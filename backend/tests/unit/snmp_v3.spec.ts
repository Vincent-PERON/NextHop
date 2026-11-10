import { test } from '@japa/runner'
import { createSnmpSession } from '#services/scan_service'

// Aucun trafic réseau : on vérifie seulement que la session est construite avec les bons paramètres USM.
test.group('SNMP v3', () => {
  const base = { host: '192.0.2.1', version: '3' as const, username: 'nexthop' }

  test('authPriv : protocoles et clés transmis à la session', ({ assert }) => {
    const s: any = createSnmpSession({ ...base, level: 'authPriv', authProtocol: 'sha256', authKey: 'cle-auth-1234', privProtocol: 'aes', privKey: 'cle-priv-1234' })
    try {
      assert.equal(s.version, 3)
      assert.equal(s.user.name, 'nexthop')
      assert.equal(s.user.level, 3)
      assert.exists(s.user.authProtocol)
      assert.exists(s.user.privProtocol)
    } finally {
      s.close()
    }
  })

  test('noAuthNoPriv : ni clé ni protocole', ({ assert }) => {
    const s: any = createSnmpSession({ ...base, level: 'noAuthNoPriv', authProtocol: null, authKey: null, privProtocol: null, privKey: null })
    try {
      assert.equal(s.user.level, 1)
      assert.notExists(s.user.authKey)
    } finally {
      s.close()
    }
  })

  test('v2c : session à communauté', ({ assert }) => {
    const s: any = createSnmpSession({ host: '192.0.2.1', version: '2c', community: 'public' })
    try {
      assert.equal(s.version, 1)
      assert.equal(s.community, 'public')
    } finally {
      s.close()
    }
  })
})
