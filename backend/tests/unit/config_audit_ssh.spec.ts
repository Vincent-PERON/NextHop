import { test } from '@japa/runner'
import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import ssh2 from 'ssh2'
import { CollectError } from '#services/config_audit/target'
import { probeSshHostKey, runSsh } from '#services/config_audit/transport_ssh'

const { Server, utils } = ssh2
const KEY = utils.generateKeyPairSync('ed25519')
const parsed = utils.parseKey(KEY.private)
const fingerprint = 'SHA256:' + createHash('sha256').update((parsed as any).getPublicSSH()).digest('base64').replace(/=+$/, '')

interface Device {
  port: number
  authAttempts: () => number
  close: () => Promise<void>
}

/** Faux équipement : bannière, invite « SW1# », écho des commandes, pagination « --More-- » facultative. */
function fakeDevice(opts: { config: string; paging?: boolean; silent?: boolean }): Promise<Device> {
  let attempts = 0
  const prompt = 'SW1# '
  const server = new Server({ hostKeys: [KEY.private] }, (client) => {
    client.on('error', () => {}) // le client peut refuser notre empreinte : coupure normale côté test
    client.on('authentication', (ctx) => {
      attempts++
      if (ctx.method === 'password' && ctx.username === 'admin' && ctx.password === 'Secret-1234') ctx.accept()
      else ctx.reject(['password'])
    })
    client.on('ready', () =>
      client.on('session', (accept) => {
        const session = accept()
        session.on('pty', (acc) => acc && acc())
        session.on('shell', (acc) => {
          const stream = acc()
          if (opts.silent) return
          stream.write(`Bienvenue sur SW1\r\n${prompt}`)
          let input = ''
          let paused: (() => void) | null = null
          stream.on('data', (d: Buffer) => {
            for (const ch of d.toString('utf8')) {
              if (paused && ch === ' ') {
                const go = paused
                paused = null
                go()
              } else if (ch === '\r') {
                const line = input.trim()
                input = ''
                stream.write(`${line}\r\n`)
                if (line === '') stream.write(prompt)
                else if (line === 'terminal length 0') stream.write(prompt)
                else if (line === 'show running-config') {
                  const rows = opts.config.split('\n')
                  const send = (from: number) => {
                    const end = opts.paging ? Math.min(from + 4, rows.length) : rows.length
                    stream.write(rows.slice(from, end).join('\r\n') + '\r\n')
                    if (end < rows.length) {
                      stream.write(' --More-- ')
                      paused = () => {
                        stream.write('\b\b\b\b\b\b\b\b\b\b          \b\b\b\b\b\b\b\b\b\b')
                        send(end)
                      }
                    } else stream.write(prompt)
                  }
                  send(0)
                } else stream.write(`% Invalid input detected at '^' marker.\r\n${prompt}`)
              } else input += ch
            }
          })
        })
      })
    )
  })
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        port: (server.address() as AddressInfo).port,
        authAttempts: () => attempts,
        close: () => new Promise<void>((r) => server.close(() => r())),
      })
    )
  )
}

const CONFIG = ['hostname SW1', 'vlan 120', ' name Visiteurs', 'interface Vlan120', ' ip address 10.10.120.1 255.255.255.0', '!', 'end'].join('\n')
const target = (port: number, over: Record<string, unknown> = {}) => ({ address: '127.0.0.1', port, username: 'admin', password: 'Secret-1234', pinned: fingerprint, legacy: false, ...over })

test.group('transport SSH — équipement simulé', (group) => {
  group.each.timeout(30_000)
  test('lit l\'empreinte du serveur SANS envoyer d\'identifiants', async ({ assert }) => {
    const d = await fakeDevice({ config: CONFIG })
    try {
      assert.equal(await probeSshHostKey({ address: '127.0.0.1', port: d.port, legacy: false }), fingerprint)
      assert.equal(d.authAttempts(), 0)
    } finally {
      await d.close()
    }
  })

  test('lit la configuration (sortie exacte, commande et invite retirées)', async ({ assert }) => {
    const d = await fakeDevice({ config: CONFIG })
    try {
      assert.equal(await runSsh(target(d.port), ['terminal length 0'], 'show running-config'), CONFIG)
    } finally {
      await d.close()
    }
  })

  test('répond aux pages « --More-- » et reconstitue toute la sortie', async ({ assert }) => {
    const long = Array.from({ length: 40 }, (_, i) => `interface Vlan${100 + i}`).concat('end').join('\n')
    const d = await fakeDevice({ config: long, paging: true })
    try {
      assert.equal(await runSsh(target(d.port), ['terminal length 0'], 'show running-config'), long)
    } finally {
      await d.close()
    }
  })

  test('empreinte différente : refus AVANT toute authentification', async ({ assert }) => {
    const d = await fakeDevice({ config: CONFIG })
    try {
      const err = await runSsh(target(d.port, { pinned: 'SHA256:autre' }), [], 'show running-config').catch((e) => e)
      assert.instanceOf(err, CollectError)
      assert.equal(err.code, 'hostkey')
      assert.equal(d.authAttempts(), 0, 'aucun identifiant envoyé')
    } finally {
      await d.close()
    }
  })

  test('empreinte non approuvée : aucune connexion tentée', async ({ assert }) => {
    const err = await runSsh(target(1, { pinned: null }), [], 'show running-config').catch((e) => e)
    assert.equal(err.code, 'hostkey_unpinned')
  })

  test('mauvais mot de passe : « authentification refusée »', async ({ assert }) => {
    const d = await fakeDevice({ config: CONFIG })
    try {
      const err = await runSsh(target(d.port, { password: 'faux' }), [], 'show running-config').catch((e) => e)
      assert.equal(err.code, 'auth')
      assert.notInclude(err.message, 'faux')
    } finally {
      await d.close()
    }
  })

  test('commande refusée par l\'équipement : erreur explicite', async ({ assert }) => {
    const d = await fakeDevice({ config: CONFIG })
    try {
      const err = await runSsh(target(d.port), [], 'show startup-config').catch((e) => e)
      assert.equal(err.code, 'protocol')
    } finally {
      await d.close()
    }
  })

  test('sortie trop volumineuse : interrompue', async ({ assert }) => {
    const d = await fakeDevice({ config: 'x'.repeat(5000) + '\nend' })
    try {
      const err = await runSsh(target(d.port), [], 'show running-config', { maxBytes: 1000 }).catch((e) => e)
      assert.equal(err.code, 'too_large')
    } finally {
      await d.close()
    }
  })

  test('équipement muet : délai dépassé', async ({ assert }) => {
    const d = await fakeDevice({ config: CONFIG, silent: true })
    try {
      const err = await runSsh(target(d.port), [], 'show running-config', { timeoutMs: 2500 }).catch((e) => e)
      assert.equal(err.code, 'timeout')
    } finally {
      await d.close()
    }
  })

  test('port fermé : connexion impossible', async ({ assert }) => {
    const err = await runSsh(target(1), [], 'show running-config').catch((e) => e)
    assert.equal(err.code, 'connect')
  })
})
