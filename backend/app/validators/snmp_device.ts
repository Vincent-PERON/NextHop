import vine from '@vinejs/vine'
import { optText } from '#validators/common'

export const snmpDeviceValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(100),
      host: vine.string().trim().ipAddress(),
      snmp_version: vine.enum(['1', '2c', '3'] as const),
      snmp_community: vine.string().minLength(1).maxLength(128).nullable().optional(),
      snmp_v3_username: vine.string().trim().minLength(1).maxLength(64).nullable().optional(),
      snmp_v3_level: vine.enum(['noAuthNoPriv', 'authNoPriv', 'authPriv'] as const).nullable().optional(),
      snmp_v3_auth_protocol: vine.enum(['md5', 'sha', 'sha224', 'sha256', 'sha384', 'sha512'] as const).nullable().optional(),
      snmp_v3_auth_key: vine.string().minLength(8).maxLength(128).nullable().optional(),
      snmp_v3_priv_protocol: vine.enum(['des', 'aes', 'aes256b', 'aes256r'] as const).nullable().optional(),
      snmp_v3_priv_key: vine.string().minLength(8).maxLength(128).nullable().optional(),
      description: optText(200),
    })
    .toCamelCase()
)
