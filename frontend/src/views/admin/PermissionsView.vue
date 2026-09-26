<script setup lang="ts">
import { onMounted, ref } from 'vue'
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import { actionLabels, loadObjectTypes } from '@/composables/objectTypes'

const labels = ref<Record<string, string>>({})
onMounted(async () => {
  const t = await loadObjectTypes()
  labels.value = Object.fromEntries(t.types.map((x) => [x.key, x.label]))
})

const columns = [
  { key: 'name', label: 'Autorisation' },
  { key: 'enabled', label: 'Activée' },
  { key: 'object_types', label: "Types d'objets" },
  { key: 'actions', label: 'Actions' },
  { key: 'constraints', label: 'Contraintes' },
  { key: 'assigned', label: 'Affectée à' },
]
</script>

<template>
  <PageHeader title="Autorisations" subtitle="Ce qu'on a le droit de faire (consulter, ajouter, modifier, supprimer…) sur quels types d'objets, avec des contraintes facultatives." />
  <CrudTable resource="object-permissions" route-base="/admin/permissions" noun="une autorisation" :columns="columns" :fields="[]">
    <template #cell-name="{ row }">
      <RouterLink :to="`/admin/permissions/${row.id}`" class="font-semibold text-brand-600 hover:underline">{{ row.name }}</RouterLink>
      <p v-if="row.description" class="text-sm text-slate-500">{{ row.description }}</p>
    </template>
    <template #cell-enabled="{ row }"><span class="badge" :class="row.enabled ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700'">{{ row.enabled ? 'Oui' : 'Non' }}</span></template>
    <template #cell-object_types="{ row }"><span v-for="t in row.object_types" :key="t" class="badge mr-1 bg-slate-100 text-slate-700">{{ labels[t] ?? t }}</span></template>
    <template #cell-actions="{ row }"><span v-for="a in row.actions" :key="a" class="badge mr-1 bg-sky-100 text-sky-800">{{ actionLabels[a] ?? a }}</span></template>
    <template #cell-constraints="{ row }"><code v-if="row.constraints" class="text-xs">{{ JSON.stringify(row.constraints) }}</code><span v-else class="text-slate-400">aucune</span></template>
    <template #cell-assigned="{ row }">
      <span class="text-sm text-slate-600">{{ row.groups.length }} groupe(s), {{ row.users.length }} utilisateur(s)</span>
    </template>
  </CrudTable>
</template>
