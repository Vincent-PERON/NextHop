import { BaseSeeder } from '@adonisjs/lucid/seeders'
import User from '#models/user'
import { initialAdmin } from '#services/initial_admin'

export default class extends BaseSeeder {
  async run() {
    // Ne crée le compte initial que si aucun utilisateur n'existe : ne réinitialise jamais un compte réel.
    const existing = await User.query().first()
    if (existing) return
    const { email, password } = initialAdmin()
    await User.create({ email, firstName: 'Administrateur', isActive: true, isSuperuser: true, password, mustChangeCredentials: true })
  }
}
