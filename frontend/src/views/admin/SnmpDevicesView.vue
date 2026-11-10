<script setup lang="ts">
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import type { Field } from '@/components/FormModal.vue'

const v12 = (f: Record<string, any>) => f.snmp_version === '1' || f.snmp_version === '2c'
const v3 = (f: Record<string, any>) => f.snmp_version === '3'
const withAuth = (f: Record<string, any>) => v3(f) && (f.snmp_v3_level === 'authNoPriv' || f.snmp_v3_level === 'authPriv')
const withPriv = (f: Record<string, any>) => v3(f) && f.snmp_v3_level === 'authPriv'

const fields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'host', label: 'Adresse IP', required: true, maxlength: 45, help: "Adresse interrogée en SNMP (port 161) pour lire la table ARP." },
  { key: 'snmp_version', label: 'Version SNMP', type: 'select', required: true, options: [{ value: '1', label: 'v1' }, { value: '2c', label: 'v2c' }, { value: '3', label: 'v3 (authentifié, recommandé)' }] },
  { key: 'snmp_community', label: 'Communauté SNMP', type: 'password', writeOnly: true, maxlength: 128, showIf: v12, help: 'Stockée chiffrée, jamais réaffichée. SNMP v1/v2c circule en clair sur le réseau.' },
  { key: 'snmp_v3_username', label: 'Utilisateur SNMP v3', maxlength: 64, showIf: v3 },
  { key: 'snmp_v3_level', label: 'Niveau de sécurité', type: 'select', showIf: v3, options: [
    { value: 'noAuthNoPriv', label: 'Sans authentification ni chiffrement' }, { value: 'authNoPriv', label: 'Authentification seule' }, { value: 'authPriv', label: 'Authentification + chiffrement' } ] },
  { key: 'snmp_v3_auth_protocol', label: "Protocole d'authentification", type: 'select', showIf: withAuth,
    options: ['md5', 'sha', 'sha224', 'sha256', 'sha384', 'sha512'].map((v) => ({ value: v, label: v.toUpperCase() })), help: 'MD5 et SHA-1 sont considérés comme faibles : préférez SHA-256 ou plus si l’équipement le permet.' },
  { key: 'snmp_v3_auth_key', label: "Clé d'authentification", type: 'password', writeOnly: true, maxlength: 128, showIf: withAuth, help: '8 caractères minimum. Stockée chiffrée, jamais réaffichée.' },
  { key: 'snmp_v3_priv_protocol', label: 'Protocole de chiffrement', type: 'select', showIf: withPriv,
    options: [{ value: 'des', label: 'DES' }, { value: 'aes', label: 'AES-128' }, { value: 'aes256b', label: 'AES-256 (Blumenthal)' }, { value: 'aes256r', label: 'AES-256 (Reeder, Cisco)' }] },
  { key: 'snmp_v3_priv_key', label: 'Clé de chiffrement', type: 'password', writeOnly: true, maxlength: 128, showIf: withPriv, help: '8 caractères minimum. Stockée chiffrée, jamais réaffichée.' },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]

const columns = [
  { key: 'name', label: 'Nom' },
  { key: 'host', label: 'Adresse IP' },
  { key: 'snmp_version', label: 'SNMP', render: (r: any) => (r.snmp_version === '3' ? `v3 · ${r.snmp_v3_level ?? ''}` : `v${r.snmp_version}`) },
  { key: 'description', label: 'Description' },
]
</script>

<template>
  <PageHeader
    title="Équipements de découverte SNMP"
    subtitle="Équipements (routeurs, commutateurs de niveau 3…) dont la table ARP est lue pour découvrir les hôtes d'un sous-réseau. Ils se choisissent dans les paramètres de chaque sous-réseau."
  />
  <CrudTable
    resource="snmp-devices"
    perm="snmp_device"
    noun="un équipement de découverte"
    :columns="columns"
    :fields="fields"
    :defaults="{ snmp_version: '2c' }"
  />
</template>
