import vine from '@vinejs/vine'
import { optId } from '#validators/common'

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const domain = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
const attribute = /^[A-Za-z][A-Za-z0-9-]{0,63}$/

const common = {
  enabled: vine.boolean(),
  label: vine.string().trim().minLength(1).maxLength(60),
  auto_create: vine.boolean(),
  default_group_id: optId(),
  /** absent = inchangé ; null = effacé ; sinon nouveau secret (écriture seule) */
  secret: vine.string().minLength(1).maxLength(1000).nullable().optional(),
}

export const ldapProviderValidator = vine.compile(
  vine.object({
    ...common,
    config: vine.object({
      url: vine.string().trim().regex(/^ldaps?:\/\/[^\s/]{1,253}$/i),
      start_tls: vine.boolean(),
      bind_dn: vine.string().trim().minLength(1).maxLength(500),
      base_dn: vine.string().trim().minLength(1).maxLength(500),
      login_attribute: vine.string().trim().regex(attribute),
      extra_filter: vine.string().trim().maxLength(500).nullable().optional(),
      email_attribute: vine.string().trim().regex(attribute),
      first_name_attribute: vine.string().trim().regex(attribute),
      last_name_attribute: vine.string().trim().regex(attribute),
      ca_certificate: vine.string().trim().maxLength(20000).nullable().optional(),
    }),
  })
)

export const microsoftProviderValidator = vine.compile(
  vine.object({
    ...common,
    config: vine.object({
      tenant_id: vine.string().trim().regex(guid),
      client_id: vine.string().trim().regex(guid),
      public_url: vine.string().trim().maxLength(255),
    }),
  })
)

export const googleProviderValidator = vine.compile(
  vine.object({
    ...common,
    config: vine.object({
      client_id: vine.string().trim().regex(/^[A-Za-z0-9._-]{5,200}\.apps\.googleusercontent\.com$/),
      hosted_domain: vine.string().trim().regex(domain),
      public_url: vine.string().trim().maxLength(255),
    }),
  })
)

export const ldapLoginValidator = vine.compile(
  vine.object({
    username: vine.string().trim().minLength(1).maxLength(256),
    password: vine.string().minLength(1).maxLength(512),
  })
)

export const ssoExchangeValidator = vine.compile(vine.object({ ticket: vine.string().trim().minLength(20).maxLength(100) }))

export const providerTestValidator = vine.compile(vine.object({ username: vine.string().trim().minLength(1).maxLength(256).optional() }))
