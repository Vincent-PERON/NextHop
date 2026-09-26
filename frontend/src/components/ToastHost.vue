<script setup lang="ts">
import { toasts, confirmState } from '@/composables/useUi'
function answer(v: boolean) {
  confirmState.value?.resolve(v)
  confirmState.value = null
}
</script>

<template>
  <div class="fixed right-4 top-16 z-[70] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
    <div
      v-for="t in toasts"
      :key="t.id"
      class="rounded border px-3 py-2 text-sm shadow"
      :class="t.kind === 'error' ? 'border-red-300 bg-red-50 text-red-800' : 'border-green-300 bg-green-50 text-green-800'"
    >
      {{ t.text }}
    </div>
  </div>

  <div v-if="confirmState" class="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
    <div class="card w-full max-w-md p-5">
      <h3 class="mb-2 text-base font-semibold">{{ confirmState.title }}</h3>
      <p class="mb-5 text-sm text-slate-600">{{ confirmState.message }}</p>
      <div class="flex justify-end gap-2">
        <button class="btn-default" @click="answer(false)">Annuler</button>
        <button :class="confirmState.danger ? 'btn-danger' : 'btn-primary'" @click="answer(true)">Confirmer</button>
      </div>
    </div>
  </div>
</template>
