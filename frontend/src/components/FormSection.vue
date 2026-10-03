<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <div class="grid gap-x-6 pb-1 pt-5 sm:grid-cols-[13rem_1fr]">
    <span class="hidden sm:block" />
    <h2 class="text-base font-bold text-slate-800">{{ title }}</h2>
  </div>
</template>
