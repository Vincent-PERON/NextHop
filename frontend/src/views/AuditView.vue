<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api, type Page } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { fmtDate } from '@/composables/useIp'

const rows = ref<any[]>([])
const meta = ref<any>({ current_page: 1, last_page: 1, total: 0 })
const entity = ref('')
const action = ref('')

async function load(page = 1) {
  const r = await api.get<Page<any>>('/audit-logs', { page, per_page: 50, entity_type: entity.value, action: action.value })
  rows.value = r.data
  meta.value = r.meta
}
onMounted(() => load())
watch([entity, action], () => load())
const actions = ['create', 'update', 'delete', 'scan', 'login', 'logout']
const entities = ['site', 'site_group', 'subnet', 'ip_address', 'rack', 'rack_reservation', 'device', 'device_type', 'manufacturer', 'device_role', 'rack_role', 'user']
</script>

<template>
  <PageHeader title="Journal d'audit" subtitle="Historique des modifications (secrets masqués)" />
  <div class="card">
    <div class="flex gap-2 border-b border-slate-200 p-3">
      <select v-model="action" class="input w-auto" aria-label="Action"><option value="">Toutes les actions</option><option v-for="a in actions" :key="a" :value="a">{{ a }}</option></select>
      <select v-model="entity" class="input w-auto" aria-label="Objet"><option value="">Tous les objets</option><option v-for="e in entities" :key="e" :value="e">{{ e }}</option></select>
    </div>
    <table class="w-full">
      <thead class="border-b border-slate-200 bg-slate-50"><tr><th class="th">Date</th><th class="th">Utilisateur</th><th class="th">Action</th><th class="th">Objet</th><th class="th">Détails</th><th class="th">IP source</th></tr></thead>
      <tbody class="divide-y divide-slate-100">
        <tr v-for="l in rows" :key="l.id">
          <td class="td whitespace-nowrap">{{ fmtDate(l.created_at) }}</td>
          <td class="td">{{ l.user ?? '—' }}</td>
          <td class="td"><span class="badge bg-slate-100 text-slate-700">{{ l.action }}</span></td>
          <td class="td">{{ l.entity_type }}<span v-if="l.entity_id"> #{{ l.entity_id }}</span></td>
          <td class="td max-w-md truncate font-mono text-xs text-slate-500" :title="JSON.stringify(l.changes)">{{ l.changes ? JSON.stringify(l.changes) : '' }}</td>
          <td class="td font-mono text-xs">{{ l.ip }}</td>
        </tr>
      </tbody>
    </table>
    <div v-if="meta.last_page > 1" class="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-sm text-slate-500">
      <span>{{ meta.total }} entrées</span>
      <div class="flex gap-2">
        <button class="btn-default btn-sm" :disabled="meta.current_page <= 1" @click="load(meta.current_page - 1)">Précédent</button>
        <span class="py-1">{{ meta.current_page }} / {{ meta.last_page }}</span>
        <button class="btn-default btn-sm" :disabled="meta.current_page >= meta.last_page" @click="load(meta.current_page + 1)">Suivant</button>
      </div>
    </div>
  </div>
</template>
