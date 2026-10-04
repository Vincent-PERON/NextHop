// Durcit le build de production (à lancer après `node ace build`, voir `npm run build:protected` et le Dockerfile) :
//   1. compile le cœur de licence en bytecode V8 : build/app/services/license_core.jsc, et supprime sa source JS ;
//   2. supprime toutes les sourcemaps (*.map) et leurs références.
// Le bytecode dépend de la version exacte de Node et de l'architecture : il doit être produit et exécuté
// avec la même image Node (c'est le cas dans le Dockerfile). Ce n'est pas du chiffrement : il rend la
// lecture et la modification du code plus coûteuses, pas impossibles.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Module } from 'node:module'
import { build } from 'esbuild'
import bytenode from 'bytenode'

const buildDir = resolve(process.argv[2] ?? 'build')
const coreJs = join(buildDir, 'app/services/license_core.js')
const coreJsc = join(buildDir, 'app/services/license_core.jsc')

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (name === 'node_modules') return []
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

// 1. cœur de licence : ESM compilé -> un seul fichier CommonJS (bytenode ne gère pas l'ESM) -> bytecode
const bundled = await build({
  entryPoints: [coreJs],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  minify: true,
  legalComments: 'none',
  write: false,
})
writeFileSync(coreJsc, bytenode.compileCode(Module.wrap(bundled.outputFiles[0].text)))
rmSync(coreJs)

// 2. sourcemaps : fichiers .map et commentaires `sourceMappingURL`
for (const file of walk(buildDir)) {
  if (file.endsWith('.map')) {
    rmSync(file)
  } else if (file.endsWith('.js')) {
    const code = readFileSync(file, 'utf8')
    const stripped = code.replace(/^\/\/# sourceMappingURL=.*$/gm, '')
    if (stripped !== code) writeFileSync(file, stripped)
  }
}

// 3. vérifications : le build échoue plutôt que de livrer une image non protégée
const left = walk(buildDir).filter((f) => f.endsWith('.map') || f.endsWith('.ts') || f.endsWith('license_core.js'))
if (left.length) throw new Error(`Fichiers sensibles restants dans le build : ${left.join(', ')}`)
if (walk(buildDir).some((f) => f.endsWith('.js') && /sourceMappingURL/.test(readFileSync(f, 'utf8')))) {
  throw new Error('Référence à une sourcemap restante dans le build.')
}
// le bytecode doit se charger avec CE Node (même version/architecture que l'exécution)
execFileSync(process.execPath, [
  '-e',
  `require('bytenode'); const c = require(${JSON.stringify(coreJsc)}); if (typeof c.verifyRaw !== 'function') process.exit(1)`,
], { cwd: process.cwd(), stdio: 'inherit' })

console.log('[protect-build] licence compilée en bytecode, sourcemaps supprimées.')
