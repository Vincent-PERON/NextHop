<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'

const fields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'description', label: 'Description', maxlength: 200 },
]
</script>

<template>
  <PageHeader title="Fabricants" subtitle="Constructeurs d'équipements (Dell, Cisco, HPE…)" />
  <CrudTable resource="manufacturers" perm="manufacturer" noun="un fabricant" :columns="[{ key: 'name', label: 'Nom' }, { key: 'description', label: 'Description' }]" :fields="fields" />
</template>
