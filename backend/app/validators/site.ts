import vine from '@vinejs/vine'
import { optText, optId } from '#validators/common'

export const siteGroupValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(100),
      slug: vine.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).maxLength(100).optional(),
      description: optText(200),
      parent_id: optId(),
    })
    .toCamelCase()
)

export const siteValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(100),
      slug: vine.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).maxLength(100).optional(),
      initials: optText(6),
      status: vine.enum(['active', 'planned', 'staging', 'decommissioning', 'retired'] as const),
      site_group_id: optId(),
      facility: optText(100),
      physical_address: optText(200),
      latitude: vine.number().min(-90).max(90).nullable().optional(),
      longitude: vine.number().min(-180).max(180).nullable().optional(),
      contact_name: optText(100),
      contact_email: vine.string().trim().email().maxLength(254).nullable().optional(),
      description: optText(200),
      comments: optText(5000),
    })
    .toCamelCase()
)
