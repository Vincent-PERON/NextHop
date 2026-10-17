import { test } from '@japa/runner'
import { DRIVER_BY_ID, DRIVERS } from '#services/config_audit/drivers/index'
import type { RestDriver, SshDriver } from '#services/config_audit/drivers/types'

const ssh = (id: string) => DRIVER_BY_ID.get(id) as SshDriver

const CISCO = `Building configuration...

Current configuration : 2048 bytes
!
version 16.9
hostname CORE-1
!
username admin privilege 15 secret 9 $9$abcdef$ghijkl
!
interface Vlan1
 no ip address
 shutdown
!
interface Vlan120
 description Visiteurs
 ip address 10.10.120.1 255.255.255.0
 ip address 10.10.121.1 255.255.255.0 secondary
!
interface Vlan130
 ip address 10.10.130.1 255.255.255.0
 shutdown
!
interface GigabitEthernet1/0/1
 switchport mode access
 switchport access vlan 120
!
interface GigabitEthernet1/0/24
 description Uplink
 switchport trunk allowed vlan 10,20,30-40
 switchport trunk allowed vlan add 50
 switchport trunk native vlan 5
 switchport mode trunk
!
interface Port-channel1
 switchport mode trunk
!
interface GigabitEthernet1/0/25
 switchport trunk allowed vlan except 100-4094
 switchport mode trunk
!
interface GigabitEthernet1/0/26
 switchport trunk allowed vlan 10,20,30
 switchport trunk allowed vlan remove 20
 switchport mode trunk
!
end
`

const PROCURVE = `Running configuration:

; J9776A Configuration Editor; Created on release #YA.16.10.0003
hostname "SW-2530-1"
module 1 type J9776A
snmp-server community "public" unrestricted
vlan 1
   name "DEFAULT_VLAN"
   untagged 1-23
   ip address dhcp-bootp
   exit
vlan 120
   name "Visiteurs"
   untagged 5-10
   tagged 24,Trk1
   ip address 10.10.120.1 255.255.255.0
   exit
vlan 130
   name "Voix"
   tagged 24
   exit
`

const COMWARE = `#
 version 7.1.075, Release 6328P01
#
 sysname SW-5130
#
interface Vlan-interface1
 ip address dhcp-alloc
#
interface Vlan-interface120
 ip address 10.10.120.1 255.255.255.0
 ip address 10.10.121.1 255.255.255.0 sub
#
interface GigabitEthernet1/0/24
 port link-type trunk
 port trunk permit vlan 1 10 20 30 to 40
 port trunk pvid vlan 5
#
interface GigabitEthernet1/0/25
 port link-type trunk
#
interface GigabitEthernet1/0/26
 port link-type hybrid
 port hybrid vlan 10 20 tagged
 port hybrid vlan 1 untagged
#
return
`

const EXOS = `#
# Module vlan configuration.
#
configure vlan default delete ports all
create vlan "v120"
configure vlan v120 tag 120
create vlan "v130"
configure vlan v130 tag 130
configure vlan Default add ports 1:1-1:10 untagged
configure vlan v120 add ports 1:24 tagged
configure vlan v130 add ports 1:24,1:25 tagged
configure vlan v120 ipaddress 10.10.120.1 255.255.255.0
configure vlan v130 ipaddress 10.10.130.1/24
configure vlan Mgmt ipaddress 192.0.2.5 255.255.255.0
`

const VOSS = `ver 8.4.0.0
vlan create 120 name "Visiteurs" type port-mstprstp 0
vlan create 130 name "Voix" type port-mstprstp 0
vlan members 1 1/1-1/10 portmember
vlan members 120 1/24,1/25 portmember
vlan members 130 1/24 portmember
interface GigabitEthernet 1/24
default-vlan-id 5
encapsulation dot1q
exit
interface GigabitEthernet 1/25
encapsulation dot1q
exit
interface GigabitEthernet 1/1
exit
interface Vlan 120
ip address 10.10.120.1 255.255.255.0 0
exit
`

const EDGE = `!Current Configuration:
!
!System Description "EdgeSwitch 24-Port 250W, 1.9.2"
vlan database
vlan 10,20,120
vlan name 120 "Visiteurs"
exit
configure
interface 0/24
vlan participation include 10,20
vlan tagging 10,20
vlan pvid 5
exit
interface 0/1
vlan participation include 120
exit
interface vlan 120
routing
ip address 10.10.120.1 255.255.255.0
exit
`

test.group('pilotes de configuration — constructeurs', () => {
  test('tous les pilotes SSH utilisent des commandes fixes et sont déclarés « à valider »', ({ assert }) => {
    assert.isAbove(DRIVERS.length, 6)
    for (const d of DRIVERS) {
      assert.isTrue(d.experimental, `${d.id} n'a pas été confronté à du matériel réel`)
      if (d.transport === 'ssh') {
        assert.match((d as SshDriver).command, /^(show|display) [a-z-]+$/)
        for (const p of (d as SshDriver).prelude) assert.match(p, /^[a-z0-9 -]+$/)
      }
    }
  })

  test('Cisco IOS : SVI, trunks (allowed add / remove / except / all), complétude', ({ assert }) => {
    const r = ssh('cisco_ios').parse(CISCO)
    assert.isTrue(r.complete)
    assert.deepEqual(Object.keys(r.model.l3Vlans), ['120', '130'], 'Vlan1 sans adresse ignoré')
    assert.deepEqual(r.model.l3Vlans['120'].addresses, ['10.10.120.1/24', '10.10.121.1/24'])
    assert.isTrue(r.model.l3Vlans['130'].shutdown)
    assert.deepEqual(Object.keys(r.model.trunks).sort(), ['GigabitEthernet1/0/24', 'GigabitEthernet1/0/25', 'GigabitEthernet1/0/26', 'Port-channel1'])
    assert.equal(r.model.trunks['GigabitEthernet1/0/24'].tagged, '10,20,30-40,50')
    assert.equal(r.model.trunks['GigabitEthernet1/0/24'].native, 5)
    assert.equal(r.model.trunks['Port-channel1'].tagged, 'all')
    assert.equal(r.model.trunks['GigabitEthernet1/0/25'].tagged, '1-99')
    assert.equal(r.model.trunks['GigabitEthernet1/0/26'].tagged, '10,30')
    assert.isFalse(JSON.stringify(r.model).includes('$9$abcdef'), 'aucun secret conservé')
  })

  test('Cisco IOS : sortie tronquée = incomplète', ({ assert }) => {
    const r = ssh('cisco_ios').parse(CISCO.replace(/!\nend\n$/, '!\n'))
    assert.isFalse(r.complete)
  })

  test('HPE ProCurve 2530 : L3 par VLAN, trunks déduits des ports « tagged »', ({ assert }) => {
    const r = ssh('hpe_procurve').parse(PROCURVE)
    assert.isTrue(r.complete)
    assert.deepEqual(Object.keys(r.model.l3Vlans), ['120'], 'dhcp-bootp ignoré')
    assert.deepEqual(r.model.l3Vlans['120'].addresses, ['10.10.120.1/24'])
    assert.equal(r.model.trunks['24'].tagged, '120,130')
    assert.equal(r.model.trunks['Trk1'].tagged, '120')
    assert.isNull(r.model.trunks['24'].native)
    assert.notProperty(r.model.trunks, '5')
    assert.notInclude(JSON.stringify(r.model), 'public')
  })

  test('HPE Comware 5130/5120 : Vlan-interface, trunk permit / pvid, hybrid', ({ assert }) => {
    const r = ssh('hpe_comware').parse(COMWARE)
    assert.isTrue(r.complete)
    assert.deepEqual(Object.keys(r.model.l3Vlans), ['120'])
    assert.deepEqual(r.model.l3Vlans['120'].addresses, ['10.10.120.1/24', '10.10.121.1/24'])
    assert.equal(r.model.trunks['GigabitEthernet1/0/24'].tagged, '1,10,20,30-40')
    assert.equal(r.model.trunks['GigabitEthernet1/0/24'].native, 5)
    assert.equal(r.model.trunks['GigabitEthernet1/0/25'].tagged, '1', 'trunk sans « permit » : VLAN 1')
    assert.equal(r.model.trunks['GigabitEthernet1/0/26'].tagged, '10,20')
    assert.isFalse(ssh('hpe_comware').parse(COMWARE.replace(/return\n$/, '')).complete)
  })

  test('Extreme EXOS : tag des VLAN, adresses (masque ou /n), ports tagged', ({ assert }) => {
    const r = ssh('extreme_exos').parse(EXOS)
    assert.isTrue(r.complete)
    assert.deepEqual(Object.keys(r.model.l3Vlans).sort(), ['120', '130'], 'Mgmt (sans étiquette) ignoré')
    assert.deepEqual(r.model.l3Vlans['130'].addresses, ['10.10.130.1/24'])
    assert.equal(r.model.l3Vlans['120'].interface, 'v120')
    assert.equal(r.model.trunks['1:24'].tagged, '120,130')
    assert.equal(r.model.trunks['1:25'].tagged, '130')
    assert.notProperty(r.model.trunks, '1:1')
  })

  test('Extreme VOSS : Vlan N, ports en encapsulation dot1q membres de VLAN', ({ assert }) => {
    const r = ssh('extreme_voss').parse(VOSS)
    assert.isTrue(r.complete)
    assert.deepEqual(Object.keys(r.model.l3Vlans), ['120'])
    assert.deepEqual(r.model.l3Vlans['120'].addresses, ['10.10.120.1/24'])
    assert.equal(r.model.trunks['1/24'].tagged, '120,130')
    assert.equal(r.model.trunks['1/24'].native, 5)
    assert.equal(r.model.trunks['1/25'].tagged, '120')
    assert.notProperty(r.model.trunks, '1/1')
  })

  test('Ubiquiti EdgeSwitch : interface vlan N, « vlan tagging » et « vlan pvid »', ({ assert }) => {
    const r = ssh('ubiquiti_edgeswitch').parse(EDGE)
    assert.isTrue(r.complete)
    assert.deepEqual(r.model.l3Vlans['120'].addresses, ['10.10.120.1/24'])
    assert.equal(r.model.trunks['0/24'].tagged, '10,20')
    assert.equal(r.model.trunks['0/24'].native, 5)
    assert.notProperty(r.model.trunks, '0/1')
  })

  test('une sortie vide ou sans rapport est incomplète pour chaque pilote SSH', ({ assert }) => {
    for (const d of DRIVERS.filter((x) => x.transport === 'ssh') as SshDriver[]) {
      assert.isFalse(d.parse('').complete, d.id)
      assert.isFalse(d.parse('% Invalid input detected at \'^\' marker.').complete, d.id)
    }
  })

  test('FortiGate : interfaces VLAN de niveau 3 et règles depuis le JSON de l\'API', ({ assert }) => {
    const fg = DRIVER_BY_ID.get('fortigate') as RestDriver
    const r = fg.parse({
      interfaces: { results: [
        { name: 'port1', type: 'physical', ip: '192.0.2.2 255.255.255.0' },
        { name: 'vlan120', vlanid: 120, interface: 'internal', ip: '10.10.120.1 255.255.255.0', status: 'up', secondaryip: [{ ip: '10.10.121.1 255.255.255.0' }] },
        { name: 'vlan130', vlanid: 130, interface: 'internal', ip: '0.0.0.0 0.0.0.0', status: 'down' },
        { name: 'vlan140', vlanid: 140, interface: 'internal', ip: '10.10.140.1 255.255.255.0', status: 'down' },
      ] },
      policies: { results: [
        { policyid: 1, name: 'LAN-WAN1', srcintf: [{ name: 'lan' }], dstintf: [{ name: 'wan1' }], srcaddr: [{ name: 'all' }], dstaddr: [{ name: 'all' }], action: 'accept', service: [{ name: 'ALL' }], schedule: 'always', nat: 'enable' },
        { policyid: 42, srcintf: [{ name: 'lan' }], dstintf: [{ name: 'wan2' }], srcaddr: [{ name: 'all' }], dstaddr: [{ name: 'all' }], action: 'accept', service: [{ name: 'HTTPS' }] },
      ] },
    })
    assert.isTrue(r.complete)
    assert.deepEqual(Object.keys(r.model.l3Vlans).sort(), ['120', '140'], 'sans adresse = pas de niveau 3')
    assert.deepEqual(r.model.l3Vlans['120'].addresses, ['10.10.120.1/24', '10.10.121.1/24'])
    assert.isTrue(r.model.l3Vlans['140'].shutdown)
    assert.deepEqual(Object.keys(r.model.rules), ['1', '42'])
    assert.equal(r.model.rules['42'].summary, 'lan → wan2 · accept')
    assert.include(r.model.rules['42'].block, 'edit 42')
    assert.isFalse(fg.parse({ interfaces: {}, policies: { results: [] } }).complete)
  })

  test('FortiGate : le VDOM est contrôlé avant d\'entrer dans l\'adresse', ({ assert }) => {
    const fg = DRIVER_BY_ID.get('fortigate') as RestDriver
    assert.include(fg.endpoints('root')[0].path, '?vdom=root')
    assert.notInclude(fg.endpoints('a/../b&x=1')[0].path, 'vdom')
    assert.notInclude(fg.endpoints(null)[0].path, '?')
  })
})
