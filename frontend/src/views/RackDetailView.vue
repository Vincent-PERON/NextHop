<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ChevronsRight, Download, House, MapPin, Trash2 } from 'lucide-vue-next'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import RackElevation from '@/components/RackElevation.vue'
import RackExportModal from '@/components/RackExportModal.vue'
import RackPhotos from '@/components/RackPhotos.vue'
import FormModal from '@/components/FormModal.vue'
import { deviceFields } from '@/composables/deviceFields'
import { rackStatusLabels, deviceStatusLabels } from '@/composables/useIp'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'

const props = defineProps<{ id: string }>()
const router = useRouter()
const auth = useAuth()
const data = ref<any>(null)
const addDevice = ref<null | Record<string, any>>(null)
const exporting = ref(false)
const resUnits = ref('')
const resDesc = ref('')
const canMoveDevice = computed(() => auth.can('change', 'device'))

// ---- mode d'affichage des équipements dans l'élévation (préférence mémorisée sur cet appareil)
type DisplayMode = 'both' | 'image' | 'label'
const displayModes: { value: DisplayMode; label: string }[] = [
  { value: 'both', label: 'Image + étiquette' },
  { value: 'image', label: 'Image seule' },
  { value: 'label', label: 'Étiquette seule' },
]
const displayMode = ref<DisplayMode>('both')
try {
  const saved = localStorage.getItem('nexthop-rack-display')
  if (saved === 'both' || saved === 'image' || saved === 'label') displayMode.value = saved
} catch {
  // stockage local indisponible (navigation privée…) : on reste sur le réglage par défaut
}
watch(displayMode, (v) => {
  try {
    localStorage.setItem('nexthop-rack-display', v)
  } catch {
    // idem : tant pis, la préférence ne sera simplement pas mémorisée
  }
})

async function load() {
  data.value = await api.get(`/racks/${props.id}/elevation`)
}
onMounted(load)
watch(() => props.id, load)

const rack = computed(() => data.value?.rack)
const placed = computed(() => (data.value?.devices ?? []).filter((d: any) => d.position !== null).sort((a: any, b: any) => b.position - a.position))
const usedU = computed(() => placed.value.reduce((s: number, d: any) => s + d.u_height, 0))

function pickSlot(face: 'front' | 'rear', unit: number) {
  if (!auth.can('add', 'device')) return
  addDevice.value = { site_id: rack.value.site_id, rack_id: rack.value.id, position: unit, face, status: 'active' }
}
function pickDevice(id: number) {
  router.push(`/devices/${id}`)
}
async function moveDevice(payload: { id: number; position: number }, face: 'front' | 'rear') {
  try {
    await api.put(`/devices/${payload.id}/move`, { position: payload.position, face })
    toast('Équipement déplacé.')
    load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Déplacement impossible.', 'error')
  }
}

function parseUnits(input: string): number[] | null {
  const out = new Set<number>()
  for (const part of input.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/)
    if (!m) return null
    const a = Number(m[1]), b = Number(m[2] ?? m[1])
    if (b < a || b - a > 100) return null
    for (let u = a; u <= b; u++) out.add(u)
  }
  return out.size ? [...out] : null
}
async function reserve() {
  const units = parseUnits(resUnits.value)
  if (!units) return toast('Format attendu : 10-12, 20', 'error')
  try {
    await api.post(`/racks/${props.id}/reservations`, { units, description: resDesc.value })
    resUnits.value = resDesc.value = ''
    toast('Réservation ajoutée.')
    load()
  } catch (e) {
    toast(e instanceof ApiError ? (e.fieldErrors.description ?? e.message) : 'Erreur.', 'error')
  }
}
async function unreserve(id: number) {
  if (!(await confirmDialog('Supprimer la réservation', 'Libérer ces unités ?'))) return
  await api.del(`/rack-reservations/${id}`)
  load()
}
async function removeRack() {
  if (!(await confirmDialog('Supprimer la baie', `Supprimer « ${rack.value.name} » ?`))) return
  try {
    await api.del(`/racks/${props.id}`)
    toast('Baie supprimée.')
    router.push('/racks')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}
const saved = () => { addDevice.value = null; toast('Enregistré.'); load() }
</script>

<template>
  <template v-if="data">
    <PageHeader :title="rack.name" :subtitle="`${rack.u_height} U · ${rack.width}″`">
      <template #breadcrumb>
        <nav class="mb-2 flex items-center gap-1.5 text-sm text-slate-500" aria-label="Fil d'Ariane">
          <RouterLink to="/" class="text-slate-600 hover:text-slate-900" aria-label="Accueil"><House :size="16" /></RouterLink>
          <ChevronsRight :size="14" class="text-slate-400" />
          <RouterLink to="/racks" class="hover:text-slate-900 hover:underline">Baies</RouterLink>
          <ChevronsRight :size="14" class="text-slate-400" />
          <RouterLink :to="{ name: 'racks', query: { site_id: rack.site_id } }" class="hover:text-slate-900 hover:underline">{{ rack.site.name }}</RouterLink>
          <ChevronsRight :size="14" class="text-slate-400" />
          <span class="text-slate-700">{{ rack.name }}</span>
        </nav>
      </template>
      <template #title-suffix>
        <span v-if="rack.location" class="badge bg-slate-100 text-slate-700"><MapPin :size="12" class="mr-1" />{{ rack.location }}</span>
      </template>
      <span class="badge bg-slate-200 text-slate-700">{{ rackStatusLabels[rack.status] }}</span>
      <span v-if="rack.role" class="badge text-white" :style="{ background: '#' + rack.role.color }">{{ rack.role.name }}</span>
      <button class="btn-default" @click="exporting = true"><Download :size="14" /> Exporter</button>
      <RouterLink class="btn-default" to="/racks">Liste des baies</RouterLink>
      <button v-if="auth.can('delete', 'rack')" class="btn-danger" @click="removeRack"><Trash2 :size="14" /> Supprimer</button>
    </PageHeader>

    <div class="grid gap-5 xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,22rem)]">
      <div class="card p-4">
        <p class="mb-3 text-xs text-slate-500">Cliquez sur une unité libre pour y ajouter un équipement.<span v-if="canMoveDevice"> Glissez un équipement pour le repositionner.</span> Zones hachurées : unités réservées ; pointillés : équipement pleine profondeur de l'autre face.</p>
        <div class="flex flex-wrap gap-6">
          <div>
            <h3 class="mb-1 text-center text-sm font-semibold">Avant</h3>
            <RackElevation :data="data" face="front" :display-mode="displayMode" :can-move="canMoveDevice" @pick-slot="(u) => pickSlot('front', u)" @pick-device="pickDevice" @move-device="(p) => moveDevice(p, 'front')" />
          </div>
          <div>
            <h3 class="mb-1 text-center text-sm font-semibold">Arrière</h3>
            <RackElevation :data="data" face="rear" :display-mode="displayMode" :can-move="canMoveDevice" @pick-slot="(u) => pickSlot('rear', u)" @pick-device="pickDevice" @move-device="(p) => moveDevice(p, 'rear')" />
          </div>
        </div>
      </div>

      <div class="space-y-5">
        <div class="card p-4 text-sm">
          <h3 class="mb-2 font-semibold">Informations</h3>
          <dl class="grid grid-cols-[10rem_1fr] gap-y-1">
            <dt class="text-slate-500">Occupation</dt><dd>{{ usedU }} / {{ rack.u_height }} U</dd>
            <dt class="text-slate-500">ID installation</dt><dd>{{ rack.facility_id ?? '—' }}</dd>
            <dt class="text-slate-500">N° de série</dt><dd>{{ rack.serial ?? '—' }}</dd>
            <dt class="text-slate-500">Étiquette</dt><dd>{{ rack.asset_tag ?? '—' }}</dd>
            <dt class="text-slate-500">Numérotation</dt><dd>À partir de {{ rack.starting_unit }} {{ rack.desc_units ? '(décroissante)' : '' }}</dd>
            <dt class="text-slate-500">Poids</dt><dd>{{ rack.weight ?? '—' }} {{ rack.weight ? rack.weight_unit : '' }}<span v-if="rack.max_weight"> / max {{ rack.max_weight }} {{ rack.weight_unit }}</span></dd>
          </dl>
          <p v-if="rack.comments" class="mt-2 text-slate-600">{{ rack.comments }}</p>
        </div>

        <div class="card p-4">
          <h3 class="mb-2 font-semibold">Affichage des équipements</h3>
          <div class="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs" role="radiogroup" aria-label="Affichage des équipements">
            <button
              v-for="m in displayModes"
              :key="m.value"
              type="button"
              class="px-2 py-1"
              :class="displayMode === m.value ? 'bg-brand-600 text-white' : 'bg-surface hover:bg-slate-50'"
              :aria-pressed="displayMode === m.value"
              @click="displayMode = m.value"
            >{{ m.label }}</button>
          </div>
        </div>

        <div class="card">
          <h3 class="border-b border-slate-200 px-4 py-2 font-semibold">Équipements ({{ data.devices.length }})</h3>
          <table class="w-full">
            <tbody class="divide-y divide-slate-100">
              <tr v-for="d in data.devices" :key="d.id" class="cursor-pointer hover:bg-slate-50" tabindex="0" role="link" @click="pickDevice(d.id)" @keydown.enter="pickDevice(d.id)">
                <td class="td"><span class="mr-2 inline-block h-3 w-3 rounded-sm" :style="{ background: '#' + d.role_color }" />{{ d.name ?? d.kind }}</td>
                <td class="td text-slate-500">{{ [d.manufacturer, d.kind].filter(Boolean).join(' · ') }}</td>
                <td class="td">{{ d.position !== null ? `U${d.position} · ${d.u_height}U · ${d.face === 'rear' ? 'arrière' : 'avant'}` : '0U' }}</td>
                <td class="td text-slate-500">{{ deviceStatusLabels[d.status] }}</td>
              </tr>
              <tr v-if="!data.devices.length"><td class="td py-6 text-center text-slate-400">Baie vide.</td></tr>
            </tbody>
          </table>
        </div>

        <div class="card">
          <h3 class="border-b border-slate-200 px-4 py-2 font-semibold">Réservations d'unités</h3>
          <ul class="divide-y divide-slate-100">
            <li v-for="r in data.reservations" :key="r.id" class="flex items-center justify-between px-4 py-2 text-sm">
              <span><b>U{{ r.units.join(', ') }}</b> — {{ r.description }} <span class="text-slate-400">({{ r.user }})</span></span>
              <button v-if="auth.can('delete', 'rack_reservation')" class="btn-danger btn-sm" aria-label="Supprimer la réservation" @click="unreserve(r.id)"><Trash2 :size="12" /></button>
            </li>
          </ul>
          <form v-if="auth.can('add', 'rack_reservation')" class="flex flex-wrap items-end gap-2 border-t border-slate-200 p-3" @submit.prevent="reserve">
            <div><label class="label" for="ru">Unités</label><input id="ru" v-model="resUnits" class="input w-36" placeholder="10-12, 20" required /></div>
            <div class="min-w-48 flex-1"><label class="label" for="rd">Description</label><input id="rd" v-model="resDesc" class="input" maxlength="200" required /></div>
            <button class="btn-primary">Réserver</button>
          </form>
        </div>
      </div>

      <div class="space-y-5">
        <RackPhotos :rack-id="rack.id" />
      </div>
    </div>

    <FormModal v-if="addDevice" title="Ajouter un équipement" :fields="deviceFields" :initial="addDevice" :submit="(p) => api.post('/devices', p)" @close="addDevice = null" @saved="saved" />
    <RackExportModal v-if="exporting" :data="data" :display-mode="displayMode" @close="exporting = false" />
  </template>
</template>
