import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { authorize } from '#services/access'

/** Contrôle d'accès de niveau route : exige TOUTES les paires (action, type). Les contraintes se traitent dans les contrôleurs. */
export const requires =
  (...pairs: [action: string, type: string][]) =>
  async (ctx: HttpContext, next: NextFn) => {
    for (const [action, type] of pairs) await authorize(ctx, action, type)
    return next()
  }
