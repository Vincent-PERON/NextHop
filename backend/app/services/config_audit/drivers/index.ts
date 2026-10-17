import type { Driver, DriverInfo } from '#services/config_audit/drivers/types'
import { ciscoIos } from '#services/config_audit/drivers/cisco_ios'
import { extremeExos } from '#services/config_audit/drivers/extreme_exos'
import { extremeVoss } from '#services/config_audit/drivers/extreme_voss'
import { fortigate } from '#services/config_audit/drivers/fortigate'
import { hpeComware } from '#services/config_audit/drivers/hpe_comware'
import { hpeProcurve } from '#services/config_audit/drivers/hpe_procurve'
import { ubiquitiEdgeswitch } from '#services/config_audit/drivers/ubiquiti_edgeswitch'

export const DRIVERS: Driver[] = [fortigate, ciscoIos, hpeProcurve, hpeComware, extremeExos, extremeVoss, ubiquitiEdgeswitch]
export const DRIVER_BY_ID = new Map(DRIVERS.map((d) => [d.id, d]))
export const DRIVER_IDS = DRIVERS.map((d) => d.id)

/** Fiche publique d'un pilote (sans les fonctions) pour l'interface. */
export const driverInfo = (d: Driver): DriverInfo => ({
  id: d.id, label: d.label, vendor: d.vendor, transport: d.transport, defaultPort: d.defaultPort, authTypes: d.authTypes, experimental: d.experimental, note: d.note,
})
