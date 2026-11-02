import type { Field } from '@/components/FormModal.vue'
import { siteStatusLabels } from '@/composables/useIp'

export const siteFields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'initials', label: 'Initiales', maxlength: 6, help: '6 caractères maximum, facultatif. Affichées devant le nom du site.' },
  { key: 'status', label: 'Statut', type: 'select', required: true, options: Object.entries(siteStatusLabels).map(([value, label]) => ({ value, label })) },
  { key: 'site_group_id', label: 'Groupe de sites', type: 'select', optionsFrom: { resource: 'site-groups', label: (r) => r.name } },
  { key: 'facility', label: 'Installation (datacenter)', maxlength: 100 },
  { key: 'physical_address', label: 'Adresse physique', maxlength: 200, wide: true },
  { key: 'latitude', label: 'Latitude', type: 'number', step: 0.000001, min: -90, max: 90 },
  { key: 'longitude', label: 'Longitude', type: 'number', step: 0.000001, min: -180, max: 180 },
  { key: 'contact_name', label: 'Contact', maxlength: 100 },
  { key: 'contact_email', label: 'E-mail du contact', maxlength: 254 },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
  { key: 'comments', label: 'Commentaires', type: 'textarea', maxlength: 5000 },
]

export const groupFields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'parent_id', label: 'Groupe parent', type: 'select', optionsFrom: { resource: 'site-groups', label: (r) => r.name } },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]
