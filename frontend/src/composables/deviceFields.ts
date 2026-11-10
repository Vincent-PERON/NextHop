import type { Field } from '@/components/FormModal.vue'
import { deviceStatusLabels } from '@/composables/useIp'

export const deviceStatusOptions = Object.entries(deviceStatusLabels).map(([value, label]) => ({ value, label }))

export const deviceFields: Field[] = [
  { key: 'name', label: 'Nom', maxlength: 100 },
  { key: 'status', label: 'Statut', type: 'select', required: true, options: deviceStatusOptions },
  { key: 'kind_id', label: "Type d'équipement", type: 'select', required: true, optionsFrom: { resource: 'equipment-kinds', label: (r) => `${r.category} › ${r.name}` }, help: "Ce qu'est l'équipement (switch, onduleur, NAS…). Obligatoire." },
  { key: 'manufacturer_id', label: 'Fabricant', type: 'select', optionsFrom: { resource: 'manufacturers', label: (r) => r.name } },
  { key: 'u_height', label: 'Hauteur (U)', type: 'number', required: true, step: 0.5, min: 0, max: 100, help: "Nombre d'unités occupées dans la baie (0 pour un équipement qui n'en occupe pas)." },
  { key: 'is_full_depth', label: 'Pleine profondeur', type: 'checkbox', help: 'Occupe aussi la face opposée de la baie.' },
  { key: 'role_id', label: 'Rôle', type: 'select', required: true, optionsFrom: { resource: 'device-roles', label: (r) => (r.category ? `${r.category} › ${r.name}` : r.name) }, help: "Fonction de l'équipement dans l'infrastructure (le statut se règle à part)." },
  { key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: (r) => r.name } },
  { key: 'rack_id', label: 'Baie', type: 'select', optionsFrom: { resource: 'racks', label: (r) => r.name, params: (f) => ({ site_id: f.site_id }) }, help: 'Baies du site sélectionné' },
  { key: 'position', label: 'Position (U du bas)', type: 'number', step: 0.5, min: 0.5, showIf: (f) => !!f.rack_id },
  { key: 'face', label: 'Face', type: 'select', showIf: (f) => !!f.rack_id, options: [{ value: 'front', label: 'Avant' }, { value: 'rear', label: 'Arrière' }] },
  { key: 'serial', label: 'N° de série', maxlength: 50 },
  { key: 'asset_tag', label: "Étiquette d'inventaire", maxlength: 50 },
  { key: 'management_ip', label: 'IP de gestion', maxlength: 45 },
  { key: 'snmp_version', label: 'Version SNMP', type: 'select', options: [{ value: '1', label: 'v1' }, { value: '2c', label: 'v2c' }, { value: '3', label: 'v3 (authentifié, recommandé)' }], help: 'Utilisée pour la découverte ARP des sous-réseaux' },
  { key: 'snmp_community', label: 'Communauté SNMP', type: 'password', writeOnly: true, maxlength: 128, showIf: (f) => f.snmp_version === '1' || f.snmp_version === '2c', help: 'Stockée chiffrée, jamais réaffichée. SNMP v1/v2c circule en clair sur le réseau.' },
  { key: 'snmp_v3_username', label: "Utilisateur SNMP v3", maxlength: 64, showIf: (f) => f.snmp_version === '3' },
  { key: 'snmp_v3_level', label: 'Niveau de sécurité', type: 'select', showIf: (f) => f.snmp_version === '3', options: [
    { value: 'noAuthNoPriv', label: 'Sans authentification ni chiffrement' }, { value: 'authNoPriv', label: 'Authentification seule' }, { value: 'authPriv', label: 'Authentification + chiffrement' } ] },
  { key: 'snmp_v3_auth_protocol', label: "Protocole d'authentification", type: 'select', showIf: (f) => f.snmp_version === '3' && (f.snmp_v3_level === 'authNoPriv' || f.snmp_v3_level === 'authPriv'),
    options: ['md5', 'sha', 'sha224', 'sha256', 'sha384', 'sha512'].map((v) => ({ value: v, label: v.toUpperCase() })), help: 'MD5 et SHA-1 sont considérés comme faibles : préférez SHA-256 ou plus si l’équipement le permet.' },
  { key: 'snmp_v3_auth_key', label: "Clé d'authentification", type: 'password', writeOnly: true, maxlength: 128, showIf: (f) => f.snmp_version === '3' && (f.snmp_v3_level === 'authNoPriv' || f.snmp_v3_level === 'authPriv'), help: '8 caractères minimum. Stockée chiffrée, jamais réaffichée.' },
  { key: 'snmp_v3_priv_protocol', label: 'Protocole de chiffrement', type: 'select', showIf: (f) => f.snmp_version === '3' && f.snmp_v3_level === 'authPriv',
    options: [{ value: 'des', label: 'DES' }, { value: 'aes', label: 'AES-128' }, { value: 'aes256b', label: 'AES-256 (Blumenthal)' }, { value: 'aes256r', label: 'AES-256 (Reeder, Cisco)' }] },
  { key: 'snmp_v3_priv_key', label: 'Clé de chiffrement', type: 'password', writeOnly: true, maxlength: 128, showIf: (f) => f.snmp_version === '3' && f.snmp_v3_level === 'authPriv', help: '8 caractères minimum. Stockée chiffrée, jamais réaffichée.' },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]
