import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { isModuleEnabled } from '#services/modules'
import type { ModuleKey } from '#services/modules'
import { forbidden } from '#exceptions/unprocessable'

/** Bloque tout accès (y compris superuser) à un module désactivé via Administration → Modules. */
export const requireModule =
  (key: ModuleKey) =>
  async (_ctx: HttpContext, next: NextFn) => {
    if (!(await isModuleEnabled(key))) forbidden('Ce module est désactivé.')
    return next()
  }
