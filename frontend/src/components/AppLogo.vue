<script setup lang="ts">
// Logo NextHop : trois nœuds reliés (teal) suivis du mot-symbole « NextHop » en gras.
// `onDark` : posé sur la barre latérale (toujours sombre) → texte blanc et teal clair ; sinon encre du thème et teal d'action.
withDefaults(defineProps<{ size?: number; wordmark?: boolean; onDark?: boolean }>(), { size: 32, wordmark: true, onDark: false })
</script>

<template>
  <span
    class="inline-flex items-center gap-2.5"
    :class="onDark ? 'text-white' : 'text-slate-900'"
    :role="wordmark ? undefined : 'img'"
    :aria-label="wordmark ? undefined : 'NextHop'"
  >
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class="shrink-0"
      :class="onDark ? 'text-brand-400' : 'text-brand-600'"
    >
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
    <span v-if="wordmark" class="font-bold leading-none tracking-tight" :style="{ fontSize: Math.round(size * 0.68) + 'px' }">NextHop</span>
  </span>
</template>
