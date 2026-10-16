import { DateTime } from 'luxon'
import PDFDocument from 'pdfkit'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import RackInspectionChecklistItem from '#models/rack_inspection_checklist_item'
import RackInspectionSchedule from '#models/rack_inspection_schedule'
import RackInspectionRound from '#models/rack_inspection_round'
import RackInspectionRackEntry from '#models/rack_inspection_rack_entry'
import Rack from '#models/rack'
import { unprocessable } from '#exceptions/unprocessable'

export const listChecklistItems = () => RackInspectionChecklistItem.query().where('active', true).orderBy('position').orderBy('id')

/**
 * Valide un blob de réponses de checklist d'après les définitions actives (jamais d'après le client) :
 * clés inconnues refusées, valeurs booléennes uniquement. Le caractère obligatoire d'un item n'est
 * pas contrôlé ici (une sauvegarde partielle hors-ligne est légitime) : voir `assertEntryCompletable`.
 */
export function validateChecklistValues(input: unknown, defs: RackInspectionChecklistItem[]): Record<string, boolean> {
  if (input !== null && input !== undefined && (typeof input !== 'object' || Array.isArray(input))) {
    return unprocessable('Checklist invalide.')
  }
  const raw = (input ?? {}) as Record<string, unknown>
  const known = new Set(defs.map((d) => String(d.id)))
  const out: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!known.has(k)) return unprocessable(`Item de checklist inconnu : « ${k} ».`)
    if (typeof v !== 'boolean') return unprocessable(`Valeur invalide pour l'item « ${k} ».`)
    out[k] = v
  }
  return out
}

/** À appeler avant de passer une baie à `done` : tous les items obligatoires cochés et au moins une photo. */
export async function assertEntryCompletable(entry: RackInspectionRackEntry, defs: RackInspectionChecklistItem[]) {
  const values = entry.checklistValues ?? {}
  for (const def of defs) {
    if (def.required && values[String(def.id)] !== true) {
      return unprocessable(`L'item « ${def.label} » doit être validé avant de clôturer cette baie.`)
    }
  }
  const photoCount = await db.from('rack_inspection_photos').where('rack_entry_id', entry.id).count('* as n').first()
  if (!Number(photoCount?.n ?? 0)) return unprocessable('Au moins une photo est requise avant de clôturer cette baie.')
}

/** Une ronde annulée est figée : plus de modification, de photo, de clôture ni de téléchargement. */
export function assertRoundNotCancelled(round: RackInspectionRound) {
  if (round.status === 'cancelled') return unprocessable('Cette ronde a été annulée.')
}

/**
 * Annule une ronde (jamais supprimée : elle reste dans les rondes générées avec le statut « annulée »). Une ronde terminée
 * ne s'annule pas (son compte-rendu existe). Idempotent. Le planificateur peut ensuite en générer une autre au prochain cycle.
 */
export async function cancelRound(round: RackInspectionRound, userId: number | null): Promise<RackInspectionRound> {
  if (round.status === 'completed') return unprocessable('Une ronde terminée ne peut pas être annulée.')
  if (round.status === 'cancelled') return round
  round.status = 'cancelled'
  round.cancelledAt = DateTime.now()
  round.cancelledByUserId = userId
  await round.save()
  return round
}

/** Toutes les baies de la ronde doivent être `done` avant de pouvoir la clôturer. */
export async function assertRoundCompletable(round: RackInspectionRound) {
  const pending = await RackInspectionRackEntry.query().where('round_id', round.id).whereNot('status', 'done').count('* as n').first()
  if (Number(pending?.$extras.n ?? 0) > 0) return unprocessable('Toutes les baies doivent être terminées avant de clôturer la ronde.')
}

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** Libellé généré côté serveur, ex. « Ronde d'avril 2026 » — jamais saisi par le client. */
export function generateRoundLabel(dueDate: DateTime): string {
  const month = MONTHS_FR[dueDate.month - 1]
  const prefix = /^[aeiouyh]/i.test(month) ? `d'${month}` : `de ${month}`
  return `Ronde ${prefix} ${dueDate.year}`
}

/** Crée la ronde (snapshot des baies du site en entrées) pour un planning, à la date donnée. Ignore une collision de doublon (exécution concurrente). */
async function createRoundForSchedule(schedule: RackInspectionSchedule, dueDate: DateTime, client?: TransactionClientContract) {
  const options = client ? { client } : undefined
  try {
    const round = await RackInspectionRound.create(
      { siteId: schedule.siteId, scheduleId: schedule.id, dueDate, label: generateRoundLabel(dueDate), status: 'pending' },
      options
    )
    const racks = await Rack.query(options).where('site_id', schedule.siteId)
    for (const rack of racks) {
      await RackInspectionRackEntry.create({ roundId: round.id, rackId: rack.id, status: 'pending', checklistValues: {} }, options)
    }
    return round
  } catch (e: any) {
    if (/Duplicate entry/i.test(String(e?.message))) return null // ronde déjà créée pour ce site/cette date (course évitée par unique(site_id, due_date))
    throw e
  }
}

/**
 * Génère les rondes arrivées à échéance. Pour chaque planning actif dû : si une ronde est déjà
 * `pending`/`in_progress`, on attend qu'elle soit terminée sans en créer une autre ni avancer
 * l'échéance. Sinon on crée la ronde puis on avance `next_due_date` jusqu'à dépasser aujourd'hui
 * (absorbe silencieusement les périodes manquées, pas de rondes rétroactives en rafale).
 */
export async function generateDueRounds(): Promise<{ created: number }> {
  let created = 0
  const today = DateTime.now().startOf('day')
  const dueIds = (await RackInspectionSchedule.query().where('active', true).where('next_due_date', '<=', today.toSQLDate()!).select('id')).map(
    (s) => s.id
  )

  for (const id of dueIds) {
    await db.transaction(async (trx) => {
      const schedule = await RackInspectionSchedule.query({ client: trx }).where('id', id).forUpdate().first()
      if (!schedule || !schedule.active || schedule.nextDueDate > today) return // déjà traité par une exécution concurrente

      const open = await RackInspectionRound.query({ client: trx }).where('schedule_id', schedule.id).whereIn('status', ['pending', 'in_progress']).first()
      if (open) return // on attend que la ronde en cours soit terminée avant d'en générer une autre

      const dueDate = schedule.nextDueDate
      const round = await createRoundForSchedule(schedule, dueDate, trx)
      if (round) created++

      let next = schedule.nextDueDate.plus({ months: schedule.intervalMonths })
      while (next <= today) next = next.plus({ months: schedule.intervalMonths })
      schedule.nextDueDate = next
      await schedule.save()
    })
  }
  return { created }
}

/** Crée immédiatement une ronde pour ce planning, hors cycle (ex. rattraper un oubli), sans toucher à `next_due_date`. */
export async function createRoundNow(schedule: RackInspectionSchedule): Promise<RackInspectionRound> {
  const open = await RackInspectionRound.query().where('schedule_id', schedule.id).whereIn('status', ['pending', 'in_progress']).first()
  if (open) return unprocessable('Une ronde est déjà en cours pour ce site.')
  const round = await createRoundForSchedule(schedule, DateTime.now().startOf('day'))
  if (!round) return unprocessable('Une ronde existe déjà pour ce site à cette date.')
  return round
}

/** Génère le PDF du compte-rendu d'une ronde (clôturée ou non) : en-tête, puis une page par baie avec checklist, commentaire et photos. */
export async function buildRoundPdf(round: RackInspectionRound): Promise<Buffer> {
  await round.load('site')
  if (round.completedByUserId) await round.load('completedBy')
  await round.load('entries', (q) => q.preload('rack').preload('photos').orderBy('id'))
  const defs = await listChecklistItems()

  const doc = new PDFDocument({ margin: 50 })
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))))

  doc.fontSize(18).fillColor('#000').text(round.label)
  doc.fontSize(11).fillColor('#555')
  doc.text(`Site : ${round.site.name}`)
  doc.text(`Échéance : ${round.dueDate.toFormat('dd/MM/yyyy')}`)
  if (round.completedAt) doc.text(`Clôturée le : ${round.completedAt.toFormat('dd/MM/yyyy HH:mm')}`)
  if (round.completedBy) doc.text(`Technicien : ${round.completedBy.email}`)
  doc.fillColor('#000')

  for (const entry of round.entries) {
    doc.addPage()
    doc.fontSize(16).text(`Baie : ${entry.rack.name}`)
    if (entry.rack.location) doc.fontSize(10).fillColor('#555').text(entry.rack.location).fillColor('#000')
    doc.moveDown()
    doc.fontSize(12).text('Checklist :')
    const values = entry.checklistValues ?? {}
    for (const def of defs) {
      const checked = values[String(def.id)] === true
      doc.fontSize(11).text(`${checked ? '[x]' : '[ ]'} ${def.label}`)
    }
    if (entry.comment) {
      doc.moveDown(0.5)
      doc.fontSize(11).text(`Commentaire : ${entry.comment}`)
    }
    for (const photo of entry.photos) {
      try {
        doc.moveDown(0.5)
        doc.image(photo.data, { fit: [480, 340] })
      } catch {
        doc.fontSize(9).fillColor('#a00').text('(photo illisible, ignorée)')
        doc.fillColor('#000')
      }
    }
  }

  doc.end()
  return done
}
