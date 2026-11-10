import { DateTime } from 'luxon'
import { BaseModel, column, computed } from '@adonisjs/lucid/orm'

/** Équipement dont la table ARP est lue en SNMP pour la découverte d'un sous-réseau. Les secrets sont chiffrés et jamais sérialisés. */
export default class SnmpDevice extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare host: string
  @column() declare snmpVersion: '1' | '2c' | '3'
  @column({ serializeAs: null }) declare snmpCommunityEnc: string | null
  @column({ columnName: 'snmp_v3_username', serializeAs: 'snmp_v3_username' }) declare snmpV3Username: string | null
  @column({ columnName: 'snmp_v3_level', serializeAs: 'snmp_v3_level' }) declare snmpV3Level: 'noAuthNoPriv' | 'authNoPriv' | 'authPriv' | null
  @column({ columnName: 'snmp_v3_auth_protocol', serializeAs: 'snmp_v3_auth_protocol' }) declare snmpV3AuthProtocol: string | null
  @column({ columnName: 'snmp_v3_auth_key_enc', serializeAs: null }) declare snmpV3AuthKeyEnc: string | null
  @column({ columnName: 'snmp_v3_priv_protocol', serializeAs: 'snmp_v3_priv_protocol' }) declare snmpV3PrivProtocol: string | null
  @column({ columnName: 'snmp_v3_priv_key_enc', serializeAs: null }) declare snmpV3PrivKeyEnc: string | null
  @column() declare description: string | null
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  @computed() get hasSnmpCommunity() {
    return !!this.snmpCommunityEnc
  }
  @computed({ serializeAs: 'has_snmp_v3_auth_key' }) get hasSnmpV3AuthKey() {
    return !!this.snmpV3AuthKeyEnc
  }
  @computed({ serializeAs: 'has_snmp_v3_priv_key' }) get hasSnmpV3PrivKey() {
    return !!this.snmpV3PrivKeyEnc
  }
}
