import ResourceController from '#controllers/resource_controller'
import Vlan from '#models/vlan'
import Subnet from '#models/subnet'
import { vlanValidator } from '#validators/catalog'

export default class VlansController extends ResourceController {
  protected model = Vlan
  protected entity = 'vlan'
  protected validator = vlanValidator
  protected hasSlug = false
  protected searchColumns = ['vid', 'name', 'description']
  protected defaultSort = 'vid'

  protected decorate(q: any) {
    q.withCount('subnets', (c: any) => c.as('subnet_count'))
  }

  protected serializeRow(row: Vlan) {
    return { ...row.serialize(), subnet_count: Number(row.$extras.subnet_count ?? 0) }
  }

  protected async auditLabel(row: Vlan) {
    return `${row.vid} - ${row.name}`
  }

  protected async beforeDelete(row: Vlan) {
    const n = await Subnet.query().where('vlan_id', row.id).count('* as n').first()
    const count = Number(n?.$extras.n ?? 0)
    if (count > 0) this.conflict(`Ce VLAN est utilisé par ${count} sous-réseau${count > 1 ? 'x' : ''} : retirez-le d'abord de ${count > 1 ? 'ces sous-réseaux' : 'ce sous-réseau'}.`)
  }
}
