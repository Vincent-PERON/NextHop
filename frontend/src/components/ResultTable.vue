<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Search } from 'lucide-vue-next'

export interface Column { key: string; label: string; text?: (row: any) => string }
export interface Group { key: string | number; label: string; to?: string }

// Tableau de résultats : filtre local, pagination, regroupement facultatif (ex. adresses par sous-réseau).
const props = withDefaults(defineProps<{ title: string; columns: Column[]; rows: any[]; pageSize?: number; group?: (row: any) => Group; truncated?: boolean; limit?: number }>(), { pageSize: 25 })

const filter = ref('')
const page = ref(1)
const cellText = (r: any, c: Column) => (c.text ? c.text(r) : String(r[c.key] ?? ''))

const filtered = computed(() => {
  const f = filter.value.trim().toLowerCase()
  if (!f) return props.rows
  return props.rows.filter((r) => props.columns.some((c) => cellText(r, c).toLowerCase().includes(f)))
})
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / props.pageSize)))
const shown = computed(() => filtered.value.slice((page.value - 1) * props.pageSize, page.value * props.pageSize))
const from = computed(() => (filtered.value.length ? (page.value - 1) * props.pageSize + 1 : 0))
const to = computed(() => Math.min(page.value * props.pageSize, filtered.value.length))

// lignes affichées + en-têtes de groupe intercalés
const display = computed(() => {
  const out: ({ kind: 'group'; group: Group } | { kind: 'row'; row: any })[] = []
  let last: string | number | null = null
  for (const r of shown.value) {
    if (props.group) {
      const g = props.group(r)
      if (g.key !== last) {
        out.push({ kind: 'group', group: g })
        last = g.key
      }
    }
    out.push({ kind: 'row', row: r })
  }
  return out
})

watch(filter, () => (page.value = 1))
watch(() => props.rows, () => (page.value = 1))
</script>

<template>
  <section class="mb-8" :aria-label="title">
    <h2 class="mb-2 border-b border-slate-200 pb-2 text-xl font-bold text-slate-800">{{ title }} <span class="text-base font-normal text-slate-500">({{ rows.length }})</span></h2>
    <p v-if="truncated" class="mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
      Résultats limités aux {{ limit }} premiers : affinez la recherche pour voir la suite.
    </p>
    <div class="card">
      <div class="flex items-center justify-end border-b border-slate-200 p-3">
        <div class="relative">
          <Search :size="14" class="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
          <input v-model="filter" class="input w-56 pl-8" placeholder="Filtrer ces résultats…" :aria-label="`Filtrer : ${title}`" />
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full">
          <thead class="border-b border-slate-200 bg-slate-50">
            <tr><th v-for="c in columns" :key="c.key" class="th">{{ c.label }}</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <template v-for="(item, i) in display" :key="i">
              <tr v-if="item.kind === 'group'" class="bg-slate-50/70">
                <td :colspan="columns.length" class="px-4 py-2 text-sm font-semibold text-slate-800">
                  <RouterLink v-if="item.group.to" :to="item.group.to" class="hover:underline">{{ item.group.label }}</RouterLink>
                  <template v-else>{{ item.group.label }}</template>
                </td>
              </tr>
              <tr v-else class="hover:bg-slate-50">
                <td v-for="c in columns" :key="c.key" class="td">
                  <slot :name="'cell-' + c.key" :row="item.row">{{ cellText(item.row, c) || '—' }}</slot>
                </td>
              </tr>
            </template>
            <tr v-if="!filtered.length"><td :colspan="columns.length" class="td py-6 text-center text-slate-400">Aucune ligne ne correspond au filtre.</td></tr>
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2 text-sm text-slate-500">
        <span>Affichage de {{ from }} à {{ to }} sur {{ filtered.length }} ligne{{ filtered.length > 1 ? 's' : '' }}</span>
        <div v-if="pages > 1" class="flex items-center gap-2">
          <button class="btn-default btn-sm" :disabled="page <= 1" @click="page--">Précédent</button>
          <span>{{ page }} / {{ pages }}</span>
          <button class="btn-default btn-sm" :disabled="page >= pages" @click="page++">Suivant</button>
        </div>
      </div>
    </div>
  </section>
</template>
