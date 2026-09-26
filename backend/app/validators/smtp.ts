import vine from '@vinejs/vine'

const noNewline = /^[^\r\n]*$/
const host = /^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$|^[0-9a-fA-F:.]+$/

export const smtpValidator = vine.compile(
  vine
    .object({
      enabled: vine.boolean(),
      host: vine.string().trim().regex(host).maxLength(253),
      port: vine.number().min(1).max(65535).withoutDecimals(),
      security: vine.enum(['none', 'starttls', 'tls'] as const),
      username: vine.string().trim().regex(noNewline).maxLength(254).nullable().optional(),
      // write-only : absent = inchangé, null = effacer, texte = remplacer
      password: vine.string().maxLength(256).nullable().optional(),
      from_email: vine.string().trim().email().maxLength(254),
      from_name: vine.string().trim().regex(noNewline).maxLength(100).nullable().optional(),
    })
    .toCamelCase()
)

export const smtpTestValidator = vine.compile(vine.object({ to: vine.string().trim().email().maxLength(254) }))
