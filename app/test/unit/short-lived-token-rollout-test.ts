import assert from 'node:assert'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { shouldRequestShortLivedTokens } from '../../src/lib/short-lived-token-rollout'
import { enableShortLivedTokens } from '../../src/lib/feature-flag'

describe('shouldRequestShortLivedTokens', () => {
  const development = __DEV__
  const channel = __RELEASE_CHANNEL__
  const preview = process.env.GITHUB_DESKTOP_PREVIEW_FEATURES

  beforeEach(() => {
    Object.assign(globalThis, {
      __DEV__: false,
      __RELEASE_CHANNEL__: 'production',
    })
    delete process.env.GITHUB_DESKTOP_PREVIEW_FEATURES
  })

  afterEach(() => {
    Object.assign(globalThis, {
      __DEV__: development,
      __RELEASE_CHANNEL__: channel,
    })
    if (preview === undefined) {
      delete process.env.GITHUB_DESKTOP_PREVIEW_FEATURES
    } else {
      process.env.GITHUB_DESKTOP_PREVIEW_FEATURES = preview
    }
  })

  for (const build of ['production', 'beta', 'development', 'preview']) {
    it(`follows the ${build} build's opt-in without asking GitHub's servers, and checks GHES's version`, async t => {
      Object.assign(globalThis, {
        __DEV__: build === 'development',
        __RELEASE_CHANNEL__: build === 'beta' ? 'beta' : 'production',
      })
      if (build === 'preview') {
        process.env.GITHUB_DESKTOP_PREVIEW_FEATURES = '1'
      }
      const optedIn = build !== 'production'
      assert.strictEqual(enableShortLivedTokens(), optedIn)

      const ghesCapable = `https://ghes-323-${build}.example.com/api/v3`
      const ghesIncapable = `https://ghes-322-${build}.example.com/api/v3`
      const fetch = t.mock.method(
        globalThis,
        'fetch',
        async (input: RequestInfo | URL, init?: RequestInit) => {
          assert.ok(typeof input === 'string')
          const url = new URL(input)
          // Only the Enterprise server itself is asked, for its version.
          assert.notStrictEqual(url.hostname, 'central.github.com')
          assert.strictEqual(init?.method, 'HEAD')
          assert.strictEqual(url.pathname, '/api/v3/meta')
          const version = url.hostname.includes('323') ? '3.23.0' : '3.22.9'
          return new Response(null, {
            status: 200,
            headers: { 'x-github-enterprise-version': version },
          })
        }
      )

      for (const endpoint of [
        'https://api.github.com',
        'https://api.customer.ghe.com',
        ghesCapable,
      ]) {
        assert.strictEqual(
          await shouldRequestShortLivedTokens(endpoint),
          optedIn
        )
      }
      assert.strictEqual(
        await shouldRequestShortLivedTokens(ghesIncapable),
        false
      )
      assert.strictEqual(fetch.mock.callCount(), 2)
    })
  }
})
