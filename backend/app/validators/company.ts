import vine from '@vinejs/vine'
import { optText } from '#validators/common'

export const companyValidator = vine.compile(
  vine
    .object({
      name: optText(150),
      address: optText(300),
      postal_code: optText(20),
      city: optText(100),
      country: optText(100),
      phone: optText(40),
      email: vine.string().trim().email().maxLength(254).nullable().optional(),
      website: optText(200),
      registration: optText(100),
    })
    .toCamelCase()
)
