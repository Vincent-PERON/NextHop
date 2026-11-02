<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'

const fields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'category', label: 'Catégorie', required: true, maxlength: 60, help: 'Ex. Réseau, Serveurs, Énergie. Sert à regrouper les types dans les listes.' },
  { key: 'color', label: 'Couleur', type: 'color' },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]
const columns = [{ key: 'color', label: 'Couleur' }, { key: 'name', label: 'Nom' }, { key: 'category', label: 'Catégorie' }, { key: 'description', label: 'Description' }]
</script>

<template>
  <PageHeader title="Types d'équipement" subtitle="Ce qu'est l'équipement (switch, onduleur, NAS…), classé par catégorie." />
  <CrudTable resource="equipment-kinds" perm="equipment_kind" noun="un type d'équipement" sort="category" :columns="columns" :fields="fields" :defaults="{ color: '9e9e9e' }" :filters="[]">
    <template #cell-color="{ row }"><span class="inline-block h-4 w-8 rounded border border-slate-300" :style="{ background: '#' + row.color }" /></template>
  </CrudTable>
</template>
