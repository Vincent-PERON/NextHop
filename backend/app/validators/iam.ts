import vine from '@vinejs/vine'
import { optText } from '#validators/common'

const ids = () => vine.array(vine.number().positive().withoutDecimals()).maxLength(1000).optional()
const passwordRules = () => vine.string().minLength(12).maxLength(128)

const userShared = {
  email: vine.string().trim().email().maxLength(254),
  first_name: optText(100),
  last_name: optText(100),
  is_active: vine.boolean().optional(),
  is_superuser: vine.boolean().optional(),
  group_ids: ids(),
  permission_ids: ids(),
}

export const userCreateValidator = vine.compile(
  vine.object({ ...userShared, password: passwordRules().confirmed({ confirmationField: 'password_confirmation' }) }).toCamelCase()
)

/** Le mot de passe est optionnel à la modification (vide = inchangé). */
export const userUpdateValidator = vine.compile(
  vine.object({ ...userShared, password: passwordRules().confirmed({ confirmationField: 'password_confirmation' }).optional() }).toCamelCase()
)

export const groupValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(100),
      description: optText(200),
      user_ids: ids(),
      permission_ids: ids(),
    })
    .toCamelCase()
)

export const permissionValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(100),
      description: optText(200),
      enabled: vine.boolean().optional(),
      object_types: vine.array(vine.string().trim().maxLength(50)).minLength(1).maxLength(50),
      actions: vine.array(vine.string().trim().maxLength(50)).minLength(1).maxLength(20),
      constraints: vine.any().optional(),
      group_ids: ids(),
      user_ids: ids(),
    })
    .toCamelCase()
)
