import vine from '@vinejs/vine'
import { CUSTOM_FIELD_TYPES } from '#models/custom_field'
import { optText } from '#validators/common'

const shared = {
  label: vine.string().trim().minLength(1).maxLength(100),
  description: optText(200),
  required: vine.boolean().optional(),
  visible: vine.boolean().optional(),
  position: vine.number().min(0).max(10000).withoutDecimals().optional(),
  options: vine.array(vine.string().trim().minLength(1).maxLength(100)).maxLength(100).nullable().optional(),
}

/** Le type est définitif : seule la création l'accepte. La clé de stockage est générée par le serveur à partir du libellé. */
export const customFieldCreateValidator = vine.compile(
  vine
    .object({
      type: vine.enum(CUSTOM_FIELD_TYPES),
      ...shared,
    })
    .toCamelCase()
)

export const customFieldUpdateValidator = vine.compile(vine.object({ ...shared }).toCamelCase())
