<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import { House, RefreshCw } from 'lucide-vue-next'
import AppLogo from '@/components/AppLogo.vue'
import ToastHost from '@/components/ToastHost.vue'
import { pendingOpsCount, refreshPendingOpsCount } from '@/offline/state'
import { syncPendingOps } from '@/offline/sync'
import { toast } from '@/composables/useUi'

const syncing = ref(false)

onMounted(refreshPendingOpsCount)

async function sync() {
  syncing.value = true
  try {
    const result = await syncPendingOps()
    await refreshPendingOpsCount()
    if (result.blockedByAuth) toast('Reconnexion nécessaire pour terminer la synchronisation.', 'error')
    else if (result.error) toast(result.error, 'error')
    else if (result.synced > 0) toast(`${result.synced} élément(s) synchronisé(s).`)
    else if (result.discardedRounds) toast(`${result.discardedRounds} ronde(s) annulée(s) entre-temps : leurs modifications locales ont été abandonnées.`)
    else toast('Rien à synchroniser.')
  } finally {
    syncing.value = false
  }
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-page">
    <header class="flex items-center justify-between gap-3 border-b border-slate-200 bg-surface px-4 py-3">
      <div class="flex items-center gap-2"><AppLogo :size="28" /><span class="font-bold">Ronde des baies</span></div>
      <RouterLink to="/" class="btn-default btn-sm" aria-label="Retour à la page d'accueil" title="Page d'accueil"><House :size="14" /></RouterLink>
    </header>

    <div class="flex items-center justify-between gap-3 border-b border-slate-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      <span>{{ pendingOpsCount }} en attente de synchronisation</span>
      <button class="btn-default btn-sm" :disabled="syncing" @click="sync">
        <RefreshCw :size="14" :class="syncing ? 'animate-spin' : ''" /> {{ syncing ? 'Synchronisation…' : 'Synchroniser' }}
      </button>
    </div>

    <main class="flex-1 p-4"><RouterView /></main>
    <!-- Messages (erreurs, confirmations) et boîte de confirmation : sans cela, aucun message n'apparaissait dans l'écran des rondes -->
    <ToastHost />
  </div>
</template>
