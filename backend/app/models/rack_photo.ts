import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Rack from '#models/rack'

/** Photo ajoutée directement sur la fiche d'une baie (hors rondes). */
export default class RackPhoto extends BaseModel {
  public static table = 'rack_photos'

  @column({ isPrimary: true }) declare id: number
  @column() declare rackId: number
  // Jamais sérialisée : ce modèle ne doit servir qu'à écrire/lire le binaire, pas à transiter par le JSON de l'API.
  @column({ serializeAs: null }) declare data: Buffer
  @column() declare mime: string
  @column() declare size: number
  @column() declare caption: string | null
  @column() declare createdByUserId: number | null
  @belongsTo(() => Rack) declare rack: BelongsTo<typeof Rack>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
