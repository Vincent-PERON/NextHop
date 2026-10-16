<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { Download, Wifi, WifiOff } from 'lucide-vue-next'
import { ApiError, listAll } from '@/api/client'
import { downloadRound, listCachedRounds } from '@/offline/rounds'
import type { CachedRound } from '@/offline/db'
import { toast } from '@/composables/useUi'
import { roundTitle } from '@/composables/roundTitle'

const router = useRouter()
const remoteRounds = ref<any[]>([])
const cachedRounds = ref<CachedRound[]>([])
// « En ligne » = l'appareil a une connexion réseau ET le serveur a répondu ; suit aussi les coupures/retours de réseau en direct.
const online = ref(navigator.onLine)
const loadingRemote = ref(false)
const downloading = ref<number | null>(null)

async function loadCached() {
  cachedRounds.value = await listCachedRounds().catch(() => [])
}
async function loadRemote() {
  if (!navigator.onLine) {
    online.value = false
    return
  }
  loadingRemote.value = true
  try {
    // « À faire » = pas encore terminée : une ronde commencée (en cours) doit rester visible, notamment depuis un autre appareil.
    const [pending, inProgress] = await Promise.all([
      listAll('rack-inspection-rounds', { status: 'pending' }),
      listAll('rack-inspection-rounds', { status: 'in_progress' }),
    ])
    remoteRounds.value = [...pending, ...inProgress].sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    online.value = true
  } catch {
    online.value = false
  } finally {
    loadingRemote.value = false
  }
}
const goOffline = () => (online.value = false)
const goOnline = () => void loadRemote()
onMounted(async () => {
  window.addEventListener('offline', goOffline)
  window.addEventListener('online', goOnline)
  await loadCached()
  await loadRemote()
})
onUnmounted(() => {
  window.removeEventListener('offline', goOffline)
  window.removeEventListener('online', goOnline)
})

async function download(roundId: number) {
  downloading.value = roundId
  try {
    await downloadRound(roundId)
    await loadCached()
    toast('Ronde téléchargée : elle reste accessible sans réseau.')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Téléchargement impossible.', 'error')
  } finally {
    downloading.value = null
  }
}

/** Ouvre une ronde à faire : la télécharge d'abord si besoin (réseau requis), puis affiche ses baies. */
async function open(roundId: number) {
  if (downloading.value !== null) return
  if (!isCached(roundId)) {
    await download(roundId)
    if (!isCached(roundId)) return // échec : le message d'erreur est déjà affiché
  }
  router.push(`/ronde/${roundId}`)
}

const isCached = (id: number) => cachedRounds.value.some((r) => r.id === id)
const doneCount = (r: CachedRound) => r.entries.filter((e) => e.status === 'done').length
</script>

<template>
  <h1 class="mb-1 text-lg font-bold">Mes rondes</h1>
  <p class="mb-4 flex items-center gap-1.5 text-sm font-medium" :class="online ? 'text-green-700' : 'text-orange-700'" role="status">
    <component :is="online ? Wifi : WifiOff" :size="14" />
    {{ online ? 'En ligne' : 'Hors-ligne : seules les rondes déjà téléchargées sur cet appareil sont accessibles.' }}
  </p>

  <section v-if="cachedRounds.length" class="mb-6">
    <h2 class="mb-2 text-sm font-semibold text-slate-600">Téléchargées (disponibles hors-ligne)</h2>
    <ul class="space-y-2">
      <li v-for="r in cachedRounds" :key="r.id">
        <RouterLink :to="`/ronde/${r.id}`" class="card flex items-center justify-between p-3 hover:bg-slate-50">
          <div>
            <div class="font-medium text-brand-600">{{ roundTitle(r.site_name, r.due_date, r.label) }}</div>
            <p class="text-xs text-slate-500">{{ doneCount(r) }}/{{ r.entries.length }} baies faites</p>
          </div>
          <span class="badge bg-slate-100 text-slate-700">{{ r.status === 'completed' ? 'Terminée' : 'En cours' }}</span>
        </RouterLink>
      </li>
    </ul>
  </section>

  <section v-if="online">
    <h2 class="mb-2 text-sm font-semibold text-slate-600">Rondes à faire</h2>
    <p v-if="loadingRemote" class="text-sm text-slate-400">Chargement…</p>
    <ul v-else class="space-y-2">
      <li
        v-for="r in remoteRounds"
        :key="r.id"
        class="card flex cursor-pointer items-center justify-between p-3 hover:bg-slate-50"
        role="button"
        tabindex="0"
        @click="open(r.id)"
        @keydown.enter="open(r.id)"
      >
        <div>
          <span class="font-medium">{{ roundTitle(r.site?.name, r.due_date, r.label) }}</span>
          <p class="text-xs text-slate-500">échéance {{ r.due_date }}</p>
        </div>
        <button class="btn-primary btn-sm" :disabled="isCached(r.id) || downloading === r.id" @click.stop="download(r.id)" @keydown.enter.stop>
          <Download :size="14" /> {{ isCached(r.id) ? 'Déjà téléchargée' : downloading === r.id ? 'Téléchargement…' : 'Télécharger' }}
        </button>
      </li>
      <li v-if="!remoteRounds.length" class="text-sm text-slate-400">Aucune ronde en attente.</li>
    </ul>
  </section>
</template>
