import ResourceController from '#controllers/resource_controller'
import SdaNumber from '#models/sda_number'
import { sdaNumberValidator } from '#validators/sda_number'
import { unprocessable } from '#exceptions/unprocessable'

const digits = (v: string) => v.replace(/\D/g, '')

/** SDA par site. Un numéro (ou une plage) ne peut figurer qu'une fois : les plages ne doivent pas se chevaucher. */
export default class SdaNumbersController extends ResourceController {
  protected model = SdaNumber
  protected entity = 'sda_number'
  protected validator = sdaNumberValidator
  protected hasSlug = false
  protected defaultSort = 'number'
  protected searchColumns = ['number', 'range_end', 'label', 'description']
  protected filters = { site_id: 'site_id' }
  protected preloads = ['site']

  protected async auditLabel(row: SdaNumber) {
    return row.rangeEnd ? `${row.number} → ${row.rangeEnd}` : row.number
  }

  protected async prepare(payload: Record<string, any>, existing?: SdaNumber) {
    const number = String(payload.number ?? existing?.number)
    const end = 'rangeEnd' in payload ? payload.rangeEnd : existing?.rangeEnd
    const start = digits(number)
    let last = start
    if (end) {
      last = digits(end)
      if (last.length !== start.length) return unprocessable('Le début et la fin de plage doivent avoir le même nombre de chiffres.')
      if (BigInt(last) < BigInt(start)) return unprocessable('La fin de plage doit être supérieure ou égale au début.')
    }
    const others = await SdaNumber.query().if(existing, (q) => q.whereNot('id', existing!.id))
    for (const o of others) {
      const s = digits(o.number)
      const e = o.rangeEnd ? digits(o.rangeEnd) : s
      if (s.length !== start.length) continue
      if (BigInt(start) <= BigInt(e) && BigInt(last) >= BigInt(s)) return unprocessable(`Ce numéro chevauche le SDA « ${o.number}${o.rangeEnd ? ' → ' + o.rangeEnd : ''} » déjà enregistré.`)
    }
    return payload
  }
}
