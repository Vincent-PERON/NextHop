import vine from '@vinejs/vine'

export const activateLicenseValidator = vine.compile(vine.object({ license: vine.string().trim().minLength(1).maxLength(10_000) }))
