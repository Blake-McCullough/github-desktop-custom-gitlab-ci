import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import * as https from 'https'
import { randomInt } from 'crypto'
import * as os from 'os'
import * as path from 'path'
import { mkdtemp, readFile, writeFile, mkdir, stat, rm } from 'fs/promises'
import { RemoteAccessServer } from '../../src/main-process/remote-access/remote-access-server'
import { IRemoteRequest } from '../../src/lib/remote-access/shared'

/** A request over real TLS that trusts only the server's own certificate. */
function call(
  port: number,
  ca: string,
  method: string,
  urlPath: string,
  options: { token?: string; body?: unknown; raw?: string } = {}
): Promise<{ status: number; body: any; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const data =
      options.raw ??
      (options.body === undefined ? undefined : JSON.stringify(options.body))
    const req = https.request(
      {
        host: 'localhost',
        port,
        method,
        path: urlPath,
        ca,
        headers: {
          ...(options.token
            ? { Authorization: `Bearer ${options.token}` }
            : {}),
          ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
      },
      res => {
        let text = ''
        res.on('data', c => (text += c))
        res.on('end', () => {
          let body: any = text
          try {
            body = JSON.parse(text)
          } catch {}
          resolve({ status: res.statusCode ?? 0, body, headers: res.headers })
        })
      }
    )
    req.on('error', reject)
    if (data !== undefined) {
      req.write(data)
    }
    req.end()
  })
}

describe('remote access server', () => {
  let dir: string
  let server: RemoteAccessServer
  let port: number
  let ca: string
  const forwarded: IRemoteRequest[] = []

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'remote-access-'))
    await mkdir(path.join(dir, 'static'))
    await writeFile(path.join(dir, 'static', 'index.html'), '<!doctype html>hi')
    server = new RemoteAccessServer(
      path.join(dir, 'settings.json'),
      path.join(dir, 'static'),
      {
        forward: async request => {
          forwarded.push(request)
          return { status: 200, body: { echo: request.path } }
        },
        onStateChanged: () => {},
      }
    )
    await server.load()
    port = randomInt(40000, 60000)
    const state = await server.updateSettings({ enabled: true, port })
    assert.equal(state.running, true, state.error ?? '')
    await server.flush()
    const saved = JSON.parse(
      await readFile(path.join(dir, 'settings.json'), 'utf8')
    )
    ca = saved.certificate.cert
  })

  after(async () => {
    await server.stop()
    await server.flush()
    await rm(dir, { recursive: true, force: true })
  })

  it('serves the page with strict security headers', async () => {
    const res = await call(port, ca, 'GET', '/')
    assert.equal(res.status, 200)
    assert.equal(res.body, '<!doctype html>hi')
    assert.match(
      String(res.headers['content-security-policy']),
      /default-src 'self'/
    )
    assert.equal(res.headers['x-frame-options'], 'DENY')
  })

  it('refuses API calls from unpaired devices', async () => {
    const res = await call(port, ca, 'GET', '/api/repos')
    assert.equal(res.status, 401)
    assert.equal(res.body.needsPairing, true)
    assert.equal(forwarded.length, 0)
  })

  it('pairs with a one-time code, then forwards requests', async () => {
    const pairing = server.startPairing()
    const wrong = await call(port, ca, 'POST', '/api/pair', {
      body: { code: 'WRONGCOD', name: 'Pixel' },
    })
    assert.equal(wrong.status, 403)

    const lower = pairing.code.toLowerCase()
    const typed = `${lower.slice(0, 4)}-${lower.slice(4)}`
    const paired = await call(port, ca, 'POST', '/api/pair', {
      body: { code: typed, name: 'Pixel 9' },
    })
    assert.equal(paired.status, 200)
    const token: string = paired.body.token
    assert.ok(token.length >= 40)

    // The code only works once.
    const again = await call(port, ca, 'POST', '/api/pair', {
      body: { code: pairing.code, name: 'Other' },
    })
    assert.equal(again.status, 403)

    const session = await call(port, ca, 'GET', '/api/session', { token })
    assert.equal(session.status, 200)
    assert.equal(session.body.device.name, 'Pixel 9')

    const res = await call(port, ca, 'POST', '/api/repos/3/push', {
      token,
      body: { force: false },
    })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { echo: '/repos/3/push' })
    const last = forwarded[forwarded.length - 1]
    assert.equal(last.method, 'POST')
    assert.deepEqual(last.body, { force: false })
    assert.equal(last.device.name, 'Pixel 9')

    // Bad JSON and oversized bodies are refused before reaching the app.
    const count = forwarded.length
    const bad = await call(port, ca, 'POST', '/api/repos/3/commit', {
      token,
      raw: '{nope',
    })
    assert.equal(bad.status, 400)
    const big = await call(port, ca, 'POST', '/api/repos/3/commit', {
      token,
      raw: JSON.stringify({ x: 'y'.repeat(70 * 1024) }),
    }).catch(() => ({ status: 400 }))
    assert.equal(big.status, 400)
    assert.equal(forwarded.length, count)

    // Only a hash of the key is saved, privately.
    await server.flush()
    const file = path.join(dir, 'settings.json')
    const text = await readFile(file, 'utf8')
    assert.ok(!text.includes(token))
    if (process.platform !== 'win32') {
      assert.equal((await stat(file)).mode & 0o077, 0)
    }

    // Removing the device stops its key working.
    const device = server.getState().devices.find(d => d.name === 'Pixel 9')!
    server.revokeDevice(device.id)
    const revoked = await call(port, ca, 'GET', '/api/session', { token })
    assert.equal(revoked.status, 401)
  })

  it('stops accepting a code after too many wrong guesses', async () => {
    const pairing = server.startPairing()
    for (let i = 0; i < 5; i++) {
      await call(port, ca, 'POST', '/api/pair', { body: { code: 'AAAAAAAA' } })
    }
    const res = await call(port, ca, 'POST', '/api/pair', {
      body: { code: pairing.code },
    })
    assert.equal(res.status, 403)
  })

  it('remembers refused addresses and lets them be allowed', () => {
    // Connections from outside private networks are dropped before TLS,
    // which a test on this machine can't make, so drive the bookkeeping.
    const anyServer = server as unknown as {
      noteRefused: (address: string) => void
    }
    anyServer.noteRefused('::ffff:203.0.113.7')
    anyServer.noteRefused('203.0.113.7')
    let state = server.getState()
    assert.deepEqual(
      state.refused.map(r => [r.address, r.count]),
      [['203.0.113.7', 2]]
    )

    state = server.allowAddress('203.0.113.7', true)
    assert.deepEqual(state.allowedAddresses, ['203.0.113.7'])
    assert.equal(state.refused.length, 0)

    state = server.allowAddress('not an address', true)
    assert.deepEqual(state.allowedAddresses, ['203.0.113.7'])

    state = server.allowAddress('203.0.113.7', false)
    assert.deepEqual(state.allowedAddresses, [])
  })
})
