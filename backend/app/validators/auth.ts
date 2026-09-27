import vine from '@vinejs/vine'

export const loginValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email().maxLength(254),
    password: vine.string().minLength(1).maxLength(256),
  })
)

export const changeCredentialsValidator = vine.compile(
  vine.object({
    // Facultatif : non exigé après une réinitialisation par un administrateur (voir changeCredentials).
    current_password: vine.string().minLength(1).maxLength(256).optional(),
    new_password: vine.string().minLength(12).maxLength(128),
    new_email: vine.string().trim().email().maxLength(254).optional(),
  })
)
