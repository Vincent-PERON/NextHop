<script setup lang="ts">
// Logo NextHop « Le prompt » : deux chevrons (>>) et un point, suivi du mot-symbole en police mono.
// Un seul dessin pour tous les thèmes : l'encre et le vert s'adaptent (encre graphite / crème, vert plus soutenu en clair).
withDefaults(defineProps<{ size?: number; wordmark?: boolean }>(), { size: 32, wordmark: true })
</script>

<template>
  <span class="inline-flex items-center gap-2.5 text-slate-900" :role="wordmark ? undefined : 'img'" :aria-label="wordmark ? undefined : 'NextHop'">
    <svg :width="size" :height="size" viewBox="0 0 120 120" fill="none" aria-hidden="true" class="shrink-0">
      <polyline points="20,30 50,60 20,90" stroke="currentColor" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />
      <g class="text-brand-500 dark:text-brand-400">
        <polyline points="56,30 86,60 56,90" stroke="currentColor" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="106" cy="60" r="7" fill="currentColor" />
      </g>
    </svg>
    <span v-if="wordmark" class="font-mono leading-none tracking-tight" :style="{ fontSize: Math.round(size * 0.66) + 'px' }"
      >next<span class="font-semibold text-brand-500 dark:text-brand-400">hop</span></span
    >
  </span>
</template>
