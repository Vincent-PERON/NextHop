<script setup lang="ts">
import { computed, ref } from 'vue'
import { RACK_H as H, RACK_LABEL as LABEL, RACK_W as W, rackRows, rackEndOf, yOf as yOfShared, onFaceDevices, coveredUnits, textColorOn } from '@/composables/rackLayout'

const props = withDefaults(defineProps<{ data: any; face: 'front' | 'rear'; displayMode?: 'both' | 'image' | 'label'; canMove?: boolean }>(), {
  displayMode: 'both',
  canMove: false,
})
const emit = defineEmits<{ pickSlot: [unit: number]; pickDevice: [id: number]; moveDevice: [payload: { id: number; position: number }] }>()

const svgEl = ref<SVGSVGElement | null>(null)
const rack = computed(() => props.data.rack)
const rows = computed<number[]>(() => rackRows(props.data))
const rackEnd = computed(() => rackEndOf(rack.value))
const yOf = (pos: number, height: number) => yOfShared(rack.value, pos, height)

const onFace = computed(() => onFaceDevices(props.data, props.face))
const mine = computed(() => onFace.value.filter((d: any) => d.face === props.face))
const shadow = computed(() => onFace.value.filter((d: any) => d.face !== props.face))

const covered = computed(() => coveredUnits(props.data, props.face))

const textColor = textColorOn

// ---- affichage image / étiquette (par équipement, selon le mode choisi et la présence d'une image pour cette face)
const hasImage = (d: any) => !!d[`${props.face}_image`]
const showImage = (d: any) => props.displayMode !== 'label' && hasImage(d)
const showLabel = (d: any) => props.displayMode !== 'image' || !hasImage(d)
const imgUrl = (d: any) => `/api/devices/${d.id}/image/${props.face}?v=${d[`${props.face}_image`] ?? ''}`

// ---- glisser-déposer (repositionnement au sein de la même face ; changer de face se fait depuis la fiche équipement)
let dragStartY = 0
let didDrag = false
const draggedId = ref<number | null>(null)
const draggedHeight = ref(0)
const dragTargetPos = ref<number | null>(null)
const dragValid = ref(false)

function clampPos(pos: number, height: number) {
  const min = rack.value.starting_unit
  const max = rackEnd.value - height
  return Math.min(Math.max(Math.round(pos), min), max)
}
function unitFromClientY(clientY: number, height: number) {
  const rect = svgEl.value!.getBoundingClientRect()
  const y = clientY - rect.top
  return rack.value.desc_units ? y / H + rack.value.starting_unit : rackEnd.value - height - y / H
}
function isFree(pos: number, d: any) {
  for (let u = pos; u < pos + d.u_height; u++) if (u < rack.value.starting_unit || u >= rackEnd.value) return false
  const occupied = new Set<number>()
  for (const other of onFace.value) {
    if (other.id === d.id) continue
    for (let u = Math.floor(other.position); u < other.position + other.u_height; u++) occupied.add(u)
  }
  for (const r of props.data.reservations) for (const u of r.units) occupied.add(u)
  for (let u = pos; u < pos + d.u_height; u++) if (occupied.has(u)) return false
  return true
}

function onDragStart(d: any, e: MouseEvent) {
  if (!props.canMove || e.button !== 0) return
  e.preventDefault()
  dragStartY = e.clientY
  didDrag = false
  const onMove = (ev: MouseEvent) => {
    if (!didDrag && Math.abs(ev.clientY - dragStartY) > 4) didDrag = true
    if (!didDrag) return
    draggedId.value = d.id
    draggedHeight.value = d.u_height
    const pos = clampPos(unitFromClientY(ev.clientY, d.u_height), d.u_height)
    dragTargetPos.value = pos
    dragValid.value = isFree(pos, d)
  }
  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    if (didDrag && dragTargetPos.value != null && dragValid.value && dragTargetPos.value !== d.position) {
      emit('moveDevice', { id: d.id, position: dragTargetPos.value })
    }
    draggedId.value = null
    dragTargetPos.value = null
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}
function onDeviceClick(d: any) {
  if (didDrag) {
    didDrag = false
    return
  }
  emit('pickDevice', d.id)
}
</script>

<template>
  <svg ref="svgEl" :width="W + LABEL * 2" :height="rows.length * H + 2" role="img" :aria-label="`Élévation ${face === 'front' ? 'avant' : 'arrière'} de la baie`" class="max-w-full select-none">
    <defs>
      <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="fill-amber-100" /><line x1="0" y1="0" x2="0" y2="6" class="stroke-amber-500" stroke-width="2" /></pattern>
    </defs>
    <rect :x="LABEL" y="0" :width="W" :height="rows.length * H + 2" class="fill-slate-100 stroke-slate-600" stroke-width="2" />
    <g v-for="(u, i) in rows" :key="u">
      <rect :x="LABEL" :y="i * H + 1" :width="W" :height="H" class="stroke-slate-200" :class="covered.has(u) ? 'fill-surface' : 'fill-surface cursor-pointer hover:fill-brand-50'" @click="!covered.has(u) && emit('pickSlot', u)" />
      <text :x="LABEL - 6" :y="i * H + H / 2 + 5" text-anchor="end" font-size="10" class="fill-slate-500">{{ u }}</text>
      <text :x="LABEL + W + 6" :y="i * H + H / 2 + 5" font-size="10" class="fill-slate-500">{{ u }}</text>
    </g>

    <g v-for="r in data.reservations" :key="'r' + r.id">
      <rect v-for="u in r.units" :key="u" :x="LABEL + 1" :y="yOf(u, 1) + 1" :width="W - 2" :height="H - 1" fill="url(#hatch)" class="stroke-amber-500"><title>Réservé : {{ r.description }}</title></rect>
    </g>

    <rect v-for="d in shadow" :key="'s' + d.id" :x="LABEL + 1" :y="yOf(d.position, d.u_height) + 1" :width="W - 2" :height="d.u_height * H - 1" class="fill-slate-200 stroke-slate-400" stroke-dasharray="4 3" opacity="0.9">
      <title>{{ d.name ?? d.kind }} (pleine profondeur, face {{ d.face === 'front' ? 'avant' : 'arrière' }})</title>
    </rect>
    <image
      v-for="d in shadow.filter(showImage)"
      :key="'si' + d.id"
      :href="imgUrl(d)"
      :x="LABEL + 1"
      :y="yOf(d.position, d.u_height) + 1"
      :width="W - 2"
      :height="d.u_height * H - 1"
      preserveAspectRatio="xMidYMid slice"
      class="pointer-events-none"
    />

    <g
      v-for="d in mine"
      :key="d.id"
      :class="canMove ? 'cursor-grab' : 'cursor-pointer'"
      :opacity="draggedId === d.id ? 0.35 : 1"
      @mousedown="onDragStart(d, $event)"
      @click="onDeviceClick(d)"
    >
      <rect :x="LABEL + 1" :y="yOf(d.position, d.u_height) + 1" :width="W - 2" :height="d.u_height * H - 1" :fill="'#' + d.role_color" class="stroke-slate-900" stroke-opacity="0.5" rx="2">
        <title>{{ d.name ?? d.kind }} — {{ [d.manufacturer, d.kind].filter(Boolean).join(' · ') }} ({{ d.u_height }}U)</title>
      </rect>
      <image
        v-if="showImage(d)"
        :href="imgUrl(d)"
        :x="LABEL + 1"
        :y="yOf(d.position, d.u_height) + 1"
        :width="W - 2"
        :height="d.u_height * H - 1"
        preserveAspectRatio="xMidYMid slice"
      />
      <text
        v-if="showLabel(d)"
        :x="LABEL + W / 2"
        :y="yOf(d.position, d.u_height) + Math.min(d.u_height * H, H) / 2 + 5"
        text-anchor="middle"
        font-size="11"
        font-weight="600"
        :fill="showImage(d) ? '#ffffff' : textColor(d.role_color)"
        paint-order="stroke"
        :stroke="showImage(d) ? 'rgba(15,23,42,0.75)' : 'none'"
        :stroke-width="showImage(d) ? 3 : 0"
        stroke-linejoin="round"
      >{{ d.name ?? d.kind }}</text>
    </g>

    <!-- aperçu du déplacement en cours -->
    <rect
      v-if="draggedId !== null && dragTargetPos !== null"
      :x="LABEL + 1"
      :y="yOf(dragTargetPos, draggedHeight) + 1"
      :width="W - 2"
      :height="draggedHeight * H - 1"
      fill="none"
      stroke-width="2"
      stroke-dasharray="4 3"
      :class="dragValid ? 'stroke-emerald-500' : 'stroke-red-500'"
      class="pointer-events-none"
    />
  </svg>
</template>
