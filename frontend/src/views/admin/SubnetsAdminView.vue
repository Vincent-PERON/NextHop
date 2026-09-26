<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import SubnetTable from '@/components/SubnetTable.vue'
</script>

<template>
  <PageHeader title="Sous-réseaux" subtitle="Création des sous-réseaux (aucun chevauchement autorisé). La gestion des adresses IP se fait depuis l'application : ouvrez un sous-réseau." />
  <SubnetTable creatable />
</template>
