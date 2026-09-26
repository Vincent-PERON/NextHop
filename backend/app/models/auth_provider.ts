import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { jsonColumn } from '#models/json_column'

export const PROVIDER_TYPES = ['ldap', 'microsoft', 'google'] as const
export type ProviderType = (typeof PROVIDER_TYPES)[number]

export interface LdapConfig {
  url: string
  start_tls: boolean
  bind_dn: string
  base_dn: string
  login_attribute: string
  extra_filter: string | null
  email_attribute: string
  first_name_attribute: string
  last_name_attribute: string
  ca_certificate: string | null
}
export interface MicrosoftConfig {
  tenant_id: string
  client_id: string
  public_url: string
}
export interface GoogleConfig {
  client_id: string
  hosted_domain: string
  public_url: string
}
export type ProviderConfig = LdapConfig | MicrosoftConfig | GoogleConfig

/** Fournisseur de connexion externe (LDAP, Microsoft, Google Workspace). `secretEnc` n'est jamais sérialisé. */
export default class AuthProvider extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare type: ProviderType
  @column({ consume: (v) => Boolean(v) }) declare enabled: boolean
  @column() declare label: string
  @column({ ...jsonColumn }) declare config: ProviderConfig
  @column({ serializeAs: null }) declare secretEnc: string | null
  @column({ consume: (v) => Boolean(v) }) declare autoCreate: boolean
  @column() declare defaultGroupId: number | null
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
