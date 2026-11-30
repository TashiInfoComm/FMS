import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import type { AdminGroupNode } from '@/features/user/lib/groups-api'
import {
  isDuplicateOrgScope,
  mergeOrgScope,
  mergeOrgScopes,
  type UserOrgScopeListItem,
} from '@/features/user/lib/user-org-scopes-api'
import {
  fetchAdminAgencyGroupNodes,
  fetchAdminDepartmentGroupNodes,
  fetchAdminDivisionGroupNodes,
  fetchAdminSubDivisionGroupNodes,
} from '@/features/vehicles/lib/vehicle-agency-assignment-api'
import { SearchableAutocomplete } from '@/shared/components/SearchableAutocomplete'
import type { SearchableAutocompleteOption } from '@/shared/components/SearchableAutocomplete'
import { showErrorToast } from '@/shared/lib/toast'

type FormTiers = {
  agencyId: string
  agencyName: string
  departmentId: string
  departmentName: string
  divisionId: string
  divisionName: string
  subDivisionId: string
  subDivisionName: string
}

function emptyTiers(): FormTiers {
  return {
    agencyId: '',
    agencyName: '',
    departmentId: '',
    departmentName: '',
    divisionId: '',
    divisionName: '',
    subDivisionId: '',
    subDivisionName: '',
  }
}

function newRowId() {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

type FormRow = {
  id: string
  tiers: FormTiers
}

function createFormRow(): FormRow {
  return { id: newRowId(), tiers: emptyTiers() }
}

function nodesToOptions(nodes: AdminGroupNode[]): SearchableAutocompleteOption[] {
  return nodes.map((node) => ({
    value: node.id,
    label: node.name,
    description: node.code?.trim() || undefined,
    searchText: [node.name, node.code, node.id].filter(Boolean).join(' '),
  }))
}

function findNode(nodes: AdminGroupNode[], id: string) {
  const trimmed = id.trim()
  return nodes.find((node) => node.id === trimmed)
}

/** Deepest selected tier is the scope that gets saved. */
function resolveScope(tiers: FormTiers): UserOrgScopeListItem | null {
  if (tiers.subDivisionId.trim()) {
    return {
      scopeType: 'sub_division',
      scopeId: tiers.subDivisionId.trim(),
      name: tiers.subDivisionName.trim() || tiers.subDivisionId.trim(),
    }
  }
  if (tiers.divisionId.trim()) {
    return {
      scopeType: 'division',
      scopeId: tiers.divisionId.trim(),
      name: tiers.divisionName.trim() || tiers.divisionId.trim(),
    }
  }
  if (tiers.departmentId.trim()) {
    return {
      scopeType: 'department',
      scopeId: tiers.departmentId.trim(),
      name: tiers.departmentName.trim() || tiers.departmentId.trim(),
    }
  }
  if (tiers.agencyId.trim()) {
    return {
      scopeType: 'agency',
      scopeId: tiers.agencyId.trim(),
      name: tiers.agencyName.trim() || tiers.agencyId.trim(),
    }
  }
  return null
}

export type UserOrgScopeAssignDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  existingScopes: UserOrgScopeListItem[]
  onSubmit: (scopes: UserOrgScopeListItem[]) => Promise<void>
}

type OrgScopeFieldProps = {
  id: string
  label: string
  placeholder: string
  options: SearchableAutocompleteOption[]
  value: string
  disabled?: boolean
  loading?: boolean
  emptyMessage?: string
  onValueChange: (value: string) => void
}

function OrgScopeField({
  id,
  label,
  placeholder,
  options,
  value,
  disabled = false,
  loading = false,
  emptyMessage = 'No options found.',
  onValueChange,
}: OrgScopeFieldProps) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <SearchableAutocomplete
        id={id}
        value={value}
        onChange={onValueChange}
        options={options}
        disabled={disabled}
        loading={loading}
        placeholder={loading ? 'Loading…' : placeholder}
        searchPlaceholder="Search name, code, or id…"
        emptyMessage={emptyMessage}
        loadingMessage="Loading…"
      />
    </div>
  )
}

type OrgScopeFieldRowProps = {
  rowId: string
  tiers: FormTiers
  agencies: AdminGroupNode[]
  agenciesLoading: boolean
  canRemove: boolean
  onRemove: () => void
  onChange: (tiers: FormTiers) => void
}

function OrgScopeFieldRow({
  rowId,
  tiers,
  agencies,
  agenciesLoading,
  canRemove,
  onRemove,
  onChange,
}: OrgScopeFieldRowProps) {
  const agencyCode = findNode(agencies, tiers.agencyId)?.code?.trim() ?? ''

  const departmentsQuery = useQuery({
    queryKey: ['user-org-scope-master', 'departments', agencyCode, tiers.agencyId],
    queryFn: () => fetchAdminDepartmentGroupNodes(agencyCode, tiers.agencyId),
    enabled: Boolean(agencyCode && tiers.agencyId.trim()),
    staleTime: 60_000,
  })

  const departments = departmentsQuery.data ?? []
  const departmentCode = findNode(departments, tiers.departmentId)?.code?.trim() ?? ''

  const divisionsQuery = useQuery({
    queryKey: ['user-org-scope-master', 'divisions', departmentCode, tiers.departmentId],
    queryFn: () => fetchAdminDivisionGroupNodes(departmentCode, tiers.departmentId),
    enabled: Boolean(departmentCode && tiers.departmentId.trim()),
    staleTime: 60_000,
  })

  const divisions = divisionsQuery.data ?? []
  const divisionCode = findNode(divisions, tiers.divisionId)?.code?.trim() ?? ''

  const subDivisionsQuery = useQuery({
    queryKey: ['user-org-scope-master', 'sub-divisions', divisionCode, tiers.divisionId],
    queryFn: () => fetchAdminSubDivisionGroupNodes(divisionCode, tiers.divisionId),
    enabled: Boolean(divisionCode && tiers.divisionId.trim()),
    staleTime: 60_000,
  })

  const subDivisions = subDivisionsQuery.data ?? []

  const agencyOptions = useMemo(() => nodesToOptions(agencies), [agencies])
  const departmentOptions = useMemo(() => nodesToOptions(departments), [departments])
  const divisionOptions = useMemo(() => nodesToOptions(divisions), [divisions])
  const subDivisionOptions = useMemo(() => nodesToOptions(subDivisions), [subDivisions])

  const setAgency = (agencyId: string) => {
    const node = findNode(agencies, agencyId)
    onChange({
      agencyId,
      agencyName: node?.name ?? '',
      departmentId: '',
      departmentName: '',
      divisionId: '',
      divisionName: '',
      subDivisionId: '',
      subDivisionName: '',
    })
  }

  const setDepartment = (departmentId: string) => {
    const node = findNode(departments, departmentId)
    onChange({
      ...tiers,
      departmentId,
      departmentName: node?.name ?? '',
      divisionId: '',
      divisionName: '',
      subDivisionId: '',
      subDivisionName: '',
    })
  }

  const setDivision = (divisionId: string) => {
    const node = findNode(divisions, divisionId)
    onChange({
      ...tiers,
      divisionId,
      divisionName: node?.name ?? '',
      subDivisionId: '',
      subDivisionName: '',
    })
  }

  const setSubDivision = (subDivisionId: string) => {
    const node = findNode(subDivisions, subDivisionId)
    onChange({
      ...tiers,
      subDivisionId,
      subDivisionName: node?.name ?? '',
    })
  }

  const childError =
    (departmentsQuery.error instanceof Error && departmentsQuery.error.message) ||
    (divisionsQuery.error instanceof Error && divisionsQuery.error.message) ||
    (subDivisionsQuery.error instanceof Error && subDivisionsQuery.error.message) ||
    (!agenciesLoading && tiers.agencyId.trim() && !agencyCode
      ? 'This agency has no master code, so its departments cannot be loaded.'
      : null)

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <OrgScopeField
            id={`user-org-agency-${rowId}`}
            label="Agency"
            placeholder="Search agency"
            options={agencyOptions}
            value={tiers.agencyId}
            loading={agenciesLoading}
            emptyMessage="No matching agency."
            onValueChange={setAgency}
          />
          <OrgScopeField
            id={`user-org-department-${rowId}`}
            label="Department"
            placeholder={tiers.agencyId ? 'Search department' : 'Select agency first'}
            options={departmentOptions}
            value={tiers.departmentId}
            disabled={!tiers.agencyId}
            loading={departmentsQuery.isFetching}
            emptyMessage="No matching department."
            onValueChange={setDepartment}
          />
          <OrgScopeField
            id={`user-org-division-${rowId}`}
            label="Division"
            placeholder={tiers.departmentId ? 'Search division' : 'Select department first'}
            options={divisionOptions}
            value={tiers.divisionId}
            disabled={!tiers.departmentId}
            loading={divisionsQuery.isFetching}
            emptyMessage="No matching division."
            onValueChange={setDivision}
          />
          <OrgScopeField
            id={`user-org-sub-division-${rowId}`}
            label="Sub division"
            placeholder={tiers.divisionId ? 'Search sub division' : 'Select division first'}
            options={subDivisionOptions}
            value={tiers.subDivisionId}
            disabled={!tiers.divisionId}
            loading={subDivisionsQuery.isFetching}
            emptyMessage="No matching sub division."
            onValueChange={setSubDivision}
          />
        </div>
        {canRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="mt-7 size-8 shrink-0"
            aria-label="Remove row"
            onClick={onRemove}
          >
            <Trash2 className="h-4 w-4 text-[var(--fms-delete)]" />
          </Button>
        ) : (
          <span className="mt-7 size-8 shrink-0" aria-hidden />
        )}
      </div>
      {childError ? (
        <p className="text-sm text-[var(--fms-error-text)]">{childError}</p>
      ) : null}
    </div>
  )
}

export function UserOrgScopeAssignDialog({
  open,
  onOpenChange,
  existingScopes,
  onSubmit,
}: UserOrgScopeAssignDialogProps) {
  const [formRows, setFormRows] = useState<FormRow[]>(() => [createFormRow()])

  useEffect(() => {
    if (!open) setFormRows([createFormRow()])
  }, [open])

  const agenciesQuery = useQuery({
    queryKey: ['user-org-scope-master', 'agencies'],
    queryFn: fetchAdminAgencyGroupNodes,
    enabled: open,
    staleTime: 60_000,
  })

  const agencies = agenciesQuery.data ?? []
  const agenciesError =
    agenciesQuery.error instanceof Error ? agenciesQuery.error.message : null

  const pendingScopes = useMemo(
    () =>
      formRows
        .map((row) => resolveScope(row.tiers))
        .filter((scope): scope is UserOrgScopeListItem => scope !== null),
    [formRows],
  )

  const saveMutation = useMutation({
    mutationFn: async () => {
      const toSend = formRows
        .map((row) => resolveScope(row.tiers))
        .filter((scope): scope is UserOrgScopeListItem => scope !== null)
      if (toSend.length === 0) {
        throw new Error('Select at least one agency in the rows above')
      }

      let batch: UserOrgScopeListItem[] = []
      for (const scope of toSend) {
        if (isDuplicateOrgScope([...existingScopes, ...batch], scope)) {
          throw new Error('Duplicate organization in the form or already assigned to this user')
        }
        batch = mergeOrgScope(batch, {
          scopeType: scope.scopeType,
          scopeId: scope.scopeId,
          name: scope.name ?? scope.scopeId,
        })
      }

      const merged = mergeOrgScopes(existingScopes, batch)
      if (merged.length === existingScopes.length) {
        throw new Error('All selected organizations are already assigned to this user')
      }
      await onSubmit(merged)
    },
    onSuccess: () => onOpenChange(false),
    onError: (err) => {
      showErrorToast(err, 'Failed to add organizations')
    },
  })

  const handleAddMore = () => {
    setFormRows((prev) => [...prev, createFormRow()])
  }

  const updateRow = (index: number, tiers: FormTiers) => {
    setFormRows((prev) => prev.map((row, i) => (i === index ? { ...row, tiers } : row)))
  }

  const removeRow = (index: number) => {
    setFormRows((prev) => prev.filter((_, i) => i !== index))
  }

  const canSubmit =
    pendingScopes.length > 0 && !saveMutation.isPending && !agenciesQuery.isLoading

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] flex-col gap-4 overflow-y-auto px-6 sm:max-w-[min(96rem,calc(100vw-2rem))]">
        <DialogHeader>
          <DialogTitle>Add organization</DialogTitle>
          <DialogDescription>
            Search each level by name, code, or id. Departments, divisions, and
            sub divisions load from master for the level you select above.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {formRows.map((row, index) => (
            <OrgScopeFieldRow
              key={row.id}
              rowId={row.id}
              tiers={row.tiers}
              agencies={agencies}
              agenciesLoading={agenciesQuery.isLoading}
              canRemove={formRows.length > 1}
              onRemove={() => removeRow(index)}
              onChange={(tiers) => updateRow(index, tiers)}
            />
          ))}
        </div>

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="bg-[var(--fms-success-border)] text-white hover:bg-[var(--fms-success-border)]"
            onClick={handleAddMore}
          >
            <Plus className="mr-1 h-4 w-4" />
            Add more
          </Button>
        </div>

        {agenciesError ? (
          <p className="text-sm text-[var(--fms-error-text)]">{agenciesError}</p>
        ) : null}

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={() => saveMutation.mutate()}>
            {saveMutation.isPending
              ? 'Saving…'
              : `Save ${pendingScopes.length} organization${pendingScopes.length === 1 ? '' : 's'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
