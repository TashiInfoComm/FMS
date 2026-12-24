import { apiGet } from '@/services/apiClient'
import {
  RelatedMasterCrudPage,
  type RelatedMasterOption,
} from '@/features/master/components/RelatedMasterCrudPage'

const PAGE_SIZE = 200

function toText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function toId(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.trim() : ''
}

function toRecords(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
  }
  if (!payload || typeof payload !== 'object') return []
  const root = payload as Record<string, unknown>
  const data = root.data
  const nested = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined
  const candidates = [root.items, root.results, root.data, nested?.items, nested?.results]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    }
  }
  return []
}

async function fetchDzongkhagOptions(): Promise<RelatedMasterOption[]> {
  const payload = await apiGet<unknown>(
    `/master/dzongkhags?active=true&page=1&page_size=${PAGE_SIZE}&code=&search=&sort_by=name&sort_order=asc`,
  )
  return toRecords(payload)
    .map((record) => {
      const value = toId(record.id)
      const label = toText(record.name) || toText(record.dzongkhag) || toText(record.code)
      if (!value || !label) return null
      return { value, label }
    })
    .filter((option): option is RelatedMasterOption => option !== null)
}

/** Route: `/master/workshops`. CRUD for `/master/workshops`, with dzongkhag chosen from the dzongkhag master. */
export function WorkshopPage() {
  return (
    <RelatedMasterCrudPage
      config={{
        title: 'Workshop',
        subtitle: 'Manage workshop records and configurations',
        route: '/master/workshops',
        apiPath: '/master/workshops',
        queryKey: 'master-workshops',
        entityLabel: 'Workshop',
        relatedLabel: 'Dzongkhag',
        relatedColumn: 'Dzongkhag',
        relatedField: 'dzongkhag_id',
        relatedObjectKeys: ['dzongkhag'],
        relatedIdKeys: ['dzongkhag_id', 'dzongkhagId'],
        extraFields: [
          {
            name: 'email',
            label: 'Email',
            payloadKey: 'email',
            required: true,
            inputType: 'email',
            placeholder: 'Enter email',
          },
          {
            name: 'contact_number',
            label: 'Contact number',
            payloadKey: 'contact_number',
            required: true,
            inputType: 'tel',
            placeholder: 'Enter contact number',
          },
        ],
        fetchOptions: fetchDzongkhagOptions,
      }}
    />
  )
}
