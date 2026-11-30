// Manages vehicle emission renewal amounts from `/master/vehicle-emissions`.
// Code, display order, and active are supplied by the app; the form collects the rest.
import { useMemo, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { useForm } from 'react-hook-form'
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
import { applyPagination } from '@/shared/utils/pagination'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { showErrorToast, showSuccessToast } from '@/shared/lib/toast'

const HARDCODED_DISPLAY_ORDER = 1
const HARDCODED_ACTIVE = true

type ApiRecord = Record<string, unknown>
type FormValues = {
  name: string
  description: string
  vehicle_category_id: string
  emission_amount: string
}
type EmissionAmountRow = {
  serialNo: number
  code: string
  name: string
  description: string
  vehicleCategoryId: string
  vehicleCategoryName: string
  emissionAmount: number
  displayOrder: number
  active: boolean
}
type EmissionPayload = {
  code: string
  name: string
  description: string
  display_order: number
  active: boolean
  vehicle_category_id: string
  emission_amount: number
}

function toText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function toNumber(value: unknown, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function toArray(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is ApiRecord => !!item && typeof item === 'object')
  }
  if (!payload || typeof payload !== 'object') return []
  const root = payload as Record<string, unknown>
  const candidates = [
    root.items,
    root.results,
    root.data,
    (root.data as Record<string, unknown> | undefined)?.items,
  ]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is ApiRecord => !!item && typeof item === 'object')
    }
  }
  return []
}

function recordId(record: ApiRecord) {
  return record.id != null && String(record.id).trim() !== '' ? String(record.id) : ''
}

function nestedCategory(record: ApiRecord): ApiRecord | null {
  const nested = record.vehicle_category ?? record.vehicleCategory
  if (nested && typeof nested === 'object') return nested as ApiRecord
  return null
}

function categoryIdFromRecord(record: ApiRecord) {
  const nested = nestedCategory(record)
  return (
    toText(record.vehicle_category_id) ||
    toText(record.vehicleCategoryId) ||
    (nested ? recordId(nested) : '')
  )
}

function categoryNameFromRecord(record: ApiRecord) {
  const nested = nestedCategory(record)
  return (
    (nested ? toText(nested.name) : '') ||
    toText(record.vehicle_category_name) ||
    toText(record.vehicleCategoryName)
  )
}

/** Stable master code derived from the name so the form does not ask for one. */
function codeFromName(name: string) {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return slug.slice(0, 50) || 'EMISSION'
}

function formatAmount(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

function mapRows(
  records: ApiRecord[],
  serialStart: number,
  categoryNames: Map<string, string>,
): EmissionAmountRow[] {
  return records.map((record, index) => {
    const vehicleCategoryId = categoryIdFromRecord(record)
    return {
      serialNo: serialStart + index + 1,
      code: toText(record.code),
      name: toText(record.name),
      description: toText(record.description) || '-',
      vehicleCategoryId,
      vehicleCategoryName:
        categoryNameFromRecord(record) || categoryNames.get(vehicleCategoryId) || '-',
      emissionAmount: toNumber(record.emission_amount ?? record.emissionAmount, 0),
      displayOrder: toNumber(record.display_order ?? record.displayOrder, HARDCODED_DISPLAY_ORDER),
      active:
        typeof record.active === 'boolean'
          ? record.active
          : record.active === 1 || record.active === '1',
    }
  })
}

function emptyValues(): FormValues {
  return { name: '', description: '', vehicle_category_id: '', emission_amount: '' }
}

function buildPayload(input: {
  code: string
  name: string
  description: string
  active: boolean
  displayOrder: number
  vehicleCategoryId: string
  emissionAmount: number
}): EmissionPayload {
  return {
    code: input.code,
    name: input.name.trim(),
    description: input.description.trim(),
    display_order: input.displayOrder,
    active: input.active,
    vehicle_category_id: input.vehicleCategoryId.trim(),
    emission_amount: input.emissionAmount,
  }
}

function listPath(search: string, page: number, pageSize: number) {
  const q = encodeURIComponent(search.trim())
  return `/master/vehicle-emissions?page=${page}&page_size=${pageSize}&code=&search=${q}&sort_by=name&sort_order=asc`
}

/** Paginated CRUD for vehicle emission renewal amounts (`/master/vehicle-emissions`). */
function VehicleEmissionRenewalAmount() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [editingRow, setEditingRow] = useState<EmissionAmountRow | null>(null)
  const [selectedDeleteCode, setSelectedDeleteCode] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const { register, handleSubmit, reset, formState, watch, setValue } = useForm<FormValues>({
    defaultValues: emptyValues(),
  })

  const crud = useRouteCrudPermissions('/master/emission-amount')

  const categoryQuery = useQuery({
    queryKey: ['master-vehicle-categories', 'emission-amount'],
    queryFn: async () => {
      const payload = await apiGet<unknown>(
        '/master/vehicle-categories?active=true&page=1&page_size=100&code=&search=&sort_by=name&sort_order=asc',
      )
      return toArray(payload)
    },
  })

  const categoryNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const category of categoryQuery.data ?? []) {
      const id = recordId(category)
      const name = toText(category.name)
      if (id && name) names.set(id, name)
    }
    return names
  }, [categoryQuery.data])

  const categoryOptions = useMemo(() => {
    const options = (categoryQuery.data ?? [])
      .map((category) => {
        const id = recordId(category)
        if (!id) return null
        return { value: id, label: toText(category.name) || id }
      })
      .filter((item): item is { value: string; label: string } => item !== null)
    if (
      editingRow?.vehicleCategoryId &&
      !options.some((option) => option.value === editingRow.vehicleCategoryId)
    ) {
      options.unshift({
        value: editingRow.vehicleCategoryId,
        label:
          editingRow.vehicleCategoryName === '-'
            ? editingRow.vehicleCategoryId
            : editingRow.vehicleCategoryName,
      })
    }
    return options
  }, [categoryQuery.data, editingRow])

  const listQuery = useQuery({
    queryKey: ['master-vehicle-emissions', search, page, pageSize],
    queryFn: async () => {
      const payload = await apiGet<unknown>(listPath(search, page, pageSize))
      const records = toArray(payload)
      const paged = applyPagination(payload, records, page, pageSize, {
        page,
        pageSize,
        pageLength: records.length,
      })
      return {
        records: paged.rows,
        serialBase: paged.serialBase,
        totalCount: paged.totalCount,
        totalPages: paged.totalPages,
        effectivePageSize: paged.effectivePageSize,
      }
    },
  })

  const rows = useMemo(
    () => mapRows(listQuery.data?.records ?? [], listQuery.data?.serialBase ?? 0, categoryNames),
    [categoryNames, listQuery.data?.records, listQuery.data?.serialBase],
  )
  const totalCount = listQuery.data?.totalCount ?? rows.length
  const effectivePageSize = listQuery.data?.effectivePageSize ?? pageSize
  const totalPages =
    listQuery.data?.totalPages ?? Math.max(1, Math.ceil(totalCount / effectivePageSize))

  const createMutation = useMutation({
    mutationFn: (payload: EmissionPayload) =>
      apiPost<unknown, EmissionPayload>('/master/vehicle-emissions', payload),
    onSuccess: () => {
      showSuccessToast('Emission amount created successfully')
      queryClient.invalidateQueries({ queryKey: ['master-vehicle-emissions'] })
    },
    onError: (error) => {
      const message =
        error instanceof Error ? error.message : 'Failed to create emission amount'
      showErrorToast(message)
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ code, payload }: { code: string; payload: EmissionPayload }) =>
      apiPut<unknown, EmissionPayload>(
        `/master/vehicle-emissions/${encodeURIComponent(code)}`,
        payload,
      ),
    onSuccess: () => {
      showSuccessToast('Emission amount updated successfully')
      queryClient.invalidateQueries({ queryKey: ['master-vehicle-emissions'] })
    },
    onError: (error) => {
      const message =
        error instanceof Error ? error.message : 'Failed to update emission amount'
      showErrorToast(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (code: string) =>
      apiDelete<unknown>(`/master/vehicle-emissions/${encodeURIComponent(code)}`),
    onSuccess: () => {
      showSuccessToast('Emission amount deactivated successfully')
      queryClient.invalidateQueries({ queryKey: ['master-vehicle-emissions'] })
    },
    onError: (error) => {
      const message =
        error instanceof Error ? error.message : 'Failed to deactivate emission amount'
      showErrorToast(message)
    },
  })

  const isSubmitting = createMutation.isPending || updateMutation.isPending

  const closeDialog = () => {
    setDialogOpen(false)
    setEditingRow(null)
    reset(emptyValues())
  }

  const onCreateOpen = () => {
    if (!crud.canCreate) return
    setEditingRow(null)
    reset(emptyValues())
    setDialogOpen(true)
  }

  const onEdit = (row: EmissionAmountRow) => {
    if (!crud.canUpdate) return
    if (!row.code) {
      showErrorToast('Missing code for emission amount update')
      return
    }
    setEditingRow(row)
    reset({
      name: row.name,
      description: row.description === '-' ? '' : row.description,
      vehicle_category_id: row.vehicleCategoryId,
      emission_amount: formatAmount(row.emissionAmount),
    })
    setDialogOpen(true)
  }

  const onDeleteRequest = (row: EmissionAmountRow) => {
    if (!crud.canDelete) return
    if (!row.code) {
      showErrorToast('Missing code for emission amount delete')
      return
    }
    setSelectedDeleteCode(row.code)
    setDeleteOpen(true)
  }

  const onConfirmDelete = () => {
    if (!crud.canDelete) return
    if (!selectedDeleteCode) return
    deleteMutation.mutate(selectedDeleteCode)
    setSelectedDeleteCode(null)
  }

  const onSubmit = (raw: FormValues) => {
    if (editingRow && !crud.canUpdate) return
    if (!editingRow && !crud.canCreate) return

    const emissionAmount = Number(raw.emission_amount)
    if (!Number.isFinite(emissionAmount)) return

    const payload = buildPayload({
      code: editingRow?.code || codeFromName(raw.name),
      name: raw.name,
      description: raw.description,
      displayOrder: editingRow?.displayOrder || HARDCODED_DISPLAY_ORDER,
      active: editingRow ? editingRow.active : HARDCODED_ACTIVE,
      vehicleCategoryId: raw.vehicle_category_id,
      emissionAmount,
    })

    if (editingRow) {
      updateMutation.mutate({ code: editingRow.code, payload })
    } else {
      createMutation.mutate(payload)
    }
    closeDialog()
  }

  const onToggleStatus = (row: EmissionAmountRow, checked: boolean) => {
    if (!crud.canUpdate) return
    if (!row.code) {
      showErrorToast('Missing code for emission amount status update')
      return
    }
    updateMutation.mutate({
      code: row.code,
      payload: buildPayload({
        code: row.code,
        name: row.name,
        description: row.description === '-' ? '' : row.description,
        displayOrder: row.displayOrder || HARDCODED_DISPLAY_ORDER,
        active: checked,
        vehicleCategoryId: row.vehicleCategoryId,
        emissionAmount: row.emissionAmount,
      }),
    })
  }

  const columns = [
    'Sl.No',
    'Code',
    'Name',
    'Vehicle Category',
    'Emission Amount',
    'Description',
    'Status',
  ]

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          title="Vehicle Emission Renewal Amount"
          subtitle="Manage emission renewal amounts by vehicle category"
        />
        <Dialog
          open={dialogOpen}
          onOpenChange={(open) => {
            if (!open) closeDialog()
            else setDialogOpen(true)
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
                {editingRow ? 'Update Emission Amount' : 'Add New Emission Amount'}
              </DialogTitle>
            </DialogHeader>

            <form className="space-y-3 py-1" onSubmit={handleSubmit(onSubmit)} noValidate>
              <div className="space-y-2">
                <Label htmlFor="name">
                  Name <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <Input
                  id="name"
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
                <Label htmlFor="vehicle_category_id">
                  Vehicle Category <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <input
                  type="hidden"
                  {...register('vehicle_category_id', {
                    required: 'Vehicle category is required',
                    validate: (value) =>
                      value.trim() !== '' || 'Vehicle category cannot be empty',
                  })}
                />
                <SearchableAutocomplete
                  id="vehicle_category_id"
                  value={watch('vehicle_category_id')}
                  onChange={(value) =>
                    setValue('vehicle_category_id', value, { shouldValidate: true })
                  }
                  options={categoryOptions}
                  loading={categoryQuery.isLoading}
                  error={!!formState.errors.vehicle_category_id}
                  placeholder="Select vehicle category"
                  searchPlaceholder="Type to search categories…"
                />
                {formState.errors.vehicle_category_id?.message ? (
                  <p className="text-xs text-[var(--fms-delete)]">
                    {formState.errors.vehicle_category_id.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label htmlFor="emission_amount">
                  Emission Amount <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <Input
                  id="emission_amount"
                  type="number"
                  step="0.01"
                  min="0"
                  {...register('emission_amount', {
                    required: 'Emission amount is required',
                    validate: (value) => {
                      const amount = Number(value)
                      if (!Number.isFinite(amount)) return 'Emission amount must be a valid number'
                      if (amount < 0) return 'Emission amount cannot be negative'
                      return true
                    },
                  })}
                  placeholder="0.00"
                  aria-invalid={formState.errors.emission_amount ? true : undefined}
                />
                {formState.errors.emission_amount?.message ? (
                  <p className="text-xs text-[var(--fms-delete)]">
                    {formState.errors.emission_amount.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">
                  Description <span className="text-[var(--fms-delete)]">*</span>
                </Label>
                <textarea
                  id="description"
                  {...register('description', {
                    required: 'Description is required',
                    validate: (value) =>
                      value.trim() !== '' || 'Description cannot be empty',
                  })}
                  placeholder="Enter description"
                  className="min-h-20 w-full rounded-md border border-[var(--fms-strokes)] bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--fms-info-border)] aria-invalid:border-[var(--fms-delete)]"
                  aria-invalid={formState.errors.description ? true : undefined}
                />
                {formState.errors.description?.message ? (
                  <p className="text-xs text-[var(--fms-delete)]">
                    {formState.errors.description.message}
                  </p>
                ) : null}
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting || (editingRow ? !crud.canUpdate : !crud.canCreate)}
                >
                  {editingRow ? 'Update' : 'Create'}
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
                  setPage(1)
                }}
                placeholder="Search emission amounts..."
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
                  <th className="px-4 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {listQuery.isLoading ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      Loading records...
                    </td>
                  </tr>
                ) : crud.isResolved && !crud.canRead ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      You do not have permission to view this data.
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      No records found.
                    </td>
                  </tr>
                ) : (
                  rows.map((row, index) => (
                    <tr
                      key={`emission-${row.code || index}`}
                      className="border-t border-[var(--fms-strokes)]"
                    >
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                        {row.serialNo}
                      </td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                        {row.code || '-'}
                      </td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                        {row.name || '-'}
                      </td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                        {row.vehicleCategoryName}
                      </td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                        {formatAmount(row.emissionAmount)}
                      </td>
                      <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                        {row.description}
                      </td>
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

          <div className="space-y-3 md:hidden">
            {listQuery.isLoading ? (
              <p className="px-2 py-4 text-center text-sm text-[var(--fms-text-subheading)]">
                Loading records...
              </p>
            ) : crud.isResolved && !crud.canRead ? (
              <p className="px-2 py-4 text-center text-sm text-[var(--fms-text-subheading)]">
                You do not have permission to view this data.
              </p>
            ) : rows.length === 0 ? (
              <p className="px-2 py-4 text-center text-sm text-[var(--fms-text-subheading)]">
                No records found.
              </p>
            ) : (
              rows.map((row, index) => (
                <div
                  key={`emission-mobile-${row.code || index}`}
                  className="space-y-3 rounded-lg border border-[var(--fms-strokes)] p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[var(--fms-text-header)]">
                        {row.name || '-'}
                      </p>
                      <p className="text-xs text-[var(--fms-text-subheading)]">
                        {row.vehicleCategoryName} · {formatAmount(row.emissionAmount)}
                      </p>
                    </div>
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
                  </div>
                  <p className="text-sm text-[var(--fms-text-subheading)]">{row.description}</p>
                  <div className="flex items-center justify-end gap-3">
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
                  </div>
                </div>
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

      <DeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={onConfirmDelete}
        title="Deactivate Emission Amount"
        description="Are you sure you want to deactivate this emission amount? This action cannot be undone."
      />
    </section>
  )
}

export default VehicleEmissionRenewalAmount
