import { apiGet } from '@/services/apiClient'
import { extractMasterList } from '@/shared/lib/organogram-master-lookup'
import { parseApiPagination, resolveDropdownTotalPages } from '@/shared/utils/pagination'

export type ReportAgencyOption = {
  value: string
  label: string
  code: string
  searchText?: string
}

type ApiRecord = Record<string, unknown>

const PAGE_SIZE = 200

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function recordsToOptions(records: ApiRecord[]): ReportAgencyOption[] {
  return records
    .map((r): ReportAgencyOption | null => {
      const code = readText(r.code)
      const id = r.id != null && String(r.id).trim() !== '' ? String(r.id).trim() : code
      const name =
        readText(r.name) ||
        readText(r.agency_name) ||
        readText(r.label) ||
        code ||
        id
      if (!id || !name) return null
      return {
        value: id,
        label: name,
        code: code || id,
        searchText: [name, code, id].filter(Boolean).join(' '),
      }
    })
    .filter((o): o is ReportAgencyOption => o !== null)
}

/** One page of agencies for a searchable dropdown (`GET /master/agencies`). */
export async function fetchReportAgencyOptionsPage(
  page: number,
  pageSize: number,
  search = '',
): Promise<{ rows: ReportAgencyOption[]; totalPages: number }> {
  const payload = await apiGet<unknown>(
    `/master/agencies?active=true&page=${page}&page_size=${pageSize}&search=${encodeURIComponent(search)}&sort_by=name&sort_order=asc`,
  )
  const records = extractMasterList(payload)
  return {
    rows: recordsToOptions(records),
    totalPages: resolveDropdownTotalPages(
      parseApiPagination(payload, page, pageSize),
      page,
      pageSize,
      records.length,
    ),
  }
}

/** Active agencies for report Agency filters (`GET /master/agencies`). */
export async function fetchReportAgencyOptions(): Promise<ReportAgencyOption[]> {
  const rows: ApiRecord[] = []
  const seen = new Set<string>()

  for (let page = 1; page <= 50; page += 1) {
    const payload = await apiGet<unknown>(
      `/master/agencies?active=true&page=${page}&page_size=${PAGE_SIZE}&search=&sort_by=name&sort_order=asc`,
    )
    const pageRows = extractMasterList(payload)
    let added = 0
    for (const record of pageRows) {
      const id = record.id != null ? String(record.id).trim() : readText(record.code)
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

  return recordsToOptions(rows)
}
