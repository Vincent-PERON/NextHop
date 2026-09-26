<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Cpu, FolderTree, MapPin, Network, Server, Hash } from 'lucide-vue-next'
import { api } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import UsageBar from '@/components/UsageBar.vue'
import { useAuth } from '@/stores/auth'

const auth = useAuth()
const stats = ref<any>(null)
onMounted(async () => (stats.value = await api.get('/stats')))
const tiles = [
  { key: 'sites', label: 'Sites', to: '/admin/sites', admin: true, icon: MapPin },
  { key: 'site_groups', label: 'Groupes de sites', to: '/admin/sites', admin: true, icon: FolderTree },
  { key: 'subnets', label: 'Sous-réseaux', to: '/subnets', icon: Network },
  { key: 'ip_addresses', label: 'Adresses IP', to: '/subnets', icon: Hash },
  { key: 'racks', label: 'Racks', to: '/racks', icon: Server },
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
          <span class="block text-sm font-semibold text-slate-500">{{ t.label }}</span>
          <span class="block text-3xl font-bold text-slate-900">{{ stats.counts[t.key] }}</span>
        </span>
      </component>
    </div>

    <div v-if="auth.can('view', 'subnet')" class="card">
      <h2 class="border-b border-slate-200 px-6 py-4 text-xl font-bold">Sous-réseaux les plus utilisés</h2>
      <p v-if="!stats.top_subnets.length" class="p-6 text-sm text-slate-500">Aucune adresse enregistrée pour l'instant.</p>
      <ul class="divide-y divide-slate-100">
        <li v-for="s in stats.top_subnets" :key="s.id" class="grid grid-cols-1 items-center gap-1 px-6 py-3 sm:grid-cols-[14rem_1fr] sm:gap-3">
          <RouterLink :to="`/subnets/${s.id}`" class="font-mono text-sm font-semibold text-slate-900 hover:underline">{{ s.cidr }} <span class="font-sans font-normal text-slate-500">{{ s.name }}</span></RouterLink>
          <UsageBar :percent="s.percent" :label="`${s.used} • ${s.percent.toFixed(1)} %`" />
        </li>
      </ul>
    </div>
  </div>
</template>
