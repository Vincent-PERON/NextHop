<script setup lang="ts">
import { ref } from 'vue'
import { StickyNote } from 'lucide-vue-next'

defineProps<{ note: string }>()
const open = ref(false)
</script>

<template>
  <span class="relative inline-flex">
    <button
      type="button"
      class="text-slate-400 hover:text-brand-500"
      aria-label="Note"
      @mouseenter="open = true"
      @mouseleave="open = false"
      @focus="open = true"
      @blur="open = false"
    >
      <StickyNote :size="14" />
    </button>
    <div
      v-if="open"
      class="absolute left-1/2 top-full z-10 mt-1 w-max max-w-64 -translate-x-1/2 whitespace-pre-line rounded border border-slate-200 bg-white p-2 text-xs text-slate-700 shadow-lg"
      role="tooltip"
    >
      {{ note }}
    </div>
  </span>
</template>
