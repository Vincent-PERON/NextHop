<script setup lang="ts">
import { computed, ref } from 'vue'
import PageHeader from '@/components/PageHeader.vue'
import { calcSubnet, subnetMaskTable } from '@/composables/subnetCalc'

const input = ref('192.168.1.10/24')
const result = computed(() => calcSubnet(input.value))
const invalid = computed(() => input.value.trim() !== '' && !result.value)
const maskTable = subnetMaskTable(8)

const rows = computed(() =>
  !result.value
    ? []
    : [
        { label: 'Adresse IP', value: result.value.ip },
        { label: 'Préfixe (CIDR)', value: `/${result.value.prefix}` },
        { label: 'Masque', value: result.value.netmask },
        { label: 'Masque générique (wildcard)', value: result.value.wildcard },
        { label: 'Adresse réseau', value: result.value.network },
        { label: 'Adresse de diffusion', value: result.value.broadcast },
        { label: 'Première adresse utilisable', value: result.value.firstHost },
        { label: 'Dernière adresse utilisable', value: result.value.lastHost },
        { label: 'Hôtes utilisables', value: result.value.usableHosts.toLocaleString('fr-FR') },
        { label: 'Adresses totales', value: result.value.totalAddresses.toLocaleString('fr-FR') },
        { label: 'Classe historique', value: result.value.ipClass },
      ]
)
</script>

<template>
  <PageHeader title="Calculateur de masque réseau" subtitle="Adresse réseau, diffusion, plage utilisable et masque, à partir d'une adresse IPv4 (calcul local, sans appel serveur)." />

  <div class="card p-4 sm:px-6 lg:px-8">
    <label class="label" for="calc-input">Adresse IP / CIDR</label>
    <input id="calc-input" v-model="input" class="input font-mono" placeholder="192.168.1.10/24" autocomplete="off" spellcheck="false" />
    <p class="mt-1 text-xs text-slate-400">Formats acceptés : 192.168.1.10/24 · 192.168.1.10/255.255.255.0 · 192.168.1.10 255.255.255.0</p>
    <p v-if="invalid" class="mt-2 text-sm text-red-600">Entrée invalide.</p>
  </div>

  <div v-if="rows.length" class="card mt-4 p-4 sm:px-6 lg:px-8">
    <dl class="grid grid-cols-1 gap-y-2 text-sm">
      <div v-for="r in rows" :key="r.label" class="flex items-baseline justify-between gap-4 border-b border-slate-100 pb-1.5">
        <dt class="text-slate-500">{{ r.label }}</dt>
        <dd class="font-mono">{{ r.value }}</dd>
      </div>
    </dl>
  </div>

  <div class="card mt-4">
    <h2 class="border-b border-slate-200 px-4 py-2 font-semibold sm:px-6 lg:px-8">Tableau des masques de sous-réseau</h2>
    <div class="max-h-[28rem] overflow-y-auto">
      <table class="w-full">
        <thead class="sticky top-0 border-b border-slate-200 bg-slate-50">
          <tr><th class="th">CIDR</th><th class="th">Masque</th><th class="th">Masque générique</th><th class="th">Adresses</th><th class="th">Hôtes utilisables</th></tr>
        </thead>
        <tbody class="divide-y divide-slate-100 font-mono text-sm">
          <tr v-for="r in maskTable" :key="r.prefix" :class="result?.prefix === r.prefix ? 'bg-brand-50' : ''">
            <td class="td">/{{ r.prefix }}</td>
            <td class="td">{{ r.netmask }}</td>
            <td class="td text-slate-500">{{ r.wildcard }}</td>
            <td class="td">{{ r.totalAddresses.toLocaleString('fr-FR') }}</td>
            <td class="td">{{ r.usableHosts.toLocaleString('fr-FR') }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
