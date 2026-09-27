import vine from '@vinejs/vine'
import { optText } from '#validators/common'

export const fiberCircuitValidator = vine.compile(
  vine
    .object({
      name: vine.string().trim().minLength(1).maxLength(150),
      source_port: vine.string().trim().minLength(1).maxLength(50),
      endpoint_label: optText(150),
      description: optText(2000),
      // Rocades dans l'ordre du circuit : baie et port en texte libre (comme les circuits PABX, non vérifiés).
      // Connecteur et type de fibre sont propres à chaque extrémité : une même jarretière peut avoir un
      // connecteur différent de chaque côté (ex. SC dans une baie, LC dans l'autre).
      hops: vine
        .array(
          vine.object({
            rack_label: vine.string().trim().minLength(1).maxLength(100),
            port: vine.string().trim().minLength(1).maxLength(50),
            connector: vine.enum(['LC', 'ST', 'SC'] as const),
            fiber_type: vine.enum(['OS1', 'OS2', 'OM1', 'OM2', 'OM3', 'OM4'] as const),
          })
        )
        .maxLength(20),
    })
    .toCamelCase()
)
