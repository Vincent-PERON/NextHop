<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Settings } from 'lucide-vue-next'
import { api } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import SubnetTable from '@/components/SubnetTable.vue'
import UsageBar from '@/components/UsageBar.vue'
import { siteStatusLabels, rackStatusLabels, siteLabel } from '@/composables/useIp'
import { useAuth } from '@/stores/auth'
import { useModules } from '@/stores/modules'

const auth = useAuth()
const modules = useModules()
const props = defineProps<{ id: string }>()
const site = ref<any>(null)
const racks = ref<any[]>([])
const lastRound = ref<any>(null)
const tab = ref<'subnets' | 'racks'>('subnets')

function roundStatusLabel(r: any): string {
  if (r.status === 'completed') return 'Faite'
  if (r.status === 'in_progress') return 'En cours'
  return new Date(r.due_date) < new Date() ? 'En retard' : 'À faire'
}

async function load() {
  site.value = await api.get(`/sites/${props.id}`)
  racks.value = (await api.get('/racks', { site_id: props.id, per_page: 200 })).data
  if (modules.rackInspectionEnabled) {
    const rounds = await api.get<any>('/rack-inspection-rounds', { site_id: props.id, sort: '-due_date', per_page: 10 }).catch(() => ({ data: [] }))
    lastRound.value = (rounds.data ?? []).find((r: any) => r.status !== 'cancelled') ?? null // une ronde annulée n'est pas « la dernière ronde »
  }
}
onMounted(load)

</script>

<template>
  <template v-if="site">
    <PageHeader :title="siteLabel(site)" :subtitle="[site.site_group?.name, site.facility].filter(Boolean).join(' · ')">
      <span class="badge bg-slate-200 text-slate-700">{{ siteStatusLabels[site.status] }}</span>
      <RouterLink v-if="auth.isSuperuser" to="/admin/sites" class="btn-default"><Settings :size="14" /> Gérer dans l'administration</RouterLink>
    </PageHeader>

    <div class="mb-4 grid gap-3 sm:grid-cols-3">
      <div class="card p-4"><div class="text-3xl font-bold text-slate-900">{{ site.counts.subnets }}</div><div class="text-sm text-slate-500">Sous-réseaux</div></div>
      <div class="card p-4"><div class="text-3xl font-bold text-slate-900">{{ site.counts.racks }}</div><div class="text-sm text-slate-500">Baies</div></div>
      <div class="card p-4"><div class="text-3xl font-bold text-slate-900">{{ site.counts.devices }}</div><div class="text-sm text-slate-500">Équipements</div></div>
    </div>
    <p v-if="site.description || site.physical_address || site.contact_name" class="mb-4 text-sm text-slate-600">
      {{ site.description }} <span v-if="site.physical_address">· {{ site.physical_address }}</span> <span v-if="site.contact_name">· Contact : {{ site.contact_name }} {{ site.contact_email }}</span>
    </p>

    <div v-if="modules.rackInspectionEnabled" class="card mb-4 flex items-center justify-between p-4">
      <div>
        <div class="text-sm text-slate-500">Dernière ronde des baies</div>
        <div class="font-semibold">{{ lastRound ? lastRound.label : 'Aucune ronde encore effectuée' }}</div>
      </div>
      <span v-if="lastRound" class="badge" :class="lastRound.status === 'completed' ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-800'">{{ roundStatusLabel(lastRound) }}</span>
    </div>

    <div class="mb-3 flex gap-1 border-b border-slate-200">
      <button v-for="t in [{ k: 'subnets', l: 'Sous-réseaux' }, { k: 'racks', l: 'Baies' }]" :key="t.k" class="-mb-px border-b-2 px-4 py-2 text-sm font-medium"
        :class="tab === t.k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'" @click="tab = t.k as any">{{ t.l }}</button>
    </div>

    <SubnetTable v-show="tab === 'subnets'" :site-id="site.id" @changed="load" />
    <div v-show="tab === 'racks'" class="card">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface"><tr><th class="th">Baie</th><th class="th">Statut</th><th class="th">Hauteur</th><th class="th w-64">Occupation</th></tr></thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="r in racks" :key="r.id" class="hover:bg-slate-50">
            <td class="td"><RouterLink :to="`/racks/${r.id}`" class="text-brand-600 hover:underline">{{ r.name }}</RouterLink></td>
            <td class="td">{{ rackStatusLabels[r.status] }}</td>
            <td class="td">{{ r.u_height }} U</td>
            <td class="td"><UsageBar :percent="((r.used_units ?? 0) / r.u_height) * 100" :label="`${r.used_units ?? 0} / ${r.u_height} U`" /></td>
          </tr>
          <tr v-if="!racks.length"><td colspan="4" class="td py-8 text-center text-slate-400">Aucune baie sur ce site. <RouterLink to="/racks" class="text-brand-600 hover:underline">Créer une baie</RouterLink></td></tr>
        </tbody>
      </table>
    </div>

  </template>
</template>
