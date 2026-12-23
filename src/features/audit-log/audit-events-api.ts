import type { ApiRecord } from '@/features/user/lib/roles-api'
import { apiGet } from '@/services/apiClient'
import { applyPagination } from '@/shared/utils/pagination'

import type { AuditResourceTypeName } from '@/features/audit-log/audit-resource-types'

export type AuditEventRow = {
  id: string
  resourceType: string
  resourceId: string
  action: string
  actor: string
  occurredAt: string
  summary: string
  details: unknown
}

export type AuditEventsPageResult = {
  rows: AuditEventRow[]
  totalCount: number
  totalPages: number
  effectivePageSize: number
  serialBase: number
}

export type AuditDetailField = {
  label: string
  value: string
  mono: boolean
}

export type AuditChangeRow = {
  field: string
  from: string
  to: string
}

export type AuditDetailsView =
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  | { kind: 'fields'; fields: AuditDetailField[] }
  | { kind: 'changes'; rows: AuditChangeRow[]; fields: AuditDetailField[] }

const DETAIL_KEYS = [
  'details',
  'detail',
  'changes',
  'change_set',
  'changeSet',
  'payload',
  'metadata',
  'diff',
  'audit_data',
  'auditData',
  'event_data',
  'eventData',
] as const

const FIELD_KEYS = ['field', 'key', 'name', 'path', 'attribute', 'column', 'property'] as const
const FROM_KEYS = ['old', 'from', 'before', 'previous', 'old_value', 'oldValue', 'previous_value'] as const
const TO_KEYS = ['new', 'to', 'after', 'current', 'new_value', 'newValue', 'current_value'] as const

function asRecord(value: unknown): ApiRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as ApiRecord
}

function pickText(record: ApiRecord, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return ''
}

function hasAnyKey(record: ApiRecord, keys: readonly string[]): boolean {
  return keys.some((key) => record[key] !== undefined && record[key] !== null && record[key] !== '')
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return value
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return value
  }
}

export function labelizeAuditKey(key: string): string {
  const spaced = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .trim()
  if (!spaced) return key
  return spaced.replace(/\b\w/g, (char) => char.toUpperCase()).replace(/\bId\b/g, 'ID')
}

export function formatAuditAction(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return '—'
  return labelizeAuditKey(trimmed)
}

export function formatAuditDateTime(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return '—'
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return trimmed
  return parsed.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatDetailText(value: unknown): { text: string; mono: boolean } {
  if (value == null || value === '') return { text: '—', mono: false }
  if (typeof value === 'boolean') return { text: value ? 'Yes' : 'No', mono: false }
  if (typeof value === 'number' && Number.isFinite(value)) return { text: String(value), mono: false }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return { text: '—', mono: false }
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
      return { text: formatAuditDateTime(trimmed), mono: false }
    }
    return { text: trimmed, mono: false }
  }
  try {
    return { text: JSON.stringify(value, null, 2), mono: true }
  } catch {
    return { text: '—', mono: false }
  }
}

function pickActor(record: ApiRecord): string {
  const direct = pickText(record, [
    'actor_name',
    'actorName',
    'performed_by_name',
    'performedByName',
    'user_name',
    'userName',
    'created_by_name',
    'createdByName',
    'username',
    'full_name',
    'fullName',
  ])
  if (direct) return direct

  const actor = record.actor ?? record.user ?? record.performed_by ?? record.performedBy ?? record.created_by
  if (typeof actor === 'string' && actor.trim()) return actor.trim()
  const actorRecord = asRecord(actor)
  if (!actorRecord) return ''
  return (
    pickText(actorRecord, ['name', 'full_name', 'fullName', 'username', 'email', 'display_name', 'displayName']) ||
    pickText(actorRecord, ['id', 'user_id', 'userId'])
  )
}

function pickOccurredAt(record: ApiRecord): string {
  return pickText(record, [
    'created_at',
    'createdAt',
    'occurred_at',
    'occurredAt',
    'timestamp',
    'event_time',
    'eventTime',
    'logged_at',
    'loggedAt',
    'updated_at',
    'updatedAt',
  ])
}

function pickDetails(record: ApiRecord): unknown {
  for (const key of DETAIL_KEYS) {
    const value = record[key]
    if (value !== undefined && value !== null && value !== '') return parseMaybeJson(value)
  }
  const before = record.before ?? record.old_values ?? record.oldValues
  const after = record.after ?? record.new_values ?? record.newValues
  if (before != null || after != null) return { before, after }
  return null
}

function summarizeDetails(details: unknown): string {
  if (details == null || details === '') return '—'
  if (typeof details === 'string') return details.trim() || '—'
  if (typeof details === 'number' || typeof details === 'boolean') return String(details)
  if (Array.isArray(details)) {
    if (details.length === 0) return '—'
    return `${details.length} change${details.length === 1 ? '' : 's'}`
  }
  const record = asRecord(details)
  if (!record) return '—'
  const message = pickText(record, ['message', 'summary', 'description', 'reason', 'remarks'])
  if (message) return message
  const keys = Object.keys(record).filter((key) => record[key] != null && record[key] !== '')
  if (keys.length === 0) return '—'
  return keys.slice(0, 4).map((key) => labelizeAuditKey(key)).join(', ')
}

function eventsFromPayload(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is ApiRecord => !!item && typeof item === 'object')
  }
  if (!payload || typeof payload !== 'object') return []
  const root = payload as ApiRecord

  const arrayFromEnvelope = (obj: ApiRecord): ApiRecord[] | null => {
    for (const key of ['events', 'audit_events', 'auditEvents', 'items', 'results', 'records', 'rows', 'list', 'data'] as const) {
      const value = obj[key]
      if (Array.isArray(value)) {
        return value.filter((item): item is ApiRecord => !!item && typeof item === 'object')
      }
    }
    return null
  }

  const direct = arrayFromEnvelope(root)
  if (direct) return direct

  const data = root.data
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    return arrayFromEnvelope(data as ApiRecord) ?? []
  }
  return []
}

function mapAuditEvent(record: ApiRecord, index: number): AuditEventRow {
  const id =
    pickText(record, ['id', 'event_id', 'eventId', 'uuid', 'audit_id', 'auditId']) ||
    `audit-event-${index}`
  const resourceTypeRaw = record.resource_type ?? record.resourceType
  const resourceType = typeof resourceTypeRaw === 'string' ? resourceTypeRaw.trim() : ''
  const details = pickDetails(record)
  return {
    id,
    resourceType,
    resourceId: pickText(record, ['resource_id', 'resourceId', 'entity_id', 'entityId', 'target_id', 'targetId']),
    action: pickText(record, ['action', 'event_action', 'eventAction', 'operation', 'event_type', 'eventType', 'activity']),
    actor: pickActor(record),
    occurredAt: pickOccurredAt(record),
    summary: summarizeDetails(details),
    details,
  }
}

function tryChangeRows(value: unknown): AuditChangeRow[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const rows: AuditChangeRow[] = []
  for (const item of value) {
    const record = asRecord(item)
    if (!record) return null
    const field = pickText(record, FIELD_KEYS)
    if (!field || (!hasAnyKey(record, FROM_KEYS) && !hasAnyKey(record, TO_KEYS))) return null
    const fromValue = FROM_KEYS.map((key) => record[key]).find((entry) => entry !== undefined)
    const toValue = TO_KEYS.map((key) => record[key]).find((entry) => entry !== undefined)
    rows.push({
      field: labelizeAuditKey(field),
      from: formatDetailText(fromValue).text,
      to: formatDetailText(toValue).text,
    })
  }
  return rows
}

function diffRecords(before: unknown, after: unknown): AuditChangeRow[] | null {
  const beforeRecord = asRecord(before)
  const afterRecord = asRecord(after)
  if (!beforeRecord && !afterRecord) return null
  const left = beforeRecord ?? {}
  const right = afterRecord ?? {}
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])]
  if (keys.length === 0) return null
  return keys.map((key) => ({
    field: labelizeAuditKey(key),
    from: formatDetailText(left[key]).text,
    to: formatDetailText(right[key]).text,
  }))
}

function fieldsFromRecord(record: ApiRecord, skip: ReadonlySet<string>): AuditDetailField[] {
  return Object.entries(record)
    .filter(([key, value]) => !skip.has(key) && value !== undefined && value !== null && value !== '')
    .map(([key, value]) => {
      const formatted = formatDetailText(value)
      return { label: labelizeAuditKey(key), value: formatted.text, mono: formatted.mono }
    })
}

/** Turns an event `details` payload into a changes table or a field list. */
export function resolveAuditDetailsView(details: unknown): AuditDetailsView {
  if (details == null || details === '') return { kind: 'empty' }
  if (typeof details === 'string' || typeof details === 'number' || typeof details === 'boolean') {
    return { kind: 'text', text: formatDetailText(details).text }
  }

  const changeRows = tryChangeRows(details)
  if (changeRows) return { kind: 'changes', rows: changeRows, fields: [] }

  const record = asRecord(details)
  if (!record) return { kind: 'text', text: formatDetailText(details).text }

  const before = record.before ?? record.old ?? record.old_values ?? record.oldValues
  const after = record.after ?? record.new ?? record.new_values ?? record.newValues
  const diff = before != null || after != null ? diffRecords(before, after) : null
  const nestedChanges = tryChangeRows(record.changes ?? record.diffs ?? record.diff)
  const rows = nestedChanges ?? diff
  const skip = new Set([
    'before',
    'after',
    'old',
    'new',
    'old_values',
    'oldValues',
    'new_values',
    'newValues',
    'changes',
    'diffs',
    'diff',
  ])
  const fields = fieldsFromRecord(record, skip)
  if (rows && rows.length > 0) return { kind: 'changes', rows, fields }
  if (fields.length > 0) return { kind: 'fields', fields }
  return { kind: 'empty' }
}

export function auditEventsPath(
  resourceType: AuditResourceTypeName,
  page: number,
  pageSize: number,
  search: string,
): string {
  const params = new URLSearchParams()
  params.set('resource_type', resourceType)
  params.set('page', String(page))
  params.set('page_size', String(pageSize))
  const query = search.trim()
  if (query) params.set('search', query)
  return `/audit/events?${params.toString()}`
}

export async function fetchAuditEventsPage(
  resourceType: AuditResourceTypeName,
  page: number,
  pageSize: number,
  search: string,
): Promise<AuditEventsPageResult> {
  const payload = await apiGet<unknown>(auditEventsPath(resourceType, page, pageSize, search))
  const rows = eventsFromPayload(payload).map(mapAuditEvent)
  const paged = applyPagination(payload, rows, page, pageSize, {
    page,
    pageSize,
    pageLength: rows.length,
  })
  return {
    rows: paged.rows,
    totalCount: paged.totalCount,
    totalPages: paged.totalPages,
    effectivePageSize: paged.effectivePageSize,
    serialBase: paged.serialBase,
  }
}
