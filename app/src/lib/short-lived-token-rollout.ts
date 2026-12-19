import { probeEndpointVersion } from './api'
import { isGHES, supportsShortLivedTokens } from './endpoint-capabilities'
import { enableShortLivedTokens } from './feature-flag'

const requestTimeout = 5_000

/**
 * Whether to ask for short-lived tokens when signing in.
 *
 * GitHub decides this rollout per install by asking its servers with the
 * install's ID; this build doesn't contact them, so it only follows the
 * feature flag (and otherwise keeps the long-lived token sign-in). For
 * GitHub Enterprise Server it first asks that server for its version, as
 * only 3.23 and later support short-lived tokens.
 */
export async function shouldRequestShortLivedTokens(
  endpoint: string
): Promise<boolean> {
  if (isGHES(endpoint)) {
    await probeEndpointVersion(endpoint, requestTimeout)
    if (!supportsShortLivedTokens(endpoint)) {
      return false
    }
  }

  return enableShortLivedTokens()
}
