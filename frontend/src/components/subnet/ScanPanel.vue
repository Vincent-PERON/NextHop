<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LoaderCircle, X } from 'lucide-vue-next'
import { api, ApiError } from '@/api/client'
import ScanTimeline from '@/components/subnet/ScanTimeline.vue'
import { scanTypeLabels } from '@/composables/useScan'
import { toast } from '@/composables/useUi'

const props = defineProps<{ scan: any; elapsed: number }>()
const emit = defineEmits<{ close: []; imported: [] }>()

const selected = ref<Set<string>>(new Set())
const hits = computed<any[]>(() => props.scan.results ?? [])
const isStatus = computed(() => props.scan.type === 'status')
const active = computed(() => ['pending', 'running'].includes(props.scan.status))
const newHosts = computed(() => hits.value.filter((h) => !h.known))
const auto = computed(() => !!props.scan.auto_apply)
const up = computed(() => hits.value.filter((h) => h.alive))
const down = computed(() => hits.value.filter((h) => !h.alive))

watch(() => props.scan.id + props.scan.status, () => {
  selected.value = new Set(newHosts.value.map((h) => h.ip))
}, { immediate: true })

const toggle = (ip: string) => (selected.value.has(ip) ? selected.value.delete(ip) : selected.value.add(ip))

async function importSelected() {
  try {
    const r = await api.post(`/scans/${props.scan.id}/apply`, { ips: [...selected.value] })
    toast(`${r.created} adresse(s) importée(s).`)
    emit('imported')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Import impossible.', 'error')
  }
}
</script>

<template>
  <section class="card mb-4 overflow-hidden" :class="active ? 'border-brand-500 ring-1 ring-brand-500' : ''" aria-live="polite">
    <div class="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3" :class="active ? 'bg-brand-50' : 'bg-slate-50'">
      <LoaderCircle v-if="active" :size="18" class="animate-spin text-brand-600" />
      <h2 class="font-semibold">{{ scanTypeLabels[scan.type] }} <span class="font-normal text-slate-500">#{{ scan.id }}</span></h2>
      <span v-if="active" class="text-sm font-medium text-brand-700">Scan en cours — les résultats s'afficheront ici à la fin.</span>
      <span v-else-if="scan.status === 'completed'" class="badge bg-green-100 text-green-800">Terminé</span>
      <span v-else class="badge bg-red-100 text-red-800">Échec</span>
      <button class="ml-auto text-slate-400 hover:text-slate-700" :aria-label="active ? 'Masquer (le scan continue)' : 'Fermer'" @click="emit('close')"><X :size="18" /></button>
    </div>

    <div class="p-4">
      <ScanTimeline v-if="active || scan.status === 'failed'" :scan="scan" :elapsed="elapsed" />
      <p v-if="active" class="mt-3 text-xs text-slate-500">Vous pouvez naviguer ailleurs : le scan continue sur le serveur et reste consultable dans l'historique.</p>
      <p v-if="scan.error" class="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ scan.error }}</p>

      <template v-if="scan.status === 'completed'">
        <p class="mb-3 text-sm text-slate-600">
          <template v-if="isStatus"><b class="text-green-700">{{ up.length }}</b> répondent, <b :class="down.length ? 'text-red-700' : ''">{{ down.length }}</b> ne répondent pas — en {{ Math.round(elapsed) }} s.</template>
          <template v-else><b>{{ scan.alive }}</b> hôte(s) actif(s), dont <b>{{ newHosts.length }}</b> nouveau(x) — en {{ Math.round(elapsed) }} s.</template>
        </p>

        <p v-if="auto && !isStatus" class="mb-3 rounded border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800" role="status">
          Ajout automatique : <b>{{ scan.imported_count }}</b> adresse(s) ajoutée(s), <b>{{ scan.completed_count }}</b> adresse(s) existante(s) complétée(s) (MAC / nom).
        </p>

        <div v-if="!isStatus && newHosts.length" class="mb-2">
          <button class="btn-primary" :disabled="!selected.size" @click="importSelected">Importer {{ selected.size }} hôte(s) comme adresses IP</button>
        </div>

        <div v-if="hits.length" class="overflow-x-auto rounded border border-slate-200">
          <table class="w-full">
            <thead class="border-b border-slate-200 bg-surface">
              <tr>
                <th v-if="!isStatus" class="th w-10" />
                <th class="th">Adresse</th><th class="th">Nom d'hôte</th><th v-if="!isStatus" class="th">MAC</th><th class="th">{{ isStatus ? 'État' : 'Statut' }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="h in hits" :key="h.ip">
                <td v-if="!isStatus" class="td"><input v-if="!h.known" type="checkbox" :checked="selected.has(h.ip)" :aria-label="`Sélectionner ${h.ip}`" @change="toggle(h.ip)" /></td>
                <td class="td font-mono">{{ h.ip }}</td>
                <td class="td">{{ h.hostname }}</td>
                <td v-if="!isStatus" class="td font-mono text-xs">{{ h.mac }}</td>
                <td class="td">
                  <span v-if="isStatus" class="badge" :class="h.alive ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'">{{ h.alive ? 'En ligne' : 'Hors ligne' }}</span>
                  <span v-else class="badge" :class="h.known ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-800'">{{ h.known ? 'Déjà enregistré' : 'Nouveau' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="text-sm text-slate-400">Aucun hôte n'a répondu.</p>
      </template>
    </div>
  </section>
</template>
