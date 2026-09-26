import vine from '@vinejs/vine'
import { color, optText, id, uHeight } from '#validators/common'

const named = {
  name: vine.string().trim().minLength(1).maxLength(100),
  slug: vine.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).maxLength(100).optional(),
  description: optText(200),
}

export const manufacturerValidator = vine.compile(vine.object({ ...named }).toCamelCase())
export const roleValidator = vine.compile(vine.object({ ...named, color: color() }).toCamelCase())

export const deviceTypeValidator = vine.compile(
  vine
    .object({
      manufacturer_id: id(),
      model: vine.string().trim().minLength(1).maxLength(100),
      slug: named.slug,
      u_height: uHeight(),
      is_full_depth: vine.boolean(),
      part_number: optText(100),
      airflow: vine
        .enum(['front-to-rear', 'rear-to-front', 'left-to-right', 'right-to-left', 'side-to-rear', 'passive'] as const)
        .nullable()
        .optional(),
      description: optText(200),
    })
    .toCamelCase()
)

export const vlanValidator = vine.compile(
  vine.object({
    vid: vine.number().min(1).max(4094).withoutDecimals(),
    name: vine.string().trim().minLength(1).maxLength(64),
    description: optText(200),
  })
)
