import vine from '@vinejs/vine'

export const phpipamImportConfirmValidator = vine.compile(
  vine
    .object({
      session_id: vine.string().trim().minLength(1),
      import_devices: vine.boolean().optional(),
      tag_mapping_overrides: vine.record(vine.enum(['active', 'reserved', 'offline', 'dhcp'] as const)).optional(),
      custom_field_decisions: vine.record(vine.enum(['text', 'longtext', 'skip'] as const)).optional(),
    })
    .toCamelCase()
)
