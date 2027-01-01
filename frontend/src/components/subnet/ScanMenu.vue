<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Activity, History, Radar, Settings, X } from 'lucide-vue-next'
import type { ScanType } from '@/composables/useScan'

const props = defineProps<{ busy: boolean; ipv6: boolean; canAdd: boolean; canAdvanced: boolean }>()
const emit = defineEmits<{ start: [type: ScanType, autoApply?: boolean]; history: [] }>()

const open = ref(false)
const choosing = ref(false)
const method = ref<ScanType>('ping')
const autoApply = ref(false)
const root = ref<HTMLElement | null>(null)

const allMethods: { key: ScanType; label: string; help: string; advanced?: boolean }[] = [
  { key: 'ping_snmp', advanced: true, label: 'Ping + ARP SNMP (recommandé si le VLAN est routé)', help: "Ping de chaque adresse depuis le serveur, puis lecture de la table ARP de l'équipement de découverte (pare-feu ou cœur qui porte l'interface VLAN) : MAC de tous les hôtes, y compris ceux qui ne répondent pas au ping." },
  { key: 'ping', label: 'Ping (ICMP)', help: 'Envoie un ping à chaque adresse du sous-réseau.' },
  { key: 'nmap', advanced: true, label: 'Nmap', help: 'Balayage nmap -sn (nmap doit être installé sur le serveur).' },
  { key: 'snmp', advanced: true, label: 'SNMP (table ARP)', help: "Lit seulement la table ARP de l'équipement de découverte (ne voit que les hôtes qu'il a contactés récemment)." },
]

/** Ping ICMP : droit « scan ». nmap / SNMP : droit « scans avancés » (ils peuvent charger le réseau). */
const methods = computed(() => allMethods.filter((m) => !m.advanced || props.canAdvanced))

function outside(e: MouseEvent) {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}
onMounted(() => document.addEventListener('click', outside))
onBeforeUnmount(() => document.removeEventListener('click', outside))

function pick(t: ScanType) {
  open.value = false
  emit('start', t)
}
function launchDiscovery() {
  choosing.value = false
  emit('start', method.value, props.canAdd && autoApply.value)
}
</script>

<template>
  <div ref="root" class="relative" @keydown.esc="open = false">
    <button class="btn-default" aria-haspopup="menu" :aria-expanded="open" title="Scans" @click="open = !open">
      <Settings :size="16" :class="busy ? 'animate-spin' : ''" /><span class="sr-only">Scans</span>
    </button>
    <div v-if="open" class="absolute right-0 z-30 mt-1 w-80 rounded-md border border-slate-200 bg-surface py-1 shadow-lg" role="menu">
      <p v-if="ipv6" class="px-3 py-2 text-sm text-slate-500">Les scans ne sont pas disponibles pour les sous-réseaux IPv6.</p>
      <template v-else>
        <button class="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-50" role="menuitem" :disabled="busy" @click="pick('status')">
          <Activity :size="18" class="mt-0.5 shrink-0 text-green-600" />
          <span><span class="block text-sm font-medium">Scan d'état</span><span class="block text-xs text-slate-500">Teste par ping si les équipements enregistrés répondent.</span></span>
        </button>
        <button class="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-50" role="menuitem" :disabled="busy" @click="open = false; choosing = true">
          <Radar :size="18" class="mt-0.5 shrink-0 text-brand-600" />
          <span><span class="block text-sm font-medium">Scan de découverte…</span><span class="block text-xs text-slate-500">Recherche de nouveaux hôtes dans le sous-réseau.</span></span>
        </button>
      </template>
      <div class="my-1 border-t border-slate-100" />
      <button class="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50" role="menuitem" @click="open = false; emit('history')">
        <History :size="18" class="shrink-0 text-slate-500" /> Historique des scans
      </button>
    </div>

    <div v-if="choosing" class="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 p-4 pt-24" role="dialog" aria-modal="true" @keydown.esc="choosing = false">
      <div class="card w-full max-w-md">
        <div class="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 class="text-sm font-semibold">Scan de découverte</h2>
          <button class="text-slate-400 hover:text-slate-700" aria-label="Fermer" @click="choosing = false"><X :size="18" /></button>
        </div>
        <div class="space-y-2 p-5">
          <label v-for="m in methods" :key="m.key" class="flex cursor-pointer items-start gap-3 rounded border p-3 hover:bg-slate-50" :class="method === m.key ? 'border-brand-500 bg-brand-50' : 'border-slate-200'">
            <input v-model="method" type="radio" name="method" :value="m.key" class="mt-1" />
            <span><span class="block text-sm font-medium">{{ m.label }}</span><span class="block text-xs text-slate-500">{{ m.help }}</span></span>
          </label>
          <label v-if="canAdd" class="flex cursor-pointer items-start gap-3 rounded border p-3 hover:bg-slate-50" :class="autoApply ? 'border-green-500 bg-green-50' : 'border-slate-200'">
            <input v-model="autoApply" type="checkbox" class="mt-1" />
            <span>
              <span class="block text-sm font-medium">Ajouter automatiquement les hôtes détectés</span>
              <span class="block text-xs text-slate-500">Enregistre à la fin du scan les adresses IP, MAC et noms d'hôte trouvés, et complète les MAC / noms manquants des adresses existantes (une valeur déjà saisie n'est jamais remplacée).</span>
            </span>
          </label>
          <p v-else class="pt-1 text-xs text-slate-400">Les hôtes détectés pourront ensuite être importés comme adresses IP.</p>
          <p class="pt-1 text-xs text-slate-400">La MAC n'est connue que pour les hôtes du même réseau local que le serveur (ou via SNMP). Le nom provient du DNS inverse.</p>
        </div>
        <div class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button class="btn-default" @click="choosing = false">Annuler</button>
          <button class="btn-primary" @click="launchDiscovery"><Radar :size="14" /> Lancer la découverte</button>
        </div>
      </div>
    </div>
  </div>
</template>
