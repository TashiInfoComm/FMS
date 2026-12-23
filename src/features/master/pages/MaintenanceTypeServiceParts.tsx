/**
 * Route: `/master/maintenance-type/:maintenanceTypeId/service-parts`.
 * Read-only service and parts list for one maintenance type.
 */
import { useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'

import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { apiGet } from '@/services/apiClient'
import { BackToListButton } from '@/shared/components/BackToListButton'
import { PageHeader } from '@/shared/components/PageHeader'
import { TablePagination } from '@/shared/components/TablePagination'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { applyPagination } from '@/shared/utils/pagination'

type ApiRecord = Record<string, unknown>

type ServicePartRow = {
  serialNo: number
  code: string
  name: string
  description: string
  kind: string
  active: boolean
}

function toText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function isRecord(value: unknown): value is ApiRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asRecords(value: unknown): ApiRecord[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord)
}

function toArray(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) return asRecords(payload)
  if (!isRecord(payload)) return []

  const nested = isRecord(payload.data) ? payload.data : undefined
  const candidates = [payload.items, payload.results, payload.data, nested?.items, nested?.results]
  for (const candidate of candidates) {
    const records = asRecords(candidate)
    if (records.length > 0) return records
  }
  return []
}

function readKind(record: ApiRecord) {
  const raw =
    record.item_type ??
    record.itemType ??
    record.part_type ??
    record.partType ??
    record.type ??
    record.kind ??
    record.category
  if (typeof raw === 'string' && raw.trim()) {
    const text = raw.trim().toLowerCase()
    if (text.includes('service')) return 'Service'
    if (text.includes('part')) return 'Part'
    return raw.trim()
  }
  if (isRecord(raw)) {
    const name = toText(raw.name).trim()
    if (name) return name
  }
  return ''
}

/** Flattens a list payload, including `{ services, parts }` groups. */
function collectRecords(payload: unknown): ApiRecord[] {
  const direct = toArray(payload)
  if (direct.length > 0) return direct
  if (!isRecord(payload)) return []

  const sources = [payload, isRecord(payload.data) ? payload.data : null].filter(
    (source): source is ApiRecord => source !== null,
  )
  const grouped: ApiRecord[] = []
  for (const source of sources) {
    const buckets: Array<[string, unknown]> = [
      ['Service', source.services ?? source.service_list ?? source.serviceList],
      ['Part', source.parts ?? source.part_list ?? source.partList],
    ]
    for (const [kind, value] of buckets) {
      for (const record of asRecords(value)) {
        grouped.push(readKind(record) ? record : { ...record, item_type: kind })
      }
    }
    if (grouped.length > 0) return grouped
  }
  return []
}

function mapRows(records: ApiRecord[], serialStart: number): ServicePartRow[] {
  return records.map((record, index) => ({
    serialNo: serialStart + index + 1,
    code: toText(record.code),
    name: toText(record.name),
    description: toText(record.description) || '-',
    kind: readKind(record),
    active: typeof record.active === 'boolean' ? record.active : record.active === 1 || record.active === '1',
  }))
}

function listPath(maintenanceTypeId: string, search: string, page: number, pageSize: number) {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
    search: search.trim(),
    sort_by: 'name',
    sort_order: 'asc',
  })
  return `/master/vehicle-parts/by-maintenance-type/${encodeURIComponent(maintenanceTypeId)}?${params.toString()}`
}

export function MaintenanceTypeServiceParts() {
  const { maintenanceTypeId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const maintenanceTypeName = searchParams.get('name') ?? ''
  const displayName = maintenanceTypeName || 'this'

  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const crud = useRouteCrudPermissions('/master/maintenance-type')

  const listQuery = useQuery({
    queryKey: ['master-vehicle-parts-by-maintenance-type', maintenanceTypeId, search, page, pageSize],
    enabled: maintenanceTypeId !== '',
    queryFn: async () => {
      const payload = await apiGet<unknown>(listPath(maintenanceTypeId, search, page, pageSize))
      const records = collectRecords(payload)
      const paged = applyPagination(payload, records, page, pageSize, {
        page,
        pageSize,
        pageLength: records.length,
      })
      return {
        rows: mapRows(paged.rows, paged.serialBase),
        totalCount: paged.totalCount,
        totalPages: paged.totalPages,
        effectivePageSize: paged.effectivePageSize,
      }
    },
  })

  const rows = useMemo(() => listQuery.data?.rows ?? [], [listQuery.data?.rows])
  const showKind = rows.some((row) => row.kind !== '')
  const columns = showKind
    ? ['Sl.No', 'Code', 'Name', 'Type', 'Description', 'Status']
    : ['Sl.No', 'Code', 'Name', 'Description', 'Status']
  const columnCount = columns.length
  const totalCount = listQuery.data?.totalCount ?? rows.length
  const effectivePageSize = listQuery.data?.effectivePageSize ?? pageSize
  const totalPages = listQuery.data?.totalPages ?? Math.max(1, Math.ceil(totalCount / effectivePageSize))

  return (
    <section className="space-y-5">
      <BackToListButton to="/master/maintenance-type" />
      <PageHeader
        title="Service and parts"
        subtitle={
          <>
            Service and parts for{' '}
            <span className="font-semibold text-[var(--fms-text-header)]">{displayName}</span> maintenance
            type
          </>
        }
      />

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
        <CardContent className="space-y-4 p-0">
          <div className="flex justify-end">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--fms-text-subheading)]" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder="Search service and parts..."
                className="pl-9"
              />
            </div>
          </div>

          <div className="hidden overflow-x-auto rounded-lg border border-[var(--fms-strokes)] md:block">
            <table className="min-w-full text-sm">
              <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                <tr>
                  {columns.map((column) => (
                    <th key={column} className="px-4 py-3 text-left font-semibold">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {listQuery.isLoading ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={columnCount} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      Loading records...
                    </td>
                  </tr>
                ) : listQuery.isError ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={columnCount} className="px-4 py-6 text-center text-[var(--fms-delete)]">
                      Failed to load service and parts.
                    </td>
                  </tr>
                ) : crud.isResolved && !crud.canRead ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={columnCount} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      You do not have permission to view this data.
                    </td>
                  </tr>
                ) : !maintenanceTypeId ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={columnCount} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      Missing maintenance type.
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={columnCount} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      No records found.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr
                      key={`service-part-${row.serialNo}-${row.code}`}
                      className="border-t border-[var(--fms-strokes)]"
                    >
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.serialNo}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.code || '-'}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.name || '-'}</td>
                      {showKind ? (
                        <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.kind || '-'}</td>
                      ) : null}
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.description}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                        {row.active ? 'Active' : 'Inactive'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            page={page}
            totalPages={totalPages}
            pageSize={effectivePageSize}
            totalCount={totalCount}
            onPageChange={(nextPage) => setPage(Math.max(1, Math.min(nextPage, totalPages)))}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(1)
            }}
          />
        </CardContent>
      </Card>
    </section>
  )
}
