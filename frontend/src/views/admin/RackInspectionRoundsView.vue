<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Download, Mail } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { toast } from '@/composables/useUi'

const rounds = ref<any[]>([])
const resending = ref<number | null>(null)
const statusLabels: Record<string, string> = { pending: 'À faire', in_progress: 'En cours', completed: 'Terminée', cancelled: 'Annulée' }
// Terminée = vert, annulée = rouge, à faire / en cours = orange
const statusClass: Record<string, string> = {
  completed: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-800',
  pending: 'bg-orange-100 text-orange-800',
  in_progress: 'bg-orange-100 text-orange-800',
}
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—')

async function load() {
  rounds.value = await listAll('rack-inspection-rounds', { sort: '-due_date' })
}
onMounted(load)

async function resend(id: number) {
  resending.value = id
  try {
    await api.post(`/rack-inspection-rounds/${id}/resend-report`)
    toast('Compte-rendu renvoyé.')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Envoi impossible.', 'error')
  } finally {
    resending.value = null
  }
}
</script>

<template>
  <PageHeader title="Rondes des baies" subtitle="Toutes les occurrences générées, par site." />
  <div class="card">
    <table class="w-full">
      <thead class="border-b border-slate-200 bg-slate-50">
        <tr><th class="th">Site</th><th class="th">Ronde</th><th class="th">Échéance</th><th class="th">Statut</th><th class="th">Clôturée / annulée le</th><th class="th w-28" /></tr>
      </thead>
      <tbody class="divide-y divide-slate-100">
        <tr v-for="r in rounds" :key="r.id" class="hover:bg-slate-50" :class="r.status === 'cancelled' ? 'text-slate-500' : ''">
          <td class="td">{{ r.site?.name }}</td>
          <td class="td">{{ r.label }}</td>
          <td class="td">{{ r.due_date }}</td>
          <td class="td">
            <span class="badge" :class="statusClass[r.status] ?? 'bg-slate-100 text-slate-700'">{{ statusLabels[r.status] ?? r.status }}</span>
          </td>
          <td class="td">
            <template v-if="r.status === 'cancelled'"><span class="text-red-800">annulée le {{ fmtDate(r.cancelled_at) }}</span></template>
            <template v-else>{{ fmtDate(r.completed_at) }}</template>
          </td>
          <td class="td whitespace-nowrap text-right">
            <a v-if="r.status === 'completed'" :href="`/api/rack-inspection-rounds/${r.id}/report.pdf`" target="_blank" rel="noopener" class="btn-default btn-sm" aria-label="Télécharger le PDF"><Download :size="12" /></a>
            <button v-if="r.status === 'completed'" class="btn-default btn-sm ml-1" :disabled="resending === r.id" aria-label="Renvoyer le compte-rendu" @click="resend(r.id)"><Mail :size="12" /></button>
          </td>
        </tr>
        <tr v-if="!rounds.length"><td colspan="6" class="td py-8 text-center text-slate-400">Aucune ronde générée pour le moment.</td></tr>
      </tbody>
    </table>
  </div>
</template>
