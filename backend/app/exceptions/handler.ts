import app from '@adonisjs/core/services/app'
import { HttpContext, ExceptionHandler } from '@adonisjs/core/http'

const DB_ERRORS: Record<string, { status: number; message: string }> = {
  ER_DUP_ENTRY: { status: 409, message: 'Cette valeur existe déjà (doublon).' },
  ER_ROW_IS_REFERENCED_2: { status: 409, message: "Suppression impossible : l'objet est encore utilisé." },
  ER_NO_REFERENCED_ROW_2: { status: 422, message: 'Référence invalide.' },
}

export default class HttpExceptionHandler extends ExceptionHandler {
  protected debug = !app.inProduction

  async handle(error: unknown, ctx: HttpContext) {
    const code = (error as { code?: string })?.code
    if (code === 'E_BAD_CSRF_TOKEN') return ctx.response.status(403).send({ message: 'Jeton CSRF invalide ou absent.' })
    if (code === 'E_TOO_MANY_REQUESTS') {
      const wait = Number((error as { response?: { availableIn?: number } })?.response?.availableIn)
      if (Number.isFinite(wait) && wait > 0) ctx.response.header('Retry-After', String(Math.ceil(wait)))
      return ctx.response.status(429).send({ message: 'Trop de requêtes : patientez quelques minutes avant de réessayer.' })
    }
    if (code && DB_ERRORS[code]) {
      const { status, message } = DB_ERRORS[code]
      return ctx.response.status(status).send({ message })
    }
    const status = (error as { status?: number })?.status ?? 500
    if (status >= 500 && !this.debug) {
      await this.report(error, ctx)
      return ctx.response.status(status).send({ message: 'Erreur interne du serveur.' })
    }
    return super.handle(error, ctx)
  }

  async report(error: unknown, ctx: HttpContext) {
    return super.report(error, ctx)
  }
}
