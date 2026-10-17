import vine from '@vinejs/vine'
import { DRIVER_IDS } from '#services/config_audit/drivers/index'
import { VDOM } from '#services/config_audit/drivers/fortigate'
import { HOST } from '#services/config_audit/target'

// Le secret (mot de passe, clé privée SSH multi-lignes, jeton) n'est jamais « nettoyé » : les espaces et sauts de ligne en font partie.
const common = {
  driver: vine.enum(DRIVER_IDS),
  host: vine.string().trim().minLength(1).maxLength(253).regex(HOST),
  port: vine.number().min(1).max(65535).withoutDecimals(),
  username: vine.string().trim().maxLength(100).nullable().optional(),
  auth_type: vine.enum(['password', 'key', 'token'] as const),
  secret: vine.string().minLength(1).maxLength(8192).optional(),
  vdom: vine.string().trim().regex(VDOM).nullable().optional(),
  legacy_ssh: vine.boolean().optional(),
  enabled: vine.boolean().optional(),
  interval_minutes: vine.number().min(5).max(1440).withoutDecimals().optional(),
}

export const configSourceCreateValidator = vine.compile(vine.object({ ...common, device_id: vine.number().positive().withoutDecimals() }).toCamelCase())
export const configSourceUpdateValidator = vine.compile(vine.object(common).toCamelCase())
export const trustValidator = vine.compile(vine.object({ fingerprint: vine.string().trim().regex(/^SHA256:[A-Za-z0-9+/]{43}$/) }))
