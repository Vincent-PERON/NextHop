<script setup lang="ts">
import { computed } from 'vue'
import { Check, LoaderCircle, X } from 'lucide-vue-next'
import { fmtClock } from '@/composables/useScan'

const props = defineProps<{ scan: any; elapsed: number }>()

const steps = ['Préparation', 'Balayage', 'Analyse', 'Terminé']
const stepIndex = computed(() => {
  const s = props.scan
  if (s.status === 'completed') return 4
  if (s.status === 'pending') return 0
  if (s.phase === 'resolving' || s.phase === 'finalizing') return 2
  return 1
})
const failed = computed(() => props.scan.status === 'failed')
const counted = computed(() => ['ping', 'status'].includes(props.scan.type) && props.scan.total > 0)

const percent = computed(() => {
  const s = props.scan
  if (s.status === 'completed') return 100
  if (stepIndex.value >= 2) return 96
  if (counted.value) return Math.min(95, (s.processed / s.total) * 100)
  return Math.min(90, (props.elapsed / Math.max(1, s.estimated_seconds)) * 90)
})

// Décompte : dérivé de la cadence réelle quand la progression est mesurable, sinon de l'estimation initiale
const remaining = computed<number | null>(() => {
  const s = props.scan
  if (stepIndex.value >= 2) return 0
  if (counted.value && s.processed > 0) return (props.elapsed / s.processed) * (s.total - s.processed)
  return s.estimated_seconds - props.elapsed
})
</script>

<template>
  <div>
    <ol class="mb-4 flex items-center" aria-label="Étapes du scan">
      <li v-for="(label, i) in steps" :key="label" class="flex flex-1 items-center last:flex-none">
        <span class="flex items-center gap-2">
          <span
            class="flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold"
            :class="[
              failed && i === Math.min(stepIndex, 3) ? 'border-red-500 bg-red-500 text-white'
                : i < stepIndex ? 'border-green-500 bg-green-500 text-white'
                : i === stepIndex ? 'border-brand-500 bg-surface text-brand-600' : 'border-slate-300 bg-surface text-slate-400',
            ]"
          >
            <X v-if="failed && i === Math.min(stepIndex, 3)" :size="14" />
            <Check v-else-if="i < stepIndex" :size="14" />
            <LoaderCircle v-else-if="i === stepIndex" :size="14" class="animate-spin" />
            <template v-else>{{ i + 1 }}</template>
          </span>
          <span class="hidden text-sm sm:inline" :class="i === stepIndex && !failed ? 'font-semibold text-slate-900' : 'text-slate-500'">{{ label }}</span>
        </span>
        <span v-if="i < steps.length - 1" class="mx-3 h-0.5 flex-1" :class="i < stepIndex ? 'bg-green-500' : 'bg-slate-200'" />
      </li>
    </ol>

    <div class="mb-2 h-2.5 w-full overflow-hidden rounded bg-slate-200" role="progressbar" :aria-valuenow="Math.round(percent)" aria-valuemin="0" aria-valuemax="100">
      <div class="h-full rounded transition-all duration-500" :class="failed ? 'bg-red-500' : scan.status === 'completed' ? 'bg-green-500' : 'bg-brand-500'" :style="{ width: percent + '%' }" />
    </div>

    <div class="flex flex-wrap items-baseline justify-between gap-2 text-sm text-slate-600">
      <span v-if="counted">{{ scan.processed }} / {{ scan.total }} adresses testées</span>
      <span v-else>Analyse du sous-réseau…</span>
      <span class="flex items-baseline gap-4">
        <span>Écoulé : <b class="font-mono">{{ fmtClock(elapsed) }}</b></span>
        <span v-if="scan.status === 'running' || scan.status === 'pending'">
          Temps restant estimé :
          <b v-if="remaining !== null && remaining > 0.5" class="font-mono text-base text-brand-700">{{ fmtClock(remaining) }}</b>
          <b v-else class="text-brand-700">finalisation…</b>
        </span>
      </span>
    </div>
  </div>
</template>
