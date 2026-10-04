import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import RackInspectionRound from '#models/rack_inspection_round'
import Rack from '#models/rack'
import RackInspectionPhoto from '#models/rack_inspection_photo'
import { jsonColumn } from '#models/json_column'

export const RACK_INSPECTION_ENTRY_STATUSES = ['pending', 'done'] as const
export type RackInspectionEntryStatus = (typeof RACK_INSPECTION_ENTRY_STATUSES)[number]

/** Une baie dans une ronde (snapshot pris à la création de la ronde). */
export default class RackInspectionRackEntry extends BaseModel {
  public static table = 'rack_inspection_rack_entries'

  @column({ isPrimary: true }) declare id: number
  @column() declare roundId: number
  @column() declare rackId: number
  @column() declare status: RackInspectionEntryStatus
  // Clés = id (en texte) d'un `rack_inspection_checklist_items` actif, valeurs = booléen.
  @column({ ...jsonColumn }) declare checklistValues: Record<string, boolean> | null
  @column() declare comment: string | null
  @column.dateTime() declare completedAt: DateTime | null
  @belongsTo(() => RackInspectionRound, { foreignKey: 'roundId' }) declare round: BelongsTo<typeof RackInspectionRound>
  @belongsTo(() => Rack) declare rack: BelongsTo<typeof Rack>
  @hasMany(() => RackInspectionPhoto, { foreignKey: 'rackEntryId' }) declare photos: HasMany<typeof RackInspectionPhoto>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
