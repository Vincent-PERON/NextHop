import { BaseSeeder } from '@adonisjs/lucid/seeders'
import User from '#models/user'
import { initialAdmin } from '#services/initial_admin'

// Réinitialise le compte super-utilisateur aux identifiants initiaux (accès CLI/local uniquement) : mot de passe perdu.
// Garde-fou : ne fait RIEN sans ADMIN_RESET=1, pour qu'un `db:seed` (ou le démarrage du conteneur) ne puisse jamais l'exécuter par erreur.
// Développement : npm run admin:reset — Docker : voir deploiment.md
export default class extends BaseSeeder {
  async run() {
    if (process.env.ADMIN_RESET !== '1') return
    const { email, password } = initialAdmin()
    const user = await User.query().where('is_superuser', true).orderBy('id').first()
    if (!user) {
      await User.create({ email, firstName: 'Administrateur', isActive: true, isSuperuser: true, password, mustChangeCredentials: true })
    } else {
      // le compte de secours retrouve tous les droits et redevient actif : c'est son rôle
      user.merge({ email, password, mustChangeCredentials: true, isActive: true, isSuperuser: true })
      await user.save()
    }
    console.log(`Compte réinitialisé : ${email} (changement du mot de passe obligatoire à la prochaine connexion)`)
  }
}
