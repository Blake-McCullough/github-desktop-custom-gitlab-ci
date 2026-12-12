import { Branch } from '../models/branch'

/**
 * Branches the user has pinned, kept per repository in local storage so they
 * show at the top of the branch list.
 */

const StorageKeyPrefix = 'pinned-branches/'

type Listener = () => void
const listeners = new Set<Listener>()

function storageKey(repositoryId: number) {
  return `${StorageKeyPrefix}${repositoryId}`
}

/** Read the names of the pinned branches, in the order they were pinned. */
export function getPinnedBranchNames(
  repositoryId: number
): ReadonlyArray<string> {
  try {
    const raw = localStorage.getItem(storageKey(repositoryId))
    if (raw === null) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((n): n is string => typeof n === 'string')
      : []
  } catch {
    return []
  }
}

function setPinnedBranchNames(
  repositoryId: number,
  names: ReadonlyArray<string>
) {
  const key = storageKey(repositoryId)
  try {
    if (names.length === 0) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, JSON.stringify(names))
    }
  } catch (e) {
    log.error('Failed to save pinned branches', e)
  }
  listeners.forEach(l => l())
}

export function isBranchPinned(repositoryId: number, branchName: string) {
  return getPinnedBranchNames(repositoryId).includes(branchName)
}

export function pinBranch(repositoryId: number, branchName: string) {
  const names = getPinnedBranchNames(repositoryId)
  if (!names.includes(branchName)) {
    setPinnedBranchNames(repositoryId, [...names, branchName])
  }
}

export function unpinBranch(repositoryId: number, branchName: string) {
  const names = getPinnedBranchNames(repositoryId)
  if (names.includes(branchName)) {
    setPinnedBranchNames(
      repositoryId,
      names.filter(n => n !== branchName)
    )
  }
}

/** Keep a pin when a branch is renamed in the app. */
export function renamePinnedBranch(
  repositoryId: number,
  oldName: string,
  newName: string
) {
  const names = getPinnedBranchNames(repositoryId)
  if (names.includes(oldName)) {
    setPinnedBranchNames(
      repositoryId,
      names.map(n => (n === oldName ? newName : n))
    )
  }
}

/** Run `listener` whenever any repository's pins change. */
export function onPinnedBranchesChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * The branches that are pinned and still exist, in pin order. Pins for
 * branches that no longer exist are kept, so they come back if the branch
 * is fetched again.
 */
export function getPinnedBranches(
  pinnedNames: ReadonlyArray<string>,
  allBranches: ReadonlyArray<Branch>
): ReadonlyArray<Branch> {
  const byName = new Map(allBranches.map(b => [b.name, b]))
  const result = new Array<Branch>()
  for (const name of pinnedNames) {
    const branch = byName.get(name)
    if (branch !== undefined) {
      result.push(branch)
    }
  }
  return result
}
