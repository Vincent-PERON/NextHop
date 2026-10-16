<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { Camera, ChevronLeft, Trash2 } from 'lucide-vue-next'
import { addPhotoLocal, getCachedRound, removePhotoLocal, updateEntryLocal } from '@/offline/rounds'
import { getPhotoBlob } from '@/offline/db'
import { refreshPendingOpsCount } from '@/offline/state'
import type { CachedRound } from '@/offline/db'
import { toast } from '@/composables/useUi'

const props = defineProps<{ roundId: string; entryId: string }>()
const router = useRouter()
const round = ref<CachedRound | null>(null)
const thumbs = ref<Record<string, string>>({})

const entry = computed(() => round.value?.entries.find((e) => e.id === Number(props.entryId)) ?? null)

async function loadThumbs() {
  if (!entry.value) return
  for (const p of entry.value.photos) {
    if (thumbs.value[p.client_uuid]) continue
    const stored = await getPhotoBlob(p.client_uuid)
    if (stored) thumbs.value[p.client_uuid] = URL.createObjectURL(stored.blob)
  }
}
async function load() {
  round.value = (await getCachedRound(Number(props.roundId))) ?? null
  await loadThumbs()
}
onMounted(load)
onUnmounted(() => {
  for (const url of Object.values(thumbs.value)) URL.revokeObjectURL(url)
})

async function toggle(itemId: number, value: boolean) {
  if (!round.value || !entry.value) return
  const values = { ...entry.value.checklist_values, [itemId]: value }
  await updateEntryLocal(round.value, entry.value.id, { checklist_values: values })
  await refreshPendingOpsCount()
}

let commentTimer: ReturnType<typeof setTimeout>
function onComment(value: string) {
  if (!round.value || !entry.value) return
  clearTimeout(commentTimer)
  const r = round.value
  const e = entry.value
  commentTimer = setTimeout(async () => {
    await updateEntryLocal(r, e.id, { comment: value || null })
    await refreshPendingOpsCount()
  }, 500)
}

async function onPhoto(evt: Event) {
  const input = evt.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !round.value || !entry.value) return
  if (!['image/png', 'image/jpeg'].includes(file.type)) {
    toast('Seules les photos PNG ou JPEG sont acceptées.', 'error')
    return
  }
  const clientUuid = await addPhotoLocal(round.value, entry.value.id, file)
  thumbs.value[clientUuid] = URL.createObjectURL(file)
  await refreshPendingOpsCount()
}

async function removePhoto(clientUuid: string) {
  if (!round.value || !entry.value) return
  await removePhotoLocal(round.value, entry.value.id, clientUuid)
  if (thumbs.value[clientUuid]) {
    URL.revokeObjectURL(thumbs.value[clientUuid])
    delete thumbs.value[clientUuid]
  }
  await refreshPendingOpsCount()
}

const requiredMissing = computed(() => {
  if (!round.value || !entry.value) return []
  return round.value.checklist_items.filter((i) => i.required && entry.value!.checklist_values[i.id] !== true)
})
const canFinish = computed(() => requiredMissing.value.length === 0 && (entry.value?.photos.length ?? 0) > 0)

async function finishEntry() {
  if (!round.value || !entry.value || !canFinish.value) return
  await updateEntryLocal(round.value, entry.value.id, { status: 'done' })
  await refreshPendingOpsCount()
  toast('Baie marquée comme faite.')
  router.push(`/ronde/${round.value.id}`)
}
</script>

<template>
  <template v-if="round && entry">
    <RouterLink :to="`/ronde/${round.id}`" class="mb-3 inline-flex items-center gap-1 text-sm text-brand-600 hover:underline"><ChevronLeft :size="16" /> Retour à la ronde</RouterLink>
    <h1 class="mb-1 text-lg font-bold">{{ round.site_name }} &gt; {{ entry.rack.name }}</h1>
    <p class="mb-4 text-sm text-slate-500">{{ entry.rack.location }}</p>

    <ul class="mb-4 space-y-2">
      <li v-for="item in round.checklist_items" :key="item.id" class="card p-3">
        <label class="flex items-start gap-3">
          <input type="checkbox" class="mt-0.5 h-4 w-4" :checked="entry.checklist_values[item.id] === true" @change="toggle(item.id, ($event.target as HTMLInputElement).checked)" />
          <span>
            <span class="font-medium">{{ item.label }}</span><span v-if="item.required" class="text-red-500"> *</span>
            <p v-if="item.description" class="text-xs text-slate-500">{{ item.description }}</p>
          </span>
        </label>
      </li>
    </ul>

    <label class="label" for="comment">Commentaire (facultatif)</label>
    <textarea id="comment" class="input mb-4" rows="3" :value="entry.comment ?? ''" @input="onComment(($event.target as HTMLTextAreaElement).value)" />

    <h2 class="mb-2 text-sm font-semibold text-slate-600">Photos <span class="text-red-500">*</span> (au moins une — plusieurs recommandées pour les baies 42U)</h2>
    <div class="mb-3 flex flex-wrap gap-2">
      <div v-for="p in entry.photos" :key="p.client_uuid" class="relative h-20 w-20 overflow-hidden rounded-lg border border-slate-200">
        <img v-if="thumbs[p.client_uuid]" :src="thumbs[p.client_uuid]" class="h-full w-full object-cover" alt="" />
        <img v-else-if="p.id > 0" :src="`/api/rack-inspection-rounds/${round.id}/photos/${p.id}`" class="h-full w-full object-cover" alt="" />
        <button type="button" class="absolute right-0.5 top-0.5 rounded bg-black/60 p-1 text-white" aria-label="Supprimer la photo" @click="removePhoto(p.client_uuid)"><Trash2 :size="12" /></button>
      </div>
      <label class="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 text-slate-400">
        <Camera :size="20" /><span class="text-xs">Ajouter</span>
        <input type="file" accept="image/png,image/jpeg" capture="environment" class="hidden" @change="onPhoto" />
      </label>
    </div>

    <p v-if="requiredMissing.length" class="mb-3 text-sm text-amber-700">Items restants : {{ requiredMissing.map((i) => i.label).join(', ') }}</p>
    <button class="btn-primary w-full justify-center" :disabled="!canFinish" @click="finishEntry">Terminer cette baie</button>
  </template>
</template>
