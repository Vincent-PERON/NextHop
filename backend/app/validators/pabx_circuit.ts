import vine from '@vinejs/vine'
import { optText } from '#validators/common'

export const pabxCircuitValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(150),
      pabx_port: vine.string().trim().minLength(1).maxLength(50),
      endpoint_label: optText(150),
      description: optText(2000),
      equipment_type: vine.enum(['analog_phone', 'digital_phone', 'ibs_beacon']),
      // Rocades dans l'ordre du circuit : baie et port sont du texte libre, saisi à la volée, sans lien
      // avec l'inventaire des baies physiques (aucune vérification d'existence).
      hops: vine
        .array(
          vine.object({
            rack_label: vine.string().trim().minLength(1).maxLength(100),
            port: vine.string().trim().minLength(1).maxLength(50),
          })
        )
        .maxLength(20),
    })
    .toCamelCase()
)
