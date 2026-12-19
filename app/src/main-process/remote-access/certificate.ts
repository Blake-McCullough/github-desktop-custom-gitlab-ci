import * as crypto from 'crypto'

/**
 * A minimal self-signed certificate for the remote access server, built with
 * Node's crypto (an EC P-256 key signed with ECDSA/SHA-256). Phones show a
 * one-time warning for it; after that the connection is encrypted.
 */

export interface ISelfSignedCertificate {
  /** PEM-encoded private key (PKCS#8). */
  readonly key: string
  /** PEM-encoded certificate. */
  readonly cert: string
  readonly notAfter: number
}

// ----- DER encoding ----------------------------------------------------

function encodeLength(length: number): Buffer {
  if (length < 0x80) {
    return Buffer.from([length])
  }
  const bytes: number[] = []
  let n = length
  while (n > 0) {
    bytes.unshift(n & 0xff)
    n = Math.floor(n / 256)
  }
  return Buffer.from([0x80 | bytes.length, ...bytes])
}

function tlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from([tag]),
    encodeLength(content.length),
    content,
  ])
}

const sequence = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items))
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items))
const utf8 = (text: string) => tlv(0x0c, Buffer.from(text, 'utf8'))
const octetString = (content: Buffer) => tlv(0x04, content)
const bitString = (content: Buffer) =>
  tlv(0x03, Buffer.concat([Buffer.from([0]), content]))
const explicit = (n: number, content: Buffer) => tlv(0xa0 + n, content)
const contextPrimitive = (n: number, content: Buffer) => tlv(0x80 + n, content)
const derBoolean = (value: boolean) =>
  tlv(0x01, Buffer.from([value ? 0xff : 0]))

function integer(content: Buffer): Buffer {
  // Keep it positive: a leading 1 bit would make it negative.
  const value =
    content[0] & 0x80 ? Buffer.concat([Buffer.from([0]), content]) : content
  return tlv(0x02, value)
}

function objectId(oid: string): Buffer {
  const parts = oid.split('.').map(Number)
  const bytes: number[] = [parts[0] * 40 + parts[1]]
  for (const part of parts.slice(2)) {
    const chunk: number[] = [part & 0x7f]
    let n = Math.floor(part / 128)
    while (n > 0) {
      chunk.unshift((n & 0x7f) | 0x80)
      n = Math.floor(n / 128)
    }
    bytes.push(...chunk)
  }
  return tlv(0x06, Buffer.from(bytes))
}

function time(date: Date): Buffer {
  const pad = (n: number) => n.toString().padStart(2, '0')
  const y = date.getUTCFullYear()
  const body =
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  // UTCTime up to 2049, GeneralizedTime after, as RFC 5280 requires.
  return y < 2050
    ? tlv(0x17, Buffer.from(pad(y % 100) + body, 'ascii'))
    : tlv(0x18, Buffer.from(y.toString() + body, 'ascii'))
}

function name(commonName: string, organization: string) {
  return sequence(
    set(sequence(objectId('2.5.4.10'), utf8(organization))),
    set(sequence(objectId('2.5.4.3'), utf8(commonName)))
  )
}

function ipBytes(address: string): Buffer | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) {
    return Buffer.from(address.split('.').map(Number))
  }
  return null
}

const EcdsaWithSha256 = sequence(objectId('1.2.840.10045.4.3.2'))

/**
 * Make a new self-signed certificate valid for `days` days, for localhost
 * and the given IPv4 addresses.
 */
export async function createSelfSignedCertificate(
  commonName: string,
  addresses: ReadonlyArray<string>,
  days: number = 825
): Promise<ISelfSignedCertificate> {
  const { privateKey, publicKey } = await new Promise<{
    publicKey: crypto.KeyObject
    privateKey: crypto.KeyObject
  }>((resolve, reject) =>
    crypto.generateKeyPair(
      'ec',
      { namedCurve: 'prime256v1' },
      (err, publicKey, privateKey) =>
        err ? reject(err) : resolve({ publicKey, privateKey })
    )
  )

  const serial = crypto.randomBytes(16)
  serial[0] &= 0x7f
  serial[0] |= 0x01

  const notBefore = new Date(Date.now() - 60 * 60 * 1000)
  const notAfter = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
  const subject = name(commonName, 'GitHub Desktop Custom')

  const altNames = [contextPrimitive(2, Buffer.from('localhost', 'ascii'))]
  for (const address of addresses) {
    const bytes = ipBytes(address)
    if (bytes !== null) {
      altNames.push(contextPrimitive(7, bytes))
    }
  }

  const extensions = sequence(
    // Subject alternative names
    sequence(objectId('2.5.29.17'), octetString(sequence(...altNames))),
    // Basic constraints: not a CA (critical)
    sequence(objectId('2.5.29.19'), derBoolean(true), octetString(sequence())),
    // Key usage: digital signature (critical)
    sequence(
      objectId('2.5.29.15'),
      derBoolean(true),
      octetString(tlv(0x03, Buffer.from([0x07, 0x80])))
    ),
    // Extended key usage: TLS server
    sequence(
      objectId('2.5.29.37'),
      octetString(sequence(objectId('1.3.6.1.5.5.7.3.1')))
    )
  )

  const tbs = sequence(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    EcdsaWithSha256,
    subject,
    sequence(time(notBefore), time(notAfter)),
    subject,
    publicKey.export({ type: 'spki', format: 'der' }),
    explicit(3, extensions)
  )

  const signature = crypto.sign('sha256', tbs, {
    key: privateKey,
    dsaEncoding: 'der',
  })
  const der = sequence(tbs, EcdsaWithSha256, bitString(signature))

  const base64 = der.toString('base64').replace(/(.{64})/g, '$1\n')
  const cert = `-----BEGIN CERTIFICATE-----\n${base64.trim()}\n-----END CERTIFICATE-----\n`
  const key = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

  return { key, cert, notAfter: notAfter.getTime() }
}

/** SHA-256 fingerprint of a PEM certificate, as colon-separated hex. */
export function getCertificateFingerprint(cert: string): string {
  return new crypto.X509Certificate(cert).fingerprint256
}
