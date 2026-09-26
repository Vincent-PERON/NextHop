<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import SubnetTable from '@/components/SubnetTable.vue'
</script>

<template>
  <PageHeader title="Sous-réseaux" subtitle="Liste IPv4 / IPv6 de tous les sites. Ouvrez un sous-réseau pour gérer ses adresses IP." />
  <SubnetTable />
</template>
