import type { Field } from '@/components/FormModal.vue'
import { deviceStatusLabels } from '@/composables/useIp'

export const deviceStatusOptions = Object.entries(deviceStatusLabels).map(([value, label]) => ({ value, label }))

export const deviceFields: Field[] = [
  { key: 'name', label: 'Nom', maxlength: 100 },
  { key: 'status', label: 'Statut', type: 'select', required: true, options: deviceStatusOptions },
  { key: 'device_type_id', label: "Type d'équipement", type: 'select', required: true, optionsFrom: { resource: 'device-types', label: (r) => r.model } },
  { key: 'u_height_override', label: 'Hauteur (U)', type: 'number', step: 0.5, min: 0, max: 100, help: "Laisser vide pour utiliser la hauteur du type d'équipement. À renseigner seulement si cet exemplaire précis occupe une hauteur différente." },
  { key: 'role_id', label: 'Rôle', type: 'select', required: true, optionsFrom: { resource: 'device-roles', label: (r) => r.name } },
  { key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: (r) => r.name } },
  { key: 'rack_id', label: 'Baie', type: 'select', optionsFrom: { resource: 'racks', label: (r) => r.name, params: (f) => ({ site_id: f.site_id }) }, help: 'Baies du site sélectionné' },
  { key: 'position', label: 'Position (U du bas)', type: 'number', step: 0.5, min: 0.5, showIf: (f) => !!f.rack_id },
  { key: 'face', label: 'Face', type: 'select', showIf: (f) => !!f.rack_id, options: [{ value: 'front', label: 'Avant' }, { value: 'rear', label: 'Arrière' }] },
  { key: 'serial', label: 'N° de série', maxlength: 50 },
  { key: 'asset_tag', label: "Étiquette d'inventaire", maxlength: 50 },
  { key: 'management_ip', label: 'IP de gestion', maxlength: 45 },
  { key: 'snmp_version', label: 'Version SNMP', type: 'select', options: [{ value: '1', label: 'v1' }, { value: '2c', label: 'v2c' }], help: 'Utilisée pour la découverte ARP des sous-réseaux' },
  { key: 'snmp_community', label: 'Communauté SNMP', type: 'password', writeOnly: true, maxlength: 128, showIf: (f) => !!f.snmp_version, help: 'Stockée chiffrée, jamais réaffichée. SNMP v1/v2c circule en clair sur le réseau.' },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]
