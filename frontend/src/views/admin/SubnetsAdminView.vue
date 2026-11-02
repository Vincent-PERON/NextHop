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
  <PageHeader title="Sous-réseaux" subtitle="Création des sous-réseaux (aucun chevauchement autorisé). La gestion des adresses IP se fait depuis l'application : ouvrez un sous-réseau.">
    <button v-if="auth.can('add', 'subnet')" class="btn-add" @click="table?.openCreate()"><Plus :size="14" /> Ajouter un sous-réseau</button>
  </PageHeader>
  <SubnetTable ref="table" manage />
</template>
