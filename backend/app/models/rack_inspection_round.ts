import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Site from '#models/site'
import RackInspectionSchedule from '#models/rack_inspection_schedule'
import User from '#models/user'
import RackInspectionRackEntry from '#models/rack_inspection_rack_entry'
import { jsonColumn } from '#models/json_column'

export const RACK_INSPECTION_ROUND_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled'] as const
export type RackInspectionRoundStatus = (typeof RACK_INSPECTION_ROUND_STATUSES)[number]

/** Une occurrence de ronde (ex. « ronde d'avril ») : snapshot des baies d'un site, à une échéance donnée. */
export default class RackInspectionRound extends BaseModel {
  public static table = 'rack_inspection_rounds'

  @column({ isPrimary: true }) declare id: number
  @column() declare siteId: number
  @column() declare scheduleId: number | null
  @column.date() declare dueDate: DateTime
  @column() declare label: string
  @column() declare status: RackInspectionRoundStatus
  @column.dateTime() declare startedAt: DateTime | null
  @column.dateTime() declare completedAt: DateTime | null
  @column() declare completedByUserId: number | null
  // Annulation (statut « cancelled ») : la ronde reste en base comme trace, avec l'auteur et la date.
  @column.dateTime() declare cancelledAt: DateTime | null
  @column() declare cancelledByUserId: number | null
  // Jamais sérialisée : ce champ ne doit servir qu'à écrire/lire le PDF, pas à transiter par le JSON de l'API.
  @column({ serializeAs: null }) declare reportPdf: Buffer | null
  @column.dateTime() declare reportGeneratedAt: DateTime | null
  @column.dateTime() declare reportSentAt: DateTime | null
  @column({ ...jsonColumn }) declare reportRecipientsSnapshot: string[] | null
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @belongsTo(() => RackInspectionSchedule, { foreignKey: 'scheduleId' }) declare schedule: BelongsTo<typeof RackInspectionSchedule>
  @belongsTo(() => User, { foreignKey: 'completedByUserId' }) declare completedBy: BelongsTo<typeof User>
  @hasMany(() => RackInspectionRackEntry, { foreignKey: 'roundId' }) declare entries: HasMany<typeof RackInspectionRackEntry>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
