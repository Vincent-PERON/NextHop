import { test } from '@japa/runner'
import { findSecrets, secretMessage } from '#services/secret_scan'

test.group('détection de secrets dans les configurations', () => {
  test('repère les formes courantes (FortiOS, Cisco/Extreme, URL, clé privée, SNMP)', ({ assert }) => {
    const cases = [
      'set psksecret ENC abcdef123456',
      'set passwd hunter2',
      'config system admin / set password MonMotDePasse1',
      'enable secret 5 $1$abcd$xyz',
      'username admin password Sup3rS3cret',
      'snmp-server community PUBLICSTRING RO',
      'snmp community "monsecret"',
      'git clone https://admin:Sup3r@git.exemple.fr/repo.git',
      '-----BEGIN RSA PRIVATE KEY-----',
      'api-key: 0123456789abcdef',
      'set token abcdef',
      'key-string 7 0822455D0A16',
      'TOKEN=abcdef',
    ]
    for (const c of cases) assert.isAbove(findSecrets(c).length, 0, `devrait être refusé : ${c}`)
  })

  test('accepte les valeurs masquées et les commandes sans secret', ({ assert }) => {
    const ok = [
      'set psksecret ***',
      'set passwd "<masqué>"',
      'enable secret [redacted]',
      'snmp-server community xxxx RO',
      'set password-expire 90',
      'route-map X permit 10\n set community 65000:100',
      'config router static\n edit 5\n set dst 10.0.0.0 255.255.255.0\n set gateway 192.0.2.1\n set device wan2\n next\n end',
      'interface vlan 120\n description Bureaux\n ip address 10.10.120.1/24',
      '',
    ]
    for (const c of ok) assert.lengthOf(findSecrets(c), 0, `ne devrait pas être refusé : ${c}`)
    assert.isEmpty(findSecrets(null))
    assert.isEmpty(findSecrets(undefined))
  })

  test('le message indique les lignes, jamais la valeur', ({ assert }) => {
    const text = 'config system admin\n set passwd hunter2\nend\nset psksecret ENC SECRETVALUE'
    const msg = secretMessage('Configuration après', text)!
    assert.include(msg, 'Configuration après')
    assert.include(msg, '2, 4')
    assert.notInclude(msg, 'hunter2')
    assert.notInclude(msg, 'SECRETVALUE')
    assert.isNull(secretMessage('Commandes', 'set device wan2'))
  })
})
