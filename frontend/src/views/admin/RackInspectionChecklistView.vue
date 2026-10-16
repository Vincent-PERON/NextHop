<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'

const fields: Field[] = [
  { key: 'label', label: 'Libellé', required: true, maxlength: 255, help: 'Ex. « Vérifier l\'état des fibres ».' },
  { key: 'description', label: 'Aide (facultatif)', maxlength: 1000, wide: true },
  { key: 'required', label: 'Obligatoire pour clôturer une baie', type: 'checkbox' },
  { key: 'active', label: 'Actif (proposé dans les nouvelles rondes)', type: 'checkbox' },
  { key: 'position', label: 'Ordre', type: 'number', min: 0, max: 10000, step: 1, help: 'Les plus petits numéros apparaissent en premier.' },
]
const columns = [
  { key: 'label', label: 'Libellé' },
  { key: 'required', label: 'Obligatoire', render: (r: any) => (r.required ? 'Oui' : 'Non') },
  { key: 'active', label: 'Actif', render: (r: any) => (r.active ? 'Oui' : 'Non') },
  { key: 'position', label: 'Ordre' },
]
</script>

<template>
  <PageHeader
    title="Checklist de ronde des baies"
    subtitle="Items vérifiés sur chaque baie lors d'une ronde. Les items désactivés restent conservés dans l'historique des rondes déjà effectuées."
  />
  <CrudTable
    resource="rack-inspection-checklist-items"
    perm="rack_inspection_checklist_item"
    noun="un item de checklist"
    sort="position"
    :searchable="false"
    :columns="columns"
    :fields="fields"
    :defaults="{ required: true, active: true, position: 0 }"
  />
  <p class="mt-3 text-sm text-slate-500">
    Préférez désactiver un item plutôt que le supprimer s'il a déjà été utilisé dans une ronde : la suppression est refusée dans ce cas pour préserver l'historique.
  </p>
</template>
