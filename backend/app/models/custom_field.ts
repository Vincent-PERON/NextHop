import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { jsonColumn } from '#models/json_column'

export const CUSTOM_FIELD_TYPES = ['text', 'longtext', 'integer', 'boolean', 'date', 'select'] as const
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number]

/** Champ personnalisé des adresses IP (façon phpIPAM). Les valeurs sont dans `ip_addresses.custom_fields`. */
export default class CustomField extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare label: string
  @column() declare type: CustomFieldType
  @column({ consume: (v) => Boolean(v) }) declare required: boolean
  @column({ consume: (v) => Boolean(v) }) declare visible: boolean
  @column({ ...jsonColumn }) declare options: string[] | null
  @column() declare description: string | null
  @column() declare position: number
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
