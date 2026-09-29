<script setup lang="ts">
import { ref } from 'vue'
import { Info } from 'lucide-vue-next'
import { api } from '@/api/client'

const props = defineProps<{ mac: string }>()

interface Result { vendor: string | null; oui: string; locally_administered: boolean; multicast: boolean }
// Partagé entre toutes les icônes de la page : une adresse MAC affichée plusieurs fois (table + carte…)
// n'est recherchée qu'une fois.
const cache = new Map<string, Promise<Result | null>>()

const open = ref(false)
const loading = ref(false)
const result = ref<Result | null>(null)
const error = ref('')

async function load() {
  if (result.value || error.value) return
  let p = cache.get(props.mac)
  if (!p) {
    p = api.get<Result>('/tools/mac-vendor', { mac: props.mac }).catch(() => null)
    cache.set(props.mac, p)
  }
  loading.value = true
  try {
    const r = await p
    if (r) result.value = r
    else error.value = 'Recherche impossible.'
  } finally {
    loading.value = false
  }
}
function show() {
  open.value = true
  load()
}
function hide() {
  open.value = false
}
</script>

<template>
  <span class="relative inline-flex">
    <button
      type="button"
      class="text-slate-400 hover:text-brand-500"
      aria-label="Fabricant de l'adresse MAC"
      @mouseenter="show"
      @mouseleave="hide"
      @focus="show"
      @blur="hide"
    >
      <Info :size="14" />
    </button>
    <div
      v-if="open"
      class="absolute left-1/2 top-full z-10 mt-1 w-max max-w-56 -translate-x-1/2 rounded border border-slate-200 bg-white p-2 text-xs shadow-lg"
      role="tooltip"
    >
      <p v-if="loading" class="text-slate-400">Recherche…</p>
      <p v-else-if="error" class="text-red-600">{{ error }}</p>
      <template v-else-if="result">
        <p v-if="result.locally_administered" class="text-amber-700">Adresse générée localement : aucun fabricant identifiable.</p>
        <p v-else-if="result.vendor" class="font-semibold text-slate-900">{{ result.vendor }}</p>
        <p v-else class="text-slate-500">Préfixe inconnu du registre IEEE.</p>
      </template>
    </div>
  </span>
</template>
