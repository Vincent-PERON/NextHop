import type { HttpContext } from '@adonisjs/core/http'
import { readFile, unlink } from 'node:fs/promises'
import { DateTime } from 'luxon'
import ResourceController from '#controllers/resource_controller'
import RackInspectionRound from '#models/rack_inspection_round'
import RackInspectionRackEntry from '#models/rack_inspection_rack_entry'
import RackInspectionPhoto from '#models/rack_inspection_photo'
import RackInspectionReportSetting from '#models/rack_inspection_report_setting'
import SmtpSetting from '#models/smtp_setting'
import { listChecklistItems, validateChecklistValues, assertEntryCompletable, assertRoundCompletable, assertRoundNotCancelled, buildRoundPdf, cancelRound } from '#services/rack_inspection'
import { sniffPhotoMime } from '#services/image'
import { entryUpdateValidator, photoUploadValidator, roundNoopValidator } from '#validators/rack_inspection'
import { findScoped } from '#services/access'
import { audit, diffOf } from '#services/audit'
import { unprocessable, notFound } from '#exceptions/unprocessable'
import { MailError, sendMail } from '#services/mail_service'

export default class RackInspectionRoundsController extends ResourceController {
  protected model = RackInspectionRound
  protected entity = 'rack_inspection_round'
  // Pas de `store`/`update` exposés (routes.ts ne branche que index/show + actions ci-dessous) : les rondes ne
  // sont créées que par le planificateur ou « créer maintenant » (RackInspectionSchedulesController.createNow).
  protected validator = roundNoopValidator
  protected hasSlug = false
  protected searchColumns = ['label']
  protected filters = { site_id: 'site_id', status: 'status' }
  protected preloads = ['site']
  protected defaultSort = 'due_date'

  /** Liste des baies de la ronde + nombre de photos : téléchargée en bloc avant un départ hors-ligne. */
  async entries(ctx: HttpContext) {
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'view', ctx.params.id)
    assertRoundNotCancelled(round)
    const entries = await RackInspectionRackEntry.query()
      .where('round_id', round.id)
      .preload('rack')
      .preload('photos', (q) => q.select('id', 'rack_entry_id', 'client_uuid', 'mime', 'size', 'taken_at'))
      .orderBy('id')
    const defs = await listChecklistItems()
    return {
      round: round.serialize(),
      checklist_items: defs.map((d) => d.serialize()),
      entries: entries.map((e) => ({ ...e.serialize(), photo_count: e.photos.length })),
    }
  }

  async updateEntry(ctx: HttpContext) {
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'change', ctx.params.id)
    assertRoundNotCancelled(round)
    const entry = await RackInspectionRackEntry.query().where('round_id', round.id).where('id', ctx.params.entryId).first()
    if (!entry) return notFound('Baie introuvable dans cette ronde.')
    const payload = await ctx.request.validateUsing(entryUpdateValidator)
    const defs = await listChecklistItems()

    const before = entry.serialize()
    if (payload.checklistValues !== undefined) entry.checklistValues = validateChecklistValues(payload.checklistValues, defs)
    if (payload.comment !== undefined) entry.comment = payload.comment
    if (payload.status === 'done') {
      await assertEntryCompletable(entry, defs)
      entry.completedAt = DateTime.now()
    }
    if (payload.status !== undefined) entry.status = payload.status
    await entry.save()

    if (round.status === 'pending') {
      round.status = 'in_progress'
      round.startedAt = round.startedAt ?? DateTime.now()
      await round.save()
    }

    await audit(ctx, 'update', 'rack_inspection_round', round.id, { label: round.label, diff: diffOf(before, entry.serialize()) })
    return entry.serialize()
  }

  async uploadPhoto(ctx: HttpContext) {
    const { request } = ctx
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'change', ctx.params.id)
    assertRoundNotCancelled(round)
    const entry = await RackInspectionRackEntry.query().where('round_id', round.id).where('id', ctx.params.entryId).first()
    if (!entry) return notFound('Baie introuvable dans cette ronde.')
    const payload = await ctx.request.validateUsing(photoUploadValidator)

    // Déjà synchronisée (reprise après coupure réseau) : clé d'idempotence, pas de doublon.
    const existing = await RackInspectionPhoto.query().where('client_uuid', payload.clientUuid).where('rack_entry_id', entry.id).first()
    if (existing) return existing.serialize()

    const file = request.file('photo', { size: '5mb' })
    if (!file) return unprocessable('Photo manquante.')
    if (!file.isValid) return unprocessable(file.errors[0]?.message ?? 'Fichier invalide.')
    const data = await readFile(file.tmpPath!)
    await unlink(file.tmpPath!).catch(() => {}) // fichier temporaire (tmpfs) : nettoyage best-effort
    const mime = sniffPhotoMime(data)
    if (!mime) return unprocessable('Format non supporté (PNG ou JPEG attendu).')

    const count = await RackInspectionPhoto.query().where('rack_entry_id', entry.id).count('* as n').first()
    if (Number(count?.$extras.n ?? 0) >= 20) return unprocessable('Limite de 20 photos par baie atteinte.')

    const photo = await RackInspectionPhoto.create({
      rackEntryId: entry.id,
      clientUuid: payload.clientUuid,
      data,
      mime,
      size: data.byteLength,
      takenAt: payload.takenAt ? DateTime.fromISO(payload.takenAt) : null,
    })
    await audit(ctx, 'update', 'rack_inspection_round', round.id, { label: round.label, values: { photo_added: entry.id } })
    ctx.response.status(201)
    return photo.serialize()
  }

  async photo(ctx: HttpContext) {
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'view', ctx.params.id)
    const photo = await RackInspectionPhoto.query()
      .where('id', ctx.params.photoId)
      .whereIn('rack_entry_id', RackInspectionRackEntry.query().where('round_id', round.id).select('id'))
      .first()
    if (!photo) return notFound('Photo introuvable.')
    ctx.response.header('Content-Type', photo.mime)
    ctx.response.header('Cache-Control', 'private, max-age=60')
    ctx.response.header('Content-Disposition', 'inline')
    return ctx.response.send(photo.data)
  }

  async removePhoto(ctx: HttpContext) {
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'change', ctx.params.id)
    assertRoundNotCancelled(round)
    const deleted = await RackInspectionPhoto.query()
      .where('id', ctx.params.photoId)
      .whereIn('rack_entry_id', RackInspectionRackEntry.query().where('round_id', round.id).select('id'))
      .delete()
    if (deleted[0]) await audit(ctx, 'update', 'rack_inspection_round', round.id, { label: round.label, values: { photo_removed: ctx.params.photoId } })
    return { ok: true }
  }

  /** Annule la ronde (trace conservée, statut « annulée ») : elle disparaît des rondes à faire mais reste visible dans les rondes générées. */
  async cancel(ctx: HttpContext) {
    // Permission dédiée « cancel » (et non « change ») : l'annulation se réserve à un rôle précis ; les contraintes (ex. site) s'appliquent.
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'cancel', ctx.params.id)
    const wasCancelled = round.status === 'cancelled'
    await cancelRound(round, ctx.auth.user?.id ?? null)
    if (!wasCancelled) await audit(ctx, 'update', 'rack_inspection_round', round.id, { label: round.label, values: { status: 'cancelled' } })
    return round.serialize()
  }

  /** Clôture la ronde : vérifie que toutes les baies sont terminées, génère le PDF, l'envoie aux destinataires configurés. Idempotent. */
  async complete(ctx: HttpContext) {
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'change', ctx.params.id)
    if (round.status === 'completed') return round.serialize() // déjà clôturée : pas de double génération/envoi
    assertRoundNotCancelled(round)

    await assertRoundCompletable(round)
    round.completedByUserId = ctx.auth.user?.id ?? null
    round.completedAt = DateTime.now()
    const pdf = await buildRoundPdf(round)

    round.reportPdf = pdf
    round.reportGeneratedAt = DateTime.now()
    round.status = 'completed'

    const settings = await RackInspectionReportSetting.find(1)
    const recipients = settings?.recipients ?? []
    if (recipients.length) {
      const smtp = await SmtpSetting.find(1)
      if (smtp) {
        try {
          await sendMail(smtp, {
            to: recipients,
            subject: `Compte-rendu de ronde — ${round.label}`,
            text: `Le compte-rendu de la ronde « ${round.label} » est joint à cet e-mail.`,
            attachments: [{ filename: `${round.label}.pdf`, content: pdf }],
          })
          round.reportSentAt = DateTime.now()
          round.reportRecipientsSnapshot = recipients
        } catch (e) {
          if (!(e instanceof MailError)) throw e
          // Échec d'envoi : la ronde reste clôturée (PDF généré et consultable via /report.pdf), à relancer manuellement via resendReport.
        }
      }
    }

    await round.save()
    await audit(ctx, 'update', 'rack_inspection_round', round.id, { label: round.label, values: { status: 'completed', report_sent: !!round.reportSentAt } })
    return round.serialize()
  }

  /** Renvoie le compte-rendu déjà généré, sans le régénérer (action distincte de `complete`). */
  async resendReport(ctx: HttpContext) {
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'change', ctx.params.id)
    if (round.status !== 'completed' || !round.reportPdf) return unprocessable("Cette ronde n'a pas encore de compte-rendu.")
    const settings = await RackInspectionReportSetting.find(1)
    const recipients = settings?.recipients ?? []
    if (!recipients.length) return unprocessable('Aucun destinataire configuré.')
    const smtp = await SmtpSetting.find(1)
    if (!smtp) return unprocessable("Enregistrez d'abord la configuration SMTP.")
    try {
      await sendMail(smtp, {
        to: recipients,
        subject: `Compte-rendu de ronde — ${round.label}`,
        text: `Le compte-rendu de la ronde « ${round.label} » est joint à cet e-mail.`,
        attachments: [{ filename: `${round.label}.pdf`, content: round.reportPdf }],
      })
    } catch (e) {
      if (e instanceof MailError) return unprocessable(e.message)
      throw e
    }
    round.reportSentAt = DateTime.now()
    round.reportRecipientsSnapshot = recipients
    await round.save()
    await audit(ctx, 'update', 'rack_inspection_round', round.id, { label: round.label, values: { report_resent: true } })
    return { ok: true }
  }

  async report(ctx: HttpContext) {
    const round = await findScoped(ctx, RackInspectionRound, 'rack_inspection_round', 'view', ctx.params.id)
    if (!round.reportPdf) return notFound('Compte-rendu non disponible.')
    ctx.response.header('Content-Type', 'application/pdf')
    ctx.response.header('Content-Disposition', `inline; filename="${round.label}.pdf"`)
    return ctx.response.send(round.reportPdf)
  }
}
