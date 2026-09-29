import vine from '@vinejs/vine'
import { optText, optId, id } from '#validators/common'

const network = {
  gateway: vine.string().trim().ipAddress().nullable().optional(),
  vlan_id: optId(),
}

const flags = {
  is_pool: vine.boolean().optional(),
  ping_subnet: vine.boolean().optional(),
  discover_subnet: vine.boolean().optional(),
  resolve_dns: vine.boolean().optional(),
  scan_device_id: optId(),
}

export const subnetCreateValidator = vine.compile(
  vine
    .object({
      site_id: id(),
      cidr: vine.string().trim().maxLength(60),
      name: optText(100),
      description: optText(200),
      ...network,
      ...flags,
    })
    .toCamelCase()
)

export const subnetUpdateValidator = vine.compile(
  vine
    .object({
      name: optText(100),
      description: optText(200),
      ...network,
      ...flags,
    })
    .toCamelCase()
)

export const splitValidator = vine.compile(
  vine.object({ mask: vine.number().min(1).max(128).withoutDecimals(), create: vine.boolean().optional() })
)

// Format DNS assoupli : autorise aussi le tiret bas (_), très répandu sur les noms NetBIOS/Windows
// bien qu'il ne soit pas strictement valide en DNS (RFC 1123).
const host = /^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9_-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9]([a-zA-Z0-9_-]{0,61}[a-zA-Z0-9])?)*$/

export const ipValidator = vine.compile(
  vine
    .object({
      subnet_id: id(),
      ip: vine.string().trim().ipAddress(),
      hostname: vine.string().trim().regex(host).nullable().optional(),
      description: optText(200),
      mac: vine
        .string()
        .trim()
        .regex(/^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/)
        .nullable()
        .optional(),
      owner: optText(100),
      state: vine.enum(['active', 'reserved', 'offline', 'dhcp'] as const),
      note: optText(2000),
      device_id: optId(),
      exclude_ping: vine.boolean().optional(),
      // .nullable() sur vine.any() : un champ personnalisé non renseigné est envoyé à `null` (voir
      // splitCustomPayload côté front) — sans ça, vine.any() le rejette comme « doit être défini ».
      custom_fields: vine.record(vine.any().nullable()).nullable().optional(),
    })
    .toCamelCase()
)

export const scanValidator = vine.compile(vine.object({ type: vine.enum(['status', 'ping', 'nmap', 'snmp'] as const) }))

export const applyScanValidator = vine.compile(
  vine.object({ ips: vine.array(vine.string().ipAddress()).maxLength(5000).optional() })
)
