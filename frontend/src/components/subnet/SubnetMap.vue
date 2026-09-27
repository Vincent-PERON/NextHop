<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { api } from '@/api/client'

const props = defineProps<{ subnetId: number | string; reloadKey?: number }>()
const emit = defineEmits<{ pickFree: [ip: string] }>()

const data = ref<any>(null)
async function load() {
  data.value = await api.get(`/subnets/${props.subnetId}/map`)
}
onMounted(load)
defineExpose({ reload: load })

const first = computed(() => (data.value?.first as string | undefined)?.split('.').map(Number))
const ipAt = (offset: number) => {
  const [a, b, c, d] = first.value!
  const n = ((a << 24) | (b << 16) | (c << 8) | d) + offset
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
}
const byOffset = computed(() => new Map<number, any>((data.value?.cells ?? []).map((c: any) => [c.offset, c])))
const colors: Record<string, string> = { active: 'bg-green-500', reserved: 'bg-amber-400', offline: 'bg-slate-400', dhcp: 'bg-sky-500' }
</script>

<template>
  <div class="card p-4">
    <p v-if="data?.too_large" class="text-sm text-slate-500">La carte n'est disponible que pour les sous-réseaux IPv4 de 4096 adresses ou moins.</p>
    <template v-else-if="data">
      <div class="mb-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
        <span class="flex items-center gap-1"><i class="inline-block h-3 w-3 rounded-sm border border-slate-300 bg-surface" /> Libre (clic = ajouter)</span>
        <span v-for="(c, k) in colors" :key="k" class="flex items-center gap-1"><i class="inline-block h-3 w-3 rounded-sm" :class="c" /> {{ { active: 'Actif', reserved: 'Réservé', offline: 'Hors ligne', dhcp: 'DHCP' }[k] }}</span>
      </div>
      <div class="flex flex-wrap gap-1">
        <template v-for="i in data.size" :key="i">
          <button
            v-if="byOffset.get(i - 1)"
            class="h-6 w-8 rounded-sm text-[10px] font-medium text-white"
            :class="colors[byOffset.get(i - 1).state]"
            :title="`${ipAt(i - 1)} — ${byOffset.get(i - 1).hostname ?? ''}`"
            :aria-label="ipAt(i - 1)"
          >{{ (i - 1 + first![3]) % 256 }}</button>
          <button v-else class="h-6 w-8 rounded-sm border border-slate-300 bg-surface text-[10px] text-slate-500 hover:bg-brand-50" :title="ipAt(i - 1)" :aria-label="`Libre ${ipAt(i - 1)}`" @click="emit('pickFree', ipAt(i - 1))">{{ (i - 1 + first![3]) % 256 }}</button>
        </template>
      </div>
    </template>
  </div>
</template>
