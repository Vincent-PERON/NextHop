<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Cpu, FolderTree, MapPin, Network, Server, Hash, ChevronRight, ArrowRight } from 'lucide-vue-next'
import { api, type Page } from '@/api/client'
import { fmtDate } from '@/composables/useIp'
import { auditActionLabels, auditDetailOf, auditHasDetail, auditSummaryOf } from '@/composables/useAuditLog'
import PageHeader from '@/components/PageHeader.vue'
import UsageBar from '@/components/UsageBar.vue'
import { useAuth } from '@/stores/auth'

const auth = useAuth()
const stats = ref<any>(null)
onMounted(async () => (stats.value = await api.get('/stats')))

// Journal des modifications : réservé aux super-utilisateurs (l'API /audit-logs l'est déjà côté serveur).
const auditRows = ref<any[]>([])
const auditOpen = ref(new Set<number>())
const toggleAudit = (id: number) => (auditOpen.value.has(id) ? auditOpen.value.delete(id) : auditOpen.value.add(id))
onMounted(async () => {
  if (!auth.isSuperuser) return
  auditRows.value = (await api.get<Page<any>>('/audit-logs', { page: 1, per_page: 100 })).data
})
const tiles = [
  { key: 'sites', label: 'Sites', to: '/admin/sites', admin: true, icon: MapPin },
  { key: 'site_groups', label: 'Groupes de sites', to: '/admin/sites', admin: true, icon: FolderTree },
  { key: 'subnets', label: 'Sous-réseaux', to: '/network/subnets', icon: Network },
  { key: 'ip_addresses', label: 'Adresses IP', to: '/network/subnets', icon: Hash },
  { key: 'racks', label: 'Baies', to: '/racks', icon: Server },
  { key: 'devices', label: 'Équipements', to: '/admin/racks/devices', admin: true, icon: Cpu },
]
</script>

<template>
  <PageHeader title="Tableau de bord" subtitle="Vue d'ensemble de votre infrastructure" />
  <div v-if="stats" class="space-y-6">
    <p v-if="!Object.keys(stats.counts).some((k) => stats.counts[k] !== undefined) && !auth.can('view', 'subnet')" class="card p-6 text-slate-600">
      Aucune donnée à afficher : votre compte n'a encore aucune autorisation. Demandez à un administrateur de vous ajouter à un groupe.
    </p>
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <component
        :is="t.admin && !auth.isSuperuser ? 'div' : RouterLink"
        v-for="t in tiles.filter((x) => stats.counts[x.key] !== undefined)"
        :key="t.key"
        v-bind="t.admin && !auth.isSuperuser ? {} : { to: t.to }"
        class="card flex items-center gap-4 p-5 transition-shadow"
        :class="t.admin && !auth.isSuperuser ? '' : 'hover:shadow-md'"
      >
        <span class="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-100 text-slate-900"><component :is="t.icon" :size="26" /></span>
        <span>
          <span class="block text-xs font-semibold text-slate-500">{{ t.label }}</span>
          <span class="block text-xl font-bold text-slate-900">{{ stats.counts[t.key] }}</span>
        </span>
      </component>
    </div>

    <div v-if="auth.can('view', 'subnet')" class="card">
      <h2 class="border-b border-slate-200 px-6 py-4 text-sm font-bold">Sous-réseaux les plus utilisés</h2>
      <p v-if="!stats.top_subnets.length" class="p-6 text-sm text-slate-500">Aucune adresse enregistrée pour l'instant.</p>
      <ul class="divide-y divide-slate-100">
        <li v-for="s in stats.top_subnets" :key="s.id" class="grid grid-cols-1 items-center gap-1 px-6 py-3 sm:grid-cols-[14rem_1fr] sm:gap-3">
          <RouterLink :to="`/network/subnets/${s.id}`" class="font-mono text-sm font-semibold text-slate-900 hover:underline">{{ s.cidr }} <span class="font-sans font-normal text-slate-500">{{ s.name }}</span></RouterLink>
          <UsageBar :percent="s.percent" :label="`${s.used} • ${s.percent.toFixed(1)} %`" />
        </li>
      </ul>
    </div>

    <div v-if="auth.isSuperuser" class="card">
      <h2 class="flex items-center justify-between border-b border-slate-200 px-6 py-4 text-sm font-bold">
        Journal des modifications
        <RouterLink to="/admin/audit" class="text-sm font-medium text-brand-600 hover:underline">Tout voir</RouterLink>
      </h2>
      <p v-if="!auditRows.length" class="p-6 text-sm text-slate-500">Aucune entrée pour l'instant.</p>
      <table v-else class="w-full">
        <tbody class="divide-y divide-slate-100">
          <template v-for="l in auditRows" :key="l.id">
            <tr class="hover:bg-slate-50" :class="auditHasDetail(l) ? 'cursor-pointer' : ''" @click="auditHasDetail(l) && toggleAudit(l.id)">
              <td class="td w-40 whitespace-nowrap text-slate-500">{{ fmtDate(l.created_at) }}</td>
              <td class="td w-32">{{ l.user ?? '—' }}</td>
              <td class="td w-28"><span class="badge bg-slate-100 text-slate-700">{{ auditActionLabels[l.action] ?? l.action }}</span></td>
              <td class="td w-40">{{ l.entity_type }}<span v-if="l.entity_id"> #{{ l.entity_id }}</span></td>
              <td class="td text-sm text-slate-600">
                <span class="inline-flex items-center gap-1.5">
                  <ChevronRight v-if="auditHasDetail(l)" :size="14" class="shrink-0 text-slate-400 transition-transform" :class="auditOpen.has(l.id) ? 'rotate-90' : ''" />
                  <span class="truncate">{{ auditSummaryOf(l) }}</span>
                </span>
              </td>
            </tr>
            <tr v-if="auditOpen.has(l.id)" class="bg-slate-50/60">
              <td colspan="5" class="td">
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
        </tbody>
      </table>
    </div>
  </div>
</template>
