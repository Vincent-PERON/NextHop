<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { fmtDate } from '@/composables/useIp'
import { scanTypeLabels } from '@/composables/useScan'

defineProps<{ scans: any[] }>()
const emit = defineEmits<{ close: []; open: [id: number] }>()

const cls: Record<string, string> = { pending: 'bg-slate-200 text-slate-700', running: 'bg-sky-100 text-sky-800', completed: 'bg-green-100 text-green-800', failed: 'bg-red-100 text-red-800' }
const lbl: Record<string, string> = { pending: 'En attente', running: 'En cours', completed: 'Terminé', failed: 'Échec' }
</script>

<template>
  <div class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-16" role="dialog" aria-modal="true" @keydown.esc="emit('close')">
    <div class="card w-full max-w-2xl">
      <div class="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 class="text-base font-semibold">Historique des scans</h2>
        <button class="text-slate-400 hover:text-slate-700" aria-label="Fermer" @click="emit('close')"><X :size="18" /></button>
      </div>
      <table class="w-full">
        <tbody class="divide-y divide-slate-100">
          <tr v-for="s in scans" :key="s.id" class="cursor-pointer hover:bg-slate-50" @click="emit('open', s.id)">
            <td class="td">#{{ s.id }}</td>
            <td class="td">{{ scanTypeLabels[s.type] }}</td>
            <td class="td"><span class="badge" :class="cls[s.status]">{{ lbl[s.status] }}</span></td>
            <td class="td">{{ s.alive }} actif(s)</td>
            <td class="td text-slate-500">{{ fmtDate(s.created_at) }}</td>
          </tr>
          <tr v-if="!scans.length"><td class="td py-8 text-center text-slate-400">Aucun scan pour l'instant.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
