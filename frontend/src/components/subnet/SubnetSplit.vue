<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { confirmDialog, toast } from '@/composables/useUi'

const props = defineProps<{ subnet: any }>()
const router = useRouter()

const mask = ref<number | null>(null)
const preview = ref<string[]>([])
const error = ref('')

const max = computed(() => (props.subnet.version === 4 ? 32 : 128))
const suggestions = computed(() => Array.from({ length: Math.min(8, max.value - props.subnet.mask) }, (_, i) => props.subnet.mask + i + 1))

async function doPreview() {
  error.value = ''
  preview.value = []
  if (!mask.value) return
  try {
    preview.value = (await api.post(`/network/subnets/${props.subnet.id}/split`, { mask: mask.value })).subnets
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur.'
  }
}
async function doSplit() {
  const ok = await confirmDialog(
    'Découper le sous-réseau',
    `${props.subnet.cidr} sera remplacé par ${preview.value.length} sous-réseaux /${mask.value}. Les adresses IP existantes seront reportées dans le sous-réseau qui les contient.`,
    false
  )
  if (!ok) return
  try {
    const r = await api.post(`/network/subnets/${props.subnet.id}/split`, { mask: mask.value, create: true })
    toast(`${r.subnets.length} sous-réseaux créés.`)
    router.push(`/network/subnets/${r.ids[0]}`)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur.'
  }
}
</script>

<template>
  <div class="card p-4">
    <h3 class="mb-1 font-semibold">Découper ce sous-réseau</h3>
    <p class="mb-3 text-sm text-slate-500">Le sous-réseau actuel est remplacé par ses parties (aucun chevauchement n'est possible).</p>
    <div class="flex flex-wrap items-end gap-2">
      <div>
        <label class="label" for="split-mask">Nouveau masque</label>
        <select id="split-mask" v-model="mask" class="input w-32" @change="doPreview">
          <option :value="null">Choisir…</option>
          <option v-for="m in suggestions" :key="m" :value="m">/{{ m }}</option>
        </select>
      </div>
      <button v-if="preview.length" class="btn-primary" @click="doSplit">Remplacer par {{ preview.length }} sous-réseaux</button>
    </div>
    <p v-if="error" class="mt-2 text-sm text-red-600" role="alert">{{ error }}</p>
    <div v-if="preview.length" class="mt-3 flex flex-wrap gap-1.5">
      <code v-for="p in preview.slice(0, 64)" :key="p" class="rounded bg-slate-100 px-2 py-0.5 text-xs">{{ p }}</code>
      <span v-if="preview.length > 64" class="text-xs text-slate-400">… +{{ preview.length - 64 }}</span>
    </div>
  </div>
</template>
