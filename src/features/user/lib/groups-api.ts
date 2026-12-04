/**
 * Org group tree for user org assignment (`GET /public/groups`; used for signup and admin create/edit flows).
 * Normalizes heterogeneous list shapes and supports resolving directory organogram hints.
 */
import { apiGet } from '@/services/apiClient'

type ApiRecord = Record<string, unknown>

function toText(value: unknown) {
  return typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

export type AdminGroupNode = {
  id: string
  name: string
  parentId: string | null
  /** Master organogram code used for nested `/master/.../{code}/...` lookups. */
  code?: string
}

export type DirectoryOrganogramHints = {
  level1Id?: string
  level2Id?: string
  level3Id?: string
  level4Id?: string
  level1Name?: string
  level2Name?: string
  level3Name?: string
  level4Name?: string
  subGroupId?: string
  subGroupName?: string
  directoryAgencyId?: string
  directoryAgencyName?: string
}

export type OrgTierSelection = {
  agencyId: string
  agencyName: string
  departmentId: string
  departmentName: string
  divisionId: string
  divisionName: string
  subDivisionId: string
  subDivisionName: string
}

export type OrgTierLocks = {
  agency: boolean
  department: boolean
  division: boolean
  subDivision: boolean
}

/**
 * Top-level agency rows from `GET /admin/groups`.
 * Shape: parent array = agencies → `children` = departments → `children` = divisions → `children` = sub-divisions.
 */
export function extractAdminGroupAgencies(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is ApiRecord => !!item && typeof item === 'object')
  }
  if (!payload || typeof payload !== 'object') return []
  const root = payload as Record<string, unknown>
  const dataObj =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : null
  const candidates = [
    root.agencies,
    dataObj?.agencies,
    root.children,
    dataObj?.children,
    root.data,
    dataObj?.data,
    root.groups,
    dataObj?.groups,
    root.items,
    root.results,
    root.records,
    root.content,
    dataObj?.items,
    dataObj?.results,
    dataObj?.records,
    dataObj?.content,
  ]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is ApiRecord => !!item && typeof item === 'object')
    }
  }
  return []
}

/** @deprecated Prefer `extractAdminGroupAgencies` for `/admin/groups`. */
function extractGroupsList(payload: unknown): ApiRecord[] {
  return extractAdminGroupAgencies(payload)
}

/** Merges id → name from nested group trees and flat node lists (`/public/groups`, `/admin/groups`). */
export function mergeGroupsPayloadIntoLookup(
  lookup: Map<string, string>,
  payload: unknown,
): void {
  for (const [id, name] of groupsPayloadToIdNameLookup(payload)) {
    if (name) lookup.set(id, name)
  }
  for (const node of parseGroupsApiPayloadToNodes(payload)) {
    lookup.set(node.id.toLowerCase(), node.name)
  }
  indexAllGroupRecordsInPayload(payload, lookup)
}

/** Builds a complete id → name map from `/admin/groups` and `/public/groups`. */
export async function fetchGroupsIdNameLookup(): Promise<Map<string, string>> {
  const lookup = new Map<string, string>()
  const [adminPayload, publicPayload] = await Promise.all([
    apiGet<unknown>('/admin/groups'),
    apiGet<unknown>('/public/groups').catch(() => null),
  ])
  mergeGroupsPayloadIntoLookup(lookup, adminPayload)
  if (publicPayload != null) mergeGroupsPayloadIntoLookup(lookup, publicPayload)
  for (const node of parseGroupsApiPayloadToNodes(adminPayload)) {
    lookup.set(node.id.toLowerCase(), node.name)
  }
  if (publicPayload != null) {
    for (const node of parseGroupsApiPayloadToNodes(publicPayload)) {
      lookup.set(node.id.toLowerCase(), node.name)
    }
  }
  return lookup
}

/**
 * Child array keys on `/admin/groups` (each tier usually nests the next under `children`;
 * some payloads also use tier-named keys).
 */
const NESTED_GROUP_CHILD_KEYS = [
  'children',
  'departments',
  'divisions',
  'sub_divisions',
  'subDivisions',
  'sub_division',
  'subdivision',
  'subGroups',
  'sub_groups',
  'childGroups',
] as const

function readGroupNodeId(record: ApiRecord): string {
  return (
    toText(record.id) ||
    toText(record.group_id) ||
    toText(record.groupId) ||
    toText(record.uuid) ||
    toText(record.entity_id) ||
    toText(record.entityId) ||
    toText(record.key)
  ).trim()
}

function readGroupNodeName(record: ApiRecord): string {
  return (
    toText(record.name) ||
    toText(record.group_name) ||
    toText(record.groupName) ||
    toText(record.title) ||
    toText(record.label) ||
    toText(record.text) ||
    toText(record.display_name) ||
    toText(record.displayName) ||
    toText(record.agency_name) ||
    toText(record.agencyName) ||
    toText(record.department_name) ||
    toText(record.division_name) ||
    toText(record.sub_division_name) ||
    toText(record.subDivisionName)
  ).trim()
}

/** Every id-like field on a group row (user `agency_id` may match `entity_id`, not primary `id`). */
const GROUP_RECORD_ID_KEYS = [
  'id',
  'group_id',
  'groupId',
  'uuid',
  'entity_id',
  'entityId',
  'key',
  'agency_id',
  'agencyId',
  'department_id',
  'departmentId',
  'division_id',
  'divisionId',
  'sub_division_id',
  'subDivisionId',
] as const

function readGroupRecordIdAliases(record: ApiRecord): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const key of GROUP_RECORD_ID_KEYS) {
    const id = toText(record[key]).trim()
    if (!id) continue
    const lower = id.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    out.push(id)
  }
  return out
}

/** Index all id aliases on a group row to the same display name. */
export function indexGroupRecordIdAliases(
  lookup: Map<string, string>,
  record: ApiRecord,
  name: string,
): void {
  const label = name.trim()
  if (!label) return
  for (const id of readGroupRecordIdAliases(record)) {
    lookup.set(id.toLowerCase(), label)
  }
}

/** True when any id-like field on the row matches `groupId` (case-insensitive). */
export function groupRecordMatchesId(record: ApiRecord, groupId: string): boolean {
  const want = groupId.trim().toLowerCase()
  if (!want) return false
  return readGroupRecordIdAliases(record).some((id) => id.toLowerCase() === want)
}

/** Deep-walk entire JSON (including `data` envelopes) to index every id + name pair. */
function indexAllGroupRecordsInPayload(payload: unknown, lookup: Map<string, string>): void {
  const seen = new WeakSet<object>()

  const walk = (nodes: unknown): void => {
    if (nodes == null) return
    if (typeof nodes === 'object') {
      if (seen.has(nodes as object)) return
      seen.add(nodes as object)
    }
    if (Array.isArray(nodes)) {
      for (const item of nodes) walk(item)
      return
    }
    if (typeof nodes !== 'object') return

    const record = nodes as ApiRecord
    const name = readGroupNodeName(record)
    if (name) indexGroupRecordIdAliases(lookup, record, name)

    for (const value of Object.values(record)) {
      walk(value)
    }
  }

  walk(payload)
}

/**
 * Collects nested rows from all known child keys.
 * Some trees repeat one id with a short name and a longer one (`… Division`). Keep the longer name
 * so directory labels can match.
 */
function collectGroupChildRows(record: ApiRecord): ApiRecord[] {
  const out: ApiRecord[] = []
  const indexById = new Map<string, number>()
  for (const key of NESTED_GROUP_CHILD_KEYS) {
    const v = record[key]
    if (!Array.isArray(v)) continue
    for (const item of v) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const row = item as ApiRecord
      const id = readGroupNodeId(row).toLowerCase()
      if (!id) {
        out.push(row)
        continue
      }
      const existingIndex = indexById.get(id)
      if (existingIndex == null) {
        indexById.set(id, out.length)
        out.push(row)
        continue
      }
      const previous = out[existingIndex]
      if (previous && readGroupNodeName(row).length > readGroupNodeName(previous).length) {
        out[existingIndex] = row
      }
    }
  }
  return out
}

function nestedGroupChildren(record: ApiRecord): ApiRecord[] {
  return collectGroupChildRows(record)
}

/**
 * Turns nested `/public/groups` payloads (`data[]` with `subGroups`) into flat `AdminGroupNode[]`
 * linked by `parentId`, so CID `OrganogramLevel1`–`OrganogramLevel4` can match tier by tier.
 */
function flattenNestedGroupRecords(items: ApiRecord[], parentFallbackId: string | null): AdminGroupNode[] {
  const out: AdminGroupNode[] = []
  for (const row of items) {
    let n = mapRecordToGroupNode(row)
    if (!n) continue
    if (
      parentFallbackId != null &&
      parentFallbackId !== '' &&
      (n.parentId == null || n.parentId === '')
    ) {
      n = { ...n, parentId: parentFallbackId }
    }
    out.push(n)
    const kids = nestedGroupChildren(row)
    if (kids.length > 0) {
      out.push(...flattenNestedGroupRecords(kids, n.id))
    }
  }
  return out
}

function normalizeParentRef(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const s = String(value).trim()
  if (!s || s === '0') return null
  return s
}

/** Maps one API row into a graph node; skips rows without id+name. */
export function mapRecordToGroupNode(item: ApiRecord): AdminGroupNode | null {
  const id = readGroupNodeId(item)
  const name = readGroupNodeName(item)
  if (!id || !name) return null

  const parentRaw =
    item.parent_id ??
    item.parentId ??
    item.parent_group_id ??
    item.parentGroupId ??
    item.parent ??
    item.agency_id ??
    item.agencyId ??
    item.department_id ??
    item.departmentId ??
    item.division_id ??
    item.divisionId

  let parentId = normalizeParentRef(parentRaw)

  const nestedParent = item.parent
  if (!parentId && nestedParent && typeof nestedParent === 'object' && !Array.isArray(nestedParent)) {
    const po = nestedParent as ApiRecord
    parentId =
      normalizeParentRef(po.id) ??
      normalizeParentRef(po.group_id)
  }

  return { id: id.trim(), name: name.trim(), parentId }
}

/** Parses any `/public/groups` or `/admin/groups` JSON body into a deduped flat node list. */
export function parseGroupsApiPayloadToNodes(payload: unknown): AdminGroupNode[] {
  const rows = extractGroupsList(payload)
  const flattened = flattenNestedGroupRecords(rows, null)
  const byId = new Map<string, AdminGroupNode>()
  const order: string[] = []
  for (const node of flattened) {
    const existing = byId.get(node.id)
    if (!existing) {
      byId.set(node.id, node)
      order.push(node.id)
      continue
    }
    if (node.name.length > existing.name.length) {
      byId.set(node.id, { ...node, parentId: node.parentId ?? existing.parentId })
    }
  }
  return order.map((id) => byId.get(id)!)
}

/**
 * Recursively walks nested `children` (and aliases) on `/admin/groups` payloads through every
 * organogram tier (agency → department → division → sub-division) and indexes id → name.
 */
function indexGroupNode(lookup: Map<string, string>, record: ApiRecord): void {
  const name = readGroupNodeName(record)
  if (name) indexGroupRecordIdAliases(lookup, record, name)
}

/** Walks agency → department → division → sub-division via nested `children` (and aliases). */
function indexAdminGroupsTree(rows: ApiRecord[], lookup: Map<string, string>): void {
  for (const row of rows) {
    indexGroupNode(lookup, row)
    const children = collectGroupChildRows(row)
    if (children.length > 0) indexAdminGroupsTree(children, lookup)
  }
}

/**
 * Indexes every organogram tier from `GET /admin/groups`:
 * parent array = agencies → `children` = departments → `children` = divisions → `children` = sub-divisions.
 */
export function groupsPayloadToIdNameLookup(payload: unknown): Map<string, string> {
  const lookup = new Map<string, string>()
  const agencies = extractAdminGroupAgencies(payload)
  indexAdminGroupsTree(agencies, lookup)
  indexAllGroupRecordsInPayload(payload, lookup)
  return lookup
}

/** Resolves a group id to its `name` anywhere in a groups API tree payload. */
export function findGroupNameInPayload(payload: unknown, groupId: string): string | null {
  const id = groupId.trim().toLowerCase()
  if (!id) return null

  let found: string | null = null
  const seen = new WeakSet<object>()

  const walk = (nodes: unknown): void => {
    if (found || nodes == null) return
    if (typeof nodes === 'object') {
      if (seen.has(nodes as object)) return
      seen.add(nodes as object)
    }
    if (Array.isArray(nodes)) {
      for (const item of nodes) walk(item)
      return
    }
    if (typeof nodes !== 'object') return

    const record = nodes as ApiRecord
    if (groupRecordMatchesId(record, id)) {
      const nodeName = readGroupNodeName(record)
      if (nodeName) {
        found = nodeName
        return
      }
    }

    for (const value of Object.values(record)) {
      walk(value)
    }
  }

  walk(payload)
  return found
}

/** Loads all public groups (single page; extend with pagination if the API grows). */
export async function fetchAdminGroups(): Promise<AdminGroupNode[]> {
  const payload = await apiGet<unknown>('/public/groups')
  return parseGroupsApiPayloadToNodes(payload)
}

/** Admin organogram tree for resolving stored group ids → names (`GET /admin/groups`). */
export async function fetchAdminHierarchyGroups(): Promise<AdminGroupNode[]> {
  const payload = await apiGet<unknown>('/admin/groups')
  return parseGroupsApiPayloadToNodes(payload)
}

function nodesById(nodes: AdminGroupNode[]): Map<string, AdminGroupNode> {
  return new Map(nodes.map((n) => [n.id, n]))
}

/** Roots: no parent or parent id not present in this dataset (external root). */
export function rootGroupNodes(nodes: AdminGroupNode[]): AdminGroupNode[] {
  const ids = new Set(nodes.map((n) => n.id))
  return nodes.filter((n) => {
    const p = n.parentId
    if (p == null || p === '') return true
    return !ids.has(p)
  })
}

export function childGroupsOf(parentId: string | null, nodes: AdminGroupNode[]): AdminGroupNode[] {
  const want = parentId ?? ''
  return nodes.filter((n) => (n.parentId ?? '') === want)
}

/** Every node under `parentId`, including units nested through a repeated parent row. */
function descendantGroupsOf(parentId: string, nodes: AdminGroupNode[]): AdminGroupNode[] {
  const byParent = new Map<string, AdminGroupNode[]>()
  for (const node of nodes) {
    const parent = node.parentId ?? ''
    if (!parent) continue
    const list = byParent.get(parent)
    if (list) list.push(node)
    else byParent.set(parent, [node])
  }
  const out: AdminGroupNode[] = []
  const seen = new Set<string>()
  const stack = [...(byParent.get(parentId) ?? [])]
  while (stack.length > 0) {
    const node = stack.pop()
    if (!node || seen.has(node.id)) continue
    seen.add(node.id)
    out.push(node)
    const kids = byParent.get(node.id)
    if (kids) stack.push(...kids)
  }
  return out
}

function normalizeNameKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

const TIER_NAME_SUFFIXES = ['sub-division', 'sub division', 'subdivision', 'division', 'department', 'section']

/** Drops a trailing tier word so `Operations Division` can match `Operations`. */
function looseOrganogramNameKey(name: string): string {
  let key = normalizeNameKey(name).replace(/&/g, ' and ').replace(/\s+/g, ' ').trim()
  let stripped = true
  while (stripped) {
    stripped = false
    for (const suffix of TIER_NAME_SUFFIXES) {
      const tail = ` ${suffix}`
      if (key.endsWith(tail) && key.length > tail.length) {
        key = key.slice(0, -tail.length).trim()
        stripped = true
        break
      }
    }
  }
  return key
}

function findById(id: string | undefined, byId: Map<string, AdminGroupNode>): AdminGroupNode | undefined {
  if (!id?.trim()) return undefined
  return byId.get(id.trim())
}

function findByNameAmong(name: string | undefined, pool: AdminGroupNode[]): AdminGroupNode | undefined {
  if (!name?.trim() || pool.length === 0) return undefined
  const key = normalizeNameKey(name)
  const exact = pool.find((n) => normalizeNameKey(n.name) === key)
  if (exact) return exact
  const loose = looseOrganogramNameKey(name)
  if (!loose) return undefined
  const hits = pool.filter((n) => looseOrganogramNameKey(n.name) === loose)
  return hits.length === 1 ? hits[0] : undefined
}

function resolveTier(
  idHint: string | undefined,
  nameHint: string | undefined,
  pool: AdminGroupNode[],
  byId: Map<string, AdminGroupNode>,
): { node?: AdminGroupNode; hadHint: boolean } {
  const hadHint = Boolean(idHint?.trim() || nameHint?.trim())
  if (!hadHint) return { hadHint: false }
  const byIdHit = findById(idHint, byId)
  if (byIdHit && pool.some((p) => p.id === byIdHit.id)) return { node: byIdHit, hadHint: true }
  const byName = findByNameAmong(nameHint, pool)
  if (byName) return { node: byName, hadHint: true }
  return { hadHint: true }
}

/** Prefer rows under the current parent, then deeper descendants, then the full group list. */
function resolveTierWithGlobalIdFallback(
  idHint: string | undefined,
  nameHint: string | undefined,
  pool: AdminGroupNode[],
  allNodes: AdminGroupNode[],
  byId: Map<string, AdminGroupNode>,
  widerPool?: AdminGroupNode[],
): { node?: AdminGroupNode; hadHint: boolean } {
  const hadHint = Boolean(idHint?.trim() || nameHint?.trim())
  if (!hadHint) return { hadHint: false }

  const scopedPool = pool.length > 0 ? pool : allNodes
  const scoped = resolveTier(idHint, nameHint, scopedPool, byId)
  if (scoped.node) return scoped

  if (widerPool && widerPool.length > 0) {
    const wider = resolveTier(idHint, nameHint, widerPool, byId)
    if (wider.node) return wider
  }

  const globalId = findById(idHint, byId)
  if (globalId) return { node: globalId, hadHint: true }

  const byName = findByNameAmong(nameHint, allNodes)
  if (byName) return { node: byName, hadHint: true }

  return { hadHint: true }
}

/** Uses the matched organogram row, or the directory label when the list has no row for that name. */
function assignResolvedTier(
  resolved: { node?: AdminGroupNode },
  nameHint: string | undefined,
  assign: (id: string, name: string) => void,
): boolean {
  if (resolved.node) {
    assign(resolved.node.id, resolved.node.name)
    return true
  }
  const name = nameHint?.trim() ?? ''
  if (!name) return false
  assign('', name)
  return true
}

export function emptyOrgSelection(): OrgTierSelection {
  return {
    agencyId: '',
    agencyName: '',
    departmentId: '',
    departmentName: '',
    divisionId: '',
    divisionName: '',
    subDivisionId: '',
    subDivisionName: '',
  }
}

export function emptyOrgLocks(): OrgTierLocks {
  return { agency: false, department: false, division: false, subDivision: false }
}

/**
 * Maps directory organogram fields into the four tiers:
 * OrganogramLevel1 → agency, Level2 → department, Level3 → division, Level4 → sub division.
 * `SubGroup` is not used. A tier locks when its level matched a group node, or when the level name is shown as-is.
 */
export function resolveOrgSelectionFromHints(
  hints: DirectoryOrganogramHints | undefined,
  nodes: AdminGroupNode[],
): { selection: OrgTierSelection; locks: OrgTierLocks } {
  const sel = emptyOrgSelection()
  const locks = emptyOrgLocks()
  if (!hints || nodes.length === 0) {
    return { selection: sel, locks }
  }

  const byId = nodesById(nodes)
  const roots = rootGroupNodes(nodes)

  const agencyPool = roots.length > 0 ? roots : nodes
  const a = resolveTierWithGlobalIdFallback(hints.level1Id, hints.level1Name, agencyPool, nodes, byId)
  locks.agency = assignResolvedTier(a, hints.level1Name, (id, name) => {
    sel.agencyId = id
    sel.agencyName = name
  })

  const deptParent = sel.agencyId || null
  const deptPool = deptParent ? childGroupsOf(deptParent, nodes) : nodes
  const deptWider = deptParent ? descendantGroupsOf(deptParent, nodes) : undefined
  const d = resolveTierWithGlobalIdFallback(
    hints.level2Id,
    hints.level2Name,
    deptPool,
    nodes,
    byId,
    deptWider,
  )
  locks.department = assignResolvedTier(d, hints.level2Name, (id, name) => {
    sel.departmentId = id
    sel.departmentName = name
  })

  const divParent = sel.departmentId || sel.agencyId || null
  const divPool = divParent ? childGroupsOf(divParent, nodes) : nodes
  const divWider = divParent ? descendantGroupsOf(divParent, nodes) : undefined
  const v = resolveTierWithGlobalIdFallback(
    hints.level3Id,
    hints.level3Name,
    divPool,
    nodes,
    byId,
    divWider,
  )
  locks.division = assignResolvedTier(v, hints.level3Name, (id, name) => {
    sel.divisionId = id
    sel.divisionName = name
  })

  const subParent = sel.divisionId || sel.departmentId || sel.agencyId || null
  const subPool = subParent ? childGroupsOf(subParent, nodes) : nodes
  const subWider = subParent ? descendantGroupsOf(subParent, nodes) : undefined

  const level4Id = hints.level4Id?.trim() && hints.level4Id.trim() !== '0' ? hints.level4Id : undefined
  const subResolved = resolveTierWithGlobalIdFallback(
    level4Id,
    hints.level4Name,
    subPool,
    nodes,
    byId,
    subWider,
  )
  locks.subDivision = assignResolvedTier(subResolved, hints.level4Name, (id, name) => {
    sel.subDivisionId = id
    sel.subDivisionName = name
  })

  return { selection: sel, locks }
}

/** Resolve one tier from CID id/name hints against a loaded master-data option pool. */
export function resolveOrgTierFromPool(
  idHint: string | undefined,
  nameHint: string | undefined,
  pool: AdminGroupNode[],
): { node?: AdminGroupNode; hadHint: boolean } {
  const hadHint = Boolean(idHint?.trim() || nameHint?.trim())
  if (!hadHint || pool.length === 0) return { hadHint }
  const byId = nodesById(pool)
  return resolveTierWithGlobalIdFallback(idHint, nameHint, pool, pool, byId)
}

export type AdminOrgTierPools = {
  agencies?: AdminGroupNode[]
  departments?: AdminGroupNode[]
  divisions?: AdminGroupNode[]
  subDivisions?: AdminGroupNode[]
}

function orgTierSelectionEqual(a: OrgTierSelection, b: OrgTierSelection): boolean {
  return (
    a.agencyId === b.agencyId &&
    a.agencyName === b.agencyName &&
    a.departmentId === b.departmentId &&
    a.departmentName === b.departmentName &&
    a.divisionId === b.divisionId &&
    a.divisionName === b.divisionName &&
    a.subDivisionId === b.subDivisionId &&
    a.subDivisionName === b.subDivisionName
  )
}

/**
 * Maps CID organogram hints onto admin master-data tiers as each cascading list loads.
 * Does not override a tier when the user already picked a different option for that tier.
 */
export function applyCidHintsToAdminOrgSelection(
  hints: DirectoryOrganogramHints,
  pools: AdminOrgTierPools,
  current: OrgTierSelection = emptyOrgSelection(),
): { selection: OrgTierSelection; locks: OrgTierLocks } {
  const sel = { ...current }
  const locks = emptyOrgLocks()

  if (pools.agencies?.length) {
    const a = resolveOrgTierFromPool(hints.level1Id, hints.level1Name, pools.agencies)
    if (a.node && (!current.agencyId || current.agencyId === a.node.id)) {
      if (sel.agencyId !== a.node.id) {
        sel.agencyId = a.node.id
        sel.agencyName = a.node.name
        sel.departmentId = ''
        sel.departmentName = ''
        sel.divisionId = ''
        sel.divisionName = ''
        sel.subDivisionId = ''
        sel.subDivisionName = ''
      }
    } else if (!a.node && hints.level1Name?.trim() && !sel.agencyId) {
      sel.agencyName = hints.level1Name.trim()
    }
    locks.agency = Boolean(a.node || (hints.level1Name?.trim() && sel.agencyName))
  }

  if (sel.agencyId && pools.departments?.length) {
    const d = resolveOrgTierFromPool(hints.level2Id, hints.level2Name, pools.departments)
    if (d.node && (!current.departmentId || current.departmentId === d.node.id)) {
      if (sel.departmentId !== d.node.id) {
        sel.departmentId = d.node.id
        sel.departmentName = d.node.name
        sel.divisionId = ''
        sel.divisionName = ''
        sel.subDivisionId = ''
        sel.subDivisionName = ''
      }
    } else if (!d.node && hints.level2Name?.trim() && !sel.departmentId) {
      sel.departmentName = hints.level2Name.trim()
    }
    locks.department = Boolean(d.node || (hints.level2Name?.trim() && sel.departmentName))
  }

  const level3Label = hints.level3Name?.trim() || ''
  if (sel.departmentId || sel.departmentName) {
    if (pools.divisions?.length) {
      const v = resolveOrgTierFromPool(hints.level3Id, level3Label || undefined, pools.divisions)
      if (v.node && (!current.divisionId || current.divisionId === v.node.id)) {
        if (sel.divisionId !== v.node.id || sel.divisionName !== v.node.name) {
          const idChanged = sel.divisionId !== v.node.id
          sel.divisionId = v.node.id
          sel.divisionName = v.node.name
          if (idChanged) {
            sel.subDivisionId = ''
            sel.subDivisionName = ''
          }
        }
      } else if (!v.node && level3Label && !sel.divisionId) {
        sel.divisionName = level3Label
      }
    } else if (level3Label && !sel.divisionId) {
      sel.divisionName = level3Label
    }
    locks.division = Boolean(sel.divisionId || (level3Label && sel.divisionName))
  }

  if ((sel.divisionId || sel.divisionName) && pools.subDivisions?.length) {
    const level4Id =
      hints.level4Id?.trim() && hints.level4Id.trim() !== '0' ? hints.level4Id : undefined
    const sub = resolveOrgTierFromPool(level4Id, hints.level4Name, pools.subDivisions)
    const subNameHint = hints.level4Name?.trim() || ''
    if (sub.node && (!current.subDivisionId || current.subDivisionId === sub.node.id)) {
      sel.subDivisionId = sub.node.id
      sel.subDivisionName = sub.node.name
    } else if (!sub.node && subNameHint && !sel.subDivisionId) {
      sel.subDivisionName = subNameHint
    }
    locks.subDivision = Boolean(sub.node || (subNameHint && sel.subDivisionName))
  }

  return { selection: sel, locks }
}

export { orgTierSelectionEqual }
