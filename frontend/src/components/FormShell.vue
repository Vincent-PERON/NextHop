<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'

defineProps<{ title: string; subtitle?: string; submitLabel: string; busy?: boolean; error?: string }>()
const emit = defineEmits<{ submit: []; cancel: [] }>()
</script>

<template>
  <PageHeader :title="title" :subtitle="subtitle" />
  <form class="card px-4 pb-4 pt-3 md:px-8" novalidate @submit.prevent="emit('submit')">
    <p v-if="error" class="my-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ error }}</p>
    <slot />
    <div class="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
      <button type="button" class="btn-default" @click="emit('cancel')">Annuler</button>
      <button type="submit" class="btn-primary" :disabled="busy">{{ busy ? 'Enregistrement…' : submitLabel }}</button>
    </div>
  </form>
</template>
