<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { FolderTree, MapPin, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import FormModal from '@/components/FormModal.vue'
import { siteFields, groupFields } from '@/composables/siteFields'
import { siteStatusLabels, siteLabel } from '@/composables/useIp'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'
import { useModules } from '@/stores/modules'

const auth = useAuth()
const modules = useModules()
const groups = ref<any[]>([])
const sites = ref<any[]>([])
const modal = ref<null | { kind: 'group' | 'site'; row: any | null; defaults?: Record<string, any> }>(null)
const lastRoundBySite = ref<Record<number, any>>({})

function roundStatusLabel(r: any): string {
  if (r.status === 'completed') return 'Faite'
  if (r.status === 'in_progress') return 'En cours'
  return new Date(r.due_date) < new Date() ? 'En retard' : 'À faire'
}

async function load() {
  ;[groups.value, sites.value] = await Promise.all([listAll('site-groups'), listAll('sites')])
  if (modules.rackInspectionEnabled) {
    const rounds = await listAll('rack-inspection-rounds', { sort: '-due_date' }).catch(() => [])
    const map: Record<number, any> = {}
    for (const r of rounds) if (r.status !== 'cancelled' && !map[r.site_id]) map[r.site_id] = r // trié par échéance décroissante : le premier vu par site (hors rondes annulées) est le plus récent
    lastRoundBySite.value = map
  }
}
onMounted(load)

interface Node { type: 'group' | 'site'; depth: number; row: any }
const nodes = computed<Node[]>(() => {
  const out: Node[] = []
  const walk = (parentId: number | null, depth: number, seen: Set<number>) => {
    for (const g of groups.value.filter((x) => (x.parent_id ?? null) === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
      if (seen.has(g.id)) continue
      out.push({ type: 'group', depth, row: g })
      const next = new Set(seen).add(g.id)
      for (const s of sites.value.filter((x) => x.site_group_id === g.id)) out.push({ type: 'site', depth: depth + 1, row: s })
      walk(g.id, depth + 1, next)
    }
  }
  walk(null, 0, new Set())
  for (const s of sites.value.filter((x) => !x.site_group_id)) out.push({ type: 'site', depth: 0, row: s })
  return out
})

const fields = computed(() => (modal.value?.kind === 'group' ? groupFields : siteFields))
const endpoint = computed(() => (modal.value?.kind === 'group' ? 'site-groups' : 'sites'))
const submit = (payload: Record<string, any>) => (modal.value?.row ? api.put(`/${endpoint.value}/${modal.value.row.id}`, payload) : api.post(`/${endpoint.value}`, payload))
function initial() {
  return modal.value?.row ?? { status: 'active', ...(modal.value?.defaults ?? {}) }
}
function saved() {
  modal.value = null
  toast('Enregistré.')
  load()
}
async function remove(n: Node) {
  const label = n.type === 'group' ? 'ce groupe' : 'ce site'
  if (!(await confirmDialog('Supprimer', `Supprimer ${label} (« ${n.row.name} ») ?`))) return
  try {
    await api.del(`/${n.type === 'group' ? 'site-groups' : 'sites'}/${n.row.id}`)
    toast('Supprimé.')
    load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}
</script>

<template>
  <PageHeader title="Sites & groupes de sites" subtitle="Organisation hiérarchique : groupe de sites › site › sous-réseaux et baies">
    <button v-if="auth.can('add', 'site_group')" class="btn-default" @click="modal = { kind: 'group', row: null }"><FolderTree :size="14" /> Nouveau groupe</button>
    <button v-if="auth.can('add', 'site')" class="btn-primary" @click="modal = { kind: 'site', row: null }"><Plus :size="14" /> Nouveau site</button>
  </PageHeader>

  <div class="card">
    <table class="w-full">
      <thead class="border-b border-slate-200 bg-surface">
        <tr><th class="th">Nom</th><th class="th">Statut</th><th class="th">Installation</th><th class="th">Description</th><th v-if="modules.rackInspectionEnabled" class="th">Dernière ronde</th><th class="th w-40" /></tr>
      </thead>
      <tbody class="divide-y divide-slate-100">
        <tr v-for="n in nodes" :key="n.type + n.row.id" class="hover:bg-slate-50" :class="n.type === 'group' ? 'bg-slate-50/60' : ''">
          <td class="td" :style="{ paddingLeft: 12 + n.depth * 22 + 'px' }">
            <span class="inline-flex items-center gap-1.5">
              <FolderTree v-if="n.type === 'group'" :size="14" class="text-amber-500" />
              <MapPin v-else :size="14" class="text-brand-500" />
              <RouterLink v-if="n.type === 'site'" :to="`/sites/${n.row.id}`" class="font-medium text-brand-600 hover:underline">{{ siteLabel(n.row) }}</RouterLink>
              <span v-else class="font-semibold">{{ n.row.name }}</span>
            </span>
          </td>
          <td class="td"><span v-if="n.type === 'site'" class="badge bg-slate-100 text-slate-700">{{ siteStatusLabels[n.row.status] }}</span></td>
          <td class="td">{{ n.type === 'site' ? (n.row.facility ?? '') : '' }}</td>
          <td class="td text-slate-500">{{ n.row.description }}</td>
          <td v-if="modules.rackInspectionEnabled" class="td">
            <template v-if="n.type === 'site'">
              <span v-if="lastRoundBySite[n.row.id]" class="badge bg-slate-100 text-slate-700">{{ roundStatusLabel(lastRoundBySite[n.row.id]) }}</span>
              <span v-else class="text-xs text-slate-400">Aucune</span>
            </template>
          </td>
          <td class="td whitespace-nowrap text-right">
            <button v-if="n.type === 'group' && auth.can('add', 'site')" class="btn-default btn-sm" title="Ajouter un site dans ce groupe" @click="modal = { kind: 'site', row: null, defaults: { site_group_id: n.row.id } }"><Plus :size="12" /> Site</button>
            <button v-if="n.type === 'group' && auth.can('add', 'site_group')" class="btn-default btn-sm ml-1" title="Ajouter un sous-groupe" @click="modal = { kind: 'group', row: null, defaults: { parent_id: n.row.id } }"><Plus :size="12" /> Groupe</button>
            <button v-if="auth.can('change', n.type === 'group' ? 'site_group' : 'site')" class="btn-default btn-sm ml-1" aria-label="Modifier" @click="modal = { kind: n.type, row: n.row }"><Pencil :size="12" /></button>
            <button v-if="auth.can('delete', n.type === 'group' ? 'site_group' : 'site')" class="btn-danger btn-sm ml-1" aria-label="Supprimer" @click="remove(n)"><Trash2 :size="12" /></button>
          </td>
        </tr>
        <tr v-if="!nodes.length"><td :colspan="modules.rackInspectionEnabled ? 6 : 5" class="td py-8 text-center text-slate-400">Aucun site. Commencez par créer un groupe ou un site.</td></tr>
      </tbody>
    </table>
  </div>

  <FormModal v-if="modal" :title="`${modal.row ? 'Modifier' : 'Ajouter'} ${modal.kind === 'group' ? 'un groupe de sites' : 'un site'}`" :fields="fields" :initial="initial()" :submit="submit" @close="modal = null" @saved="saved" />
</template>
