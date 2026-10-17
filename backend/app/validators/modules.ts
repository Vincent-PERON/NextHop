import vine from '@vinejs/vine'

export const moduleSettingsValidator = vine.compile(
  vine
    .object({
      pabx_circuit_enabled: vine.boolean(),
      fiber_circuit_enabled: vine.boolean(),
      phpipam_import_enabled: vine.boolean(),
      rack_inspection_enabled: vine.boolean(),
      exploitation_enabled: vine.boolean(),
    })
    .toCamelCase()
)
