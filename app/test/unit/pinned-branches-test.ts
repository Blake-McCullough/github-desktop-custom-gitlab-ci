import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'
import {
  getPinnedBranches,
  getPinnedBranchNames,
  isBranchPinned,
  onPinnedBranchesChanged,
  pinBranch,
  renamePinnedBranch,
  unpinBranch,
} from '../../src/lib/pinned-branches'
import { Branch, BranchType } from '../../src/models/branch'
import { CommitIdentity } from '../../src/models/commit-identity'

describe('pinned branches', () => {
  beforeEach(() => localStorage.clear())

  it('pins and unpins per repository, in pin order', () => {
    pinBranch(1, 'feature/b')
    pinBranch(1, 'feature/a')
    pinBranch(1, 'feature/b')
    pinBranch(2, 'main')

    assert.deepEqual(getPinnedBranchNames(1), ['feature/b', 'feature/a'])
    assert.deepEqual(getPinnedBranchNames(2), ['main'])
    assert.equal(isBranchPinned(1, 'main'), false)

    unpinBranch(1, 'feature/b')
    assert.deepEqual(getPinnedBranchNames(1), ['feature/a'])
  })

  it('keeps a pin through a rename and notifies listeners', () => {
    let calls = 0
    const unsubscribe = onPinnedBranchesChanged(() => calls++)
    pinBranch(3, 'old-name')
    renamePinnedBranch(3, 'old-name', 'new-name')
    renamePinnedBranch(3, 'not-pinned', 'whatever')
    unsubscribe()
    pinBranch(3, 'later')

    assert.deepEqual(getPinnedBranchNames(3), ['new-name', 'later'])
    assert.equal(calls, 2)
  })

  it('ignores bad stored data', () => {
    localStorage.setItem('pinned-branches/4', '{not json')
    assert.deepEqual(getPinnedBranchNames(4), [])
    localStorage.setItem('pinned-branches/4', '["ok", 5, null]')
    assert.deepEqual(getPinnedBranchNames(4), ['ok'])
  })

  it('only returns pinned branches that still exist', () => {
    const tip = {
      sha: 'abc',
      author: new CommitIdentity('a', 'a@b', new Date()),
    }
    const a = new Branch('a', null, tip, BranchType.Local, '')
    const b = new Branch('origin/b', null, tip, BranchType.Remote, '')
    assert.deepEqual(
      getPinnedBranches(['origin/b', 'gone', 'a'], [a, b]).map(x => x.name),
      ['origin/b', 'a']
    )
  })
})
