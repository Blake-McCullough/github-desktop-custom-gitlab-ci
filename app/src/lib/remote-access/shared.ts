/**
 * Remote access: a small HTTPS server the app runs so a paired phone on the
 * same network can see repositories and fetch, pull, push, commit and switch
 * branches. These types are shared by the main process (which runs the
 * server and handles pairing) and the renderer (which carries out requests
 * with the same code the app uses).
 */

/** The default port the server listens on. */
export const DefaultRemoteAccessPort = 47400

/** How long a pairing code stays valid. */
export const PairingCodeLifetimeMs = 5 * 60 * 1000

/** When to ask on the computer before a phone changes something. */
export type RemoteConfirmMode = 'never' | 'risky' | 'all'

/** A phone (or other device) that has been paired. */
export interface IRemoteDevice {
  readonly id: string
  readonly name: string
  readonly pairedAt: number
  readonly lastSeenAt: number | null
  readonly lastAddress: string | null
}

/** What Options → Remote access shows. */
export interface IRemoteAccessState {
  readonly enabled: boolean
  /** Whether the server is actually listening. */
  readonly running: boolean
  readonly port: number
  /** Addresses on this computer's local networks, best first. */
  readonly addresses: ReadonlyArray<string>
  /** SHA-256 fingerprint of the HTTPS certificate, as colon-separated hex. */
  readonly fingerprint: string | null
  readonly devices: ReadonlyArray<IRemoteDevice>
  readonly confirmMode: RemoteConfirmMode
  /** Why the server couldn't start, if it couldn't. */
  readonly error: string | null
  /** Addresses outside private networks the user has allowed (e.g. a VPN). */
  readonly allowedAddresses: ReadonlyArray<string>
  /** Recent connections that were turned away, newest first. */
  readonly refused: ReadonlyArray<IRefusedConnection>
}

/** A connection the server turned away because of where it came from. */
export interface IRefusedConnection {
  readonly address: string
  readonly lastAt: number
  readonly count: number
}

export interface IRemoteAccessSettingsUpdate {
  readonly enabled?: boolean
  readonly port?: number
  readonly confirmMode?: RemoteConfirmMode
}

/** A one-time code for pairing a new device. */
export interface IPairingInfo {
  readonly code: string
  /** The address to open on the phone, with the code in its fragment. */
  readonly url: string
  readonly expiresAt: number
}

/** An API request from a paired device, passed to the renderer to carry out. */
export interface IRemoteRequest {
  readonly id: string
  readonly method: 'GET' | 'POST'
  /** The path below `/api`, e.g. `/repos/3/push`. */
  readonly path: string
  readonly body: unknown
  readonly device: { readonly id: string; readonly name: string }
}

export interface IRemoteResponse {
  readonly status: number
  readonly body: unknown
}

/** A question for the computer before a phone carries out an action. */
export interface IRemoteConfirmation {
  readonly deviceName: string
  /** What the phone wants to do, e.g. "force push main in payments-api". */
  readonly action: string
  /** Force pushes and the like, which can lose work. */
  readonly risky: boolean
}

/** Decide whether a confirmation needs asking on the computer. */
export function needsDesktopConfirmation(
  mode: RemoteConfirmMode,
  risky: boolean
) {
  return mode === 'all' || (mode === 'risky' && risky)
}

function ipv4ToNumber(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) {
    return null
  }
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null
    }
    const n = Number(part)
    if (n > 255) {
      return null
    }
    value = value * 256 + n
  }
  return value
}

function inRange(ip: number, base: string, bits: number) {
  const start = ipv4ToNumber(base)!
  const size = 2 ** (32 - bits)
  return ip >= start && ip < start + size
}

/**
 * Whether an address belongs to a private network: home and office ranges,
 * link-local, this computer, and the 100.64/10 range that Tailscale and
 * similar private-network apps use. Anything else is refused.
 */
export function isLocalNetworkAddress(address: string | undefined): boolean {
  if (address === undefined || address.length === 0) {
    return false
  }
  let ip = address.toLowerCase()
  const zone = ip.indexOf('%')
  if (zone !== -1) {
    ip = ip.substring(0, zone)
  }
  if (ip.startsWith('::ffff:') && ip.includes('.')) {
    ip = ip.substring('::ffff:'.length)
  }

  const v4 = ipv4ToNumber(ip)
  if (v4 !== null) {
    return (
      inRange(v4, '10.0.0.0', 8) ||
      inRange(v4, '172.16.0.0', 12) ||
      inRange(v4, '192.168.0.0', 16) ||
      inRange(v4, '127.0.0.0', 8) ||
      inRange(v4, '169.254.0.0', 16) ||
      inRange(v4, '100.64.0.0', 10)
    )
  }

  if (!ip.includes(':')) {
    return false
  }
  if (ip === '::1') {
    return true
  }
  const first = parseInt(ip.split(':')[0] || '0', 16)
  // fc00::/7 (unique local, which Tailscale also uses) and fe80::/10.
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80
}

/** An address without an IPv6 zone or IPv4-mapped prefix, in lower case. */
export function normalizeAddress(address: string): string {
  let ip = address.trim().toLowerCase()
  const zone = ip.indexOf('%')
  if (zone !== -1) {
    ip = ip.substring(0, zone)
  }
  if (ip.startsWith('::ffff:') && ip.includes('.')) {
    ip = ip.substring('::ffff:'.length)
  }
  return ip
}

/**
 * Whether a connection from `address` may reach the server: any private
 * network, or an address the user allowed (such as a VPN's).
 */
export function isAllowedAddress(
  address: string | undefined,
  allowed: ReadonlyArray<string>
): boolean {
  if (address === undefined || address.length === 0) {
    return false
  }
  return (
    isLocalNetworkAddress(address) ||
    allowed.includes(normalizeAddress(address))
  )
}

/** Rank an address for showing in the QR code: home networks first. */
export function addressPreference(address: string): number {
  if (address.startsWith('192.168.')) {
    return 0
  }
  if (address.startsWith('10.')) {
    return 1
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) {
    return 2
  }
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address)) {
    return 3
  }
  return 4
}

const PairingAlphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** A pairing code that's easy to read and type: 8 letters and digits. */
export function makePairingCode(randomBytes: Uint8Array): string {
  let code = ''
  for (let i = 0; i < 8; i++) {
    code += PairingAlphabet[randomBytes[i] % PairingAlphabet.length]
  }
  return code
}

/** Normalise a typed pairing code: upper case, no spaces or dashes. */
export function normalizePairingCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, '')
}

/** The address a phone opens to pair, with the code in the fragment. */
export function getPairingUrl(address: string, port: number, code: string) {
  const host = address.includes(':') ? `[${address}]` : address
  return `https://${host}:${port}/#pair=${code}`
}

/** Keep a device name readable and short. */
export function cleanDeviceName(name: unknown): string {
  const text =
    typeof name === 'string'
      ? name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
      : ''
  return (text.length > 0 ? text : 'Phone').slice(0, 60)
}
