<script setup lang="ts">
import { RouterLink } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import UsageBar from '@/components/UsageBar.vue'
import type { Field } from '@/components/FormModal.vue'
import { rackStatusLabels } from '@/composables/useIp'

const status = Object.entries(rackStatusLabels).map(([value, label]) => ({ value, label }))
const fields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: (r) => r.name } },
  { key: 'status', label: 'Statut', type: 'select', required: true, options: status },
  { key: 'role_id', label: 'Rôle', type: 'select', optionsFrom: { resource: 'rack-roles', label: (r) => r.name } },
  { key: 'facility_id', label: 'ID installation', maxlength: 50 },
  { key: 'form_factor', label: 'Type', type: 'select', options: [
    { value: '2-post-frame', label: 'Châssis 2 montants' }, { value: '4-post-frame', label: 'Châssis 4 montants' }, { value: '4-post-cabinet', label: 'Baie 4 montants' },
    { value: 'wall-frame', label: 'Châssis mural' }, { value: 'wall-cabinet', label: 'Baie murale' } ] },
  { key: 'width', label: 'Largeur (pouces)', type: 'select', required: true, options: [10, 19, 21, 23].map((v) => ({ value: v, label: `${v}"` })) },
  { key: 'u_height', label: 'Hauteur (U)', type: 'number', required: true, min: 1, max: 100 },
  { key: 'starting_unit', label: 'Première unité', type: 'number', required: true, min: 1 },
  { key: 'desc_units', label: 'Numérotation décroissante (1 en haut)', type: 'checkbox' },
  { key: 'serial', label: 'N° de série', maxlength: 50 },
  { key: 'asset_tag', label: "Étiquette d'inventaire", maxlength: 50 },
  { key: 'outer_width', label: 'Largeur extérieure', type: 'number', min: 1 },
  { key: 'outer_depth', label: 'Profondeur extérieure', type: 'number', min: 1 },
  { key: 'outer_unit', label: 'Unité des dimensions', type: 'select', options: [{ value: 'mm', label: 'mm' }, { value: 'in', label: 'in' }] },
  { key: 'weight', label: 'Poids', type: 'number', step: 0.01, min: 0 },
  { key: 'max_weight', label: 'Poids maximal', type: 'number', step: 0.01, min: 0 },
  { key: 'weight_unit', label: 'Unité de poids', type: 'select', options: ['kg', 'g', 'lb', 'oz'].map((v) => ({ value: v, label: v })) },
  { key: 'mounting_depth', label: 'Profondeur de montage (mm)', type: 'number', min: 1 },
  { key: 'comments', label: 'Commentaires', type: 'textarea', maxlength: 5000 },
]
const columns = [
  { key: 'name', label: 'Nom' },
  { key: 'site', label: 'Site', render: (r: any) => r.site?.name ?? '' },
  { key: 'status', label: 'Statut', render: (r: any) => rackStatusLabels[r.status] },
  { key: 'role', label: 'Rôle', render: (r: any) => r.role?.name ?? '—' },
  { key: 'u_height', label: 'Hauteur', render: (r: any) => `${r.u_height} U` },
  { key: 'usage', label: 'Occupation' },
]
</script>

<template>
  <PageHeader title="Racks" subtitle="Baies et châssis, avec vue élévation (inspiré de NetBox)" />
  <CrudTable resource="racks" perm="rack" noun="un rack" :columns="columns" :fields="fields" :defaults="{ status: 'active', width: 19, u_height: 42, starting_unit: 1, desc_units: false }"
    :filters="[{ param: 'site_id', label: 'Site', resource: 'sites' }, { param: 'status', label: 'Statut', options: status }, { param: 'role_id', label: 'Rôle', resource: 'rack-roles' }]">
    <template #cell-name="{ row }"><RouterLink :to="`/racks/${row.id}`" class="font-medium text-brand-600 hover:underline">{{ row.name }}</RouterLink></template>
    <template #cell-usage="{ row }"><UsageBar class="w-56" :percent="((row.used_units ?? 0) / row.u_height) * 100" :label="`${row.used_units ?? 0} / ${row.u_height} U`" /></template>
  </CrudTable>
</template>
