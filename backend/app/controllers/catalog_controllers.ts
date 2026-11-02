import ResourceController from '#controllers/resource_controller'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import RackRole from '#models/rack_role'
import EquipmentKind from '#models/equipment_kind'
import { manufacturerValidator, roleValidator, deviceRoleValidator, equipmentKindValidator } from '#validators/catalog'

export class ManufacturersController extends ResourceController {
  protected model = Manufacturer
  protected entity = 'manufacturer'
  protected validator = manufacturerValidator
}

export class DeviceRolesController extends ResourceController {
  protected model = DeviceRole
  protected entity = 'device_role'
  protected validator = deviceRoleValidator
  protected filters = { category: 'category' }
  protected searchColumns = ['name', 'category']
}

export class RackRolesController extends ResourceController {
  protected model = RackRole
  protected entity = 'rack_role'
  protected validator = roleValidator
}

export class EquipmentKindsController extends ResourceController {
  protected model = EquipmentKind
  protected entity = 'equipment_kind'
  protected validator = equipmentKindValidator
  protected filters = { category: 'category' }
  protected searchColumns = ['name', 'category']
  protected defaultSort = 'category'
}
