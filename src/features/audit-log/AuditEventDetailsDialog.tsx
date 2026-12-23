import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { auditResourceTypeLabel } from '@/features/audit-log/audit-resource-types'
import {
  formatAuditAction,
  formatAuditDateTime,
  resolveAuditDetailsView,
  type AuditEventRow,
} from '@/features/audit-log/audit-events-api'

type AuditEventDetailsDialogProps = {
  event: AuditEventRow | null
  onOpenChange: (open: boolean) => void
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-[var(--fms-text-subheading)]">{label}</p>
      <p className="text-sm text-[var(--fms-text-header)]">{value || '—'}</p>
    </div>
  )
}

export function AuditEventDetailsDialog({ event, onOpenChange }: AuditEventDetailsDialogProps) {
  const view = event ? resolveAuditDetailsView(event.details) : { kind: 'empty' as const }
  const actionLabel = event ? formatAuditAction(event.action) : 'Event details'
  const resourceLabel = auditResourceTypeLabel(event?.resourceType)

  return (
    <Dialog open={event !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{actionLabel}</DialogTitle>
          <DialogDescription>{resourceLabel} audit details</DialogDescription>
        </DialogHeader>

        {event ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <MetaItem label="Action" value={actionLabel} />
              <MetaItem label="Resource" value={resourceLabel} />
              <MetaItem label="Performed by" value={event.actor || '—'} />
              <MetaItem label="Date & time" value={formatAuditDateTime(event.occurredAt)} />
              <MetaItem label="Resource ID" value={event.resourceId || '—'} />
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold text-[var(--fms-text-header)]">Details</p>
              {view.kind === 'empty' ? (
                <p className="text-sm text-[var(--fms-text-subheading)]">No additional details.</p>
              ) : null}
              {view.kind === 'text' ? (
                <p className="whitespace-pre-wrap text-sm text-[var(--fms-text-header)]">{view.text}</p>
              ) : null}
              {view.kind === 'fields' ? <DetailFields fields={view.fields} /> : null}
              {view.kind === 'changes' ? (
                <div className="space-y-3">
                  {view.fields.length > 0 ? <DetailFields fields={view.fields} /> : null}
                  <div className="overflow-x-auto rounded-lg border border-[var(--fms-strokes)]">
                    <table className="w-full min-w-[32rem] text-sm">
                      <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                        <tr>
                          <th className="px-4 py-3 text-left font-semibold">Field</th>
                          <th className="px-4 py-3 text-left font-semibold">Before</th>
                          <th className="px-4 py-3 text-left font-semibold">After</th>
                        </tr>
                      </thead>
                      <tbody>
                        {view.rows.map((row) => (
                          <tr key={row.field} className="border-t border-[var(--fms-strokes)]">
                            <td className="px-4 py-3 font-medium text-[var(--fms-text-header)]">{row.field}</td>
                            <td className="px-4 py-3 whitespace-pre-wrap text-[var(--fms-text-subheading)]">{row.from}</td>
                            <td className="px-4 py-3 whitespace-pre-wrap text-[var(--fms-text-header)]">{row.to}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function DetailFields({
  fields,
}: {
  fields: Array<{ label: string; value: string; mono: boolean }>
}) {
  return (
    <dl className="divide-y divide-[var(--fms-strokes)] rounded-lg border border-[var(--fms-strokes)]">
      {fields.map((field) => (
        <div key={field.label} className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
          <dt className="text-sm font-medium text-[var(--fms-text-subheading)]">{field.label}</dt>
          <dd
            className={
              field.mono
                ? 'overflow-x-auto whitespace-pre-wrap font-mono text-xs text-[var(--fms-text-header)]'
                : 'whitespace-pre-wrap text-sm text-[var(--fms-text-header)]'
            }
          >
            {field.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
