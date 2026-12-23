import type { AgencyHierarchyTab } from '@/shared/lib/agency-sub-menu-id'
import { apiClient, apiGet } from '@/services/apiClient'

export type ApiRecord = Record<string, unknown>
export type HierarchyTableRow = Record<string, string | number | boolean>
export type HierarchyFormValues = Record<string, string>

export type HierarchyFieldConfig = {
  key: string
  label: string
  type: 'text' | 'textarea'
  placeholder?: string
}

export type HierarchyParentField = 'agency_id' | 'department_id' | 'division_id'

export function emptyHierarchyFormValues(fields: HierarchyFieldConfig[]): HierarchyFormValues {
  return Object.fromEntries(fields.map((field) => [field.key, '']))
}

export function toText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export function toBooleanFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value === 1
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    return normalized === 'true' || normalized === '1'
  }
  return false
}

export function toId(value: unknown) {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  return ''
}

export function toObject(value: unknown): ApiRecord | undefined {
  return value && typeof value === 'object' ? (value as ApiRecord) : undefined
}

export function readName(source: unknown) {
  const obj = toObject(source)
  if (!obj) return '-'
  const name = toText(obj.name).trim()
  if (name) return name
  const label = toText(obj.label).trim()
  if (label) return label
  return '-'
}

export function readId(source: unknown) {
  const obj = toObject(source)
  if (!obj) return ''
  return toId(obj.id)
}

export function extractHierarchyList(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is ApiRecord => !!item && typeof item === 'object')
  }
  if (!payload || typeof payload !== 'object') return []
  const root = payload as Record<string, unknown>
  const candidates = [
    root.items,
    root.results,
    root.data,
    (root.data as Record<string, unknown> | undefined)?.items,
    (root.data as Record<string, unknown> | undefined)?.results,
    (root.data as Record<string, unknown> | undefined)?.records,
  ]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is ApiRecord => !!item && typeof item === 'object')
    }
  }
  return []
}

export function agencyListPath(search: string, page: number, pageSize: number) {
  const q = encodeURIComponent(search.trim())
  return `/master/agencies?page=${page}&page_size=${pageSize}&search=${q}&sort_by=name&sort_order=asc`
}

export function departmentListPath(
  agencyCode: string,
  search: string,
  page: number,
  pageSize: number,
) {
  const q = encodeURIComponent(search.trim())
  return `/master/agencies/${encodeURIComponent(agencyCode)}/departments?page=${page}&page_size=${pageSize}&search=${q}&sort_by=name&sort_order=asc`
}

export function divisionListPath(
  departmentCode: string,
  search: string,
  page: number,
  pageSize: number,
) {
  const q = encodeURIComponent(search.trim())
  return `/master/departments/${encodeURIComponent(departmentCode)}/divisions?page=${page}&page_size=${pageSize}&search=${q}&sort_by=name&sort_order=asc`
}

export function subDivisionListPath(
  divisionCode: string,
  search: string,
  page: number,
  pageSize: number,
) {
  const q = encodeURIComponent(search.trim())
  return `/master/divisions/${encodeURIComponent(divisionCode)}/sub-divisions?page=${page}&page_size=${pageSize}&search=${q}&sort_by=name&sort_order=asc`
}

export function hierarchyBasePath(tab: AgencyHierarchyTab) {
  if (tab === 'Agency') return '/master/agencies'
  if (tab === 'Department') return '/master/departments'
  if (tab === 'Division') return '/master/divisions'
  return '/master/sub-divisions'
}

export function mapAgencyRows(records: ApiRecord[], serialStart: number): HierarchyTableRow[] {
  return records.map((item, index) => {
    const serialNo = serialStart + index + 1
    const id = toId(item.id) || String(index + 1)
    const code = toText(item.code)
    const name = toText(item.name)
    const description = toText(item.description)
    const active = typeof item.active === 'boolean' ? item.active : item.active === 1 || item.active === '1'
    const handlesDesignatedVehicles = toBooleanFlag(item.handles_designated_vehicles)

    return {
      serialNo,
      id,
      code,
      name,
      agencyName: name || '-',
      shortName: code || '-',
      description: description || '-',
      active,
      handlesDesignatedVehicles,
    }
  })
}

export function mapDepartmentRows(records: ApiRecord[], serialStart: number): HierarchyTableRow[] {
  return records.map((item, index) => {
    const serialNo = serialStart + index + 1
    const id = toId(item.id) || String(index + 1)
    const code = toText(item.code)
    const name = toText(item.name)
    const description = toText(item.description)
    const active = typeof item.active === 'boolean' ? item.active : item.active === 1 || item.active === '1'
    const handlesDesignatedVehicles = toBooleanFlag(item.handles_designated_vehicles)

    return {
      serialNo,
      id,
      code,
      name,
      departmentName: name || '-',
      displayCode: code || '-',
      description: description || '-',
      active,
      handlesDesignatedVehicles,
    }
  })
}

export function mapDivisionRows(records: ApiRecord[], serialStart: number): HierarchyTableRow[] {
  return records.map((item, index) => {
    const serialNo = serialStart + index + 1
    const id = toId(item.id) || String(index + 1)
    const code = toText(item.code)
    const name = toText(item.name)
    const description = toText(item.description)
    const active = typeof item.active === 'boolean' ? item.active : item.active === 1 || item.active === '1'
    const handlesDesignatedVehicles = toBooleanFlag(item.handles_designated_vehicles)

    return {
      serialNo,
      id,
      code,
      name,
      division: name || '-',
      displayCode: code || '-',
      description: description || '-',
      active,
      handlesDesignatedVehicles,
    }
  })
}

export function mapSubDivisionRows(records: ApiRecord[], serialStart: number): HierarchyTableRow[] {
  return records.map((item, index) => {
    const serialNo = serialStart + index + 1
    const id = toId(item.id) || String(index + 1)
    const code = toText(item.code)
    const name = toText(item.name)
    const description = toText(item.description)
    const active = typeof item.active === 'boolean' ? item.active : item.active === 1 || item.active === '1'
    const handlesDesignatedVehicles = toBooleanFlag(item.handles_designated_vehicles)

    return {
      serialNo,
      id,
      code,
      name,
      subDivision: name || '-',
      displayCode: code || '-',
      description: description || '-',
      active,
      handlesDesignatedVehicles,
    }
  })
}

export function buildHierarchyPayload(
  form: HierarchyFormValues,
  parentField?: HierarchyParentField,
  parentId?: string,
  handlesDesignatedVehicles?: boolean,
) {
  const payload: Record<string, string | number | boolean> = {
    code: form.code.trim(),
    name: form.name.trim(),
    description: (form.description ?? '').trim(),
    display_order: 1,
    active: true,
  }

  if (typeof handlesDesignatedVehicles === 'boolean') {
    payload.handles_designated_vehicles = handlesDesignatedVehicles
  }

  if (parentField && parentId?.trim()) {
    payload[parentField] = parentId.trim()
  }

  return payload
}

export function buildHierarchyStatusPayload(
  row: HierarchyTableRow,
  active: boolean,
  parentField?: HierarchyParentField,
  parentId?: string,
) {
  const payload: Record<string, string | number | boolean> = {
    code: toText(row.code).trim(),
    name: toText(row.name).trim(),
    description: toText(row.description === '-' ? '' : row.description).trim(),
    display_order: 1,
    active,
    handles_designated_vehicles: toBooleanFlag(row.handlesDesignatedVehicles),
  }

  if (parentField && parentId?.trim()) {
    payload[parentField] = parentId.trim()
  }

  return payload
}

export type HierarchyEntitySummary = {
  id: string
  code: string
  name: string
}

export type DepartmentEntitySummary = HierarchyEntitySummary & {
  agencyId?: string
  agencyName?: string
  agencyCode?: string
}

export type DivisionEntitySummary = HierarchyEntitySummary & {
  departmentId?: string
  departmentName?: string
  departmentCode?: string
  agencyId?: string
  agencyName?: string
  agencyCode?: string
}

function unwrapHierarchyRecord(payload: unknown): ApiRecord | null {
  if (!payload || typeof payload !== 'object') return null
  const root = payload as ApiRecord
  const data =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as ApiRecord)
      : null

  const candidates = [data, root]
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue
    const id = toId(candidate.id) || toText(candidate.code)
    if (id) return candidate
  }

  return data ?? root
}

function readNestedAgency(record: ApiRecord) {
  const agencyObj = toObject(record.agency) ?? toObject(record.parent_agency)
  return {
    agencyId: toId(record.agency_id) || readId(agencyObj),
    agencyName: toText(record.agency_name) || readName(agencyObj),
    agencyCode: toText(record.agency_code) || toText(agencyObj?.code),
  }
}

function readNestedDepartment(record: ApiRecord) {
  const departmentObj =
    toObject(record.department) ?? toObject(record.parent_department)
  return {
    departmentId: toId(record.department_id) || readId(departmentObj),
    departmentName: toText(record.department_name) || readName(departmentObj),
    departmentCode: toText(record.department_code) || toText(departmentObj?.code),
  }
}
function mapHierarchyEntitySummary(record: ApiRecord | null): HierarchyEntitySummary | null {
  if (!record) return null
  const id = toId(record.id)
  const code = toText(record.code)
  const name = toText(record.name)
  if (!id && !code) return null
  return {
    id: id || code,
    code: code || id,
    name: name || code || id,
  }
}

export async function fetchAgencyByCode(code: string): Promise<HierarchyEntitySummary | null> {
  const trimmed = code.trim()
  if (!trimmed) return null
  const payload = await apiGet<unknown>(`/master/agencies/${encodeURIComponent(trimmed)}`)
  return mapHierarchyEntitySummary(unwrapHierarchyRecord(payload))
}

export async function fetchDepartmentByCode(
  code: string,
): Promise<DepartmentEntitySummary | null> {
  const trimmed = code.trim()
  if (!trimmed) return null
  const payload = await apiGet<unknown>(`/master/departments/${encodeURIComponent(trimmed)}`)
  const record = unwrapHierarchyRecord(payload)
  const base = mapHierarchyEntitySummary(record)
  if (!base) return null
  return { ...base, ...readNestedAgency(record ?? {}) }
}

export async function fetchDivisionByCode(code: string): Promise<DivisionEntitySummary | null> {
  const trimmed = code.trim()
  if (!trimmed) return null
  const payload = await apiGet<unknown>(`/master/divisions/${encodeURIComponent(trimmed)}`)
  const record = unwrapHierarchyRecord(payload)
  const base = mapHierarchyEntitySummary(record)
  if (!base) return null
  const department = readNestedDepartment(record ?? {})
  const agency = readNestedAgency(record ?? {})
  return { ...base, ...department, ...agency }
}

export type DesignatedVehicleHandler = {
  id: string
  code: string
  name: string
  level: string
}

function readHandlerLevel(record: ApiRecord) {
  const raw = toText(record.entity_type) || toText(record.entityType)
  const normalized = raw.trim().toLowerCase().replace(/[\s_-]+/g, '')
  if (normalized.startsWith('subdiv')) return 'Sub-Division'
  if (normalized.startsWith('div')) return 'Division'
  if (normalized.startsWith('dep')) return 'Department'
  if (normalized.startsWith('agenc')) return 'Agency'
  return raw.trim()
}

function mapDesignatedVehicleHandler(record: ApiRecord): DesignatedVehicleHandler | null {
  const name = toText(record.name).trim()
  const code = toText(record.code).trim()
  if (!name && !code) return null
  return {
    id: toId(record.entity_id) || toId(record.id) || code || name,
    code,
    name: name || code,
    level: readHandlerLevel(record),
  }
}

/** The endpoint returns one handler under `data`; a list is accepted too. */
function extractHandlerRecords(payload: unknown): ApiRecord[] {
  const list = extractHierarchyList(payload)
  if (list.length) return list
  const root = toObject(payload)
  const record = toObject(root?.data) ?? root
  return record ? [record] : []
}

export async function fetchDesignatedVehicleHandlers(): Promise<DesignatedVehicleHandler[]> {
  const payload = await apiGet<unknown>(
    '/master/designated-vehicle-handler?sort_by=name&sort_order=asc',
  )
  return extractHandlerRecords(payload)
    .map(mapDesignatedVehicleHandler)
    .filter((handler): handler is DesignatedVehicleHandler => handler !== null)
}

export type AgencyHierarchySyncJob = {
  job_id: string
  status: string
  error: string | null
}

/** Active agency hierarchy sync job. Cleared when the job finishes; not restored on page load. */
export const AGENCY_HIERARCHY_SYNC_JOB_STORAGE_KEY = 'fms-agency-hierarchy-sync-job-id'

/** Job id whose completed result has already refreshed the agency list. */
export const AGENCY_HIERARCHY_SYNC_REFRESHED_JOB_STORAGE_KEY =
  'fms-agency-hierarchy-sync-refreshed-job-id'

function unwrapSyncRecord(payload: unknown): ApiRecord | null {
  const root = toObject(payload)
  if (!root) return null
  return toObject(root.data) ?? root
}

function parseAgencyHierarchySyncJob(payload: unknown): AgencyHierarchySyncJob | null {
  const record = unwrapSyncRecord(payload)
  if (!record) return null
  const jobId = (toText(record.job_id) || toText(record.jobId)).trim()
  if (!jobId) return null
  const errorRaw = record.error
  const error = typeof errorRaw === 'string' && errorRaw.trim() ? errorRaw.trim() : null
  return {
    job_id: jobId,
    status: (toText(record.status) || toText(record.state) || 'running').trim(),
    error,
  }
}

export function isAgencyHierarchySyncCompleted(status: string | null | undefined): boolean {
  const normalized = status?.trim().toLowerCase() ?? ''
  return normalized === 'completed' || normalized === 'success' || normalized === 'succeeded'
}

export function isAgencyHierarchySyncFailed(status: string | null | undefined): boolean {
  const normalized = status?.trim().toLowerCase() ?? ''
  return (
    normalized === 'failed' ||
    normalized === 'error' ||
    normalized === 'cancelled' ||
    normalized === 'canceled'
  )
}

export function isAgencyHierarchySyncTerminalStatus(
  status: string | null | undefined,
): boolean {
  return isAgencyHierarchySyncCompleted(status) || isAgencyHierarchySyncFailed(status)
}

/** True while the job is still running. An empty status is not treated as in progress. */
export function isAgencyHierarchySyncInProgress(status: string | null | undefined): boolean {
  const normalized = status?.trim().toLowerCase() ?? ''
  if (!normalized) return false
  return !isAgencyHierarchySyncTerminalStatus(normalized)
}

/** POST `/master/sync/agency-hierarchy?sync_keycloak=true` — starts an agency hierarchy sync job. */
export async function syncAgencyHierarchy(): Promise<AgencyHierarchySyncJob> {
  const payload = await apiClient<unknown>(
    '/master/sync/agency-hierarchy?sync_keycloak=true',
    { method: 'POST' },
  )
  const job = parseAgencyHierarchySyncJob(payload)
  if (!job) throw new Error('Sync started but no job id was returned')
  return job
}

/** GET `/master/sync/agency-hierarchy/{job_id}` — current status of an agency hierarchy sync. */
export async function fetchAgencyHierarchySyncStatus(
  jobId: string,
): Promise<AgencyHierarchySyncJob> {
  const trimmed = jobId.trim()
  if (!trimmed) throw new Error('Missing sync job id')
  const payload = await apiGet<unknown>(
    `/master/sync/agency-hierarchy/${encodeURIComponent(trimmed)}`,
  )
  const job = parseAgencyHierarchySyncJob(payload)
  if (!job) throw new Error('Invalid agency hierarchy sync status response')
  return job
}
