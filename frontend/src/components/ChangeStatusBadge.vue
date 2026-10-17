<script setup lang="ts">
import { computed } from 'vue'
import { changeStatusInfo, incidentStatusInfo } from '@/composables/exploitation'

const props = defineProps<{ status: string; kind?: 'change' | 'incident' }>()
const info = computed(() => {
  const map: Record<string, { label: string; badge: string }> = props.kind === 'incident' ? incidentStatusInfo : changeStatusInfo
  return map[props.status] ?? { label: props.status, badge: 'bg-slate-100 text-slate-700' }
})
</script>

<template>
  <span class="badge whitespace-nowrap" :class="info.badge">{{ info.label }}</span>
</template>
