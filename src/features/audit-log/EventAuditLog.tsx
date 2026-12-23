import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { Card, CardContent } from '@/components/ui/card'
import { AuditEventDetailsDialog } from '@/features/audit-log/AuditEventDetailsDialog'
import {
  fetchAuditEventsPage,
  formatAuditAction,
  formatAuditDateTime,
  type AuditEventRow,
} from '@/features/audit-log/audit-events-api'
import {
  AUDIT_RESOURCE_TYPES,
  parseAuditResourceType,
  type AuditResourceTypeName,
} from '@/features/audit-log/audit-resource-types'
import { FuelTableListToolbar } from '@/features/fuel/components/FuelTableListToolbar'
import { cn } from '@/lib/utils'
import {
  ListPanelMessage,
  MobileListCard,
  MobileListField,
} from '@/shared/components/MobileListCard'
import { PageHeader } from '@/shared/components/PageHeader'
import {
  DetailRowActionButton,
  rowActionsContainerClassName,
} from '@/shared/components/TableRowActionButtons'
import { TablePagination } from '@/shared/components/TablePagination'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { getApiErrorMessage } from '@/shared/lib/api-error'

const TABLE_COLUMNS = ['Sl.No', 'Action', 'Performed by', 'Date & time', 'Details'] as const

function actionBadgeClass(action: string): string {
  const value = action.trim().toLowerCase()
  if (/delete|remove|revoke|reject|cancel|deactivat/.test(value)) {
    return 'bg-[var(--fms-error-fill)] text-[var(--fms-error-text)]'
  }
  if (/create|add|insert|approve|activat/.test(value)) {
    return 'bg-[var(--fms-success-fill)] text-[var(--fms-success-text)]'
  }
  if (/update|edit|patch|assign|transfer|change/.test(value)) {
    return 'bg-[var(--fms-info-fill)] text-[var(--fms-info-text)]'
  }
  return 'bg-[#f6f6f7] text-[var(--fms-text-header)]'
}

function ActionBadge({ action }: { action: string }) {
  const label = formatAuditAction(action)
  return (
    <span className={cn('inline-flex rounded-md px-2 py-0.5 text-xs font-medium', actionBadgeClass(action))}>
      {label}
    </span>
  )
}

export default function EventAuditLog() {
  const crud = useRouteCrudPermissions('/audit/events')
  const [searchParams, setSearchParams] = useSearchParams()
  const resourceType = parseAuditResourceType(searchParams.get('resource_type'))
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [selectedEvent, setSelectedEvent] = useState<AuditEventRow | null>(null)
  const tabRefs = useRef<Partial<Record<AuditResourceTypeName, HTMLButtonElement | null>>>({})

  const activeResource = AUDIT_RESOURCE_TYPES.find((item) => item.name === resourceType) ?? AUDIT_RESOURCE_TYPES[0]

  const listQuery = useQuery({
    queryKey: ['audit-events', resourceType, search, page, pageSize],
    queryFn: () => fetchAuditEventsPage(resourceType, page, pageSize, search),
    enabled: !crud.isResolved || crud.canRead,
    staleTime: 30_000,
  })

  const rows = listQuery.data?.rows ?? []
  const totalCount = listQuery.data?.totalCount ?? 0
  const effectivePageSize = listQuery.data?.effectivePageSize ?? pageSize
  const totalPages =
    listQuery.data?.totalPages ?? Math.max(1, Math.ceil(totalCount / Math.max(1, effectivePageSize)))
  const serialBase = listQuery.data?.serialBase ?? (page - 1) * pageSize
  const denied = crud.isResolved && !crud.canRead
  const emptyMessage = search.trim()
    ? `No ${activeResource.label.toLowerCase()} events match your search.`
    : `No ${activeResource.label.toLowerCase()} events found.`

  useEffect(() => {
    tabRefs.current[resourceType]?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [resourceType])

  const selectResourceType = (next: AuditResourceTypeName) => {
    if (next === resourceType) return
    const params = new URLSearchParams(searchParams)
    params.set('resource_type', next)
    setSearchParams(params, { replace: true })
    setPage(1)
    setSearch('')
    setSelectedEvent(null)
  }

  const openDetails = (row: AuditEventRow) => {
    setSelectedEvent(row)
  }

  return (
    <section className="space-y-5">
      <PageHeader
        title="Event Audit Log"
        subtitle="Review actions recorded for each resource type."
      />

      <div className="overflow-x-auto">
        <div
          role="tablist"
          aria-label="Audit resource types"
          className="flex min-w-max items-center gap-5 border-b border-[var(--fms-strokes)]"
        >
          {AUDIT_RESOURCE_TYPES.map((tab) => {
            const active = tab.name === resourceType
            return (
              <button
                key={tab.name}
                ref={(node) => {
                  tabRefs.current[tab.name] = node
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectResourceType(tab.name)}
                className={cn(
                  '-mb-px shrink-0 border-b-2 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'border-[var(--fms-button)] text-[var(--fms-button)]'
                    : 'border-transparent text-[var(--fms-text-subheading)] hover:text-[var(--fms-text-header)]',
                )}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      <Card className="min-w-0 rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
        <CardContent className="min-w-0 space-y-4 p-0">
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--fms-text-header)]">{activeResource.label}</h2>
            <FuelTableListToolbar
              search={search}
              onSearchChange={(next) => {
                setSearch(next)
                setPage(1)
              }}
              searchPlaceholder="Search action, user, details…"
              searchAriaLabel={`Search ${activeResource.label} audit events`}
            />
          </div>

          <div className="hidden w-full min-w-0 overflow-x-auto rounded-lg border border-[var(--fms-strokes)] md:block">
            <table className="w-max min-w-full text-sm">
              <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                <tr>
                  {TABLE_COLUMNS.map((column) => (
                    <th key={column} className="px-4 py-3 text-left font-semibold">
                      {column}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {denied ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={TABLE_COLUMNS.length + 1} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      You do not have permission to view audit events.
                    </td>
                  </tr>
                ) : listQuery.isLoading ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={TABLE_COLUMNS.length + 1} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      Loading audit events…
                    </td>
                  </tr>
                ) : listQuery.isError ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={TABLE_COLUMNS.length + 1} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      {getApiErrorMessage(listQuery.error, 'Could not load audit events.')}
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={TABLE_COLUMNS.length + 1} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      {emptyMessage}
                    </td>
                  </tr>
                ) : (
                  rows.map((row, index) => (
                    <tr key={row.id} className="border-t border-[var(--fms-strokes)]">
                      <td className="px-4 py-3 tabular-nums text-[var(--fms-text-subheading)]">
                        {serialBase + index + 1}
                      </td>
                      <td className="px-4 py-3">
                        <ActionBadge action={row.action} />
                      </td>
                      <td className="px-4 py-3 text-[var(--fms-text-header)]">{row.actor || '—'}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-[var(--fms-text-subheading)]">
                        {formatAuditDateTime(row.occurredAt)}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-[var(--fms-text-subheading)]">
                        <span className="line-clamp-2">{row.summary}</span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <DetailRowActionButton
                          type="button"
                          tooltip="View details"
                          disabled={denied}
                          onClick={() => openDetails(row)}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {denied ? (
              <ListPanelMessage>You do not have permission to view audit events.</ListPanelMessage>
            ) : listQuery.isLoading ? (
              <ListPanelMessage>Loading audit events…</ListPanelMessage>
            ) : listQuery.isError ? (
              <ListPanelMessage tone="error">
                {getApiErrorMessage(listQuery.error, 'Could not load audit events.')}
              </ListPanelMessage>
            ) : rows.length === 0 ? (
              <ListPanelMessage>{emptyMessage}</ListPanelMessage>
            ) : (
              rows.map((row, index) => (
                <MobileListCard key={row.id}>
                  <MobileListField label="Sl.No">{serialBase + index + 1}</MobileListField>
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">Action:</span>{' '}
                    <ActionBadge action={row.action} />
                  </p>
                  <MobileListField label="Performed by">{row.actor || '—'}</MobileListField>
                  <MobileListField label="Date & time">{formatAuditDateTime(row.occurredAt)}</MobileListField>
                  <MobileListField label="Details">{row.summary}</MobileListField>
                  <div className={`mt-3 ${rowActionsContainerClassName}`}>
                    <DetailRowActionButton
                      type="button"
                      tooltip="View details"
                      disabled={denied}
                      onClick={() => openDetails(row)}
                    />
                  </div>
                </MobileListCard>
              ))
            )}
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

      <AuditEventDetailsDialog
        event={selectedEvent}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null)
        }}
      />
    </section>
  )
}
