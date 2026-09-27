<script setup lang="ts">
import { useRoute } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import { deviceStatusLabels } from '@/composables/useIp'
import { deviceFields, deviceStatusOptions } from '@/composables/deviceFields'

const route = useRoute()
const status = deviceStatusOptions
const fields = deviceFields
const columns = [
  { key: 'name', label: 'Nom', render: (r: any) => r.name ?? `#${r.id}` },
  { key: 'role', label: 'Rôle', render: (r: any) => r.role?.name ?? '' },
  { key: 'type', label: 'Type', render: (r: any) => r.device_type?.model ?? '' },
  { key: 'site', label: 'Site', render: (r: any) => r.site?.name ?? '' },
  { key: 'rack', label: 'Baie' },
  { key: 'status', label: 'Statut', render: (r: any) => deviceStatusLabels[r.status] ?? r.status },
  { key: 'management_ip', label: 'IP de gestion' },
]
</script>

<template>
  <PageHeader title="Équipements" subtitle="Matériel physique, monté ou non dans une baie" />
  <CrudTable
    resource="devices"
    perm="device"
    noun="un équipement"
    :columns="columns"
    :fields="fields"
    :defaults="{ status: 'active' }"
    :filters="[{ param: 'site_id', label: 'Site', resource: 'sites' }, { param: 'role_id', label: 'Rôle', resource: 'device-roles' }, { param: 'status', label: 'Statut', options: status }]"
    :initial-q="String(route.query.q ?? '')"
    :key="String(route.query.q ?? '')"
    edit-route-base="/devices"
  >
    <template #cell-name="{ row }">
      <RouterLink :to="`/devices/${row.id}`" class="font-medium text-brand-600 hover:underline">{{ row.name ?? `#${row.id}` }}</RouterLink>
    </template>
    <template #cell-rack="{ row }">
      <RouterLink v-if="row.rack" :to="`/racks/${row.rack.id}`" class="text-brand-600 hover:underline">{{ row.rack.name }}</RouterLink>
      <span v-if="row.position !== null"> · U{{ row.position }} {{ row.face === 'rear' ? '(arrière)' : '(avant)' }}</span>
      <span v-if="!row.rack">—</span>
    </template>
  </CrudTable>
</template>
