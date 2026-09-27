<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ data: any; face: 'front' | 'rear' }>()
const emit = defineEmits<{ pickSlot: [unit: number]; pickDevice: [id: number] }>()

const H = 22
const LABEL = 30
const W = 210

const rack = computed(() => props.data.rack)
const rows = computed<number[]>(() => [...props.data.units].reverse()) // haut -> bas
const rackEnd = computed(() => rack.value.starting_unit + rack.value.u_height)
const yOf = (pos: number, height: number) =>
  rack.value.desc_units ? (pos - rack.value.starting_unit) * H : (rackEnd.value - pos - height) * H

const onFace = computed(() => props.data.devices.filter((d: any) => d.u_height > 0 && d.position !== null && (d.face === props.face || d.is_full_depth)))
const mine = computed(() => onFace.value.filter((d: any) => d.face === props.face))
const shadow = computed(() => onFace.value.filter((d: any) => d.face !== props.face))

const covered = computed(() => {
  const set = new Set<number>()
  for (const d of onFace.value) for (let u = Math.floor(d.position); u < d.position + d.u_height; u++) set.add(u)
  for (const r of props.data.reservations) for (const u of r.units) set.add(u)
  return set
})

function textColor(hex: string) {
  const n = parseInt(hex, 16)
  const l = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)
  return l > 150 ? '#14171c' : '#ffffff'
}
</script>

<template>
  <svg :width="W + LABEL * 2" :height="rows.length * H + 2" role="img" :aria-label="`Élévation ${face === 'front' ? 'avant' : 'arrière'} du rack`" class="max-w-full">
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
      <title>{{ d.name ?? d.model }} (pleine profondeur, face {{ d.face === 'front' ? 'avant' : 'arrière' }})</title>
    </rect>

    <g v-for="d in mine" :key="d.id" class="cursor-pointer" @click="emit('pickDevice', d.id)">
      <rect :x="LABEL + 1" :y="yOf(d.position, d.u_height) + 1" :width="W - 2" :height="d.u_height * H - 1" :fill="'#' + d.role_color" class="stroke-slate-900" stroke-opacity="0.5" rx="2">
        <title>{{ d.name ?? d.model }} — {{ d.manufacturer }} {{ d.model }} ({{ d.u_height }}U)</title>
      </rect>
      <text :x="LABEL + 8" :y="yOf(d.position, d.u_height) + Math.min(d.u_height * H, H) / 2 + 5" font-size="11" font-weight="600" :fill="textColor(d.role_color)">{{ d.name ?? d.model }}</text>
    </g>
  </svg>
</template>
