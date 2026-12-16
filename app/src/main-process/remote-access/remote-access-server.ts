import * as crypto from 'crypto'
import * as fs from 'fs'
import { readFile, rename, writeFile } from 'fs/promises'
import * as https from 'https'
import * as os from 'os'
import * as path from 'path'
import { IncomingMessage, ServerResponse } from 'http'
import { Socket } from 'net'
import {
  addressPreference,
  cleanDeviceName,
  DefaultRemoteAccessPort,
  getPairingUrl,
  IPairingInfo,
  IRemoteAccessSettingsUpdate,
  IRemoteAccessState,
  IRemoteDevice,
  IRemoteRequest,
  IRefusedConnection,
  IRemoteResponse,
  isAllowedAddress,
  normalizeAddress,
  makePairingCode,
  normalizePairingCode,
  PairingCodeLifetimeMs,
  RemoteConfirmMode,
} from '../../lib/remote-access/shared'
import {
  createSelfSignedCertificate,
  getCertificateFingerprint,
  ISelfSignedCertificate,
} from './certificate'

interface IStoredDevice extends IRemoteDevice {
  /** SHA-256 of the device's key; the key itself is never stored. */
  readonly tokenHash: string
}

interface IStoredSettings {
  readonly enabled: boolean
  readonly port: number
  readonly confirmMode: RemoteConfirmMode
  readonly devices: ReadonlyArray<IStoredDevice>
  readonly certificate: ISelfSignedCertificate | null
  readonly allowedAddresses: ReadonlyArray<string>
}

const DefaultSettings: IStoredSettings = {
  enabled: false,
  port: DefaultRemoteAccessPort,
  confirmMode: 'risky',
  devices: [],
  certificate: null,
  allowedAddresses: [],
}

const MaxDevices = 20
const MaxBodyBytes = 64 * 1024
const MaxPairingAttempts = 5
/** Pull, push and fetch can take a while on a slow connection. */
const ActionTimeoutMs = 10 * 60 * 1000
const ReadTimeoutMs = 60 * 1000

/** Files the phone page is made of, served from static/remote. */
const StaticFiles: { readonly [path: string]: string } = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/app.js': 'app.js',
  '/app.css': 'app.css',
  '/manifest.webmanifest': 'manifest.webmanifest',
  '/icon-192.png': 'icon-192.png',
  '/icon-512.png': 'icon-512.png',
}

const ContentTypes: { readonly [ext: string]: string } = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
}

const hashToken = (token: string) =>
  crypto.createHash('sha256').update(token).digest('hex')

export interface IRemoteAccessHost {
  /** Hand a request to the app's window; resolves with its answer. */
  readonly forward: (request: IRemoteRequest) => Promise<IRemoteResponse>
  /** Settings, paired devices or the server's status changed. */
  readonly onStateChanged: (state: IRemoteAccessState) => void
}

/**
 * The remote access server: an HTTPS server that only answers devices on
 * private networks, pairs phones with one-time codes, and passes their API
 * requests to the app's window.
 */
export class RemoteAccessServer {
  private settings: IStoredSettings = DefaultSettings
  private saving: Promise<void> = Promise.resolve()
  private server: https.Server | null = null
  private running = false
  private error: string | null = null
  private pairing: {
    code: string
    expiresAt: number
    attempts: number
  } | null = null
  private readonly failedPairs = new Map<string, number[]>()
  private readonly refused = new Map<string, IRefusedConnection>()
  private lastRefusedEmit = 0
  private saveTimer: ReturnType<typeof setTimeout> | null = null

  public constructor(
    private readonly settingsPath: string,
    private readonly staticDir: string,
    private readonly host: IRemoteAccessHost
  ) {}

  // ----- settings ------------------------------------------------------

  /** Read the saved settings; call before anything else. */
  public async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.settingsPath, 'utf8'))
      this.settings = {
        ...DefaultSettings,
        ...raw,
        devices: Array.isArray(raw.devices) ? raw.devices : [],
        allowedAddresses: Array.isArray(raw.allowedAddresses)
          ? raw.allowedAddresses.filter(
              (a: unknown): a is string => typeof a === 'string'
            )
          : [],
      }
    } catch {
      this.settings = DefaultSettings
    }
  }

  /** Write the settings (one write at a time, replacing the file whole). */
  private save(): Promise<void> {
    const text = JSON.stringify(this.settings, null, 2)
    const tmp = `${this.settingsPath}.tmp`
    this.saving = this.saving.then(async () => {
      try {
        await writeFile(tmp, text, { mode: 0o600 })
        await rename(tmp, this.settingsPath)
      } catch (e) {
        log.error('Remote access: could not save settings', e)
      }
    })
    return this.saving
  }

  /** Save soon; used for "last seen" times, which change on every request. */
  private saveSoon() {
    if (this.saveTimer === null) {
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null
        this.save()
      }, 5000)
    }
  }

  private update(changes: Partial<IStoredSettings>) {
    this.settings = { ...this.settings, ...changes }
    this.save()
    this.host.onStateChanged(this.getState())
  }

  public getState(): IRemoteAccessState {
    const { enabled, port, confirmMode, devices, certificate } = this.settings
    return {
      enabled,
      running: this.running,
      port,
      addresses: getLocalAddresses(),
      fingerprint:
        certificate === null
          ? null
          : getCertificateFingerprint(certificate.cert),
      devices: devices.map(({ tokenHash, ...device }) => device),
      confirmMode,
      error: this.error,
      allowedAddresses: this.settings.allowedAddresses,
      refused: [...this.refused.values()]
        .filter(r => !this.settings.allowedAddresses.includes(r.address))
        .sort((a, b) => b.lastAt - a.lastAt),
    }
  }

  public getConfirmMode(): RemoteConfirmMode {
    return this.settings.confirmMode
  }

  public async updateSettings(
    changes: IRemoteAccessSettingsUpdate
  ): Promise<IRemoteAccessState> {
    const port =
      changes.port !== undefined &&
      Number.isInteger(changes.port) &&
      changes.port >= 1024 &&
      changes.port <= 65535
        ? changes.port
        : this.settings.port
    const portChanged = port !== this.settings.port

    this.update({
      enabled: changes.enabled ?? this.settings.enabled,
      port,
      confirmMode: changes.confirmMode ?? this.settings.confirmMode,
    })

    if (!this.settings.enabled) {
      await this.stop()
    } else if (!this.running || portChanged) {
      await this.stop()
      await this.start()
    }
    return this.getState()
  }

  /** Allow or stop allowing connections from one address. */
  public allowAddress(address: string, allow: boolean): IRemoteAccessState {
    const ip = normalizeAddress(address)
    const others = this.settings.allowedAddresses.filter(a => a !== ip)
    if (allow && !/^[0-9a-f:.]+$/.test(ip)) {
      return this.getState()
    }
    if (allow) {
      this.refused.delete(ip)
      log.info(`Remote access: allowed connections from ${ip}`)
    }
    this.update({ allowedAddresses: allow ? [...others, ip] : others })
    return this.getState()
  }

  /** Note a connection turned away, so Options can offer to allow it. */
  private noteRefused(address: string | undefined) {
    if (address === undefined) {
      return
    }
    const ip = normalizeAddress(address)
    const previous = this.refused.get(ip)
    const now = Date.now()
    if (previous === undefined || now - previous.lastAt > 60 * 1000) {
      log.info(
        `Remote access: refused a connection from ${ip}, which isn't on a private network`
      )
    }
    this.refused.delete(ip)
    this.refused.set(ip, {
      address: ip,
      lastAt: now,
      count: (previous?.count ?? 0) + 1,
    })
    // Keep the five most recent.
    while (this.refused.size > 5) {
      const oldest = this.refused.keys().next().value
      if (oldest === undefined) {
        break
      }
      this.refused.delete(oldest)
    }
    if (previous === undefined || now - this.lastRefusedEmit > 5000) {
      this.lastRefusedEmit = now
      this.host.onStateChanged(this.getState())
    }
  }

  public revokeDevice(id: string): IRemoteAccessState {
    this.update({ devices: this.settings.devices.filter(d => d.id !== id) })
    return this.getState()
  }

  // ----- pairing -------------------------------------------------------

  public startPairing(): IPairingInfo {
    const code = makePairingCode(crypto.randomBytes(8))
    const expiresAt = Date.now() + PairingCodeLifetimeMs
    this.pairing = { code, expiresAt, attempts: 0 }
    const address = getLocalAddresses()[0] ?? 'localhost'
    return {
      code,
      url: getPairingUrl(address, this.settings.port, code),
      expiresAt,
    }
  }

  public cancelPairing() {
    this.pairing = null
  }

  /** Too many wrong codes from one address in the last minute? */
  private isPairingThrottled(address: string) {
    const now = Date.now()
    const recent = (this.failedPairs.get(address) ?? []).filter(
      t => now - t < 60 * 1000
    )
    this.failedPairs.set(address, recent)
    return recent.length >= 10
  }

  private pair(code: unknown, deviceName: unknown, address: string) {
    if (this.isPairingThrottled(address)) {
      return {
        status: 429,
        body: { error: 'Too many attempts. Wait a minute and try again.' },
      }
    }

    const pairing = this.pairing
    const typed = typeof code === 'string' ? normalizePairingCode(code) : ''
    const valid =
      pairing !== null &&
      Date.now() < pairing.expiresAt &&
      /^[A-Z0-9]{8}$/.test(typed) &&
      crypto.timingSafeEqual(Buffer.from(typed), Buffer.from(pairing.code))

    if (!valid) {
      this.failedPairs.get(address)?.push(Date.now())
      if (pairing !== null && ++pairing.attempts >= MaxPairingAttempts) {
        // Guessing isn't going to work: make them start again.
        this.pairing = null
      }
      return {
        status: 403,
        body: {
          error:
            'That pairing code is wrong or has expired. Make a new one in Options → Remote access.',
        },
      }
    }

    this.pairing = null
    const token = crypto.randomBytes(32).toString('base64url')
    const device: IStoredDevice = {
      id: crypto.randomUUID(),
      name: cleanDeviceName(deviceName),
      pairedAt: Date.now(),
      lastSeenAt: Date.now(),
      lastAddress: address,
      tokenHash: hashToken(token),
    }
    const devices = [...this.settings.devices, device].slice(-MaxDevices)
    this.update({ devices })
    log.info(`Remote access: paired ${device.name} from ${address}`)
    return {
      status: 200,
      body: { token, device: { id: device.id, name: device.name } },
    }
  }

  private authenticate(req: IncomingMessage, address: string) {
    const header = req.headers.authorization ?? ''
    const match = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header)
    if (match === null) {
      return null
    }
    const hash = hashToken(match[1])
    const device = this.settings.devices.find(d => d.tokenHash === hash)
    if (device === undefined) {
      return null
    }

    const now = Date.now()
    if (
      device.lastAddress !== address ||
      device.lastSeenAt === null ||
      now - device.lastSeenAt > 60 * 1000
    ) {
      const updated = { ...device, lastSeenAt: now, lastAddress: address }
      this.settings = {
        ...this.settings,
        devices: this.settings.devices.map(d =>
          d.id === device.id ? updated : d
        ),
      }
      this.saveSoon()
      this.host.onStateChanged(this.getState())
    }
    return device
  }

  // ----- server --------------------------------------------------------

  private async getCertificate(): Promise<ISelfSignedCertificate> {
    const existing = this.settings.certificate
    const monthAhead = Date.now() + 30 * 24 * 60 * 60 * 1000
    if (existing !== null && existing.notAfter > monthAhead) {
      return existing
    }
    const certificate = await createSelfSignedCertificate(
      `GitHub Desktop Custom on ${os.hostname()}`,
      getLocalAddresses()
    )
    this.update({ certificate })
    return certificate
  }

  public async start(): Promise<void> {
    if (this.server !== null || !this.settings.enabled) {
      return
    }
    this.error = null

    let certificate: ISelfSignedCertificate
    try {
      certificate = await this.getCertificate()
    } catch (e) {
      this.error = `Couldn't create the HTTPS certificate: ${e}`
      this.host.onStateChanged(this.getState())
      return
    }

    const server = https.createServer(
      { key: certificate.key, cert: certificate.cert, minVersion: 'TLSv1.2' },
      (req, res) => {
        this.handle(req, res).catch(e => {
          log.error('Remote access: request failed', e)
          send(res, 500, { error: 'Something went wrong on the computer.' })
        })
      }
    )
    // Drop connections from outside private networks before TLS starts.
    server.on('connection', (socket: Socket) => {
      const address = socket.remoteAddress
      if (!isAllowedAddress(address, this.settings.allowedAddresses)) {
        this.noteRefused(address)
        socket.destroy()
      }
    })
    server.on('tlsClientError', () => {
      // Phones refusing the self-signed certificate end up here; ignore.
    })

    await new Promise<void>(resolve => {
      server.once('error', (e: NodeJS.ErrnoException) => {
        this.error =
          e.code === 'EADDRINUSE'
            ? `Port ${this.settings.port} is already in use. Choose another port.`
            : `Couldn't start: ${e.message}`
        this.server = null
        this.running = false
        resolve()
      })
      server.listen(this.settings.port, () => {
        this.server = server
        this.running = true
        log.info(`Remote access: listening on port ${this.settings.port}`)
        resolve()
      })
    })
    this.host.onStateChanged(this.getState())
  }

  public async stop(): Promise<void> {
    const server = this.server
    this.server = null
    this.running = false
    this.pairing = null
    if (server !== null) {
      await new Promise<void>(resolve => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
      log.info('Remote access: stopped')
    }
    this.host.onStateChanged(this.getState())
  }

  public flush(): Promise<void> {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
      return this.save()
    }
    return this.saving
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const address = req.socket.remoteAddress ?? ''
    if (!isAllowedAddress(address, this.settings.allowedAddresses)) {
      req.socket.destroy()
      return
    }

    const url = new URL(req.url ?? '/', 'https://localhost')
    const pathname = url.pathname

    if (req.method === 'GET' && StaticFiles[pathname] !== undefined) {
      return this.serveStatic(res, StaticFiles[pathname])
    }

    if (!pathname.startsWith('/api/')) {
      return send(res, 404, { error: 'Not found' })
    }
    if (req.method !== 'GET' && req.method !== 'POST') {
      return send(res, 405, { error: 'Method not allowed' })
    }

    let body: unknown = null
    if (req.method === 'POST') {
      const parsed = await readJson(req)
      if (parsed === undefined) {
        return send(res, 400, { error: 'The request was not valid JSON.' })
      }
      body = parsed
    }

    if (pathname === '/api/pair' && req.method === 'POST') {
      const b = (body ?? {}) as { code?: unknown; name?: unknown }
      const result = this.pair(b.code, b.name, address)
      return send(res, result.status, result.body)
    }

    const device = this.authenticate(req, address)
    if (device === null) {
      return send(res, 401, {
        error: 'This device is not paired, or was removed. Pair it again.',
        needsPairing: true,
      })
    }

    if (pathname === '/api/session') {
      return send(res, 200, {
        device: { id: device.id, name: device.name },
        computer: os.hostname(),
      })
    }

    const request: IRemoteRequest = {
      id: crypto.randomUUID(),
      method: req.method,
      path: pathname.substring('/api'.length),
      body,
      device: { id: device.id, name: device.name },
    }

    try {
      const response = await withTimeout(
        this.host.forward(request),
        req.method === 'POST' ? ActionTimeoutMs : ReadTimeoutMs
      )
      send(res, response.status, response.body)
    } catch (e) {
      send(res, 503, {
        error: e instanceof Error ? e.message : 'The app could not answer.',
      })
    }
  }

  private serveStatic(res: ServerResponse, file: string) {
    const fullPath = path.join(this.staticDir, file)
    fs.readFile(fullPath, (err, data) => {
      if (err) {
        send(res, 404, { error: 'Not found' })
        return
      }
      setSecurityHeaders(res)
      res.statusCode = 200
      res.setHeader(
        'Content-Type',
        ContentTypes[path.extname(file)] ?? 'application/octet-stream'
      )
      res.setHeader('Cache-Control', 'no-cache')
      res.end(data)
    })
  }
}

function setSecurityHeaders(res: ServerResponse) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Strict-Transport-Security', 'max-age=31536000')
}

function send(res: ServerResponse, status: number, body: unknown) {
  if (res.headersSent) {
    return
  }
  setSecurityHeaders(res)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body ?? null))
}

/** Read a JSON body; undefined if it's too big or not JSON. */
function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise(resolve => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MaxBodyBytes) {
        resolve(undefined)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim().length === 0) {
        resolve(null)
        return
      }
      try {
        resolve(JSON.parse(text))
      } catch {
        resolve(undefined)
      }
    })
    req.on('error', () => resolve(undefined))
  })
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('The computer took too long to answer.')),
      ms
    )
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      error => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/**
 * This computer's addresses, best first: home and office networks, then
 * private-network apps like Tailscale, then any others (such as a VPN's).
 */
export function getLocalAddresses(): ReadonlyArray<string> {
  const addresses: string[] = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list ?? []) {
      if (
        !info.internal &&
        info.family === 'IPv4' &&
        !info.address.startsWith('169.254.')
      ) {
        addresses.push(info.address)
      }
    }
  }
  return addresses.sort((a, b) => addressPreference(a) - addressPreference(b))
}
