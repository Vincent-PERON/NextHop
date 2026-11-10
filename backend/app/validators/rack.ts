import vine from '@vinejs/vine'
import { optText, optId, id, uHeight } from '#validators/common'

export const rackValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(100),
      site_id: id(),
      facility_id: optText(50),
      location: optText(100),
      status: vine.enum(['active', 'planned', 'reserved', 'available', 'deprecated'] as const),
      role_id: optId(),
      serial: optText(50),
      asset_tag: optText(50),
      form_factor: vine
        .enum(['2-post-frame', '4-post-frame', '4-post-cabinet', 'wall-frame', 'wall-cabinet'] as const)
        .nullable()
        .optional(),
      width: vine.enum([10, 19, 21, 23] as const),
      u_height: vine.number().min(1).max(100).withoutDecimals(),
      starting_unit: vine.number().min(1).max(1000).withoutDecimals(),
      desc_units: vine.boolean(),
      outer_width: vine.number().positive().withoutDecimals().nullable().optional(),
      outer_depth: vine.number().positive().withoutDecimals().nullable().optional(),
      outer_unit: vine.enum(['mm', 'in'] as const).nullable().optional(),
      weight: vine.number().min(0).max(999999).nullable().optional(),
      max_weight: vine.number().min(0).max(999999).nullable().optional(),
      weight_unit: vine.enum(['kg', 'g', 'lb', 'oz'] as const).nullable().optional(),
      mounting_depth: vine.number().positive().withoutDecimals().nullable().optional(),
      comments: optText(5000),
    })
    .toCamelCase()
)

export const reservationValidator = vine.compile(
  vine
    .object({
      units: vine.array(vine.number().min(1).max(1100).withoutDecimals()).minLength(1).maxLength(100),
      description: vine.string().trim().minLength(1).maxLength(200),
    })
    .toCamelCase()
)

/** Déplacement d'un équipement dans la vue élévation (glisser-déposer) : ne touche qu'à la position, jamais aux autres champs. */
export const deviceMoveValidator = vine.compile(
  vine
    .object({
      position: vine.number().min(0.5).max(1100).decimal([0, 1]),
      face: vine.enum(['front', 'rear'] as const),
    })
    .toCamelCase()
)

export const deviceValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(100).nullable().optional(),
      kind_id: id(),
      manufacturer_id: optId(),
      role_id: id(),
      site_id: id(),
      rack_id: optId(),
      position: vine.number().min(0.5).max(1100).decimal([0, 1]).nullable().optional(),
      face: vine.enum(['front', 'rear'] as const).nullable().optional(),
      u_height: uHeight().optional(),
      is_full_depth: vine.boolean().optional(),
      status: vine.enum(['active', 'planned', 'staged', 'failed', 'inventory', 'decommissioning', 'offline', 'preproduction', 'lab'] as const),
      serial: optText(50),
      asset_tag: optText(50),
      management_ip: vine.string().trim().ipAddress().nullable().optional(),
      snmp_version: vine.enum(['1', '2c', '3'] as const).nullable().optional(),
      snmp_community: vine.string().minLength(1).maxLength(128).nullable().optional(),
      snmp_v3_username: vine.string().trim().minLength(1).maxLength(64).nullable().optional(),
      snmp_v3_level: vine.enum(['noAuthNoPriv', 'authNoPriv', 'authPriv'] as const).nullable().optional(),
      snmp_v3_auth_protocol: vine.enum(['md5', 'sha', 'sha224', 'sha256', 'sha384', 'sha512'] as const).nullable().optional(),
      snmp_v3_auth_key: vine.string().minLength(8).maxLength(128).nullable().optional(),
      snmp_v3_priv_protocol: vine.enum(['des', 'aes', 'aes256b', 'aes256r'] as const).nullable().optional(),
      snmp_v3_priv_key: vine.string().minLength(8).maxLength(128).nullable().optional(),
      description: optText(200),
      comments: optText(5000),
    })
    .toCamelCase()
)
