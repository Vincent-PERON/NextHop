import { BaseSeeder } from '@adonisjs/lucid/seeders'
import DeviceRole from '#models/device_role'
import RackRole from '#models/rack_role'
import { slugify } from '#services/text'

const DEVICE_ROLES: { name: string; color: string }[] = [
  { name: 'Baie de disques', color: '8b5cf6' },
  { name: 'Passe câbles', color: '9ca3af' },
  { name: 'PDU', color: '64748b' },
  { name: 'Routeur', color: 'dc2626' },
  { name: 'Serveur', color: 'f0b429' },
  { name: 'Serveur Voix/TOIP', color: '3b82f6' },
  { name: 'Switch coeur de réseau', color: '1e3a8a' },
  { name: "Switch d'accès", color: '22a559' },
  { name: 'Tiroir Fibres', color: 'f97316' },
]

const RACK_ROLES: { name: string; color: string }[] = [
  { name: 'Baie Serveur', color: 'f0b429' },
  { name: 'Baie Télécom', color: '22a559' },
  { name: 'Baie Virtualisation', color: '8b5cf6' },
]

async function uniqueSlug(Model: { query: () => any }, name: string) {
  const base = slugify(name) || 'role'
  let slug = base
  for (let i = 2; await Model.query().where('slug', slug).first(); i++) slug = `${base}-${i}`
  return slug
}

/** Rôles par défaut proposés à l'installation : jamais recréés si un rôle du même nom existe déjà, jamais modifiés ensuite. */
export default class extends BaseSeeder {
  async run() {
    for (const r of DEVICE_ROLES) {
      if (await DeviceRole.query().where('name', r.name).first()) continue
      await DeviceRole.create({ name: r.name, slug: await uniqueSlug(DeviceRole, r.name), color: r.color })
    }
    for (const r of RACK_ROLES) {
      if (await RackRole.query().where('name', r.name).first()) continue
      await RackRole.create({ name: r.name, slug: await uniqueSlug(RackRole, r.name), color: r.color })
    }
  }
}
