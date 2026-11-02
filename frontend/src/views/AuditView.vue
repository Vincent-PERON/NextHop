<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { ChevronRight, ArrowRight } from 'lucide-vue-next'
import { api, type Page } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { fmtDate } from '@/composables/useIp'
import { auditActionLabels, auditDetailOf, auditHasDetail, auditSummaryOf } from '@/composables/useAuditLog'

const rows = ref<any[]>([])
const meta = ref<any>({ current_page: 1, last_page: 1, total: 0 })
const entity = ref('')
const action = ref('')
const open = ref(new Set<number>())

async function load(page = 1) {
  const r = await api.get<Page<any>>('/audit-logs', { page, per_page: 50, entity_type: entity.value, action: action.value })
  rows.value = r.data
  meta.value = r.meta
  open.value = new Set()
}
onMounted(() => load())
watch([entity, action], () => load())
const actions = ['create', 'update', 'delete', 'scan', 'login', 'logout']
const entities = ['site', 'site_group', 'subnet', 'ip_address', 'vlan', 'rack', 'rack_reservation', 'device', 'manufacturer', 'device_role', 'equipment_kind', 'rack_role', 'pabx_circuit', 'fiber_circuit', 'user']
const toggle = (id: number) => (open.value.has(id) ? open.value.delete(id) : open.value.add(id))
</script>

<template>
  <PageHeader title="Journal d'audit" subtitle="Historique des modifications (secrets masqués)" />
  <div class="card">
    <div class="flex gap-2 border-b border-slate-200 p-3">
      <select v-model="action" class="input w-auto" aria-label="Action"><option value="">Toutes les actions</option><option v-for="a in actions" :key="a" :value="a">{{ auditActionLabels[a] ?? a }}</option></select>
      <select v-model="entity" class="input w-auto" aria-label="Objet"><option value="">Tous les objets</option><option v-for="e in entities" :key="e" :value="e">{{ e }}</option></select>
    </div>
    <table class="w-full">
      <thead class="border-b border-slate-200 bg-surface"><tr><th class="th">Date</th><th class="th">Utilisateur</th><th class="th">Action</th><th class="th">Objet</th><th class="th">Détails</th><th class="th">IP source</th></tr></thead>
      <tbody class="divide-y divide-slate-100">
        <template v-for="l in rows" :key="l.id">
          <tr class="hover:bg-slate-50" :class="auditHasDetail(l) ? 'cursor-pointer' : ''" @click="auditHasDetail(l) && toggle(l.id)">
            <td class="td whitespace-nowrap">{{ fmtDate(l.created_at) }}</td>
            <td class="td">{{ l.user ?? '—' }}</td>
            <td class="td"><span class="badge bg-slate-100 text-slate-700">{{ auditActionLabels[l.action] ?? l.action }}</span></td>
            <td class="td">{{ l.entity_type }}<span v-if="l.entity_id"> #{{ l.entity_id }}</span></td>
            <td class="td max-w-md text-sm text-slate-600">
              <span class="inline-flex items-center gap-1.5">
                <ChevronRight v-if="auditHasDetail(l)" :size="14" class="shrink-0 text-slate-400 transition-transform" :class="open.has(l.id) ? 'rotate-90' : ''" />
                <span class="truncate">{{ auditSummaryOf(l) }}</span>
              </span>
            </td>
            <td class="td font-mono text-xs">{{ l.ip }}</td>
          </tr>
          <tr v-if="open.has(l.id)" class="bg-slate-50/60">
            <td colspan="6" class="td">
              <div class="grid gap-x-4 gap-y-1.5 py-1" style="grid-template-columns: 180px 1fr">
                <template v-for="r in auditDetailOf(l).diff" :key="'d' + r.key">
                  <div class="font-medium text-slate-700">{{ r.label }}</div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-red-600 line-through">{{ r.before }}</span>
                    <ArrowRight :size="12" class="shrink-0 text-slate-400" />
                    <span class="font-medium text-green-700">{{ r.after }}</span>
                  </div>
                </template>
                <template v-for="r in [...auditDetailOf(l).values, ...auditDetailOf(l).extra]" :key="'v' + r.key">
                  <div class="font-medium text-slate-700">{{ r.label }}</div>
                  <div class="text-slate-600">{{ r.value }}</div>
                </template>
              </div>
            </td>
          </tr>
        </template>
        <tr v-if="!rows.length"><td colspan="6" class="td py-8 text-center text-slate-400">Aucune entrée.</td></tr>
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
