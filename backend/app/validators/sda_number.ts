import vine from '@vinejs/vine'
import { id, optText } from '#validators/common'

const phone = () => vine.string().trim().regex(/^\+?[0-9][0-9 .\-]{2,29}$/)

export const sdaNumberValidator = vine.compile(
  vine
    .object({
      site_id: id(),
      number: phone(),
      range_end: phone().nullable().optional(),
      label: optText(150),
      description: optText(200),
    })
    .toCamelCase()
)
