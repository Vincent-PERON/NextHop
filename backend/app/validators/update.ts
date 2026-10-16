import vine from '@vinejs/vine'
import { optText } from '#validators/common'

export const updateSettingsValidator = vine.compile(
  vine
    .object({
      enabled: vine.boolean(),
      // L'adresse elle-même (https, sans identifiants, hors réseaux internes) est contrôlée par le service.
      manifest_url: optText(500),
    })
    .toCamelCase()
)
