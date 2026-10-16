import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import RackInspectionRackEntry from '#models/rack_inspection_rack_entry'

export default class RackInspectionPhoto extends BaseModel {
  public static table = 'rack_inspection_photos'

  @column({ isPrimary: true }) declare id: number
  @column() declare rackEntryId: number
  // Généré côté appareil hors-ligne : clé d'idempotence de la synchronisation (un retry après coupure ne duplique jamais la ligne).
  @column() declare clientUuid: string
  // Jamais sérialisée : ce modèle ne doit servir qu'à écrire/lire le binaire, pas à transiter par le JSON de l'API.
  @column({ serializeAs: null }) declare data: Buffer
  @column() declare mime: string
  @column() declare size: number
  @column.dateTime() declare takenAt: DateTime | null
  @belongsTo(() => RackInspectionRackEntry, { foreignKey: 'rackEntryId' }) declare rackEntry: BelongsTo<typeof RackInspectionRackEntry>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
