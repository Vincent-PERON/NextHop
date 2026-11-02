import vine from '@vinejs/vine'
import { color, optText } from '#validators/common'

const named = {
  name: vine.string().trim().minLength(1).maxLength(100),
  slug: vine.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).maxLength(100).optional(),
  description: optText(200),
}

export const manufacturerValidator = vine.compile(vine.object({ ...named }).toCamelCase())
export const roleValidator = vine.compile(vine.object({ ...named, color: color() }).toCamelCase())

export const vlanValidator = vine.compile(
  vine.object({
    vid: vine.number().min(1).max(4094).withoutDecimals(),
    name: vine.string().trim().minLength(1).maxLength(64),
    description: optText(200),
  })
)

const category = () => vine.string().trim().minLength(1).maxLength(60)

/** Rôle d'équipement : comme un rôle de baie, plus une catégorie (facultative : les rôles créés avant restent valides). */
export const deviceRoleValidator = vine.compile(
  vine.object({ ...named, color: color(), category: category().nullable().optional() }).toCamelCase()
)

/** Type d'équipement (classe : Switch, Onduleur…), classé par catégorie. */
export const equipmentKindValidator = vine.compile(
  vine.object({ ...named, color: color(), category: category() }).toCamelCase()
)
