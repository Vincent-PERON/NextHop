<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Download, Wifi, WifiOff } from 'lucide-vue-next'
import { ApiError, listAll } from '@/api/client'
import { downloadRound, listCachedRounds } from '@/offline/rounds'
import type { CachedRound } from '@/offline/db'
import { toast } from '@/composables/useUi'

const remoteRounds = ref<any[]>([])
const cachedRounds = ref<CachedRound[]>([])
const online = ref(true)
const loadingRemote = ref(false)
const downloading = ref<number | null>(null)

async function loadCached() {
  cachedRounds.value = await listCachedRounds().catch(() => [])
}
async function loadRemote() {
  loadingRemote.value = true
  try {
    remoteRounds.value = await listAll('rack-inspection-rounds', { status: 'pending' })
    online.value = true
  } catch {
    online.value = false
  } finally {
    loadingRemote.value = false
  }
}
onMounted(async () => {
  await loadCached()
  await loadRemote()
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

const isCached = (id: number) => cachedRounds.value.some((r) => r.id === id)
const doneCount = (r: CachedRound) => r.entries.filter((e) => e.status === 'done').length
</script>

<template>
  <h1 class="mb-1 text-lg font-bold">Mes rondes</h1>
  <p class="mb-4 flex items-center gap-1.5 text-sm text-slate-500">
    <component :is="online ? Wifi : WifiOff" :size="14" />
    {{ online ? 'En ligne' : 'Hors-ligne : seules les rondes déjà téléchargées sur cet appareil sont accessibles.' }}
  </p>

  <section v-if="cachedRounds.length" class="mb-6">
    <h2 class="mb-2 text-sm font-semibold text-slate-600">Téléchargées (disponibles hors-ligne)</h2>
    <ul class="space-y-2">
      <li v-for="r in cachedRounds" :key="r.id">
        <RouterLink :to="`/ronde/${r.id}`" class="card flex items-center justify-between p-3 hover:bg-slate-50">
          <div>
            <div class="font-medium text-brand-600">{{ r.label }}</div>
            <p class="text-xs text-slate-500">{{ r.site_name }} · {{ doneCount(r) }}/{{ r.entries.length }} baies faites</p>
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
      <li v-for="r in remoteRounds" :key="r.id" class="card flex items-center justify-between p-3">
        <div>
          <span class="font-medium">{{ r.label }}</span>
          <p class="text-xs text-slate-500">{{ r.site?.name }} · échéance {{ r.due_date }}</p>
        </div>
        <button class="btn-primary btn-sm" :disabled="isCached(r.id) || downloading === r.id" @click="download(r.id)">
          <Download :size="14" /> {{ isCached(r.id) ? 'Déjà téléchargée' : downloading === r.id ? 'Téléchargement…' : 'Télécharger' }}
        </button>
      </li>
      <li v-if="!remoteRounds.length" class="text-sm text-slate-400">Aucune ronde en attente.</li>
    </ul>
  </section>
</template>
