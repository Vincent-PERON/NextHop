import env from '#start/env'
import { defineConfig } from '@adonisjs/cors'

const allowed = (env.get('CORS_ORIGINS') ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

const corsConfig = defineConfig({
  enabled: true,
  origin: (origin) => (origin ? allowed.includes(origin) : false),
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  headers: true,
  exposeHeaders: [],
  credentials: true,
  maxAge: 90,
})

export default corsConfig
