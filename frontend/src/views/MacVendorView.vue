<script setup lang="ts">
import { ref } from 'vue'
import { Fingerprint } from 'lucide-vue-next'
import PageHeader from '@/components/PageHeader.vue'
import { api, ApiError } from '@/api/client'

const input = ref('')
const result = ref<{ mac: string; oui: string; vendor: string | null; locally_administered: boolean; multicast: boolean } | null>(null)
const error = ref('')
const loading = ref(false)
let timer: ReturnType<typeof setTimeout>

async function run() {
  const mac = input.value.trim()
  result.value = null
  error.value = ''
  if (!mac) return
  loading.value = true
  try {
    result.value = await api.get('/tools/mac-vendor', { mac })
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Recherche impossible.'
  } finally {
    loading.value = false
  }
}
function onInput() {
  clearTimeout(timer)
  timer = setTimeout(run, 300)
}
</script>

<template>
  <PageHeader title="Recherche de fabricant MAC" subtitle="Retrouve le fabricant d'une carte réseau à partir des 3 premiers octets de son adresse MAC (registre IEEE, hors ligne)." />

  <div class="card max-w-xl p-4">
    <label class="label" for="mac-input">Adresse MAC</label>
    <input id="mac-input" v-model="input" class="input font-mono" placeholder="00:1A:2B:3C:4D:5E" autocomplete="off" spellcheck="false" @input="onInput" />
    <p class="mt-1 text-xs text-slate-400">Deux-points, tirets, points (notation Cisco) ou sans séparateur : tous acceptés.</p>

    <p v-if="loading" class="mt-3 text-sm text-slate-500">Recherche…</p>
    <p v-if="error" class="mt-3 text-sm text-red-600">{{ error }}</p>

    <div v-if="result" class="mt-3 flex items-start gap-3 rounded border border-slate-200 p-3">
      <Fingerprint :size="20" class="mt-0.5 shrink-0 text-brand-500" />
      <div class="min-w-0 text-sm">
        <p v-if="result.locally_administered" class="text-amber-700">
          Adresse administrée localement (générée — machine virtuelle, conteneur, MAC aléatoire…) : aucun fabricant identifiable.
        </p>
        <p v-else-if="result.vendor" class="font-semibold text-slate-900">{{ result.vendor }}</p>
        <p v-else class="text-slate-500">Préfixe inconnu du registre IEEE.</p>
        <p class="mt-1 font-mono text-xs text-slate-400">OUI {{ result.oui }}<span v-if="result.multicast"> · adresse de multidiffusion</span></p>
      </div>
    </div>
  </div>
</template>
