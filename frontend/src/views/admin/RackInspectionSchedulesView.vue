<script setup lang="ts">
import { ref } from 'vue'
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'
import { api } from '@/api/client'
import { toast } from '@/composables/useUi'

const tableKey = ref(0)
async function createNow(row: any) {
  await api.post(`/admin/rack-inspection-schedules/${row.id}/create-now`)
  toast('Ronde créée.')
  tableKey.value++ // force CrudTable à se recharger (pas d'API de refresh exposée)
}

const fields: Field[] = [
  { key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: (r: any) => r.name } },
  {
    key: 'interval_months',
    label: 'Fréquence',
    type: 'select',
    required: true,
    options: [
      { value: 1, label: 'Tous les mois' },
      { value: 3, label: 'Tous les 3 mois' },
      { value: 6, label: 'Tous les 6 mois' },
      { value: 12, label: 'Une fois par an' },
    ],
  },
  { key: 'next_due_date', label: 'Prochaine échéance', type: 'date', required: true },
  { key: 'active', label: 'Actif', type: 'checkbox' },
]
const columns = [
  { key: 'site', label: 'Site', render: (r: any) => r.site?.name ?? '' },
  { key: 'interval_months', label: 'Fréquence', render: (r: any) => `tous les ${r.interval_months} mois` },
  { key: 'next_due_date', label: 'Prochaine échéance' },
  { key: 'active', label: 'Actif', render: (r: any) => (r.active ? 'Oui' : 'Non') },
]
</script>

<template>
  <PageHeader
    title="Plannings de ronde"
    subtitle="Un planning récurrent par site : à chaque échéance, une ronde est générée automatiquement et couvre toutes les baies du site."
  />
  <CrudTable :key="tableKey" resource="admin/rack-inspection-schedules" noun="un planning" :columns="columns" :fields="fields" :defaults="{ interval_months: 3, active: true }">
    <template #actions="{ row }">
      <button type="button" class="btn-default btn-sm" @click="createNow(row)">Créer une ronde maintenant</button>
    </template>
  </CrudTable>
</template>
