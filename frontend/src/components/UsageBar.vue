<script setup lang="ts">
import { barColor } from '@/composables/useIp'
defineProps<{ percent: number; label?: string }>()
</script>

<template>
  <div class="flex items-center gap-2">
    <div class="h-2 w-full min-w-16 overflow-hidden rounded bg-slate-200" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
      <div class="h-full" :class="barColor(percent)" :style="{ width: Math.max(percent, percent > 0 ? 2 : 0) + '%' }" />
    </div>
    <span class="w-24 whitespace-nowrap text-xs text-slate-500">{{ label ?? percent.toFixed(1) + ' %' }}</span>
  </div>
</template>
