import { Exception } from '@adonisjs/core/exceptions'

export const unprocessable = (message: string): never => {
  throw new Exception(message, { status: 422, code: 'E_UNPROCESSABLE' })
}
export const conflict = (message: string): never => {
  throw new Exception(message, { status: 409, code: 'E_CONFLICT' })
}
export const forbidden = (message = "Vous n'avez pas la permission d'effectuer cette action."): never => {
  throw new Exception(message, { status: 403, code: 'E_FORBIDDEN' })
}
