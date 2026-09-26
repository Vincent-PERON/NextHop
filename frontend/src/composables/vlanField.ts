import type { Field } from '@/components/FormModal.vue'

export const vlanLabel = (v?: { vid: number; name: string } | null) => (v ? `${v.vid} - ${v.name}` : '')

/** Liste déroulante des VLAN définis dans le dashboard admin. */
export const vlanField: Field = {
  key: 'vlan_id',
  label: 'VLAN',
  type: 'select',
  optionsFrom: { resource: 'vlans', label: (r) => vlanLabel(r) },
  help: 'Les VLAN se gèrent dans Administration › Dashboard admin.',
}
