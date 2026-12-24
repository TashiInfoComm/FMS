import type { ApiRecord } from '@/features/user/lib/roles-api'
import { apiGet } from '@/services/apiClient'
import { extractMasterList } from '@/shared/lib/organogram-master-lookup'

const PAGE_SIZE = 200

export type MaintenanceMasterOption = {
  value: string
  label: string
  code: string
}

export type VehiclePartOption = {
  value: string
  label: string
  code: string
  unitPrice: number
}

export type WorkshopOption = {
  value: string
  label: string
  email: string
  contactNumber: string
}

function pickScalar(record: ApiRecord, keys: string[]): string {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return ''
}

function isActiveRecord(record: ApiRecord): boolean {
  if (record.active === undefined) return true
  return record.active === true || record.active === 1 || record.active === '1'
}

function mapMasterOption(record: ApiRecord): MaintenanceMasterOption | null {
  const value = pickScalar(record, ['id', 'uuid'])
  const code = pickScalar(record, ['code'])
  const label = pickScalar(record, ['name', 'label']) || code
  if (!value) return null
  return { value, label, code }
}

function mapMasterOptions(payload: unknown): MaintenanceMasterOption[] {
  return extractMasterList(payload)
    .filter(isActiveRecord)
    .map(mapMasterOption)
    .filter((option): option is MaintenanceMasterOption => option !== null)
}

function isRecord(value: unknown): value is ApiRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asRecords(value: unknown): ApiRecord[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord)
}

/** Flattens a vehicle-parts payload, including `{ services, parts }` groups. */
function collectVehiclePartRecords(payload: unknown): ApiRecord[] {
  const direct = extractMasterList(payload)
  if (direct.length > 0) return direct
  if (!isRecord(payload)) return []

  const sources = [payload, isRecord(payload.data) ? payload.data : null].filter(
    (source): source is ApiRecord => source !== null,
  )
  const grouped: ApiRecord[] = []
  for (const source of sources) {
    const buckets = [
      source.services ?? source.service_list ?? source.serviceList,
      source.parts ?? source.part_list ?? source.partList,
    ]
    for (const value of buckets) grouped.push(...asRecords(value))
    if (grouped.length > 0) return grouped
  }
  return []
}

function toUnitPrice(record: ApiRecord): number {
  const raw = record.unit_price ?? record.unitPrice ?? record.price ?? record.rate
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function mapVehiclePartOption(record: ApiRecord): VehiclePartOption | null {
  const value = pickScalar(record, ['id', 'uuid'])
  const code = pickScalar(record, ['code'])
  const label = pickScalar(record, ['name', 'label']) || code
  if (!value || !label) return null
  return { value, label, code, unitPrice: toUnitPrice(record) }
}

function mapWorkshopOption(record: ApiRecord): WorkshopOption | null {
  const value = pickScalar(record, ['id', 'uuid'])
  const label = pickScalar(record, ['name', 'workshop', 'label'])
  if (!value || !label) return null
  return {
    value,
    label,
    email: pickScalar(record, ['email', 'workshop_owner_email', 'owner_email']),
    contactNumber: pickScalar(record, ['contact_number', 'contactNumber', 'phone', 'mobile']),
  }
}

export async function fetchMaintenanceTypes(): Promise<MaintenanceMasterOption[]> {
  const payload = await apiGet<unknown>(
    `/master/maintenance-types?active=true&page=1&page_size=${PAGE_SIZE}&code=&search=&sort_by=name&sort_order=asc`,
  )
  return mapMasterOptions(payload)
}

export async function fetchProblemCategoriesByMaintenanceTypeId(
  maintenanceTypeId: string,
  maintenanceTypes: MaintenanceMasterOption[],
): Promise<MaintenanceMasterOption[]> {
  const trimmedId = maintenanceTypeId.trim()
  if (!trimmedId) return []

  const maintenanceType =
    maintenanceTypes.find((option) => option.value === trimmedId) ??
    maintenanceTypes.find((option) => option.code === trimmedId)
  const maintenanceTypeCode = maintenanceType?.code.trim()
  if (!maintenanceTypeCode) return []

  const payload = await apiGet<unknown>(
    `/master/problem-categories/by-maintenance-type/${encodeURIComponent(maintenanceTypeCode)}?page=1&page_size=${PAGE_SIZE}&search=&sort_by=name&sort_order=asc`,
  )
  return mapMasterOptions(payload)
}

export async function fetchVehiclePartsByMaintenanceTypeId(
  maintenanceTypeId: string,
): Promise<VehiclePartOption[]> {
  const trimmedId = maintenanceTypeId.trim()
  if (!trimmedId) return []

  const payload = await apiGet<unknown>(
    `/master/vehicle-parts/by-maintenance-type/${encodeURIComponent(trimmedId)}?page=1&page_size=${PAGE_SIZE}&search=&sort_by=name&sort_order=asc`,
  )
  return collectVehiclePartRecords(payload)
    .filter(isActiveRecord)
    .map(mapVehiclePartOption)
    .filter((option): option is VehiclePartOption => option !== null)
}

export async function fetchWorkshops(): Promise<WorkshopOption[]> {
  const payload = await apiGet<unknown>(
    `/master/workshops?active=true&page=1&page_size=${PAGE_SIZE}&code=&search=&sort_by=name&sort_order=asc`,
  )
  return extractMasterList(payload)
    .filter(isActiveRecord)
    .map(mapWorkshopOption)
    .filter((option): option is WorkshopOption => option !== null)
}
