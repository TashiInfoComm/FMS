import { useMemo, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { Controller, useForm } from 'react-hook-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient'
import { DeleteDialog } from '@/shared/components/DeleteDialog'
import { PageHeader } from '@/shared/components/PageHeader'
import { SearchableAutocomplete } from '@/shared/components/SearchableAutocomplete'
import {
  DeleteRowActionButton,
  EditRowActionButton,
  rowActionsContainerClassName,
} from '@/shared/components/TableRowActionButtons'
import { TablePagination } from '@/shared/components/TablePagination'
import { useListQueryState } from '@/shared/hooks/useListQueryState'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { showErrorToast, showSuccessToast } from '@/shared/lib/toast'
import { applyPagination } from '@/shared/utils/pagination'

type ApiRecord = Record<string, unknown>

type FormValues = {
  code: string
  name: string
  description: string
  relatedId: string
  extras: Record<string, string>
}

type MasterRow = {
  serialNo: number
  code: string
  name: string
  description: string
  relatedId: string
  relatedName: string
  extras: Record<string, string>
  active: boolean
}

export type RelatedMasterOption = {
  value: string
  label: string
}

export type RelatedMasterExtraField = {
  name: string
  label: string
  payloadKey: string
  required?: boolean
  inputType?: 'text' | 'email' | 'tel'
  placeholder?: string
  column?: boolean
}

export type RelatedMasterCrudConfig = {
  title: string
  subtitle: string
  /** Sidebar route used for CRUD permissions, e.g. `/master/workshops`. */
  route: string
  /** API collection path without query string, e.g. `/master/workshops`. */
  apiPath: string
  queryKey: string
  entityLabel: string
  relatedLabel: string
  relatedColumn: string
  relatedField: string
  relatedObjectKeys: string[]
  relatedIdKeys: string[]
  extraFields?: RelatedMasterExtraField[]
  fetchOptions: () => Promise<RelatedMasterOption[]>
}

function toText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function toId(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.trim() : ''
}

function toArray(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is ApiRecord => !!item && typeof item === 'object')
  }
  if (!payload || typeof payload !== 'object') return []
  const root = payload as Record<string, unknown>
  const data = root.data
  const nested = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined
  const candidates = [root.items, root.results, root.data, nested?.items, nested?.results]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is ApiRecord => !!item && typeof item === 'object')
    }
  }
  return []
}

function nestedRecord(value: unknown): ApiRecord | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as ApiRecord
  return null
}

function readRelated(record: ApiRecord, objectKeys: string[], idKeys: string[]) {
  for (const key of objectKeys) {
    const nested = nestedRecord(record[key])
    if (!nested) continue
    const id = toId(nested.id)
    const name = toText(nested.name).trim()
    if (id || name) return { id, name }
  }
  for (const key of idKeys) {
    const id = toId(record[key])
    if (id) return { id, name: '' }
  }
  return { id: '', name: '' }
}

function readActive(record: ApiRecord) {
  return typeof record.active === 'boolean'
    ? record.active
    : record.active === 1 || record.active === '1'
}

function extraFieldKeys(config: RelatedMasterCrudConfig): RelatedMasterExtraField[] {
  return config.extraFields ?? []
}

function extraText(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return toText(value).trim()
}

function camelCaseKey(value: string) {
  return value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())
}

function readExtras(record: ApiRecord, fields: RelatedMasterExtraField[]): Record<string, string> {
  const extras: Record<string, string> = {}
  for (const field of fields) {
    extras[field.name] = extraText(
      record[field.payloadKey] ??
        record[field.name] ??
        record[camelCaseKey(field.payloadKey)] ??
        record[camelCaseKey(field.name)],
    )
  }
  return extras
}

function emptyExtras(fields: RelatedMasterExtraField[]): Record<string, string> {
  const extras: Record<string, string> = {}
  for (const field of fields) extras[field.name] = ''
  return extras
}

function extraPayload(
  extras: Record<string, string>,
  fields: RelatedMasterExtraField[],
): Record<string, string> {
  const payload: Record<string, string> = {}
  for (const field of fields) payload[field.payloadKey] = (extras[field.name] ?? '').trim()
  return payload
}

function mapRows(
  records: ApiRecord[],
  serialStart: number,
  config: RelatedMasterCrudConfig,
): MasterRow[] {
  const fields = extraFieldKeys(config)
  return records.map((record, index) => {
    const related = readRelated(record, config.relatedObjectKeys, config.relatedIdKeys)
    return {
      serialNo: serialStart + index + 1,
      code: toText(record.code),
      name: toText(record.name),
      description: toText(record.description) || '-',
      relatedId: related.id,
      relatedName: related.name,
      extras: readExtras(record, fields),
      active: readActive(record),
    }
  })
}

function emptyValues(config: RelatedMasterCrudConfig): FormValues {
  return {
    code: '',
    name: '',
    description: '',
    relatedId: '',
    extras: emptyExtras(extraFieldKeys(config)),
  }
}

function listPath(apiPath: string, search: string, page: number, pageSize: number) {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
    code: '',
    search: search.trim(),
    sort_by: 'name',
    sort_order: 'asc',
  })
  return `${apiPath}?${params.toString()}`
}

function buildPayload(
  raw: FormValues,
  relatedField: string,
  active: boolean,
  extraFields: RelatedMasterExtraField[],
) {
  return {
    code: raw.code.trim(),
    name: raw.name.trim(),
    description: raw.description.trim(),
    display_order: 1,
    active,
    [relatedField]: raw.relatedId.trim(),
    ...extraPayload(raw.extras, extraFields),
  }
}

function buildStatusPayload(
  row: MasterRow,
  relatedField: string,
  active: boolean,
  extraFields: RelatedMasterExtraField[],
) {
  return {
    code: row.code.trim(),
    name: row.name.trim(),
    description: (row.description === '-' ? '' : row.description).trim(),
    display_order: 1,
    active,
    [relatedField]: row.relatedId,
    ...extraPayload(row.extras, extraFields),
  }
}

export function RelatedMasterCrudPage({ config }: { config: RelatedMasterCrudConfig }) {
  const { search, setSearch, page, setPage, pageSize, setPageSize } = useListQueryState()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [editingCode, setEditingCode] = useState<string | null>(null)
  const [editingActive, setEditingActive] = useState(true)
  const [selectedDeleteCode, setSelectedDeleteCode] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const extraFields = extraFieldKeys(config)
  const extraColumns = extraFields.filter((field) => field.column !== false)
  const { register, handleSubmit, reset, formState, control } = useForm<FormValues>({
    defaultValues: emptyValues(config),
  })
  const crud = useRouteCrudPermissions(config.route)

  const optionsQuery = useQuery({
    queryKey: [config.queryKey, 'options'],
    queryFn: config.fetchOptions,
    staleTime: 60_000,
  })

  const optionLabelById = useMemo(() => {
    const labels = new Map<string, string>()
    for (const option of optionsQuery.data ?? []) labels.set(option.value, option.label)
    return labels
  }, [optionsQuery.data])

  const listQuery = useQuery({
    queryKey: [config.queryKey, search, page, pageSize],
    queryFn: async () => {
      const payload = await apiGet<unknown>(listPath(config.apiPath, search, page, pageSize))
      const records = toArray(payload)
      const paged = applyPagination(payload, records, page, pageSize, {
        page,
        pageSize,
        pageLength: records.length,
      })
      return {
        rows: mapRows(paged.rows, paged.serialBase, config),
        totalCount: paged.totalCount,
        totalPages: paged.totalPages,
        effectivePageSize: paged.effectivePageSize,
      }
    },
  })

  const createMutation = useMutation({
    mutationFn: (payload: Record<string, string | number | boolean>) =>
      apiPost<unknown, Record<string, string | number | boolean>>(config.apiPath, payload),
    onSuccess: () => {
      showSuccessToast(`${config.entityLabel} created successfully`)
      void queryClient.invalidateQueries({ queryKey: [config.queryKey] })
    },
    onError: (error) => {
      showErrorToast(error instanceof Error ? error.message : `Failed to create ${config.entityLabel.toLowerCase()}`)
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({
      code,
      payload,
    }: {
      code: string
      payload: Record<string, string | number | boolean>
    }) =>
      apiPut<unknown, Record<string, string | number | boolean>>(
        `${config.apiPath}/${encodeURIComponent(code)}`,
        payload,
      ),
    onSuccess: () => {
      showSuccessToast(`${config.entityLabel} updated successfully`)
      void queryClient.invalidateQueries({ queryKey: [config.queryKey] })
    },
    onError: (error) => {
      showErrorToast(error instanceof Error ? error.message : `Failed to update ${config.entityLabel.toLowerCase()}`)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (code: string) => apiDelete<unknown>(`${config.apiPath}/${encodeURIComponent(code)}`),
    onSuccess: () => {
      showSuccessToast(`${config.entityLabel} deleted successfully`)
      void queryClient.invalidateQueries({ queryKey: [config.queryKey] })
    },
    onError: (error) => {
      showErrorToast(error instanceof Error ? error.message : `Failed to delete ${config.entityLabel.toLowerCase()}`)
    },
  })

  const rows = useMemo(() => listQuery.data?.rows ?? [], [listQuery.data?.rows])
  const totalCount = listQuery.data?.totalCount ?? rows.length
  const effectivePageSize = listQuery.data?.effectivePageSize ?? pageSize
  const totalPages = listQuery.data?.totalPages ?? Math.max(1, Math.ceil(totalCount / effectivePageSize))
  const isSubmitting = createMutation.isPending || updateMutation.isPending
  const relatedOptions = (optionsQuery.data ?? []).map((option) => ({
    value: option.value,
    label: option.label,
    searchText: option.label,
  }))

  const relatedName = (row: MasterRow) =>
    row.relatedName || optionLabelById.get(row.relatedId) || '-'

  const onCreateOpen = () => {
    if (!crud.canCreate) return
    setEditingCode(null)
    setEditingActive(true)
    reset(emptyValues(config))
    setDialogOpen(true)
  }

  const onEdit = (row: MasterRow) => {
    if (!crud.canUpdate) return
    if (!row.code) {
      showErrorToast(`Missing code for ${config.entityLabel.toLowerCase()} update`)
      return
    }
    setEditingCode(row.code)
    setEditingActive(row.active)
    reset({
      code: row.code,
      name: row.name,
      description: row.description === '-' ? '' : row.description,
      relatedId: row.relatedId,
      extras: { ...emptyExtras(extraFields), ...row.extras },
    })
    setDialogOpen(true)
  }

  const onDeleteRequest = (row: MasterRow) => {
    if (!crud.canDelete) return
    if (!row.code) {
      showErrorToast(`Missing code for ${config.entityLabel.toLowerCase()} delete`)
      return
    }
    setSelectedDeleteCode(row.code)
    setDeleteOpen(true)
  }

  const onSubmit = (raw: FormValues) => {
    if (!raw.code.trim() || !raw.name.trim() || !raw.description.trim() || !raw.relatedId.trim()) return
    if (extraFields.some((field) => field.required && !(raw.extras[field.name] ?? '').trim())) return
    if (editingCode && !crud.canUpdate) return
    if (!editingCode && !crud.canCreate) return

    const payload = buildPayload(
      raw,
      config.relatedField,
      editingCode ? editingActive : true,
      extraFields,
    )
    if (editingCode) updateMutation.mutate({ code: editingCode, payload })
    else createMutation.mutate(payload)
    setDialogOpen(false)
    setEditingCode(null)
    reset(emptyValues(config))
  }

  const onToggleStatus = (row: MasterRow, checked: boolean) => {
    if (!crud.canUpdate) return
    if (!row.code || !row.relatedId) {
      showErrorToast(`Missing data for ${config.entityLabel.toLowerCase()} status update`)
      return
    }
    updateMutation.mutate({
      code: row.code,
      payload: buildStatusPayload(row, config.relatedField, checked, extraFields),
    })
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader title={config.title} subtitle={config.subtitle} />
        <Dialog
          open={dialogOpen}
          onOpenChange={(open) => {
            setDialogOpen(open)
            if (!open) {
              setEditingCode(null)
              reset(emptyValues(config))
            }
          }}
        >
          {crud.canCreate ? (
            <Button
              type="button"
              className="w-full bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)] sm:w-auto"
              onClick={onCreateOpen}
            >
              <Plus className="mr-1 h-4 w-4" />
              Add New
            </Button>
          ) : null}
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>
                {editingCode ? `Update ${config.entityLabel}` : `Add New ${config.entityLabel}`}
              </DialogTitle>
            </DialogHeader>
            <form className="space-y-3 py-1" onSubmit={handleSubmit(onSubmit)} noValidate>
              <div className="space-y-2">
                <Label htmlFor={`${config.queryKey}-code`}>
                  Code <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <Input
                  id={`${config.queryKey}-code`}
                  {...register('code', {
                    required: 'Code is required',
                    validate: (value) => value.trim() !== '' || 'Code cannot be empty',
                  })}
                  placeholder="Enter code"
                  aria-invalid={formState.errors.code ? true : undefined}
                />
                {formState.errors.code?.message ? (
                  <p className="text-xs text-[var(--fms-delete)]">{formState.errors.code.message}</p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${config.queryKey}-name`}>
                  Name <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <Input
                  id={`${config.queryKey}-name`}
                  {...register('name', {
                    required: 'Name is required',
                    validate: (value) => value.trim() !== '' || 'Name cannot be empty',
                  })}
                  placeholder="Enter name"
                  aria-invalid={formState.errors.name ? true : undefined}
                />
                {formState.errors.name?.message ? (
                  <p className="text-xs text-[var(--fms-delete)]">{formState.errors.name.message}</p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${config.queryKey}-related`}>
                  {config.relatedLabel} <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <Controller
                  name="relatedId"
                  control={control}
                  rules={{ required: `${config.relatedLabel} is required` }}
                  render={({ field }) => (
                    <SearchableAutocomplete
                      id={`${config.queryKey}-related`}
                      value={field.value}
                      onChange={field.onChange}
                      options={relatedOptions}
                      loading={optionsQuery.isLoading}
                      error={Boolean(formState.errors.relatedId)}
                      placeholder={
                        optionsQuery.isLoading
                          ? `Loading ${config.relatedLabel.toLowerCase()}…`
                          : `Select ${config.relatedLabel.toLowerCase()}`
                      }
                      searchPlaceholder="Type to search…"
                      emptyMessage={`No ${config.relatedLabel.toLowerCase()} found.`}
                    />
                  )}
                />
                {formState.errors.relatedId?.message ? (
                  <p className="text-xs text-[var(--fms-delete)]">{formState.errors.relatedId.message}</p>
                ) : null}
                {optionsQuery.isError ? (
                  <p className="text-xs text-[var(--fms-delete)]">
                    {optionsQuery.error instanceof Error
                      ? optionsQuery.error.message
                      : `Could not load ${config.relatedLabel.toLowerCase()}.`}
                  </p>
                ) : null}
              </div>
              {extraFields.map((field) => (
                <div key={field.name} className="space-y-2">
                  <Label htmlFor={`${config.queryKey}-${field.name}`}>
                    {field.label}{' '}
                    {field.required ? <span className="text-[var(--fms-delete)]">*</span> : null}
                  </Label>
                  <Input
                    id={`${config.queryKey}-${field.name}`}
                    type={field.inputType ?? 'text'}
                    {...register(`extras.${field.name}`, {
                      required: field.required ? `${field.label} is required` : false,
                      validate: (value) => {
                        const trimmed = (value ?? '').trim()
                        if (field.required && trimmed === '') return `${field.label} cannot be empty`
                        if (field.inputType === 'email' && trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
                          return 'Enter a valid email'
                        }
                        return true
                      },
                    })}
                    placeholder={field.placeholder ?? `Enter ${field.label.toLowerCase()}`}
                    aria-invalid={formState.errors.extras?.[field.name] ? true : undefined}
                  />
                  {formState.errors.extras?.[field.name]?.message ? (
                    <p className="text-xs text-[var(--fms-delete)]">
                      {formState.errors.extras[field.name]?.message}
                    </p>
                  ) : null}
                </div>
              ))}
              <div className="space-y-2">
                <Label htmlFor={`${config.queryKey}-description`}>
                  Description <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <textarea
                  id={`${config.queryKey}-description`}
                  {...register('description', {
                    required: 'Description is required',
                    validate: (value) => value.trim() !== '' || 'Description cannot be empty',
                  })}
                  placeholder="Enter description"
                  className="min-h-20 w-full rounded-md border border-[var(--fms-strokes)] bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--fms-info-border)] aria-invalid:border-[var(--fms-delete)]"
                  aria-invalid={formState.errors.description ? true : undefined}
                />
                {formState.errors.description?.message ? (
                  <p className="text-xs text-[var(--fms-delete)]">{formState.errors.description.message}</p>
                ) : null}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting || (editingCode ? !crud.canUpdate : !crud.canCreate)}
                >
                  {editingCode ? 'Update' : 'Create'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
        <CardContent className="space-y-4 p-0">
          <div className="flex justify-end">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--fms-text-subheading)]" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                }}
                placeholder={`Search ${config.entityLabel.toLowerCase()}...`}
                className="pl-9"
              />
            </div>
          </div>

          <div className="hidden overflow-x-auto rounded-lg border border-[var(--fms-strokes)] md:block">
            <table className="min-w-full text-sm">
              <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                <tr>
                  {[
                    'Sl.No',
                    'Code',
                    'Name',
                    config.relatedColumn,
                    ...extraColumns.map((field) => field.label),
                    'Description',
                    'Status',
                  ].map((column) => (
                    <th key={column} className="px-4 py-3 text-left font-semibold">
                      {column}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {listQuery.isLoading ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={7 + extraColumns.length} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      Loading records...
                    </td>
                  </tr>
                ) : crud.isResolved && !crud.canRead ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={7 + extraColumns.length} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      You do not have permission to view this data.
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td colSpan={7 + extraColumns.length} className="px-4 py-6 text-center text-[var(--fms-text-subheading)]">
                      No records found.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={`${config.queryKey}-${row.code}-${row.serialNo}`} className="border-t border-[var(--fms-strokes)]">
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.serialNo}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.code || '-'}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.name || '-'}</td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{relatedName(row)}</td>
                      {extraColumns.map((field) => (
                        <td key={field.name} className="px-4 py-3 text-[var(--fms-text-subheading)]">
                          {row.extras[field.name] || '-'}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">{row.description}</td>
                      <td className="px-4 py-3">
                        <div className="inline-flex items-center gap-2">
                          <Switch
                            checked={row.active}
                            onCheckedChange={(checked) => onToggleStatus(row, checked)}
                            disabled={!crud.canUpdate || updateMutation.isPending}
                          />
                          <span className="text-xs text-[var(--fms-text-subheading)]">
                            {row.active ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className={rowActionsContainerClassName}>
                          <EditRowActionButton
                            type="button"
                            disabled={!crud.canUpdate}
                            onClick={() => onEdit(row)}
                          />
                          <DeleteRowActionButton
                            type="button"
                            disabled={!crud.canDelete}
                            onClick={() => onDeleteRequest(row)}
                          />
                        </div>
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
            }}
          />
        </CardContent>
      </Card>

      <DeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={() => {
          if (!crud.canDelete || !selectedDeleteCode) return
          deleteMutation.mutate(selectedDeleteCode)
          setSelectedDeleteCode(null)
        }}
        title={`Delete ${config.entityLabel}`}
        description={`Are you sure you want to delete this ${config.entityLabel.toLowerCase()}? This action cannot be undone.`}
      />
    </section>
  )
}
