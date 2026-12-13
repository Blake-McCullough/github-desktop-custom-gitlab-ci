import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'
import {
  createCustomGroup,
  deleteCustomGroup,
  getCustomGroups,
  getGroupDropIndex,
  hasCustomGroupOrder,
  moveCustomGroup,
  moveCustomGroupBy,
  OtherGroupId,
  setCustomGroupOrderByName,
  sortCustomGroupsByName,
} from '../../src/ui/repositories-list/custom-repository-groups-store'

const names = () => getCustomGroups().map(g => g.name)

describe('custom group order', () => {
  beforeEach(() => localStorage.clear())

  it('shows groups A–Z until one is moved', () => {
    createCustomGroup('Work')
    createCustomGroup('archive')
    createCustomGroup('Clients')
    assert.deepEqual(names(), ['archive', 'Clients', 'Work'])
    assert.equal(hasCustomGroupOrder(), false)
  })

  it('keeps the order the user sets', () => {
    const work = createCustomGroup('Work')
    createCustomGroup('Archive')
    const clients = createCustomGroup('Clients')

    moveCustomGroup(work.id, 0)
    assert.deepEqual(names(), ['Work', 'Archive', 'Clients'])
    assert.equal(hasCustomGroupOrder(), true)

    moveCustomGroupBy(clients.id, 'up')
    assert.deepEqual(names(), ['Work', 'Clients', 'Archive'])
    moveCustomGroupBy(work.id, 'bottom')
    assert.deepEqual(names(), ['Clients', 'Archive', 'Work'])
    moveCustomGroupBy(clients.id, 'up')
    assert.deepEqual(names(), ['Clients', 'Archive', 'Work'])

    // New groups go last; deleting one keeps the rest in place.
    createCustomGroup('Aardvark')
    assert.deepEqual(names(), ['Clients', 'Archive', 'Work', 'Aardvark'])
    deleteCustomGroup(clients.id)
    assert.deepEqual(names(), ['Archive', 'Work', 'Aardvark'])
    assert.equal(hasCustomGroupOrder(), true)

    sortCustomGroupsByName()
    assert.deepEqual(names(), ['Aardvark', 'Archive', 'Work'])
    assert.equal(hasCustomGroupOrder(), false)
  })

  it('orders groups by name from a settings backup', () => {
    createCustomGroup('A')
    createCustomGroup('B')
    createCustomGroup('C')
    setCustomGroupOrderByName(['c', 'a'])
    assert.deepEqual(names(), ['C', 'A', 'B'])
  })

  it('works out where a dragged group lands', () => {
    const ids = ['a', 'b', 'c', 'd']
    assert.equal(getGroupDropIndex(ids, 'd', 'a', 'before'), 0)
    assert.equal(getGroupDropIndex(ids, 'a', 'c', 'after'), 2)
    assert.equal(getGroupDropIndex(ids, 'a', 'c', 'before'), 1)
    assert.equal(getGroupDropIndex(ids, 'b', OtherGroupId, 'before'), 3)
    // Drops that wouldn't move anything
    assert.equal(getGroupDropIndex(ids, 'b', 'b', 'after'), null)
    assert.equal(getGroupDropIndex(ids, 'b', 'a', 'after'), null)
    assert.equal(getGroupDropIndex(ids, 'b', 'c', 'before'), null)
    assert.equal(getGroupDropIndex(ids, 'd', OtherGroupId, 'before'), null)
  })
})
