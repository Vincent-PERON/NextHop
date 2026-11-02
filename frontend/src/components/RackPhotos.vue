<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Camera, ChevronLeft, ChevronRight, Maximize2, Plus, Trash2, X } from 'lucide-vue-next'
import { api, ApiError, uploadFile } from '@/api/client'
import { fmtDate } from '@/composables/useIp'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'
import { useModules } from '@/stores/modules'

interface Photo { id: number; taken_at?: string | null; created_at?: string | null; size: number }
interface RoundInfo { id: number; label: string; due_date: string; photo_count: number }
type Source = 'own' | 'round'

const props = defineProps<{ rackId: number | string }>()
const auth = useAuth()
const modules = useModules()

const loaded = ref(false)
const own = ref<Photo[]>([])
const round = ref<RoundInfo | null>(null)
const rounds = ref<RoundInfo[]>([])
const roundPhotos = ref<Photo[]>([])
const source = ref<Source>('own')
const index = ref(0)
const lightbox = ref(false)
const uploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const canEdit = computed(() => auth.can('change', 'rack'))
const hasRounds = computed(() => modules.rackInspectionEnabled && rounds.value.length > 0)
const photos = computed(() => (source.value === 'own' ? own.value : roundPhotos.value))
const current = computed(() => photos.value[index.value] ?? null)
const url = (p: Photo) => (source.value === 'own' ? `/api/racks/${props.rackId}/photos/${p.id}` : `/api/racks/${props.rackId}/round-photos/${p.id}`)
const fmtDay = (s?: string | null) => (s ? new Date(s).toLocaleDateString('fr-FR') : '—')

async function loadOwn() {
  own.value = await api.get<Photo[]>(`/racks/${props.rackId}/photos`).catch(() => [])
}
async function loadRound(roundId?: number) {
  if (!modules.rackInspectionEnabled) return
  try {
    const r = await api.get<any>(`/racks/${props.rackId}/round-photos`, roundId ? { round_id: roundId } : undefined)
    round.value = r.round
    rounds.value = r.rounds
    roundPhotos.value = r.photos
  } catch {
    round.value = null
    rounds.value = []
    roundPhotos.value = []
  }
}
async function load() {
  await Promise.all([loadOwn(), loadRound()])
  // La photo de la dernière ronde est la plus utile : elle passe en premier quand elle existe.
  source.value = roundPhotos.value.length ? 'round' : 'own'
  index.value = 0
  loaded.value = true
}
onMounted(load)
watch(() => props.rackId, load)
watch(source, () => (index.value = 0))

async function changeRound(id: number) {
  await loadRound(id)
  index.value = 0
}

async function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  if (!files.length) return
  uploading.value = true
  let sent = 0
  try {
    for (const f of files) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
        toast(`« ${f.name} » : format non supporté (PNG, JPEG ou WEBP).`, 'error')
        continue
      }
      if (f.size > 5 * 1024 * 1024) {
        toast(`« ${f.name} » dépasse 5 Mo.`, 'error')
        continue
      }
      await uploadFile('POST', `/racks/${props.rackId}/photos`, f, 'images')
      sent++
    }
  } catch (err) {
    toast(err instanceof ApiError ? err.message : "Échec de l'envoi.", 'error')
  } finally {
    uploading.value = false
  }
  if (sent) {
    toast(sent > 1 ? `${sent} photos ajoutées.` : 'Photo ajoutée.')
    await loadOwn()
    source.value = 'own'
    index.value = own.value.length - 1
  }
}

async function removeCurrent() {
  const p = current.value
  if (!p || source.value !== 'own') return
  if (!(await confirmDialog('Supprimer la photo', 'Supprimer cette photo de la baie ?'))) return
  try {
    await api.del(`/racks/${props.rackId}/photos/${p.id}`)
    toast('Photo supprimée.')
    await loadOwn()
    index.value = Math.min(index.value, Math.max(own.value.length - 1, 0))
    lightbox.value = false
  } catch (err) {
    toast(err instanceof ApiError ? err.message : 'Suppression impossible.', 'error')
  }
}

const step = (d: number) => {
  if (photos.value.length) index.value = (index.value + d + photos.value.length) % photos.value.length
}
function onKey(e: KeyboardEvent) {
  if (!lightbox.value) return
  if (e.key === 'Escape') lightbox.value = false
  else if (e.key === 'ArrowLeft') step(-1)
  else if (e.key === 'ArrowRight') step(1)
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const stamp = computed(() => {
  const p = current.value
  const d = p?.taken_at ?? p?.created_at
  return d ? fmtDate(d) : ''
})
</script>

<template>
  <section v-if="loaded && (canEdit || own.length || hasRounds)" class="card overflow-hidden" aria-labelledby="rack-photos-title">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2">
      <h3 id="rack-photos-title" class="flex items-center gap-2 font-semibold"><Camera :size="16" class="text-slate-400" /> Photos de la baie</h3>
      <div v-if="canEdit" class="flex items-center gap-2">
        <input ref="fileInput" type="file" multiple accept="image/png,image/jpeg,image/webp" class="hidden" @change="onPick" />
        <button type="button" class="btn-default btn-sm" :disabled="uploading" @click="fileInput?.click()"><Plus :size="12" /> {{ uploading ? 'Envoi…' : 'Ajouter des photos' }}</button>
      </div>
    </div>

    <div v-if="hasRounds" class="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2">
      <div class="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs" role="radiogroup" aria-label="Source des photos">
        <button type="button" class="px-2 py-1" :class="source === 'round' ? 'bg-brand-600 text-white' : 'bg-surface hover:bg-slate-50'" :aria-pressed="source === 'round'" @click="source = 'round'">Dernière ronde ({{ roundPhotos.length }})</button>
        <button type="button" class="px-2 py-1" :class="source === 'own' ? 'bg-brand-600 text-white' : 'bg-surface hover:bg-slate-50'" :aria-pressed="source === 'own'" @click="source = 'own'">Ajoutées ({{ own.length }})</button>
      </div>
      <template v-if="source === 'round' && round">
        <label v-if="rounds.length > 1" class="sr-only" for="rack-photo-round">Ronde</label>
        <select v-if="rounds.length > 1" id="rack-photo-round" class="input w-auto py-1 text-xs" :value="round.id" @change="changeRound(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="r in rounds" :key="r.id" :value="r.id">{{ r.label }} · {{ fmtDay(r.due_date) }} ({{ r.photo_count }})</option>
        </select>
        <span v-else class="text-xs text-slate-500">{{ round.label }} · {{ fmtDay(round.due_date) }}</span>
      </template>
    </div>

    <div v-if="current" class="p-3">
      <div class="group relative overflow-hidden rounded-lg bg-slate-900">
        <button type="button" class="block w-full cursor-zoom-in" aria-label="Agrandir la photo" @click="lightbox = true">
          <img :key="source + current.id" :src="url(current)" :alt="`Photo ${index + 1} sur ${photos.length} de la baie`" class="mx-auto aspect-[4/3] w-full object-contain" loading="lazy" />
        </button>
        <template v-if="photos.length > 1">
          <button type="button" class="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white opacity-0 transition hover:bg-black/70 focus:opacity-100 group-hover:opacity-100" aria-label="Photo précédente" @click="step(-1)"><ChevronLeft :size="18" /></button>
          <button type="button" class="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white opacity-0 transition hover:bg-black/70 focus:opacity-100 group-hover:opacity-100" aria-label="Photo suivante" @click="step(1)"><ChevronRight :size="18" /></button>
        </template>
        <span class="absolute bottom-2 left-2 rounded bg-black/55 px-2 py-0.5 text-xs text-white">{{ index + 1 }} / {{ photos.length }}<template v-if="stamp"> · {{ stamp }}</template></span>
        <div class="absolute right-2 top-2 flex gap-1 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
          <button v-if="source === 'own' && canEdit" type="button" class="rounded-full bg-black/50 p-1.5 text-white hover:bg-red-600" aria-label="Supprimer la photo" @click="removeCurrent"><Trash2 :size="14" /></button>
          <button type="button" class="rounded-full bg-black/50 p-1.5 text-white hover:bg-black/70" aria-label="Plein écran" @click="lightbox = true"><Maximize2 :size="14" /></button>
        </div>
      </div>

      <div v-if="photos.length > 1" class="mt-2 flex gap-2 overflow-x-auto pb-1" role="list">
        <button
          v-for="(p, i) in photos"
          :key="source + p.id"
          type="button"
          role="listitem"
          class="h-14 w-20 shrink-0 overflow-hidden rounded-md border-2 transition"
          :class="i === index ? 'border-brand-500' : 'border-transparent opacity-70 hover:opacity-100'"
          :aria-label="`Photo ${i + 1}`"
          :aria-current="i === index"
          @click="index = i"
        ><img :src="url(p)" alt="" class="h-full w-full object-cover" loading="lazy" /></button>
      </div>
    </div>
    <div v-else class="px-4 py-6 text-center text-sm text-slate-400">
      <template v-if="source === 'round'">Aucune photo dans cette ronde.</template>
      <template v-else>Aucune photo pour cette baie.<span v-if="canEdit"> Utilisez « Ajouter des photos ».</span></template>
    </div>

    <Teleport to="body">
      <div v-if="lightbox && current" class="fixed inset-0 z-50 flex items-center justify-center bg-black/90" role="dialog" aria-modal="true" aria-label="Photo de la baie" @click.self="lightbox = false">
        <img :src="url(current)" :alt="`Photo ${index + 1} sur ${photos.length}`" class="max-h-[90vh] max-w-[92vw] object-contain" />
        <button type="button" class="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Fermer" @click="lightbox = false"><X :size="20" /></button>
        <template v-if="photos.length > 1">
          <button type="button" class="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Photo précédente" @click="step(-1)"><ChevronLeft :size="24" /></button>
          <button type="button" class="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Photo suivante" @click="step(1)"><ChevronRight :size="24" /></button>
        </template>
        <span class="absolute bottom-4 left-1/2 -translate-x-1/2 rounded bg-black/60 px-3 py-1 text-sm text-white">{{ index + 1 }} / {{ photos.length }}<template v-if="source === 'round' && round"> · {{ round.label }}</template></span>
      </div>
    </Teleport>
  </section>
</template>
