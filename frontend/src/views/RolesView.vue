<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'

const fields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'color', label: 'Couleur', type: 'color' },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]
const columns = [{ key: 'color', label: 'Couleur' }, { key: 'name', label: 'Nom' }, { key: 'description', label: 'Description' }]
</script>

<template>
  <PageHeader title="Rôles" subtitle="Rôles des racks et des équipements (utilisés pour la couleur dans la vue élévation)" />
  <div class="grid gap-5 xl:grid-cols-2">
    <div>
      <h2 class="mb-2 font-semibold">Rôles d'équipement</h2>
      <CrudTable resource="device-roles" perm="device_role" noun="un rôle d'équipement" :columns="columns" :fields="fields" :defaults="{ color: '2196f3' }">
        <template #cell-color="{ row }"><span class="inline-block h-4 w-8 rounded border border-slate-300" :style="{ background: '#' + row.color }" /></template>
      </CrudTable>
    </div>
    <div>
      <h2 class="mb-2 font-semibold">Rôles de rack</h2>
      <CrudTable resource="rack-roles" perm="rack_role" noun="un rôle de rack" :columns="columns" :fields="fields" :defaults="{ color: '4caf50' }">
        <template #cell-color="{ row }"><span class="inline-block h-4 w-8 rounded border border-slate-300" :style="{ background: '#' + row.color }" /></template>
      </CrudTable>
    </div>
  </div>
</template>
