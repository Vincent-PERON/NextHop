<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import { fmtDate } from '@/composables/useIp'

const columns = [
  { key: 'email', label: 'Utilisateur' },
  { key: 'name', label: 'Nom', render: (r: any) => r.full_name ?? '—' },
  { key: 'groups', label: 'Groupes' },
  { key: 'is_active', label: 'Statut' },
  { key: 'created_at', label: 'Créé le', render: (r: any) => fmtDate(r.created_at) },
]
</script>

<template>
  <PageHeader title="Utilisateurs" subtitle="Comptes de connexion. Un utilisateur reçoit ses droits par ses groupes (et éventuellement des autorisations directes).">
  </PageHeader>
  <CrudTable
    resource="users"
    route-base="/admin/users"
    noun="un utilisateur"
    :columns="columns"
    :fields="[]"
    :filters="[
      { param: 'group_id', label: 'Groupe', resource: 'groups' },
      { param: 'is_active', label: 'Statut', options: [{ value: 'true', label: 'Actif' }, { value: 'false', label: 'Désactivé' }] },
    ]"
  >
    <template #cell-email="{ row }">
      <RouterLink :to="`/admin/users/${row.id}`" class="font-semibold text-brand-600 hover:underline">{{ row.email }}</RouterLink>
      <span v-if="row.is_superuser" class="badge ml-2 bg-amber-100 text-amber-800">super-utilisateur</span>
    </template>
    <template #cell-groups="{ row }">
      <span v-if="!row.groups.length" class="text-slate-400">—</span>
      <span v-for="g in row.groups" :key="g.id" class="badge mr-1 bg-slate-100 text-slate-700">{{ g.name }}</span>
    </template>
    <template #cell-is_active="{ row }">
      <span class="badge" :class="row.is_active ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700'">{{ row.is_active ? 'Actif' : 'Désactivé' }}</span>
    </template>
  </CrudTable>
</template>
