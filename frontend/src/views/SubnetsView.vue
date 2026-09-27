<script setup lang="ts">
import { ref } from 'vue'
import { Plus } from 'lucide-vue-next'
import PageHeader from '@/components/PageHeader.vue'
import SubnetTable from '@/components/SubnetTable.vue'
import { useAuth } from '@/stores/auth'

const auth = useAuth()
const table = ref<InstanceType<typeof SubnetTable> | null>(null)
</script>

<template>
  <PageHeader title="Sous-réseaux" subtitle="Liste IPv4 / IPv6 de tous les sites. Ouvrez un sous-réseau pour gérer ses adresses IP.">
    <button v-if="auth.can('add', 'subnet')" class="btn-add" @click="table?.openCreate()"><Plus :size="14" /> Ajouter un sous-réseau</button>
  </PageHeader>
  <SubnetTable ref="table" />
</template>
