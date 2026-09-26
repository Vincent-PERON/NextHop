<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'
import { customFieldTypeLabels } from '@/composables/customFields'

const common: Field[] = [
  { key: 'label', label: 'Libellé', required: true, maxlength: 100, help: "Nom affiché dans le formulaire et le tableau des adresses." },
  { key: 'options', label: 'Choix proposés', type: 'lines', showIf: (f) => f.type === 'select', help: 'Une valeur par ligne.' },
  { key: 'description', label: 'Aide (facultatif)', maxlength: 200, wide: true },
  { key: 'position', label: 'Ordre', type: 'number', min: 0, max: 10000, step: 1, help: 'Les plus petits numéros apparaissent en premier.' },
  { key: 'required', label: 'Obligatoire (à la saisie d\'une adresse)', type: 'checkbox' },
  { key: 'visible', label: 'Afficher dans le tableau des adresses du sous-réseau', type: 'checkbox' },
]
const createFields: Field[] = [
  { key: 'type', label: 'Type', type: 'select', required: true, options: Object.entries(customFieldTypeLabels).map(([value, label]) => ({ value, label })), help: 'Définitif après création.' },
  ...common,
]
const editFields: Field[] = [
  { key: 'type', label: 'Type', type: 'select', readonly: true, options: Object.entries(customFieldTypeLabels).map(([value, label]) => ({ value, label })) },
  ...common,
]
const columns = [
  { key: 'label', label: 'Libellé' },
  { key: 'type', label: 'Type', render: (r: any) => customFieldTypeLabels[r.type] ?? r.type },
  { key: 'required', label: 'Obligatoire', render: (r: any) => (r.required ? 'Oui' : 'Non') },
  { key: 'visible', label: 'Dans le tableau', render: (r: any) => (r.visible ? 'Oui' : 'Non') },
  { key: 'position', label: 'Ordre' },
]
</script>

<template>
  <PageHeader
    title="Champs personnalisés"
    subtitle="Champs supplémentaires des adresses IP : ils apparaissent dans le formulaire de saisie et dans le tableau des adresses de chaque sous-réseau."
  />
  <CrudTable
    resource="custom-fields"
    perm="custom_field"
    noun="un champ personnalisé"
    sort="position"
    :searchable="false"
    :columns="columns"
    :fields="createFields"
    :fields-for-edit="editFields"
    :defaults="{ type: 'text', required: false, visible: true, position: 0 }"
  />
  <p class="mt-3 text-sm text-slate-500">
    Supprimer un champ efface aussi sa valeur dans toutes les adresses. Le type ne peut plus changer une fois le champ créé.
  </p>
</template>
