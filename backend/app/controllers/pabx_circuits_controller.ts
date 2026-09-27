import db from '@adonisjs/lucid/services/db'
import ResourceController from '#controllers/resource_controller'
import PabxCircuit from '#models/pabx_circuit'
import PabxCircuitHop from '#models/pabx_circuit_hop'
import { pabxCircuitValidator } from '#validators/pabx_circuit'
import { unprocessable } from '#exceptions/unprocessable'

type Hop = { rackLabel: string; port: string }

export default class PabxCircuitsController extends ResourceController {
  protected model = PabxCircuit
  protected entity = 'pabx_circuit'
  protected validator = pabxCircuitValidator
  protected hasSlug = false
  protected searchColumns = ['name', 'pabx_port', 'endpoint_label', 'description']

  protected decorate(q: any) {
    q.preload('hops', (hq: any) => hq.orderBy('position'))
  }

  // Les rocades ne sont pas des colonnes de `pabx_circuits` : on les retire du payload validé et on les
  // synchronise nous-mêmes dans `afterSave`, une fois la ligne du circuit enregistrée.
  private pendingHops: Hop[] | null = null

  protected async prepare(payload: Record<string, any>, existing?: PabxCircuit) {
    const hops: Hop[] = payload.hops ?? []
    delete payload.hops

    const seen = new Set<string>()
    for (const h of hops) {
      const key = `${h.rackLabel.toLowerCase()}:${h.port}`
      if (seen.has(key)) return unprocessable(`Le port « ${h.port} » est utilisé deux fois dans ce circuit.`)
      seen.add(key)
    }
    for (const h of hops) await this.assertHopFree(h, existing?.id)

    this.pendingHops = hops
    return payload
  }

  private async assertHopFree(h: Hop, excludeCircuitId?: number) {
    const clash = await PabxCircuitHop.query()
      .whereRaw('LOWER(rack_label) = ?', [h.rackLabel.toLowerCase()])
      .where('port', h.port)
      .if(excludeCircuitId, (q) => q.whereNot('circuit_id', excludeCircuitId!))
      .preload('circuit')
      .first()
    if (clash) {
      return unprocessable(`Le port « ${h.port} » de la baie « ${clash.rackLabel} » est déjà utilisé par le circuit « ${clash.circuit.name} ».`)
    }
  }

  protected async afterSave(row: PabxCircuit) {
    if (this.pendingHops === null) return
    const hops = this.pendingHops
    this.pendingHops = null
    await db.transaction(async (trx) => {
      await PabxCircuitHop.query({ client: trx }).where('circuit_id', row.id).delete()
      if (hops.length) {
        await PabxCircuitHop.createMany(
          hops.map((h, i) => ({ circuitId: row.id, position: i + 1, rackLabel: h.rackLabel, port: h.port })),
          { client: trx }
        )
      }
    })
  }
}
