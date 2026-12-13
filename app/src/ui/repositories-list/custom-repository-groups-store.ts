import { Emitter, Disposable } from 'event-kit'
import {
  getBoolean,
  setBoolean,
  getNumber,
  setNumber,
  getObject,
  setObject,
} from '../../lib/local-storage'

/** A user-defined group used to organize repositories in the sidebar. */
export interface ICustomRepositoryGroup {
  readonly id: string
  readonly name: string
  /**
   * A hex color (e.g. `'#e53935'`) used to tint the group's background in
   * the sidebar, or `undefined` if the group has no color set. One of
   * `GroupColorPalette`'s `hex` values, though nothing enforces that.
   */
  readonly color?: string
}

/** A preset color choice offered when setting a group's color. */
export interface IGroupColorOption {
  readonly id: string
  readonly label: string
  readonly hex: string
}

/**
 * The preset colors offered for tinting a group's background. Kept to a
 * small, curated palette (rather than a free-form color picker) since
 * group colors are rendered as light background tints, not full-strength
 * swatches — an arbitrary color could easily end up unreadable against
 * the app's light/dark themes.
 */
export const GroupColorPalette: ReadonlyArray<IGroupColorOption> = [
  { id: 'red', label: 'Red', hex: '#e53935' },
  { id: 'orange', label: 'Orange', hex: '#f4511e' },
  { id: 'yellow', label: 'Yellow', hex: '#f9a825' },
  { id: 'green', label: 'Green', hex: '#43a047' },
  { id: 'teal', label: 'Teal', hex: '#00897b' },
  { id: 'blue', label: 'Blue', hex: '#1e88e5' },
  { id: 'purple', label: 'Purple', hex: '#8e24aa' },
  { id: 'pink', label: 'Pink', hex: '#d81b60' },
  { id: 'grey', label: 'Grey', hex: '#757575' },
]

/**
 * Convert a `#rrggbb` hex color into an `rgba(...)` string at the given
 * alpha, for use as a light background tint. Falls back to fully
 * transparent if `hex` isn't a recognizable `#rrggbb` string.
 */
export function hexToRgba(hex: string, alpha: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (match === null) {
    return 'rgba(0, 0, 0, 0)'
  }

  const value = match[1]
  const r = parseInt(value.substring(0, 2), 16)
  const g = parseInt(value.substring(2, 4), 16)
  const b = parseInt(value.substring(4, 6), 16)

  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/**
 * The identifier used for the built-in group that contains repositories
 * which haven't been assigned to a custom group.
 */
export const OtherGroupId = 'other'

interface IPersistedGroupsData {
  readonly groups: ReadonlyArray<ICustomRepositoryGroup>
  /** Maps a repository id (as a string) to the id of the group it belongs to */
  readonly repositoryGroups: { readonly [repositoryId: string]: string }
  /**
   * Whether the user has arranged the groups themselves. When true, the
   * order of `groups` is the order shown; otherwise groups are shown A–Z.
   */
  readonly customOrder?: boolean
}

const GroupsStorageKey = 'repositories-sidebar/custom-groups'
const CollapsedGroupsStorageKey = 'repositories-sidebar/collapsed-groups'
const SidebarWidthKey = 'repositories-sidebar/width'
const SidebarCollapsedKey = 'repositories-sidebar/collapsed'
const ShowSidebarKey = 'repositories-sidebar/visible'

export const DefaultSidebarWidth = 220
export const MinSidebarWidth = 150
export const MaxSidebarWidth = 400

const emptyData: IPersistedGroupsData = { groups: [], repositoryGroups: {} }

const emitter = new Emitter()

/**
 * Register a callback for whenever groups, assignments or collapsed state
 * change — from the sidebar, an import, or anywhere else.
 */
export function onCustomGroupsChanged(fn: () => void): Disposable {
  return emitter.on('did-change', fn)
}

function notifyChanged() {
  emitter.emit('did-change', null)
}

function readData(): IPersistedGroupsData {
  const data = getObject<IPersistedGroupsData>(GroupsStorageKey)
  if (
    data === undefined ||
    data === null ||
    !Array.isArray(data.groups) ||
    typeof data.repositoryGroups !== 'object' ||
    data.repositoryGroups === null
  ) {
    return emptyData
  }
  return data
}

function writeData(data: IPersistedGroupsData) {
  setObject(GroupsStorageKey, data)
  notifyChanged()
}

function byName(x: ICustomRepositoryGroup, y: ICustomRepositoryGroup) {
  return x.name.localeCompare(y.name, undefined, { sensitivity: 'base' })
}

function displayOrder(
  data: IPersistedGroupsData
): ReadonlyArray<ICustomRepositoryGroup> {
  return data.customOrder === true ? data.groups : [...data.groups].sort(byName)
}

/**
 * Get all user-defined groups in the order the sidebar shows them: the
 * user's own order once they've moved a group, otherwise A–Z.
 */
export function getCustomGroups(): ReadonlyArray<ICustomRepositoryGroup> {
  return displayOrder(readData())
}

/** Whether the user has arranged the groups in their own order. */
export function hasCustomGroupOrder(): boolean {
  return readData().customOrder === true
}

/**
 * Move a group to `index` in the displayed order (clamped to the list).
 * From then on, groups keep the user's order instead of A–Z.
 */
export function moveCustomGroup(groupId: string, index: number) {
  const data = readData()
  const groups = [...displayOrder(data)]
  const from = groups.findIndex(g => g.id === groupId)
  if (from === -1) {
    return
  }
  const [group] = groups.splice(from, 1)
  const to = Math.max(0, Math.min(index, groups.length))
  groups.splice(to, 0, group)
  writeData({ ...data, groups, customOrder: true })
}

export type GroupMove = 'up' | 'down' | 'top' | 'bottom'

/** Move a group one step, or to either end, of the displayed order. */
export function moveCustomGroupBy(groupId: string, move: GroupMove) {
  const groups = getCustomGroups()
  const index = groups.findIndex(g => g.id === groupId)
  if (index === -1) {
    return
  }
  const target =
    move === 'up'
      ? index - 1
      : move === 'down'
      ? index + 1
      : move === 'top'
      ? 0
      : groups.length - 1
  if (target !== index && target >= 0 && target < groups.length) {
    moveCustomGroup(groupId, target)
  }
}

/**
 * Where a dragged group lands when dropped before or after `targetId`, as an
 * index for `moveCustomGroup`. Dropping on the "Other" group puts it last.
 * Returns null when the drop wouldn't move anything.
 */
export function getGroupDropIndex(
  orderedIds: ReadonlyArray<string>,
  draggedId: string,
  targetId: string,
  position: 'before' | 'after'
): number | null {
  const from = orderedIds.indexOf(draggedId)
  if (from === -1 || draggedId === targetId) {
    return null
  }
  const rest = orderedIds.filter(id => id !== draggedId)
  let to: number
  if (targetId === OtherGroupId) {
    to = rest.length
  } else {
    const target = rest.indexOf(targetId)
    if (target === -1) {
      return null
    }
    to = position === 'before' ? target : target + 1
  }
  return to === from ? null : to
}

/** Go back to showing groups A–Z. */
export function sortCustomGroupsByName() {
  const data = readData()
  writeData({
    ...data,
    groups: [...data.groups].sort(byName),
    customOrder: false,
  })
}

/**
 * Put groups in the order of `names` (case-insensitive); groups not named
 * keep their relative order after them. Used when importing settings.
 */
export function setCustomGroupOrderByName(names: ReadonlyArray<string>) {
  const data = readData()
  const rank = new Map(names.map((n, i) => [n.toLowerCase(), i]))
  const current = displayOrder(data)
  const groups = [...current].sort((x, y) => {
    const rx = rank.get(x.name.toLowerCase()) ?? names.length
    const ry = rank.get(y.name.toLowerCase()) ?? names.length
    return rx - ry || current.indexOf(x) - current.indexOf(y)
  })
  writeData({ ...data, groups, customOrder: true })
}

/** Create a new, empty custom group with the given name. */
export function createCustomGroup(name: string): ICustomRepositoryGroup {
  const data = readData()
  const group: ICustomRepositoryGroup = { id: createGroupId(), name }
  writeData({ ...data, groups: [...data.groups, group] })
  return group
}

/** Rename an existing custom group. */
export function renameCustomGroup(groupId: string, name: string) {
  const data = readData()
  writeData({
    ...data,
    groups: data.groups.map(g => (g.id === groupId ? { ...g, name } : g)),
  })
}

/**
 * Set (or, passing `null`, clear) a custom group's background tint color.
 */
export function setGroupColor(groupId: string, color: string | null) {
  const data = readData()
  writeData({
    ...data,
    groups: data.groups.map(g =>
      g.id === groupId ? { ...g, color: color ?? undefined } : g
    ),
  })
}

/**
 * Delete a custom group. Repositories that were assigned to this group
 * become ungrouped (i.e. they'll show up in the "Other" section).
 */
export function deleteCustomGroup(groupId: string) {
  const data = readData()
  const repositoryGroups: { [repositoryId: string]: string } = {
    ...data.repositoryGroups,
  }

  for (const key of Object.keys(repositoryGroups)) {
    if (repositoryGroups[key] === groupId) {
      delete repositoryGroups[key]
    }
  }

  writeData({
    ...data,
    groups: data.groups.filter(g => g.id !== groupId),
    repositoryGroups,
  })
}

/** Get a map of repository id -> group id for all assigned repositories. */
export function getRepositoryGroupAssignments(): ReadonlyMap<number, string> {
  const { repositoryGroups } = readData()
  const map = new Map<number, string>()

  for (const [repositoryId, groupId] of Object.entries(repositoryGroups)) {
    const id = parseInt(repositoryId, 10)
    if (!isNaN(id)) {
      map.set(id, groupId)
    }
  }

  return map
}

/**
 * Assign a repository to a custom group, or remove it from any custom
 * group (making it "ungrouped") by passing `null`.
 */
export function setRepositoryGroup(
  repositoryId: number,
  groupId: string | null
) {
  const data = readData()
  const repositoryGroups: { [repositoryId: string]: string } = {
    ...data.repositoryGroups,
  }

  if (groupId === null) {
    delete repositoryGroups[repositoryId.toString()]
  } else {
    repositoryGroups[repositoryId.toString()] = groupId
  }

  writeData({ ...data, repositoryGroups })
}

function createGroupId(): string {
  return `group-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
}

/** Get the set of group ids (including the built-in "Other" group) which are collapsed. */
export function getCollapsedGroupIds(): ReadonlySet<string> {
  const ids = getObject<ReadonlyArray<string>>(CollapsedGroupsStorageKey)
  return new Set(ids ?? [])
}

/** Persist the collapsed state of a single group. */
export function setGroupCollapsed(groupId: string, collapsed: boolean) {
  const collapsedIds = new Set(getCollapsedGroupIds())

  if (collapsed) {
    collapsedIds.add(groupId)
  } else {
    collapsedIds.delete(groupId)
  }

  setObject(CollapsedGroupsStorageKey, Array.from(collapsedIds))
  notifyChanged()
}

/**
 * Find a group by name (case-insensitively), creating it if it doesn't
 * exist. If the group exists without a color and one is given, the color is
 * applied. Used when importing.
 */
export function findOrCreateGroupByName(
  name: string,
  color?: string
): ICustomRepositoryGroup {
  const data = readData()
  const existing = data.groups.find(
    g => g.name.toLowerCase() === name.toLowerCase()
  )

  if (existing !== undefined) {
    if (existing.color === undefined && color !== undefined) {
      setGroupColor(existing.id, color)
      return { ...existing, color }
    }
    return existing
  }

  const group: ICustomRepositoryGroup = { id: createGroupId(), name, color }
  writeData({ ...data, groups: [...data.groups, group] })
  return group
}

/**
 * Assign many repositories to groups in a single write (one storage write
 * and one change notification instead of one per repository).
 */
export function setRepositoryGroups(
  assignments: ReadonlyArray<{
    readonly repositoryId: number
    readonly groupId: string | null
  }>
) {
  if (assignments.length === 0) {
    return
  }

  const data = readData()
  const repositoryGroups: { [repositoryId: string]: string } = {
    ...data.repositoryGroups,
  }

  for (const { repositoryId, groupId } of assignments) {
    if (groupId === null) {
      delete repositoryGroups[repositoryId.toString()]
    } else {
      repositoryGroups[repositoryId.toString()] = groupId
    }
  }

  writeData({ ...data, repositoryGroups })
}

/** Get the persisted width of the repositories sidebar. */
export function getSidebarWidth(): number {
  return getNumber(SidebarWidthKey, DefaultSidebarWidth)
}

/** Persist the width of the repositories sidebar. */
export function setSidebarWidth(width: number) {
  setNumber(SidebarWidthKey, width)
}

/** Get whether the repositories sidebar is collapsed. */
export function getSidebarCollapsed(): boolean {
  return getBoolean(SidebarCollapsedKey, false)
}

/** Persist whether the repositories sidebar is collapsed. */
export function setSidebarCollapsed(collapsed: boolean) {
  setBoolean(SidebarCollapsedKey, collapsed)
}

/**
 * Whether the repositories sidebar is shown at all (Preferences →
 * Appearance). When it's off, repositories are picked from the toolbar's
 * repository list instead.
 */
export function getShowRepositoriesSidebar(): boolean {
  return getBoolean(ShowSidebarKey, true)
}

export function setShowRepositoriesSidebar(show: boolean) {
  if (show !== getShowRepositoriesSidebar()) {
    setBoolean(ShowSidebarKey, show)
    notifyChanged()
  }
}
