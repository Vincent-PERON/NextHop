<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'

const fields: Field[] = [
  { key: 'vid', label: 'VLAN ID', type: 'number', required: true, min: 1, max: 4094, step: 1, help: 'Numéro 802.1Q entre 1 et 4094, unique.' },
  { key: 'name', label: 'Nom', required: true, maxlength: 64 },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]
const columns = [
  { key: 'vid', label: 'VLAN ID' },
  { key: 'name', label: 'Nom' },
  { key: 'description', label: 'Description' },
  { key: 'subnet_count', label: 'Sous-réseaux' },
]
</script>

<template>
  <PageHeader title="VLANS" subtitle="Référentiel des VLAN proposés dans la liste déroulante des sous-réseaux. Un VLAN utilisé ne peut pas être supprimé." />
  <!-- Ajout/modification/suppression réservés aux administrateurs : « vlan » n'est pas grantable (voir permissions.ts),
       CrudTable masque donc ces actions pour tout le monde sauf les super-utilisateurs. -->
  <CrudTable resource="vlans" perm="vlan" noun="un VLAN" sort="vid" :columns="columns" :fields="fields">
    <template #cell-vid="{ row }"><span class="font-semibold text-slate-900">{{ row.vid }}</span></template>
    <template #cell-subnet_count="{ row }"><span :class="row.subnet_count ? '' : 'text-slate-400'">{{ row.subnet_count }}</span></template>
  </CrudTable>
</template>
