<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'

const fields: Field[] = [
  { key: 'manufacturer_id', label: 'Fabricant', type: 'select', required: true, optionsFrom: { resource: 'manufacturers', label: (r) => r.name } },
  { key: 'model', label: 'Modèle', required: true, maxlength: 100 },
  { key: 'u_height', label: 'Hauteur (U)', type: 'number', required: true, step: 0.5, min: 0, max: 100, help: '0 = équipement non monté sur des unités (0U)' },
  { key: 'is_full_depth', label: 'Pleine profondeur', type: 'checkbox' },
  { key: 'part_number', label: 'Référence constructeur', maxlength: 100 },
  { key: 'airflow', label: 'Flux d\'air', type: 'select', options: [
    { value: 'front-to-rear', label: 'Avant vers arrière' }, { value: 'rear-to-front', label: 'Arrière vers avant' },
    { value: 'left-to-right', label: 'Gauche vers droite' }, { value: 'right-to-left', label: 'Droite vers gauche' },
    { value: 'side-to-rear', label: 'Côté vers arrière' }, { value: 'passive', label: 'Passif' },
  ] },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]
const columns = [
  { key: 'manufacturer', label: 'Fabricant', render: (r: any) => r.manufacturer?.name ?? '' },
  { key: 'model', label: 'Modèle' },
  { key: 'u_height', label: 'U', render: (r: any) => String(r.u_height) },
  { key: 'is_full_depth', label: 'Profondeur', render: (r: any) => (r.is_full_depth ? 'Pleine' : 'Demi') },
  { key: 'part_number', label: 'Référence' },
]
</script>

<template>
  <PageHeader title="Types d'équipement" subtitle="Modèles matériels réutilisables (hauteur en U, profondeur)" />
  <CrudTable resource="device-types" perm="device_type" noun="un type d'équipement" sort="model" :columns="columns" :fields="fields" :defaults="{ u_height: 1, is_full_depth: true }"
    :filters="[{ param: 'manufacturer_id', label: 'Fabricant', resource: 'manufacturers' }]" />
</template>
