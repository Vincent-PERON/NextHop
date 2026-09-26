<script setup lang="ts">
// Ligne de formulaire « libellé à gauche, champ à droite » (comme dans NetBox) ; empilée sur mobile.
defineProps<{ label?: string; forId?: string; required?: boolean; help?: string; error?: string }>()
</script>

<template>
  <div class="grid items-start gap-1 py-2 sm:grid-cols-[13rem_1fr] sm:gap-x-6">
    <label v-if="label" :for="forId" class="pt-2 text-[0.95rem] text-slate-700 sm:text-right" :class="required ? 'font-bold' : 'font-medium'">
      {{ label }}<span v-if="required" class="text-red-500" aria-hidden="true"> *</span>
    </label>
    <span v-else class="hidden sm:block" />
    <div class="min-w-0">
      <slot />
      <p v-if="help" class="mt-1 text-sm text-slate-500">{{ help }}</p>
      <p v-if="error" class="mt-1 text-sm text-red-600" role="alert">{{ error }}</p>
    </div>
  </div>
</template>
