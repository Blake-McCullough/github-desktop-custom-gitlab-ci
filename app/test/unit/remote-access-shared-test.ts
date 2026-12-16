import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  addressPreference,
  cleanDeviceName,
  getPairingUrl,
  isAllowedAddress,
  isLocalNetworkAddress,
  makePairingCode,
  needsDesktopConfirmation,
  normalizePairingCode,
} from '../../src/lib/remote-access/shared'

describe('remote access helpers', () => {
  it('only lets private-network addresses in', () => {
    for (const ok of [
      '192.168.1.20',
      '10.0.0.5',
      '172.16.4.1',
      '172.31.255.255',
      '127.0.0.1',
      '169.254.10.10',
      '100.101.102.103', // Tailscale
      '::1',
      '::ffff:192.168.0.9',
      'fe80::1%en0',
      'fd7a:115c:a1e0::1', // Tailscale IPv6
    ]) {
      assert.equal(isLocalNetworkAddress(ok), true, ok)
    }
    for (const bad of [
      '8.8.8.8',
      '172.32.0.1',
      '100.128.0.1',
      '192.169.0.1',
      '2001:4860:4860::8888',
      '::ffff:1.1.1.1',
      '',
      undefined,
      'not-an-ip',
      '300.1.1.1',
    ]) {
      assert.equal(isLocalNetworkAddress(bad), false, String(bad))
    }
  })

  it('prefers home-network addresses for the QR code', () => {
    const list = ['100.70.1.2', '10.1.1.1', '192.168.1.5', '172.20.0.3']
    list.sort((a, b) => addressPreference(a) - addressPreference(b))
    assert.deepEqual(list, [
      '192.168.1.5',
      '10.1.1.1',
      '172.20.0.3',
      '100.70.1.2',
    ])
  })

  it('makes readable pairing codes and accepts them typed loosely', () => {
    const code = makePairingCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 30]))
    assert.equal(code, 'ABCDEFG9')
    assert.match(code, /^[A-Z2-9]{8}$/)
    assert.equal(normalizePairingCode(' abcd-efg9 '), 'ABCDEFG9')
  })

  it('builds the pairing address, bracketing IPv6', () => {
    assert.equal(
      getPairingUrl('192.168.1.5', 47400, 'ABCDEFGH'),
      'https://192.168.1.5:47400/#pair=ABCDEFGH'
    )
    assert.equal(
      getPairingUrl('fe80::1', 47400, 'X'),
      'https://[fe80::1]:47400/#pair=X'
    )
  })

  it('cleans device names', () => {
    assert.equal(cleanDeviceName('  Alex’s iPhone\n'), 'Alex’s iPhone')
    assert.equal(cleanDeviceName(42), 'Phone')
    assert.equal(cleanDeviceName('x'.repeat(100)).length, 60)
  })

  it('asks on the computer according to the setting', () => {
    assert.equal(needsDesktopConfirmation('never', true), false)
    assert.equal(needsDesktopConfirmation('risky', false), false)
    assert.equal(needsDesktopConfirmation('risky', true), true)
    assert.equal(needsDesktopConfirmation('all', false), true)
  })

  it('lets in addresses the user allowed, such as a VPN', () => {
    assert.equal(isAllowedAddress('203.0.113.7', []), false)
    assert.equal(isAllowedAddress('203.0.113.7', ['203.0.113.7']), true)
    assert.equal(isAllowedAddress('::ffff:203.0.113.7', ['203.0.113.7']), true)
    assert.equal(isAllowedAddress('203.0.113.8', ['203.0.113.7']), false)
    assert.equal(isAllowedAddress('192.168.1.4', []), true)
    assert.equal(isAllowedAddress(undefined, ['203.0.113.7']), false)
  })
})
