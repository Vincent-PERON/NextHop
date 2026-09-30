import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CustomField from '#models/custom_field'
import { unprocessable } from '#exceptions/unprocessable'
import { slugify } from '#services/text'

export type CustomValue = string | number | boolean
export type CustomValues = Record<string, CustomValue>

export const MAX_CUSTOM_FIELDS = 50

export const listCustomFields = () => CustomField.query().orderBy('position').orderBy('id')

/**
 * Clé de stockage interne, jamais saisie ni affichée : dérivée du libellé (`[a-z][a-z0-9_]{0,39}`) et rendue
 * unique. Elle ne change plus ensuite, même si le libellé est modifié. `trx` : pour rester cohérent avec les
 * champs déjà créés dans la même transaction (import en masse notamment).
 */
export async function generateFieldName(label: string, trx?: TransactionClientContract) {
  let base = slugify(label).replaceAll('-', '_')
  if (!/^[a-z]/.test(base)) base = `champ_${base}`.replace(/_$/, '')
  base = base.slice(0, 34).replace(/_+$/, '') || 'champ'
  let name = base
  const query = () => (trx ? CustomField.query({ client: trx }) : CustomField.query())
  for (let i = 2; await query().where('name', name).first(); i++) name = `${base}_${i}`
  return name
}

const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

function isRealDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/**
 * Valide et normalise les valeurs de champs personnalisés d'après leurs définitions (jamais d'après le client) :
 * clés inconnues refusées, types stricts, valeurs de liste limitées aux options, champs obligatoires présents.
 * Les valeurs vides sont écartées ; un booléen décoché équivaut à « non renseigné ».
 */
export function validateCustomValues(input: unknown, defs: CustomField[]): CustomValues | null {
  if (input !== null && input !== undefined && (typeof input !== 'object' || Array.isArray(input))) {
    return unprocessable('Champs personnalisés invalides.')
  }
  const raw = (input ?? {}) as Record<string, unknown>
  const known = new Set(defs.map((d) => d.name))
  for (const k of Object.keys(raw)) if (!known.has(k)) return unprocessable(`Champ personnalisé inconnu : « ${k} ».`)

  const out: CustomValues = {}
  for (const def of defs) {
    const v = raw[def.name]
    if (isEmpty(v) || (def.type === 'boolean' && v === false)) {
      if (def.required) return unprocessable(`Le champ « ${def.label} » est obligatoire.`)
      continue
    }
    const bad = () => unprocessable(`Valeur invalide pour « ${def.label} ».`)
    switch (def.type) {
      case 'text':
      case 'longtext': {
        if (typeof v !== 'string') return bad()
        const t = v.trim()
        const max = def.type === 'text' ? 255 : 2000
        if (t.length > max) return unprocessable(`« ${def.label} » : ${max} caractères maximum.`)
        out[def.name] = t
        break
      }
      case 'integer': {
        const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d{1,15}$/.test(v.trim()) ? Number(v) : NaN
        if (!Number.isSafeInteger(n)) return bad()
        out[def.name] = n
        break
      }
      case 'boolean':
        if (v !== true) return bad()
        out[def.name] = true
        break
      case 'date':
        if (typeof v !== 'string' || !isRealDate(v)) return unprocessable(`« ${def.label} » : date attendue (AAAA-MM-JJ).`)
        out[def.name] = v
        break
      case 'select':
        if (typeof v !== 'string' || !(def.options ?? []).includes(v)) return unprocessable(`« ${def.label} » : choisissez une valeur de la liste.`)
        out[def.name] = v
        break
    }
  }
  return Object.keys(out).length ? out : null
}
