import { useQuery } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import type { ReactNode } from 'react'
import { useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ParkingLogStatusCell } from '@/features/parking/components/ParkingLogStatusCell'
import { fetchParkingLogById } from '@/features/parking/lib/parking-logs-api'
import {
  formatParkingAmount,
  formatParkingLogDate,
  type ParkingLogAttachment,
  type ParkingLogListRow,
} from '@/features/parking/lib/parking-logs-mock-data'
import { useUserStore } from '@/services/user-store'
import { BackToListButton } from '@/shared/components/BackToListButton'
import { PageHeader } from '@/shared/components/PageHeader'
import { useAccessControl } from '@/shared/hooks/useAccessControl'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { canShowDesignatedParkingLog } from '@/shared/lib/designated-mto-access'
import { showErrorToast } from '@/shared/lib/toast'

function formatTimestamp(value: string | undefined): string {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) return ''
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return formatParkingLogDate(trimmed)
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed)
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-medium text-[var(--fms-text-subheading)]">{label}</p>
      <div className="text-sm text-[var(--fms-text-header)]">{children}</div>
    </div>
  )
}

function openAttachment(file: ParkingLogAttachment) {
  const target = file.url?.trim()
  if (!target) {
    showErrorToast('This attachment does not have a viewable link.')
    return
  }
  window.open(target, '_blank', 'noopener,noreferrer')
}

function AttachmentList({ files }: { files: ParkingLogAttachment[] }) {
  if (files.length === 0) {
    return <p className="text-sm text-[var(--fms-text-subheading)]">No attachments.</p>
  }

  return (
    <ul className="space-y-2">
      {files.map((file, index) => (
        <li key={`${file.path}-${index}`}>
          <Button
            type="button"
            variant="outline"
            className="h-9 max-w-full justify-start gap-1.5 border-[var(--fms-strokes)] text-[var(--fms-primary)]"
            disabled={!file.url?.trim()}
            title={file.fileName || `Attachment ${index + 1}`}
            onClick={() => openAttachment(file)}
          >
            <Eye className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{file.fileName || `Attachment ${index + 1}`}</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}

function ParkingLogDetailBody({ log }: { log: ParkingLogListRow }) {
  const vehicle = [log.vehicleRegistrationNumber, log.vehicleMakeModel].filter(Boolean).join(' · ')
  const loggedAt = formatTimestamp(log.createdAt)
  const updatedAt = formatTimestamp(log.updatedAt)

  return (
    <div className="space-y-4">
      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white">
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
          <DetailField label="Date">{formatParkingLogDate(log.date) || '—'}</DetailField>
          <DetailField label="Vehicle">{vehicle || '—'}</DetailField>
          <DetailField label="Fee Amount">{formatParkingAmount(log.amount)}</DetailField>
          <DetailField label="Status">
            <ParkingLogStatusCell status={log.status} />
          </DetailField>
          {log.driverName ? <DetailField label="Driver">{log.driverName}</DetailField> : null}
          {log.designationType ? (
            <DetailField label="Designation">{log.designationType}</DetailField>
          ) : null}
          {log.claimReference ? (
            <DetailField label="Claim Reference">{log.claimReference}</DetailField>
          ) : null}
          {loggedAt ? <DetailField label="Logged At">{loggedAt}</DetailField> : null}
          {updatedAt && updatedAt !== loggedAt ? (
            <DetailField label="Updated At">{updatedAt}</DetailField>
          ) : null}
        </CardContent>
      </Card>

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white">
        <CardContent className="space-y-2 p-4 sm:p-6">
          <p className="text-xs font-medium text-[var(--fms-text-subheading)]">Remarks</p>
          <p className="whitespace-pre-wrap text-sm text-[var(--fms-text-header)]">
            {log.driverNotes.trim() || '—'}
          </p>
        </CardContent>
      </Card>

      {log.returnedRemarks?.trim() &&
      log.returnedRemarks.trim() !== log.driverNotes.trim() ? (
        <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white">
          <CardContent className="space-y-2 p-4 sm:p-6">
            <p className="text-xs font-medium text-[var(--fms-text-subheading)]">Returned Remarks</p>
            <p className="whitespace-pre-wrap text-sm text-[var(--fms-text-header)]">
              {log.returnedRemarks.trim()}
            </p>
          </CardContent>
        </Card>
      ) : null}

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white">
        <CardContent className="space-y-3 p-4 sm:p-6">
          <p className="text-xs font-medium text-[var(--fms-text-subheading)]">Attachments</p>
          <AttachmentList files={log.attachments} />
        </CardContent>
      </Card>
    </div>
  )
}

export default function ParkingLogDetailPage() {
  const { logId = '' } = useParams<{ logId: string }>()
  const resolvedLogId = decodeURIComponent(logId)
  const crud = useRouteCrudPermissions('/parking/expense-log')
  const { apiRoleName } = useAccessControl()
  const user = useUserStore((state) => state.user)
  const designatedMtoParking = canShowDesignatedParkingLog(apiRoleName, user)
  const canView = designatedMtoParking || !crud.isResolved || crud.canRead

  const detailQuery = useQuery({
    queryKey: ['parking-logs', 'detail', resolvedLogId],
    queryFn: () => fetchParkingLogById(resolvedLogId),
    enabled: Boolean(resolvedLogId.trim()) && canView,
    staleTime: 30_000,
  })

  if (crud.isResolved && !crud.canRead && !designatedMtoParking) {
    return (
      <section className="space-y-5">
        <BackToListButton to="/parking/expense-log" />
        <PageHeader title="Parking Log Details" />
        <p className="text-sm text-[var(--fms-text-subheading)]">
          You do not have permission to view this parking log.
        </p>
      </section>
    )
  }

  return (
    <section className="space-y-5">
      <BackToListButton to="/parking/expense-log" />
      <PageHeader
        title="Parking Log Details"
        subtitle={
          detailQuery.data?.vehicleRegistrationNumber ||
          (detailQuery.data ? formatParkingLogDate(detailQuery.data.date) : undefined)
        }
      />

      {detailQuery.isLoading ? (
        <p className="text-sm text-[var(--fms-text-subheading)]">Loading parking log…</p>
      ) : detailQuery.isError || !detailQuery.data ? (
        <p className="text-sm text-[var(--fms-text-subheading)]">
          {detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'Parking log details were not found.'}
        </p>
      ) : (
        <ParkingLogDetailBody log={detailQuery.data} />
      )}
    </section>
  )
}
