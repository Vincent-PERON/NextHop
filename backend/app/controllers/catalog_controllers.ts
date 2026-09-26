import ResourceController from '#controllers/resource_controller'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import RackRole from '#models/rack_role'
import DeviceType from '#models/device_type'
import { manufacturerValidator, roleValidator, deviceTypeValidator } from '#validators/catalog'

export class ManufacturersController extends ResourceController {
  protected model = Manufacturer
  protected entity = 'manufacturer'
  protected validator = manufacturerValidator
}

export class DeviceRolesController extends ResourceController {
  protected model = DeviceRole
  protected entity = 'device_role'
  protected validator = roleValidator
}

export class RackRolesController extends ResourceController {
  protected model = RackRole
  protected entity = 'rack_role'
  protected validator = roleValidator
}

export class DeviceTypesController extends ResourceController {
  protected model = DeviceType
  protected entity = 'device_type'
  protected validator = deviceTypeValidator
  protected searchColumns = ['model', 'part_number']
  protected defaultSort = 'model'
  protected filters = { manufacturer_id: 'manufacturer_id' }
  protected preloads = ['manufacturer']

  protected async prepare(payload: Record<string, any>) {
    if (!payload.slug) {
      const { slugify } = await import('#services/text')
      payload.slug = slugify(payload.model)
    }
    return payload
  }
}
