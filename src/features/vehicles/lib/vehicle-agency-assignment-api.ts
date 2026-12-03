// Master lists for agency → department → division → sub-division (`/master/*`), GET `/vehicles/agency-assignments/{vehicle_id}`,
// POST `/vehicles/agency-assignment` (create), PUT `/vehicles/agency-assignments/{id}` (update).
import type { UserOrgScopeType } from '@/features/user/lib/user-org-scopes-api'
import type { AdminGroupNode } from '@/features/user/lib/groups-api'
import { extractMasterList } from '@/features/vehicles/lib/vehicle-create-master-data'
import { apiGet, apiPost, apiPut } from '@/services/apiClient'
import { parseApiPagination, resolveDropdownTotalPages } from '@/shared/utils/pagination'

type ApiRecord = Record<string, unknown>

function toText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function toId(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  return ''
}

function toObject(value: unknown): ApiRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as ApiRecord) : undefined
}

function readId(source: unknown): string {
  const obj = toObject(source)
  if (!obj) return ''
  return toId(obj.id).trim()
}

function readDisplayName(record: ApiRecord): string {
  const candidates = [
    record.name,
    record.department_name,
    record.division_name,
    record.sub_division_name,
    record.agency_name,
    record.label,
    record.title,
  ]
  for (const value of candidates) {
    const text = toText(value).trim()
    if (text) return text
  }
  return readCode(record)
}

/** Loads every page. These dropdowns must list the full master result, not only page 1. */
async function fetchAllMasterRecords(pathForPage: (page: number) => string): Promise<ApiRecord[]> {
  const rows: ApiRecord[] = []
  const seen = new Set<string>()

  for (let page = 1; page <= 50; page += 1) {
    const payload = await apiGet<unknown>(pathForPage(page))
    const pageRows = extractMasterList(payload)
    let added = 0
    for (const record of pageRows) {
      const id = toId(record.id).trim() || readCode(record)
      if (id && seen.has(id)) continue
      if (id) seen.add(id)
      rows.push(record)
      added += 1
    }

    const pagination = parseApiPagination(payload, page, PAGE_SIZE)
    if (pagination?.totalPages && page >= pagination.totalPages) break
    if (pagination?.totalItems != null && rows.length >= pagination.totalItems) break
    if (!pagination?.totalPages && pageRows.length < PAGE_SIZE) break
    if (added === 0) break
  }

  return rows
}

export type AssignmentEntityType = 'AGENCY' | 'DEPARTMENT' | 'DIVISION' | 'SUBDIVISION'

export type VehicleAgencyAssignmentBody = {
  vehicle_id: string
  entity_type: AssignmentEntityType
  entity_id: string
}

const PAGE_SIZE = 200;

function readCode(record: ApiRecord): string {
  return toText(record.code).trim()
}

export type AgencyAssignmentRow = { id: string; name: string; code: string }

export type DepartmentAssignmentRow = { id: string; name: string; agencyId: string; code: string }

export type DivisionAssignmentRow = { id: string; name: string; departmentId: string; code: string }

export type SubDivisionAssignmentRow = { id: string; name: string; divisionId: string; code: string }

function mapAgencyRows(records: ApiRecord[]): AgencyAssignmentRow[] {
  return records
    .map((item) => {
      const code = readCode(item)
      const id = toId(item.id).trim() || code
      const name = readDisplayName(item) || code || id
      if (!id || !name) return null
      return { id, name, code }
    })
    .filter((r): r is AgencyAssignmentRow => r !== null)
}

function mapDepartmentRows(records: ApiRecord[], parentAgencyId = ''): DepartmentAssignmentRow[] {
  return records
    .map((item) => {
      const code = readCode(item)
      const id = toId(item.id).trim() || code
      const name = readDisplayName(item) || code || id
      const agencyObj = toObject(item.agency) ?? toObject(item.parent_agency)
      const agencyId = (toId(item.agency_id) || readId(agencyObj) || parentAgencyId).trim()
      if (!id || !name) return null
      return { id, name, agencyId, code }
    })
    .filter((r): r is DepartmentAssignmentRow => r !== null)
}

function mapDivisionRows(records: ApiRecord[], parentDepartmentId = ''): DivisionAssignmentRow[] {
  return records
    .map((item) => {
      const code = readCode(item)
      const id = toId(item.id).trim() || code
      const name = readDisplayName(item) || code || id
      const departmentObj = toObject(item.department) ?? toObject(item.parent_department)
      const departmentId = (toId(item.department_id) || readId(departmentObj) || parentDepartmentId).trim()
      if (!id || !name) return null
      return { id, name, departmentId, code }
    })
    .filter((r): r is DivisionAssignmentRow => r !== null)
}

function mapSubDivisionRows(records: ApiRecord[], parentDivisionId = ''): SubDivisionAssignmentRow[] {
  return records
    .map((item) => {
      const code = readCode(item)
      const id = toId(item.id).trim() || code
      const name = readDisplayName(item) || code || id
      const divisionObj = toObject(item.division) ?? toObject(item.parent_division)
      const divisionId = (toId(item.division_id) || readId(divisionObj) || parentDivisionId).trim()
      if (!id || !name) return null
      return { id, name, divisionId, code }
    })
    .filter((r): r is SubDivisionAssignmentRow => r !== null)
}

export type VehicleAgencyAssignmentMasterData = {
  agencies: AgencyAssignmentRow[]
  departments: DepartmentAssignmentRow[]
  divisions: DivisionAssignmentRow[]
  subDivisions: SubDivisionAssignmentRow[]
}

function toOrgNode(
  id: string,
  name: string,
  parentId: string | null,
  code = '',
): AdminGroupNode {
  const node: AdminGroupNode = { id, name, parentId }
  if (code) node.code = code
  return node
}

/** Agencies only (`GET /master/agencies`) for first-tier selector. */
export async function fetchAdminAgencyGroupNodes(): Promise<AdminGroupNode[]> {
  const records = await fetchAllMasterRecords(
    (page) =>
      `/master/agencies?active=true&page_size=${PAGE_SIZE}&page=${page}&search=&sort_by=name&sort_order=asc`,
  )
  return mapAgencyRows(records).map((row) => toOrgNode(row.id, row.name, null, row.code))
}

/** Departments for a selected agency (`GET /master/agencies/{agency_code}/departments`). */
export async function fetchAdminDepartmentGroupNodes(
  agencyCode: string,
  agencyId: string,
): Promise<AdminGroupNode[]> {
  const code = agencyCode.trim()
  const parentAgencyId = agencyId.trim()
  if (!code || !parentAgencyId) return []
  const records = await fetchAllMasterRecords(
    (page) =>
      `/master/agencies/${encodeURIComponent(code)}/departments?active=true&page_size=${PAGE_SIZE}&page=${page}&search=&sort_by=name&sort_order=asc`,
  )
  return mapDepartmentRows(records, parentAgencyId).map((row) =>
    toOrgNode(row.id, row.name, parentAgencyId, row.code),
  )
}

/** Divisions for a selected department (`GET /master/departments/{department_code}/divisions`). */
export async function fetchAdminDivisionGroupNodes(
  departmentCode: string,
  departmentId: string,
): Promise<AdminGroupNode[]> {
  const code = departmentCode.trim()
  const parentDepartmentId = departmentId.trim()
  if (!code || !parentDepartmentId) return []
  const records = await fetchAllMasterRecords(
    (page) =>
      `/master/departments/${encodeURIComponent(code)}/divisions?active=true&page_size=${PAGE_SIZE}&page=${page}&search=&sort_by=name&sort_order=asc`,
  )
  return mapDivisionRows(records, parentDepartmentId).map((row) =>
    toOrgNode(row.id, row.name, parentDepartmentId, row.code),
  )
}

async function fetchOrgNodePage(
  path: string,
  page: number,
  pageSize: number,
  mapRows: (records: ApiRecord[]) => AdminGroupNode[],
): Promise<{ rows: AdminGroupNode[]; totalPages: number }> {
  const payload = await apiGet<unknown>(path)
  const records = extractMasterList(payload)
  return {
    rows: mapRows(records),
    totalPages: resolveDropdownTotalPages(
      parseApiPagination(payload, page, pageSize),
      page,
      pageSize,
      records.length,
    ),
  }
}

function unwrapMasterRecord(payload: unknown): ApiRecord | null {
  if (!payload || typeof payload !== 'object') return null
  const root = payload as ApiRecord
  const data = root.data
  if (data && typeof data === 'object' && !Array.isArray(data)) return data as ApiRecord
  if (toId(root.id).trim() || readCode(root)) return root
  return null
}

/** One agency from `GET /master/agencies/id/{id}`, including its master code. */
export async function fetchAdminAgencyGroupNodeById(
  agencyId: string,
): Promise<AdminGroupNode | null> {
  const id = agencyId.trim()
  if (!id) return null
  try {
    const payload = await apiGet<unknown>(`/master/agencies/id/${encodeURIComponent(id)}`)
    const record = unwrapMasterRecord(payload)
    if (!record) return null
    const row = mapAgencyRows([record])[0]
    if (!row) return null
    return toOrgNode(row.id || id, row.name, null, row.code)
  } catch {
    return null
  }
}

/**
 * The profile agency for organization-scope assignment.
 * Uses the by-id record, then a name search when the id lookup has no code.
 */
export async function fetchProfileAgencyGroupNode(
  agencyId: string,
  agencyName = '',
): Promise<AdminGroupNode | null> {
  const id = agencyId.trim()
  const name = agencyName.trim()
  const byId = id ? await fetchAdminAgencyGroupNodeById(id) : null
  if (byId?.code?.trim()) return byId
  if (!name || name === '-' || name === '—') return byId
  const page = await fetchAdminAgencyGroupNodesPage(1, 20, name)
  const match =
    page.rows.find((row) => id && row.id === id) ??
    page.rows.find((row) => row.name.trim().toLowerCase() === name.toLowerCase()) ??
    null
  return match ?? byId
}

/** One page of agencies for a searchable dropdown. */
export async function fetchAdminAgencyGroupNodesPage(
  page: number,
  pageSize: number,
  search = '',
): Promise<{ rows: AdminGroupNode[]; totalPages: number }> {
  return fetchOrgNodePage(
    `/master/agencies?active=true&page_size=${pageSize}&page=${page}&search=${encodeURIComponent(search)}&sort_by=name&sort_order=asc`,
    page,
    pageSize,
    (records) => mapAgencyRows(records).map((row) => toOrgNode(row.id, row.name, null, row.code)),
  )
}

/** One page of departments for a searchable dropdown. */
export async function fetchAdminDepartmentGroupNodesPage(
  agencyCode: string,
  agencyId: string,
  page: number,
  pageSize: number,
  search = '',
): Promise<{ rows: AdminGroupNode[]; totalPages: number }> {
  const code = agencyCode.trim()
  const parentAgencyId = agencyId.trim()
  if (!code || !parentAgencyId) return { rows: [], totalPages: 1 }
  return fetchOrgNodePage(
    `/master/agencies/${encodeURIComponent(code)}/departments?active=true&page_size=${pageSize}&page=${page}&search=${encodeURIComponent(search)}&sort_by=name&sort_order=asc`,
    page,
    pageSize,
    (records) =>
      mapDepartmentRows(records, parentAgencyId).map((row) =>
        toOrgNode(row.id, row.name, parentAgencyId, row.code),
      ),
  )
}

/** One page of divisions for a searchable dropdown. */
export async function fetchAdminDivisionGroupNodesPage(
  departmentCode: string,
  departmentId: string,
  page: number,
  pageSize: number,
  search = '',
): Promise<{ rows: AdminGroupNode[]; totalPages: number }> {
  const code = departmentCode.trim()
  const parentDepartmentId = departmentId.trim()
  if (!code || !parentDepartmentId) return { rows: [], totalPages: 1 }
  return fetchOrgNodePage(
    `/master/departments/${encodeURIComponent(code)}/divisions?active=true&page_size=${pageSize}&page=${page}&search=${encodeURIComponent(search)}&sort_by=name&sort_order=asc`,
    page,
    pageSize,
    (records) =>
      mapDivisionRows(records, parentDepartmentId).map((row) =>
        toOrgNode(row.id, row.name, parentDepartmentId, row.code),
      ),
  )
}

/** One page of sub-divisions for a searchable dropdown. */
export async function fetchAdminSubDivisionGroupNodesPage(
  divisionCode: string,
  divisionId: string,
  page: number,
  pageSize: number,
  search = '',
): Promise<{ rows: AdminGroupNode[]; totalPages: number }> {
  const code = divisionCode.trim()
  const parentDivisionId = divisionId.trim()
  if (!code || !parentDivisionId) return { rows: [], totalPages: 1 }
  return fetchOrgNodePage(
    `/master/divisions/${encodeURIComponent(code)}/sub-divisions?active=true&page_size=${pageSize}&page=${page}&search=${encodeURIComponent(search)}&sort_by=name&sort_order=asc`,
    page,
    pageSize,
    (records) =>
      mapSubDivisionRows(records, parentDivisionId).map((row) =>
        toOrgNode(row.id, row.name, parentDivisionId, row.code),
      ),
  )
}

/** Sub-divisions for a selected division (`GET /master/divisions/{division_code}/sub-divisions`). */
export async function fetchAdminSubDivisionGroupNodes(
  divisionCode: string,
  divisionId: string,
): Promise<AdminGroupNode[]> {
  const code = divisionCode.trim()
  const parentDivisionId = divisionId.trim()
  if (!code || !parentDivisionId) return []
  const records = await fetchAllMasterRecords(
    (page) =>
      `/master/divisions/${encodeURIComponent(code)}/sub-divisions?active=true&page_size=${PAGE_SIZE}&page=${page}&search=&sort_by=name&sort_order=asc`,
  )
  return mapSubDivisionRows(records, parentDivisionId).map((row) =>
    toOrgNode(row.id, row.name, parentDivisionId, row.code),
  )
}

/** Search all master organogram lists for an entity id (vehicle assignments use master ids). */
export function resolveMasterEntityDisplayName(
  master: VehicleAgencyAssignmentMasterData | undefined,
  entityId: string,
): string | null {
  const id = entityId.trim()
  if (!master || !id) return null

  const agency = master.agencies.find((a) => a.id === id)
  if (agency) return agency.name

  const department = master.departments.find((d) => d.id === id)
  if (department) return department.name

  const division = master.divisions.find((d) => d.id === id)
  if (division) return division.name

  const subDivision = master.subDivisions.find((s) => s.id === id)
  if (subDivision) return subDivision.name

  return null
}

export function masterDataToIdNameRecord(
  master: VehicleAgencyAssignmentMasterData | undefined,
): Record<string, string> {
  const out: Record<string, string> = {}
  if (!master) return out
  for (const row of master.agencies) out[row.id.toLowerCase()] = row.name
  for (const row of master.departments) out[row.id.toLowerCase()] = row.name
  for (const row of master.divisions) out[row.id.toLowerCase()] = row.name
  for (const row of master.subDivisions) out[row.id.toLowerCase()] = row.name
  return out
}

export async function fetchVehicleAgencyAssignmentMasterData(): Promise<VehicleAgencyAssignmentMasterData> {
  const [agencies, departments, divisions, subDivisions] = await Promise.all([
    fetchAllMasterRecords(
      (page) =>
        `/master/agencies?active=true&page_size=${PAGE_SIZE}&page=${page}&search=&sort_by=name&sort_order=asc`,
    ),
    fetchAllMasterRecords(
      (page) =>
        `/master/departments?active=true&page_size=${PAGE_SIZE}&page=${page}&code=&search=&sort_by=name&sort_order=asc`,
    ),
    fetchAllMasterRecords(
      (page) =>
        `/master/divisions?active=true&page_size=${PAGE_SIZE}&page=${page}&search=&sort_by=name&sort_order=asc`,
    ),
    fetchAllMasterRecords(
      (page) =>
        `/master/sub-divisions?active=true&page_size=${PAGE_SIZE}&page=${page}&search=&sort_by=name&sort_order=asc`,
    ),
  ])

  return {
    agencies: mapAgencyRows(agencies),
    departments: mapDepartmentRows(departments),
    divisions: mapDivisionRows(divisions),
    subDivisions: mapSubDivisionRows(subDivisions),
  }
}

/** Flat `AdminGroupNode[]` from master organogram rows (admin user create/edit tier pickers). */
export function masterDataToOrgGroupNodes(master: VehicleAgencyAssignmentMasterData): AdminGroupNode[] {
  const nodes: AdminGroupNode[] = []
  for (const row of master.agencies) {
    nodes.push({ id: row.id, name: row.name, parentId: null })
  }
  for (const row of master.departments) {
    nodes.push({ id: row.id, name: row.name, parentId: row.agencyId })
  }
  for (const row of master.divisions) {
    nodes.push({ id: row.id, name: row.name, parentId: row.departmentId })
  }
  for (const row of master.subDivisions) {
    nodes.push({ id: row.id, name: row.name, parentId: row.divisionId })
  }
  return nodes
}

/** Master agency → sub-division lists for admin user org assignment. */
export async function fetchAdminMasterOrgGroupNodes(): Promise<AdminGroupNode[]> {
  const master = await fetchVehicleAgencyAssignmentMasterData()
  return masterDataToOrgGroupNodes(master)
}

export type AgencyAssignmentTierSelection = {
  agencyId: string
  departmentId: string
  divisionId: string
  subDivisionId: string
}

export function postVehicleAgencyAssignment(body: VehicleAgencyAssignmentBody) {
  return apiPost<unknown, VehicleAgencyAssignmentBody>('/vehicles/agency-assignment', body)
}

export function resolveAssignmentPayload(
  selection: AgencyAssignmentTierSelection,
  vehicleId: string,
): VehicleAgencyAssignmentBody | null {
  const vid = vehicleId.trim()
  if (!vid) return null

  const sub = selection.subDivisionId.trim()
  const div = selection.divisionId.trim()
  const dep = selection.departmentId.trim()
  const ag = selection.agencyId.trim()

  if (sub) return { vehicle_id: vid, entity_type: 'SUBDIVISION', entity_id: sub }
  if (div) return { vehicle_id: vid, entity_type: 'DIVISION', entity_id: div }
  if (dep) return { vehicle_id: vid, entity_type: 'DEPARTMENT', entity_id: dep }
  if (ag) return { vehicle_id: vid, entity_type: 'AGENCY', entity_id: ag }
  return null
}

export function assignmentEntityTypeToScopeType(
  entityType: AssignmentEntityType,
): UserOrgScopeType {
  switch (entityType) {
    case 'AGENCY':
      return 'agency'
    case 'DEPARTMENT':
      return 'department'
    case 'DIVISION':
      return 'division'
    case 'SUBDIVISION':
      return 'sub_division'
  }
}

export function scopeTypeToAssignmentEntityType(
  scopeType: UserOrgScopeType,
): AssignmentEntityType {
  switch (scopeType) {
    case 'agency':
      return 'AGENCY'
    case 'department':
      return 'DEPARTMENT'
    case 'division':
      return 'DIVISION'
    case 'sub_division':
      return 'SUBDIVISION'
  }
}

export function buildOrgScopeKey(scopeType: UserOrgScopeType, scopeId: string): string {
  return `${scopeType}:${scopeId.trim()}`
}

export function parseOrgScopeKey(
  key: string,
): { scopeType: UserOrgScopeType; scopeId: string } | null {
  const trimmed = key.trim()
  if (!trimmed) return null
  const separator = trimmed.indexOf(':')
  if (separator <= 0) return null
  const scopeType = trimmed.slice(0, separator) as UserOrgScopeType
  const scopeId = trimmed.slice(separator + 1).trim()
  if (
    !scopeId ||
    (scopeType !== 'agency' &&
      scopeType !== 'department' &&
      scopeType !== 'division' &&
      scopeType !== 'sub_division')
  ) {
    return null
  }
  return { scopeType, scopeId }
}

export function orgScopeKeyFromAssignment(
  entityType: AssignmentEntityType,
  entityId: string,
): string {
  return buildOrgScopeKey(assignmentEntityTypeToScopeType(entityType), entityId)
}

export function resolveAssignmentPayloadFromOrgScopeKey(
  organizationKey: string,
  vehicleId: string,
): VehicleAgencyAssignmentBody | null {
  const parsed = parseOrgScopeKey(organizationKey)
  if (!parsed) return null
  const vid = vehicleId.trim()
  if (!vid) return null
  return {
    vehicle_id: vid,
    entity_type: scopeTypeToAssignmentEntityType(parsed.scopeType),
    entity_id: parsed.scopeId,
  }
}

function normalizeEntityType(value: unknown): AssignmentEntityType | null {
  const raw = typeof value === 'string' ? value.trim().toUpperCase().replace(/-/g, '_') : ''
  if (raw === 'AGENCY') return 'AGENCY'
  if (raw === 'DEPARTMENT') return 'DEPARTMENT'
  if (raw === 'DIVISION') return 'DIVISION'
  if (raw === 'SUBDIVISION' || raw === 'SUB_DIVISION') return 'SUBDIVISION'
  return null
}

export type VehicleAgencyAssignmentListItem = {
  id: string
  entityType: AssignmentEntityType
  entityId: string
  active: boolean
  is_original_agency: boolean
  /** Optional display name when the API provides it. */
  label?: string
}

function toTruthyFlag(value: unknown): boolean {
  if (value === true || value === 1 || value === '1') return true
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase()
    if (s === 'true' || s === 'yes' || s === 'active') return true
  }
  return false
}

function mapAssignmentListRecord(record: ApiRecord): VehicleAgencyAssignmentListItem | null {
  const id = toId(record.id ?? record.assignment_id).trim()
  const entityType = normalizeEntityType(record.entity_type ?? record.entityType)
  const entity = toObject(record.entity)
  const entityId = toId(record.entity_id ?? record.entityId ?? readId(record.entity)).trim()
  if (!id || !entityType || !entityId) return null
  const labelRaw = toText(
    entity?.name ??
      record.entity_name ??
      record.entityName ??
      record.name ??
      record.label,
  ).trim()
  const active = toTruthyFlag(record.active ?? record.status ?? record.is_active)
  const is_original_agency = toTruthyFlag(record.is_original_agency ?? record.isOriginalAgency)
  return { id, entityType, entityId, active, is_original_agency, label: labelRaw || undefined }
}

export async function fetchVehicleAgencyAssignments(
  vehicleId: string,
): Promise<VehicleAgencyAssignmentListItem[]> {
  const vid = vehicleId.trim()
  if (!vid) return []
  const payload = await apiGet<unknown>(
    `/vehicles/agency-assignments/${encodeURIComponent(vid)}`,
  )
  return extractMasterList(payload)
    .map(mapAssignmentListRecord)
    .filter((r): r is VehicleAgencyAssignmentListItem => r !== null)
}

/**
 * Maps a saved assignment back to cascaded select values (for edit prefill).
 */
export function tiersFromAssignment(
  data: VehicleAgencyAssignmentMasterData,
  entityType: AssignmentEntityType,
  entityId: string,
): AgencyAssignmentTierSelection | null {
  const eid = entityId.trim()
  if (!eid) return null

  if (entityType === 'AGENCY') {
    const ag = data.agencies.find((a) => a.id === eid)
    if (!ag) return null
    return { agencyId: eid, departmentId: '', divisionId: '', subDivisionId: '' }
  }

  if (entityType === 'DEPARTMENT') {
    const dep = data.departments.find((d) => d.id === eid)
    if (!dep) return null
    return { agencyId: dep.agencyId, departmentId: eid, divisionId: '', subDivisionId: '' }
  }

  if (entityType === 'DIVISION') {
    const div = data.divisions.find((d) => d.id === eid)
    if (!div) return null
    const dep = data.departments.find((d) => d.id === div.departmentId)
    if (!dep) return null
    return { agencyId: dep.agencyId, departmentId: dep.id, divisionId: eid, subDivisionId: '' }
  }

  if (entityType === 'SUBDIVISION') {
    const sub = data.subDivisions.find((s) => s.id === eid)
    if (!sub) return null
    const div = data.divisions.find((d) => d.id === sub.divisionId)
    if (!div) return null
    const dep = data.departments.find((d) => d.id === div.departmentId)
    if (!dep) return null
    return { agencyId: dep.agencyId, departmentId: dep.id, divisionId: div.id, subDivisionId: eid }
  }

  return null
}

export function putVehicleAgencyAssignment(assignmentId: string, body: VehicleAgencyAssignmentBody) {
  const id = assignmentId.trim()
  if (!id) throw new Error('Missing assignment id')
  return apiPut<unknown, VehicleAgencyAssignmentBody>(
    `/vehicles/agency-assignments/${encodeURIComponent(id)}`,
    body,
  )
}
