<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { Trash2 } from 'lucide-vue-next'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import RackElevation from '@/components/RackElevation.vue'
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
const editDevice = ref<any>(null)
const resUnits = ref('')
const resDesc = ref('')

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
async function pickDevice(id: number) {
  if (!auth.can('change', 'device')) return
  editDevice.value = await api.get(`/devices/${id}`)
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
  if (!(await confirmDialog('Supprimer le rack', `Supprimer « ${rack.value.name} » ?`))) return
  try {
    await api.del(`/racks/${props.id}`)
    toast('Rack supprimé.')
    router.push('/racks')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}
const saved = () => { addDevice.value = null; editDevice.value = null; toast('Enregistré.'); load() }
</script>

<template>
  <template v-if="data">
    <PageHeader :title="rack.name" :subtitle="`${rack.site.name} · ${rack.u_height} U · ${rack.width}″`">
      <span class="badge bg-slate-200 text-slate-700">{{ rackStatusLabels[rack.status] }}</span>
      <span v-if="rack.role" class="badge text-white" :style="{ background: '#' + rack.role.color }">{{ rack.role.name }}</span>
      <RouterLink class="btn-default" to="/racks">Liste des racks</RouterLink>
      <button v-if="auth.can('delete', 'rack')" class="btn-danger" @click="removeRack"><Trash2 :size="14" /> Supprimer</button>
    </PageHeader>

    <div class="grid gap-5 xl:grid-cols-[auto_1fr]">
      <div class="card p-4">
        <p class="mb-3 text-xs text-slate-500">Cliquez sur une unité libre pour y ajouter un équipement. Zones hachurées : unités réservées ; pointillés : équipement pleine profondeur de l'autre face.</p>
        <div class="flex flex-wrap gap-6">
          <div><h3 class="mb-1 text-center text-sm font-semibold">Avant</h3><RackElevation :data="data" face="front" @pick-slot="(u) => pickSlot('front', u)" @pick-device="pickDevice" /></div>
          <div><h3 class="mb-1 text-center text-sm font-semibold">Arrière</h3><RackElevation :data="data" face="rear" @pick-slot="(u) => pickSlot('rear', u)" @pick-device="pickDevice" /></div>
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

        <div class="card">
          <h3 class="border-b border-slate-200 px-4 py-2 font-semibold">Équipements ({{ data.devices.length }})</h3>
          <table class="w-full">
            <tbody class="divide-y divide-slate-100">
              <tr v-for="d in data.devices" :key="d.id" class="cursor-pointer hover:bg-slate-50" @click="pickDevice(d.id)">
                <td class="td"><span class="mr-2 inline-block h-3 w-3 rounded-sm" :style="{ background: '#' + d.role_color }" />{{ d.name ?? d.model }}</td>
                <td class="td text-slate-500">{{ d.manufacturer }} {{ d.model }}</td>
                <td class="td">{{ d.position !== null ? `U${d.position} · ${d.u_height}U · ${d.face === 'rear' ? 'arrière' : 'avant'}` : '0U' }}</td>
                <td class="td text-slate-500">{{ deviceStatusLabels[d.status] }}</td>
              </tr>
              <tr v-if="!data.devices.length"><td class="td py-6 text-center text-slate-400">Rack vide.</td></tr>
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
    </div>

    <FormModal v-if="addDevice" title="Ajouter un équipement" :fields="deviceFields" :initial="addDevice" :submit="(p) => api.post('/devices', p)" @close="addDevice = null" @saved="saved" />
    <FormModal v-if="editDevice" title="Modifier l'équipement" :fields="deviceFields" :initial="editDevice" :submit="(p) => api.put(`/devices/${editDevice.id}`, p)" @close="editDevice = null" @saved="saved" />
  </template>
</template>
