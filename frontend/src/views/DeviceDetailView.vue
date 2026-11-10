<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ChevronsRight, House, Image as ImageIcon, Trash2, Upload } from 'lucide-vue-next'
import { api, ApiError, uploadFile, type Page } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import FormModal from '@/components/FormModal.vue'
import { deviceFields } from '@/composables/deviceFields'
import { deviceStatusLabels, fmtDate } from '@/composables/useIp'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'
import { useModules } from '@/stores/modules'
import ChangeStatusBadge from '@/components/ChangeStatusBadge.vue'
import { changeTypeLabels, effectiveDate, fmtDateTime } from '@/composables/exploitation'

const snmpLevelLabels: Record<string, string> = { noAuthNoPriv: 'sans authentification', authNoPriv: 'authentification seule', authPriv: 'authentification + chiffrement' }
const props = defineProps<{ id: string }>()
const router = useRouter()
const auth = useAuth()
const device = ref<any>(null)
const tab = ref<'info' | 'images' | 'log' | 'changes'>('info')
const modules = useModules()

async function load() {
  device.value = await api.get(`/devices/${props.id}`)
}
onMounted(load)

const canChange = computed(() => auth.can('change', 'device'))

// ---- Changements réseau (module Exploitation) : historique déclaré des modifications qui ont touché cet équipement
const showChanges = computed(() => modules.enabledModules.exploitation && auth.can('view', 'network_change'))
const changes = ref<any[]>([])
const changesTotal = ref(0)
const changesLoaded = ref(false)
async function openChanges() {
  tab.value = 'changes'
  if (changesLoaded.value) return
  try {
    const res = await api.get<Page<any>>('/network-changes', { device_id: props.id, per_page: 10 })
    changes.value = res.data
    changesTotal.value = res.meta.total
  } catch {
    changes.value = []
  } finally {
    changesLoaded.value = true
  }
}
const canDelete = computed(() => auth.can('delete', 'device'))
const deviceName = computed(() => device.value?.name ?? `Équipement #${props.id}`)

function saved() {
  toast('Enregistré.')
  load()
}
async function removeDevice() {
  if (!(await confirmDialog('Supprimer l’équipement', `Supprimer « ${deviceName.value} » ? Cette action est irréversible.`))) return
  try {
    const rackId = device.value.rack_id
    await api.del(`/devices/${props.id}`)
    toast('Supprimé.')
    router.push(rackId ? `/racks/${rackId}` : '/admin/racks/devices')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}

// ---- images avant / arrière (stockées en base, jamais accessibles sans le droit de voir l'équipement)
const FACES = [
  { key: 'front', label: 'Avant' },
  { key: 'rear', label: 'Arrière' },
] as const
const uploading = ref<Record<string, boolean>>({})
const imgError = ref<Record<string, string>>({})
const frontInput = ref<HTMLInputElement | null>(null)
const rearInput = ref<HTMLInputElement | null>(null)
const inputRef = (face: string) => (face === 'front' ? frontInput : rearInput)
const imageUrl = (face: string) => `/api/devices/${props.id}/image/${face}?v=${device.value?.[`${face}_image`] ?? ''}`

async function onPick(face: string, e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // permet de resélectionner le même fichier ensuite
  if (!file) return
  uploading.value[face] = true
  imgError.value[face] = ''
  try {
    await uploadFile('PUT', `/devices/${props.id}/image/${face}`, file, 'image')
    toast('Image enregistrée.')
    await load()
  } catch (e) {
    imgError.value[face] = e instanceof ApiError ? e.message : 'Envoi impossible.'
  } finally {
    uploading.value[face] = false
  }
}
async function removeImage(face: string, label: string) {
  if (!(await confirmDialog('Retirer l’image', `Retirer l'image ${label.toLowerCase()} ?`))) return
  try {
    await api.del(`/devices/${props.id}/image/${face}`)
    toast('Image retirée.')
    await load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}

// ---- journal des modifications
const logRows = ref<any[]>([])
const logMeta = ref<any>({ current_page: 1, last_page: 1, total: 0 })
async function loadLog(page = 1) {
  const r = await api.get<Page<any>>(`/devices/${props.id}/changelog`, { page, per_page: 25 })
  logRows.value = r.data
  logMeta.value = r.meta
}
function openLog() {
  tab.value = 'log'
  if (!logRows.value.length) loadLog()
}
</script>

<template>
  <template v-if="device">
    <PageHeader :title="deviceName" :subtitle="[device.kind?.name, device.role?.name].filter(Boolean).join(' · ')">
      <template #breadcrumb>
        <nav class="mb-2 flex flex-wrap items-center gap-1.5 text-sm text-slate-500" aria-label="Fil d'Ariane">
          <RouterLink to="/" class="text-slate-600 hover:text-slate-900" aria-label="Accueil"><House :size="16" /></RouterLink>
          <ChevronsRight :size="14" class="text-slate-400" />
          <RouterLink to="/racks" class="hover:text-slate-900 hover:underline">Baies</RouterLink>
          <template v-if="device.site">
            <ChevronsRight :size="14" class="text-slate-400" />
            <RouterLink :to="{ name: 'racks', query: { site_id: device.site_id } }" class="hover:text-slate-900 hover:underline">{{ device.site.name }}</RouterLink>
          </template>
          <template v-if="device.rack">
            <ChevronsRight :size="14" class="text-slate-400" />
            <RouterLink :to="`/racks/${device.rack.id}`" class="hover:text-slate-900 hover:underline">{{ device.rack.name }}</RouterLink>
          </template>
          <ChevronsRight :size="14" class="text-slate-400" />
          <span class="text-slate-700">{{ deviceName }}</span>
        </nav>
      </template>
      <span class="badge bg-slate-200 text-slate-700">{{ deviceStatusLabels[device.status] ?? device.status }}</span>
      <button v-if="canDelete" class="btn-danger" @click="removeDevice"><Trash2 :size="14" /> Supprimer</button>
    </PageHeader>

    <div class="mb-3 flex gap-1 border-b border-slate-200">
      <button class="-mb-px border-b-2 px-4 py-2 text-sm font-medium" :class="tab === 'info' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'" @click="tab = 'info'">Informations</button>
      <button class="-mb-px border-b-2 px-4 py-2 text-sm font-medium" :class="tab === 'images' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'" @click="tab = 'images'">Images</button>
      <button v-if="showChanges" class="-mb-px border-b-2 px-4 py-2 text-sm font-medium" :class="tab === 'changes' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'" @click="openChanges">Changements réseau</button>
      <button class="-mb-px border-b-2 px-4 py-2 text-sm font-medium" :class="tab === 'log' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'" @click="openLog">Journal des modifications</button>
    </div>

    <!-- ---- Informations : formulaire complet si modifiable, sinon simple consultation -->
    <div v-show="tab === 'info'" class="card p-4">
      <FormModal
        v-if="canChange"
        inline
        title=""
        :fields="deviceFields"
        :initial="device"
        :submit="(p) => api.put(`/devices/${props.id}`, p)"
        submit-label="Enregistrer les modifications"
        @saved="saved"
      />
      <dl v-else class="grid grid-cols-1 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
        <dt class="text-slate-500">Statut</dt><dd>{{ deviceStatusLabels[device.status] ?? device.status }}</dd>
        <dt class="text-slate-500">Hauteur</dt>
        <dd>{{ device.u_height }} U<span v-if="device.is_full_depth" class="text-slate-400"> · pleine profondeur</span></dd>
        <dt class="text-slate-500">Type d'équipement</dt><dd>{{ device.kind?.name ?? '—' }}</dd>
        <dt class="text-slate-500">Fabricant</dt><dd>{{ device.manufacturer?.name ?? '—' }}</dd>
        <dt class="text-slate-500">Rôle</dt><dd>{{ device.role?.name ?? '—' }}</dd>
        <dt class="text-slate-500">Site</dt><dd>{{ device.site?.name ?? '—' }}</dd>
        <dt class="text-slate-500">Baie</dt>
        <dd>
          <RouterLink v-if="device.rack" :to="`/racks/${device.rack.id}`" class="text-brand-600 hover:underline">{{ device.rack.name }}</RouterLink>
          <span v-if="device.rack && device.position !== null"> · U{{ device.position }} {{ device.face === 'rear' ? '(arrière)' : '(avant)' }}</span>
          <span v-if="!device.rack">—</span>
        </dd>
        <dt class="text-slate-500">N° de série</dt><dd>{{ device.serial ?? '—' }}</dd>
        <dt class="text-slate-500">Étiquette</dt><dd>{{ device.asset_tag ?? '—' }}</dd>
        <dt class="text-slate-500">IP de gestion</dt><dd>{{ device.management_ip ?? '—' }}</dd>
        <dt class="text-slate-500">SNMP</dt><dd>{{ device.snmp_version === '3' ? `v3 · ${device.snmp_v3_username ?? '—'} · ${snmpLevelLabels[device.snmp_v3_level] ?? '—'}${device.snmp_v3_level && device.snmp_v3_level !== 'noAuthNoPriv' ? ` (${String(device.snmp_v3_auth_protocol).toUpperCase()}${device.snmp_v3_level === 'authPriv' ? ' / ' + String(device.snmp_v3_priv_protocol).toUpperCase() : ''})` : ''}` : device.snmp_version ? `v${device.snmp_version} (communauté ${device.has_snmp_community ? 'configurée' : 'non configurée'})` : '—' }}</dd>
        <dt class="text-slate-500">Description</dt><dd>{{ device.description ?? '—' }}</dd>
      </dl>
    </div>

    <!-- ---- Images avant / arrière -->
    <div v-show="tab === 'images'" class="grid gap-4 sm:grid-cols-2">
      <div v-for="f in FACES" :key="f.key" class="card p-4">
        <h3 class="mb-2 font-semibold">{{ f.label }}</h3>
        <div class="mb-3 flex aspect-video items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
          <img v-if="device[`${f.key}_image`]" :src="imageUrl(f.key)" :alt="`Photo ${f.label.toLowerCase()} de ${deviceName}`" class="h-full w-full object-contain" />
          <span v-else class="flex flex-col items-center gap-1 text-slate-400"><ImageIcon :size="28" /><span class="text-xs">Aucune image</span></span>
        </div>
        <div v-if="canChange" class="flex items-center gap-2">
          <input :ref="(el) => (inputRef(f.key).value = el as HTMLInputElement)" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="onPick(f.key, $event)" />
          <button type="button" class="btn-default btn-sm" :disabled="uploading[f.key]" @click="inputRef(f.key).value?.click()">
            <Upload :size="12" /> {{ device[`${f.key}_image`] ? 'Remplacer' : 'Ajouter une image' }}
          </button>
          <button v-if="device[`${f.key}_image`]" type="button" class="btn-danger btn-sm" :disabled="uploading[f.key]" @click="removeImage(f.key, f.label)"><Trash2 :size="12" /> Retirer</button>
        </div>
        <p v-if="imgError[f.key]" class="mt-2 text-xs text-red-600">{{ imgError[f.key] }}</p>
        <p class="mt-2 text-xs text-slate-400">PNG, JPEG ou WEBP, 5 Mo maximum.</p>
      </div>
    </div>

    <!-- ---- Changements réseau (registre déclaratif du module Exploitation) -->
    <div v-if="showChanges" v-show="tab === 'changes'" class="card">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
        <p class="text-sm text-slate-500">{{ changesTotal }} changement(s) déclaré(s) sur cet équipement.</p>
        <div class="flex gap-2">
          <RouterLink :to="`/exploitation/changes?device_id=${id}`" class="btn-default btn-sm">Voir dans le journal</RouterLink>
          <RouterLink v-if="auth.can('add', 'network_change')" :to="`/exploitation/changes/new?device=${id}`" class="btn-add btn-sm">Déclarer un changement</RouterLink>
        </div>
      </div>
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface"><tr><th class="th">Référence</th><th class="th">Date</th><th class="th">Changement</th><th class="th">Type</th><th class="th">Statut</th></tr></thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="c in changes" :key="c.id" class="hover:bg-slate-50">
            <td class="td whitespace-nowrap font-mono text-xs"><RouterLink :to="`/exploitation/changes/${c.id}`" class="text-brand-700 hover:underline">{{ c.reference }}</RouterLink></td>
            <td class="td whitespace-nowrap text-slate-600">{{ fmtDateTime(effectiveDate(c)) }}</td>
            <td class="td"><RouterLink :to="`/exploitation/changes/${c.id}`" class="font-medium text-slate-900 hover:underline">{{ c.title }}</RouterLink></td>
            <td class="td whitespace-nowrap text-slate-600">{{ changeTypeLabels[c.type] ?? c.type }}</td>
            <td class="td"><ChangeStatusBadge :status="c.status" /></td>
          </tr>
          <tr v-if="!changes.length"><td colspan="5" class="td py-8 text-center text-slate-400">Aucun changement déclaré sur cet équipement.</td></tr>
        </tbody>
      </table>
    </div>

    <!-- ---- Journal des modifications -->
    <div v-show="tab === 'log'" class="card">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface"><tr><th class="th">Date</th><th class="th">Utilisateur</th><th class="th">Action</th><th class="th">Détails</th></tr></thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="l in logRows" :key="l.id">
            <td class="td whitespace-nowrap">{{ fmtDate(l.created_at) }}</td>
            <td class="td">{{ l.user ?? '—' }}</td>
            <td class="td"><span class="badge bg-slate-100 text-slate-700">{{ l.action }}</span></td>
            <td class="td max-w-md truncate font-mono text-xs text-slate-500" :title="JSON.stringify(l.changes)">{{ l.changes ? JSON.stringify(l.changes) : '' }}</td>
          </tr>
          <tr v-if="!logRows.length"><td colspan="4" class="td py-8 text-center text-slate-400">Aucune modification enregistrée.</td></tr>
        </tbody>
      </table>
      <div v-if="logMeta.last_page > 1" class="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-sm text-slate-500">
        <span>{{ logMeta.total }} entrées</span>
        <div class="flex gap-2">
          <button class="btn-default btn-sm" :disabled="logMeta.current_page <= 1" @click="loadLog(logMeta.current_page - 1)">Précédent</button>
          <span class="py-1">{{ logMeta.current_page }} / {{ logMeta.last_page }}</span>
          <button class="btn-default btn-sm" :disabled="logMeta.current_page >= logMeta.last_page" @click="loadLog(logMeta.current_page + 1)">Suivant</button>
        </div>
      </div>
    </div>
  </template>
</template>
