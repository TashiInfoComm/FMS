/**
 * Workshops for one dzongkhag. Reads `dzongkhagId` from the route and optional `name`
 * from the query string set by DzongkhagListPage.
 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'

import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { apiGet } from '@/services/apiClient'
import { BackToListButton } from '@/shared/components/BackToListButton'
import { PageHeader } from '@/shared/components/PageHeader'
import { TablePagination } from '@/shared/components/TablePagination'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { applyPagination } from '@/shared/utils/pagination'

type ApiRecord = Record<string, unknown>

type WorkshopRow = {
  id: string
  code: string
  name: string
  description: string
  active: boolean
}

function toText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function toId(value: unknown) {
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value
  return ''
}

function toArray(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) return payload.filter((item): item is ApiRecord => !!item && typeof item === 'object')
  if (!payload || typeof payload !== 'object') return []
  const root = payload as Record<string, unknown>
  const candidates = [root.items, root.results, root.data, (root.data as Record<string, unknown> | undefined)?.items]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is ApiRecord => !!item && typeof item === 'object')
    }
  }
  return []
}

function mapWorkshopRows(records: ApiRecord[]): WorkshopRow[] {
  return records.map((record) => ({
    id: toId(record.id),
    code: toText(record.code),
    name: toText(record.name || record.workshop),
    description: toText(record.description) || '-',
    active: typeof record.active === 'boolean' ? record.active : record.active === 1 || record.active === '1',
  }))
}

function workshopListPath(dzongkhagId: string, search: string, page: number, pageSize: number) {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
    search: search.trim(),
    sort_by: 'name',
    sort_order: 'asc',
  })
  return `/master/workshops/by-dzongkhag/${encodeURIComponent(dzongkhagId)}?${params.toString()}`
}

export function DzongkhagWorkshopListPage() {
  const { dzongkhagId = '' } = useParams()
  const crud = useRouteCrudPermissions('/master/dzongkhags', { subMenuNameHint: 'dzongkhag' })
  const [searchParams] = useSearchParams()
  const dzongkhagName = searchParams.get('name') ?? ''

  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const workshopQuery = useQuery({
    queryKey: ['master-workshops-by-dzongkhag', dzongkhagId, search, page, pageSize],
    enabled: dzongkhagId !== '',
    queryFn: async () => {
      const payload = await apiGet<unknown>(workshopListPath(dzongkhagId, search, page, pageSize))
      const records = mapWorkshopRows(toArray(payload))
      const paged = applyPagination(payload, records, page, pageSize, {
        page,
        pageSize,
        pageLength: records.length,
      })
      return {
        rows: paged.rows,
        totalCount: paged.totalCount,
        totalPages: paged.totalPages,
        effectivePageSize: paged.effectivePageSize,
        serialBase: paged.serialBase,
      }
    },
  })

  const rows = useMemo(() => workshopQuery.data?.rows ?? [], [workshopQuery.data?.rows])
  const totalCount = workshopQuery.data?.totalCount ?? rows.length
  const effectivePageSize = workshopQuery.data?.effectivePageSize ?? pageSize
  const totalPages = workshopQuery.data?.totalPages ?? Math.max(1, Math.ceil(totalCount / effectivePageSize))
  const serialBase = workshopQuery.data?.serialBase ?? (page - 1) * pageSize

  return (
    <section className="space-y-5">
      <BackToListButton to="/master/dzongkhags" />
      <PageHeader
        title="Workshop List"
        subtitle={
          dzongkhagName ? `Workshops for ${dzongkhagName}` : 'Workshops for the selected dzongkhag'
        }
      />

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
        <CardContent className="space-y-4 p-0">
          <div className="flex justify-end">
            <div className="w-full max-w-sm">
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder="Search workshop..."
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[var(--fms-strokes)]">
            <table className="min-w-full text-sm">
              <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                <tr>
                  {['Sl.No', 'Code', 'Name', 'Description', 'Status'].map((column) => (
                    <th key={column} className="px-4 py-3 text-left font-semibold">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workshopQuery.isLoading ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={5} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      Loading workshops...
                    </td>
                  </tr>
                ) : workshopQuery.isError ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={5} className="px-4 py-6 text-center text-[var(--fms-delete)]">
                      Failed to load workshops.
                    </td>
                  </tr>
                ) : crud.isResolved && !crud.canRead ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={5} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      You do not have permission to view this data.
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={5} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      No workshops found for this dzongkhag.
                    </td>
                  </tr>
                ) : (
                  rows.map((row, index) => (
                    <tr key={`workshop-${row.id || index}`} className="border-t border-[var(--fms-strokes)]">
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{serialBase + index + 1}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.code || '-'}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.name || '-'}</td>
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
