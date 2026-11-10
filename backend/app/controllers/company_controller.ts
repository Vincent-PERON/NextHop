import { readFile, unlink } from 'node:fs/promises'
import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import CompanySetting from '#models/company_setting'
import { companyValidator } from '#validators/company'
import { audit, diffOf } from '#services/audit'
import { imageSize, sniffImageMime } from '#services/image'
import { notFound, unprocessable } from '#exceptions/unprocessable'

const FIELDS = ['name', 'address', 'postal_code', 'city', 'country', 'phone', 'email', 'website', 'registration'] as const
const COLUMNS = ['id', 'name', 'address', 'postal_code', 'city', 'country', 'phone', 'email', 'website', 'registration', 'logo_mime', 'logo_width', 'logo_height', 'created_at', 'updated_at']

export const LOGO_MAX_WIDTH = 160
export const LOGO_MAX_HEIGHT = 40
const LOGO_MAX_BYTES = 100 * 1024

/** La ligne unique, sans charger le binaire du logo (servi par une route dédiée). */
const load = () =>
  CompanySetting.query()
    .select(COLUMNS)
    .select(db.raw('(logo is not null) as has_logo'))
    .where('id', 1)
    .first()

const present = (s: CompanySetting | null) => {
  const o = (s?.serialize() ?? {}) as Record<string, unknown>
  return {
    ...Object.fromEntries(FIELDS.map((k) => [k, (o[k] as string | null) ?? null])),
    has_logo: !!s?.$extras.has_logo,
    // sert à rafraîchir l'aperçu quand le logo change (mis en cache par le navigateur)
    logo_version: s?.logoMime ? (s.updatedAt?.toMillis() ?? 1) : null,
  }
}

export default class CompanyController {
  /** Lisible par tout utilisateur connecté : les coordonnées figurent dans les exports que chacun peut produire. */
  async show() {
    return present(await load())
  }

  /** Réservé aux super-utilisateurs (route d'administration). Une valeur vide efface le champ. */
  async update(ctx: HttpContext) {
    const payload = await ctx.request.validateUsing(companyValidator)
    const clean = Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, typeof v === 'string' && v.trim() === '' ? null : v ?? null]))
    const existing = await load()
    const before = present(existing)
    const row = existing ?? new CompanySetting()
    row.id = 1
    row.merge(clean as any)
    await row.save()
    const after = present(await load())
    await audit(ctx, existing ? 'update' : 'create', 'company_settings', 1, { label: 'société', diff: diffOf(before, after) })
    return after
  }

  /** Logo : PNG, JPEG ou WebP, 160 × 40 px maximum, 100 Ko maximum. Le format et les dimensions sont lus dans le contenu. */
  async uploadLogo(ctx: HttpContext) {
    const file = ctx.request.file('logo', { size: '100kb' })
    if (!file) return unprocessable('Fichier manquant.')
    if (!file.isValid) return unprocessable(file.errors[0]?.message ?? 'Fichier invalide (100 Ko maximum).')
    const data = await readFile(file.tmpPath!)
    await unlink(file.tmpPath!).catch(() => {}) // fichier temporaire : nettoyage best-effort
    if (data.byteLength > LOGO_MAX_BYTES) return unprocessable('Logo trop volumineux (100 Ko maximum).')
    const mime = sniffImageMime(data)
    if (!mime) return unprocessable('Format non supporté (PNG, JPEG ou WebP attendu).')
    const size = imageSize(data)
    if (!size || size.width < 1 || size.height < 1) return unprocessable("Dimensions de l'image illisibles.")
    if (size.width > LOGO_MAX_WIDTH || size.height > LOGO_MAX_HEIGHT) {
      return unprocessable(`Logo trop grand : ${size.width} × ${size.height} px. Maximum ${LOGO_MAX_WIDTH} × ${LOGO_MAX_HEIGHT} px.`)
    }

    const existing = await load()
    const row = existing ?? new CompanySetting()
    row.id = 1
    row.merge({ logo: data, logoMime: mime, logoWidth: size.width, logoHeight: size.height })
    await row.save()
    await audit(ctx, 'update', 'company_settings', 1, { label: 'logo de la société', diff: { logo: [existing?.$extras.has_logo ? '(logo)' : null, `(${size.width}x${size.height} ${mime})`] } })
    return present(await load())
  }

  async removeLogo(ctx: HttpContext) {
    const existing = await load()
    if (existing?.$extras.has_logo) {
      await CompanySetting.query().where('id', 1).update({ logo: null, logo_mime: null, logo_width: null, logo_height: null })
      await audit(ctx, 'update', 'company_settings', 1, { label: 'logo de la société', diff: { logo: ['(logo)', null] } })
    }
    return present(await load())
  }

  /** Image du logo, pour l'aperçu et l'en-tête des exports (tout utilisateur connecté). */
  async logo({ response }: HttpContext) {
    const row = await CompanySetting.find(1)
    if (!row?.logo || !row.logoMime) return notFound('Aucun logo.')
    response.header('Content-Type', row.logoMime)
    response.header('Cache-Control', 'private, max-age=60')
    response.header('Content-Disposition', 'inline')
    response.header('X-Content-Type-Options', 'nosniff')
    return response.send(row.logo)
  }
}
