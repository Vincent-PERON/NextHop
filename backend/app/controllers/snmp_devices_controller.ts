import encryption from '@adonisjs/core/services/encryption'
import ResourceController from '#controllers/resource_controller'
import SnmpDevice from '#models/snmp_device'
import Subnet from '#models/subnet'
import { snmpDeviceValidator } from '#validators/snmp_device'
import { unprocessable } from '#exceptions/unprocessable'

/** Équipements de découverte SNMP (Administration › IPAM). Réservé aux super-utilisateurs : type d'objet non attribuable. */
export default class SnmpDevicesController extends ResourceController {
  protected model = SnmpDevice
  protected entity = 'snmp_device'
  protected validator = snmpDeviceValidator
  protected hasSlug = false
  protected searchColumns = ['name', 'host', 'description']

  /** Liste minimale (id, nom, hôte) pour le sélecteur des paramètres d'un sous-réseau : aucun secret, ni détail de configuration. */
  async options() {
    const rows = await SnmpDevice.query().select('id', 'name', 'host').orderBy('name')
    return { data: rows.map((r) => ({ id: r.id, name: r.name, host: r.host })) }
  }

  /** Secrets en écriture seule (chiffrés au repos, jamais renvoyés) : absents = conservés ; vides = effacés. */
  protected async prepare(payload: Record<string, any>, existing?: SnmpDevice) {
    for (const [input, column] of [
      ['snmpCommunity', 'snmpCommunityEnc'],
      ['snmpV3AuthKey', 'snmpV3AuthKeyEnc'],
      ['snmpV3PrivKey', 'snmpV3PrivKeyEnc'],
    ] as const) {
      if (input in payload) {
        const secret = payload[input]
        delete payload[input]
        payload[column] = secret ? encryption.encrypt(secret) : null
      }
    }
    const pick = <T>(key: string, fallback: T | null | undefined) => (key in payload ? payload[key] : fallback) ?? null
    const version = payload.snmpVersion ?? existing?.snmpVersion
    if (version === '1' || version === '2c') {
      if (!pick('snmpCommunityEnc', existing?.snmpCommunityEnc)) return unprocessable('Une communauté SNMP est requise en v1 / v2c.')
      Object.assign(payload, { snmpV3Username: null, snmpV3Level: null, snmpV3AuthProtocol: null, snmpV3AuthKeyEnc: null, snmpV3PrivProtocol: null, snmpV3PrivKeyEnc: null })
      return payload
    }
    const level = pick('snmpV3Level', existing?.snmpV3Level)
    if (!pick('snmpV3Username', existing?.snmpV3Username)) return unprocessable("Un nom d'utilisateur SNMP v3 est requis.")
    if (!level) return unprocessable('Un niveau de sécurité SNMP v3 est requis.')
    if (level !== 'noAuthNoPriv') {
      if (!pick('snmpV3AuthProtocol', existing?.snmpV3AuthProtocol)) return unprocessable("Un protocole d'authentification SNMP v3 est requis.")
      if (!pick('snmpV3AuthKeyEnc', existing?.snmpV3AuthKeyEnc)) return unprocessable("Une clé d'authentification SNMP v3 est requise.")
    }
    if (level === 'authPriv') {
      if (!pick('snmpV3PrivProtocol', existing?.snmpV3PrivProtocol)) return unprocessable('Un protocole de confidentialité SNMP v3 est requis.')
      if (!pick('snmpV3PrivKeyEnc', existing?.snmpV3PrivKeyEnc)) return unprocessable('Une clé de confidentialité SNMP v3 est requise.')
    }
    // Réglages inutiles pour le niveau choisi : effacés (pas de clé orpheline chiffrée en base).
    if (level === 'noAuthNoPriv') Object.assign(payload, { snmpV3AuthProtocol: null, snmpV3AuthKeyEnc: null })
    if (level !== 'authPriv') Object.assign(payload, { snmpV3PrivProtocol: null, snmpV3PrivKeyEnc: null })
    payload.snmpCommunityEnc = null
    return payload
  }

  /** Les sous-réseaux qui l'utilisent repassent à « aucun » (clé étrangère SET NULL) : on prévient avant. */
  protected async beforeDelete(row: SnmpDevice) {
    const n = await Subnet.query().where('scanDeviceId', row.id).count('* as n').first()
    if (Number(n?.$extras.n ?? 0) > 0) this.conflict(`Cet équipement est utilisé par ${n!.$extras.n} sous-réseau(x) : retirez-le de leurs paramètres avant de le supprimer.`)
  }
}
