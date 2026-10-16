<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { CheckCircle2, ChevronLeft, Circle } from 'lucide-vue-next'
import { cancelRoundRemote, completeRoundLocal, getCachedRound } from '@/offline/rounds'
import { refreshPendingOpsCount } from '@/offline/state'
import type { CachedRound } from '@/offline/db'
import { ApiError } from '@/api/client'
import { confirmDialog, toast } from '@/composables/useUi'
import { roundTitle } from '@/composables/roundTitle'
import { useAuth } from '@/stores/auth'

const props = defineProps<{ roundId: string }>()
const router = useRouter()
const auth = useAuth()
const cancelling = ref(false)
const round = ref<CachedRound | null>(null)
const notFound = ref(false)

async function load() {
  const r = await getCachedRound(Number(props.roundId))
  round.value = r ?? null
  notFound.value = !r
}
onMounted(load)

const ticked = (e: CachedRound['entries'][number]) => round.value?.checklist_items.filter((i) => e.checklist_values[i.id] === true).length ?? 0
const allDone = computed(() => !!round.value && round.value.entries.length > 0 && round.value.entries.every((e) => e.status === 'done'))

/** Annule la ronde : elle disparaît des rondes à faire mais reste dans les rondes générées (statut « annulée »). Réseau requis. */
async function cancelRound() {
  if (!round.value || cancelling.value) return
  const ok = await confirmDialog(
    'Annuler la ronde',
    'La ronde sera retirée de la liste et les saisies faites sur cet appareil seront perdues. Une trace « annulée » restera visible dans les rondes générées. Cette action est définitive.'
  )
  if (!ok) return
  if (!navigator.onLine) return void toast('Connexion requise pour annuler une ronde.', 'error')
  cancelling.value = true
  try {
    await cancelRoundRemote(round.value.id)
    await refreshPendingOpsCount()
    toast('Ronde annulée.')
    router.push('/ronde')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Annulation impossible.', 'error')
  } finally {
    cancelling.value = false
  }
}

async function finish() {
  if (!round.value || !allDone.value) return
  await completeRoundLocal(round.value)
  await refreshPendingOpsCount()
  toast('Ronde marquée comme terminée : elle sera clôturée (PDF + e-mail) à la prochaine synchronisation.')
  await load()
}
</script>

<template>
  <p v-if="notFound" class="text-sm text-slate-500">
    Cette ronde n'a pas été téléchargée sur cet appareil. <RouterLink to="/ronde" class="text-brand-600 hover:underline">Retour à la liste</RouterLink>.
  </p>
  <template v-else-if="round">
    <RouterLink to="/ronde" class="mb-3 inline-flex items-center gap-1 text-sm text-brand-600 hover:underline"><ChevronLeft :size="16" /> Mes rondes</RouterLink>
    <h1 class="mb-1 text-lg font-bold">{{ roundTitle(round.site_name, round.due_date, round.label) }}</h1>
    <p class="mb-4 text-sm text-slate-500">{{ round.entries.filter((e) => e.status === 'done').length }}/{{ round.entries.length }} baies faites</p>
    <ul class="space-y-2">
      <li v-for="e in round.entries" :key="e.id">
        <RouterLink :to="`/ronde/${round.id}/racks/${e.id}`" class="card flex items-center justify-between p-3 hover:bg-slate-50">
          <span class="flex items-center gap-2">
            <component :is="e.status === 'done' ? CheckCircle2 : Circle" :size="18" :class="e.status === 'done' ? 'text-brand-600' : 'text-slate-300'" />
            <span>{{ e.rack.name }}<span v-if="e.rack.location" class="block text-xs text-slate-400">{{ e.rack.location }}</span></span>
          </span>
          <span class="text-xs text-slate-500">{{ ticked(e) }}/{{ round.checklist_items.length }} cochés</span>
        </RouterLink>
      </li>
    </ul>

    <button v-if="round.status !== 'completed'" class="btn-primary mt-6 w-full justify-center" :disabled="!allDone" @click="finish">
      {{ allDone ? 'Terminer la ronde' : 'Terminez toutes les baies pour clôturer' }}
    </button>
    <p v-else class="mt-6 text-center text-sm text-green-700">Ronde terminée.</p>

    <button v-if="round.status !== 'completed' && auth.can('cancel', 'rack_inspection_round')" class="btn-danger mt-3 w-full justify-center" :disabled="cancelling" @click="cancelRound">
      {{ cancelling ? 'Annulation…' : 'Annuler la ronde' }}
    </button>
  </template>
</template>
