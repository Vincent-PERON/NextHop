<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'

const columns = [
  { key: 'name', label: 'Groupe' },
  { key: 'description', label: 'Description' },
  { key: 'users_count', label: 'Utilisateurs' },
  { key: 'permissions_count', label: 'Autorisations' },
]
</script>

<template>
  <PageHeader title="Groupes" subtitle="Un groupe rassemble des utilisateurs et porte des autorisations : tous ses membres en héritent." />
  <CrudTable resource="groups" route-base="/admin/groups" noun="un groupe" :columns="columns" :fields="[]">
    <template #cell-name="{ row }"><RouterLink :to="`/admin/groups/${row.id}`" class="font-semibold text-brand-600 hover:underline">{{ row.name }}</RouterLink></template>
  </CrudTable>
</template>
