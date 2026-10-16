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

export const applyUpdateValidator = vine.compile(
  vine.object({
    /** Mot de passe du compte (ré-authentification : l'action redémarre l'application). */
    password: vine.string().maxLength(200),
    /** Version à installer : doit être exactement celle que propose le manifeste authentifié. */
    target: vine.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/),
  })
)
