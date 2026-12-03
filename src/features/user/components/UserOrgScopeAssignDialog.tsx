import { useEffect, useMemo, useRef, useState } from 'react'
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
  formatUserOrgScopeTypeLabel,
  type UserOrgScopeListItem,
} from '@/features/user/lib/user-org-scopes-api'
import {
  fetchAdminDepartmentGroupNodesPage,
  fetchAdminDivisionGroupNodesPage,
  fetchAdminSubDivisionGroupNodesPage,
  fetchProfileAgencyGroupNode,
} from '@/features/vehicles/lib/vehicle-agency-assignment-api'
import { SearchableAutocomplete } from '@/shared/components/SearchableAutocomplete'
import type { SearchableAutocompleteOption } from '@/shared/components/SearchableAutocomplete'
import { usePagedDropdown } from '@/shared/hooks/usePagedDropdown'
import { showErrorToast } from '@/shared/lib/toast'

type FormTiers = {
  agencyId: string
  agencyName: string
  agencyCode: string
  departmentId: string
  departmentName: string
  departmentCode: string
  divisionId: string
  divisionName: string
  divisionCode: string
  subDivisionId: string
  subDivisionName: string
}

function emptyTiers(): FormTiers {
  return {
    agencyId: '',
    agencyName: '',
    agencyCode: '',
    departmentId: '',
    departmentName: '',
    departmentCode: '',
    divisionId: '',
    divisionName: '',
    divisionCode: '',
    subDivisionId: '',
    subDivisionName: '',
  }
}

function newRowId() {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

type KeptScope = {
  kind: 'existing'
  id: string
  scope: UserOrgScopeListItem
}

type DraftRow = {
  kind: 'draft'
  id: string
  tiers: FormTiers
}

type FormRow = KeptScope | DraftRow

export type ProfileAgencySelection = {
  id: string
  name: string
}

function applyProfileAgency(tiers: FormTiers, agency: AdminGroupNode | ProfileAgencySelection | null): FormTiers {
  if (!agency?.id.trim() && !agency?.name.trim()) return tiers
  return {
    ...tiers,
    agencyId: agency.id.trim() || tiers.agencyId,
    agencyName: agency.name.trim() || tiers.agencyName,
    agencyCode: ('code' in agency ? agency.code?.trim() : '') || tiers.agencyCode,
  }
}

function createDraftRow(agency: AdminGroupNode | ProfileAgencySelection | null = null): DraftRow {
  return { kind: 'draft', id: newRowId(), tiers: applyProfileAgency(emptyTiers(), agency) }
}

function rowsFromScopes(
  scopes: UserOrgScopeListItem[],
  agency: AdminGroupNode | ProfileAgencySelection | null = null,
): FormRow[] {
  const kept = scopes.map((scope) => ({
    kind: 'existing' as const,
    id: `saved-${scope.scopeType}-${scope.scopeId}`,
    scope,
  }))
  return kept.length > 0 ? kept : [createDraftRow(agency)]
}

function scopeSignature(scopes: UserOrgScopeListItem[]) {
  return scopes
    .map((scope) => `${scope.scopeType}:${scope.scopeId}`)
    .sort()
    .join('|')
}

function nodesToOptions(nodes: AdminGroupNode[]): SearchableAutocompleteOption[] {
  return nodes.map((node) => ({
    value: node.id,
    label: node.name,
    description: node.code?.trim() || undefined,
    searchText: [node.name, node.code, node.id].filter(Boolean).join(' '),
  }))
}

function withSelected(
  options: SearchableAutocompleteOption[],
  id: string,
  name: string,
): SearchableAutocompleteOption[] {
  const trimmed = id.trim()
  if (!trimmed || options.some((option) => option.value === trimmed)) return options
  return [{ value: trimmed, label: name.trim() || trimmed, searchText: name }, ...options]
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
  /** Agency on the user profile. Additional scopes stay inside this agency. */
  profileAgency: ProfileAgencySelection | null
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
  hasMore?: boolean
  loadingMore?: boolean
  emptyMessage?: string
  onValueChange: (value: string) => void
  onQueryChange: (query: string) => void
  onLoadMore?: () => void
}

function OrgScopeField({
  id,
  label,
  placeholder,
  options,
  value,
  disabled = false,
  loading = false,
  hasMore = false,
  loadingMore = false,
  emptyMessage = 'No options found.',
  onValueChange,
  onQueryChange,
  onLoadMore,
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
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={onLoadMore}
        onQueryChange={onQueryChange}
        remoteSearch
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
  open: boolean
  profileAgency: AdminGroupNode | null
  profileAgencyLoading: boolean
  profileAgencyError: boolean
  canRemove: boolean
  onRemove: () => void
  onChange: (tiers: FormTiers) => void
}

function OrgScopeFieldRow({
  rowId,
  tiers,
  open,
  profileAgency,
  profileAgencyLoading,
  profileAgencyError,
  canRemove,
  onRemove,
  onChange,
}: OrgScopeFieldRowProps) {
  const [departmentSearch, setDepartmentSearch] = useState('')
  const [divisionSearch, setDivisionSearch] = useState('')
  const [subDivisionSearch, setSubDivisionSearch] = useState('')

  useEffect(() => {
    setDepartmentSearch('')
  }, [tiers.agencyId])

  useEffect(() => {
    setDivisionSearch('')
  }, [tiers.departmentId])

  useEffect(() => {
    setSubDivisionSearch('')
  }, [tiers.divisionId])

  const departments = usePagedDropdown({
    queryKey: ['user-org-scope-master', 'departments', tiers.agencyCode, tiers.agencyId],
    search: departmentSearch,
    enabled: open && Boolean(tiers.agencyCode.trim() && tiers.agencyId.trim()),
    fetchPage: (page, pageSize, search) =>
      fetchAdminDepartmentGroupNodesPage(
        tiers.agencyCode,
        tiers.agencyId,
        page,
        pageSize,
        search,
      ),
  })

  const divisions = usePagedDropdown({
    queryKey: ['user-org-scope-master', 'divisions', tiers.departmentCode, tiers.departmentId],
    search: divisionSearch,
    enabled: open && Boolean(tiers.departmentCode.trim() && tiers.departmentId.trim()),
    fetchPage: (page, pageSize, search) =>
      fetchAdminDivisionGroupNodesPage(
        tiers.departmentCode,
        tiers.departmentId,
        page,
        pageSize,
        search,
      ),
  })

  const subDivisions = usePagedDropdown({
    queryKey: ['user-org-scope-master', 'sub-divisions', tiers.divisionCode, tiers.divisionId],
    search: subDivisionSearch,
    enabled: open && Boolean(tiers.divisionCode.trim() && tiers.divisionId.trim()),
    fetchPage: (page, pageSize, search) =>
      fetchAdminSubDivisionGroupNodesPage(
        tiers.divisionCode,
        tiers.divisionId,
        page,
        pageSize,
        search,
      ),
  })

  const agencyOptions = useMemo(() => {
    const id = profileAgency?.id.trim() || tiers.agencyId.trim()
    const name = profileAgency?.name.trim() || tiers.agencyName.trim()
    if (!id && !name) return []
    return withSelected([], id, name).map((option) => ({
      ...option,
      description: profileAgency?.code?.trim() || option.description,
    }))
  }, [profileAgency, tiers.agencyId, tiers.agencyName])
  const departmentOptions = useMemo(
    () => withSelected(nodesToOptions(departments.rows), tiers.departmentId, tiers.departmentName),
    [departments.rows, tiers.departmentId, tiers.departmentName],
  )
  const divisionOptions = useMemo(
    () => withSelected(nodesToOptions(divisions.rows), tiers.divisionId, tiers.divisionName),
    [divisions.rows, tiers.divisionId, tiers.divisionName],
  )
  const subDivisionOptions = useMemo(
    () =>
      withSelected(nodesToOptions(subDivisions.rows), tiers.subDivisionId, tiers.subDivisionName),
    [subDivisions.rows, tiers.subDivisionId, tiers.subDivisionName],
  )

  const setDepartment = (departmentId: string) => {
    const node = departments.rows.find((item) => item.id === departmentId)
    const same = departmentId === tiers.departmentId
    onChange({
      ...tiers,
      departmentId,
      departmentName: node?.name ?? (same ? tiers.departmentName : ''),
      departmentCode: node?.code?.trim() ?? (same ? tiers.departmentCode : ''),
      divisionId: '',
      divisionName: '',
      divisionCode: '',
      subDivisionId: '',
      subDivisionName: '',
    })
  }

  const setDivision = (divisionId: string) => {
    const node = divisions.rows.find((item) => item.id === divisionId)
    const same = divisionId === tiers.divisionId
    onChange({
      ...tiers,
      divisionId,
      divisionName: node?.name ?? (same ? tiers.divisionName : ''),
      divisionCode: node?.code?.trim() ?? (same ? tiers.divisionCode : ''),
      subDivisionId: '',
      subDivisionName: '',
    })
  }

  const setSubDivision = (subDivisionId: string) => {
    const node = subDivisions.rows.find((item) => item.id === subDivisionId)
    const same = subDivisionId === tiers.subDivisionId
    onChange({
      ...tiers,
      subDivisionId,
      subDivisionName: node?.name ?? (same ? tiers.subDivisionName : ''),
    })
  }

  const childError = profileAgencyError
    ? 'Could not load this user’s agency.'
    : !profileAgencyLoading && !tiers.agencyId.trim()
      ? 'This user has no agency on their profile.'
      : departments.isError
        ? 'Could not load departments.'
        : divisions.isError
          ? 'Could not load divisions.'
          : subDivisions.isError
            ? 'Could not load sub divisions.'
            : tiers.agencyId.trim() && !profileAgencyLoading && !tiers.agencyCode.trim()
              ? 'This agency has no master code, so its departments cannot be loaded.'
              : null

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <OrgScopeField
            id={`user-org-agency-${rowId}`}
            label="Agency"
            placeholder="No profile agency"
            options={agencyOptions}
            value={tiers.agencyId}
            disabled
            loading={profileAgencyLoading && !tiers.agencyName.trim()}
            emptyMessage="No profile agency."
            onValueChange={() => undefined}
            onQueryChange={() => undefined}
          />
          <OrgScopeField
            id={`user-org-department-${rowId}`}
            label="Department"
            placeholder={
              tiers.agencyCode || tiers.departmentId ? 'Search department' : 'Loading agency…'
            }
            options={departmentOptions}
            value={tiers.departmentId}
            disabled={!tiers.agencyCode && !tiers.departmentId}
            loading={departments.isLoading}
            hasMore={departments.hasMore}
            loadingMore={departments.isFetchingNextPage}
            onLoadMore={departments.fetchNextPage}
            onQueryChange={setDepartmentSearch}
            emptyMessage={
              tiers.agencyCode ? 'No matching department.' : 'Loading this user’s agency.'
            }
            onValueChange={setDepartment}
          />
          <OrgScopeField
            id={`user-org-division-${rowId}`}
            label="Division"
            placeholder={
              tiers.departmentId || tiers.divisionId ? 'Search division' : 'Select department first'
            }
            options={divisionOptions}
            value={tiers.divisionId}
            disabled={!tiers.departmentId && !tiers.divisionId}
            loading={divisions.isLoading}
            hasMore={divisions.hasMore}
            loadingMore={divisions.isFetchingNextPage}
            onLoadMore={divisions.fetchNextPage}
            onQueryChange={setDivisionSearch}
            emptyMessage={
              tiers.departmentId ? 'No matching division.' : 'Select a department to search divisions.'
            }
            onValueChange={setDivision}
          />
          <OrgScopeField
            id={`user-org-sub-division-${rowId}`}
            label="Sub division"
            placeholder={
              tiers.divisionId || tiers.subDivisionId
                ? 'Search sub division'
                : 'Select division first'
            }
            options={subDivisionOptions}
            value={tiers.subDivisionId}
            disabled={!tiers.divisionId && !tiers.subDivisionId}
            loading={subDivisions.isLoading}
            hasMore={subDivisions.hasMore}
            loadingMore={subDivisions.isFetchingNextPage}
            onLoadMore={subDivisions.fetchNextPage}
            onQueryChange={setSubDivisionSearch}
            emptyMessage={
              tiers.divisionId
                ? 'No matching sub division.'
                : 'Select a division to search sub divisions.'
            }
            onValueChange={setSubDivision}
          />
        </div>
        {canRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="mt-7 size-8 shrink-0"
            aria-label="Remove organization"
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
  profileAgency,
  onSubmit,
}: UserOrgScopeAssignDialogProps) {
  const [formRows, setFormRows] = useState<FormRow[]>(() => rowsFromScopes(existingScopes, profileAgency))
  const wasOpen = useRef(false)

  const profileAgencyQuery = useQuery({
    queryKey: ['user-org-scope-master', 'profile-agency', profileAgency?.id, profileAgency?.name],
    queryFn: () => fetchProfileAgencyGroupNode(profileAgency?.id ?? '', profileAgency?.name ?? ''),
    enabled: open && Boolean(profileAgency?.id.trim() || profileAgency?.name.trim()),
    staleTime: 60_000,
  })

  const profileAgencyNode = profileAgencyQuery.data ?? null

  useEffect(() => {
    if (open && !wasOpen.current) {
      setFormRows(rowsFromScopes(existingScopes, profileAgencyNode ?? profileAgency))
    }
    wasOpen.current = open
  }, [open, existingScopes, profileAgency, profileAgencyNode])

  useEffect(() => {
    const agency = profileAgencyNode ?? profileAgency
    if (!open || !agency?.id.trim()) return
    setFormRows((prev) => {
      let changed = false
      const next = prev.map((row) => {
        if (row.kind !== 'draft') return row
        const nextTiers = applyProfileAgency(row.tiers, agency)
        if (
          nextTiers.agencyId === row.tiers.agencyId &&
          nextTiers.agencyName === row.tiers.agencyName &&
          nextTiers.agencyCode === row.tiers.agencyCode
        ) {
          return row
        }
        changed = true
        return { ...row, tiers: nextTiers }
      })
      return changed ? next : prev
    })
  }, [open, profileAgency, profileAgencyNode])

  const pendingScopes = useMemo(
    () =>
      formRows.flatMap((row) => {
        if (row.kind === 'existing') return [row.scope]
        const scope = resolveScope(row.tiers)
        if (!scope) return []
        const lockedAgencyId = (profileAgencyNode?.id || profileAgency?.id || '').trim()
        if (scope.scopeType === 'agency' && lockedAgencyId && scope.scopeId === lockedAgencyId) {
          return []
        }
        return [scope]
      }),
    [formRows, profileAgency, profileAgencyNode],
  )

  const dirty = scopeSignature(pendingScopes) !== scopeSignature(existingScopes)

  const saveMutation = useMutation({
    mutationFn: async () => {
      const seen = new Set<string>()
      for (const scope of pendingScopes) {
        const key = `${scope.scopeType}:${scope.scopeId}`
        if (seen.has(key)) {
          throw new Error('Duplicate organization in the form')
        }
        seen.add(key)
      }
      await onSubmit(pendingScopes)
    },
    onSuccess: () => onOpenChange(false),
    onError: (err) => {
      showErrorToast(err, 'Failed to update organization scopes')
    },
  })

  const handleAddMore = () => {
    setFormRows((prev) => [...prev, createDraftRow(profileAgencyNode ?? profileAgency)])
  }

  const updateRow = (index: number, tiers: FormTiers) => {
    setFormRows((prev) =>
      prev.map((row, i) => (i === index && row.kind === 'draft' ? { ...row, tiers } : row)),
    )
  }

  const removeRow = (index: number) => {
    setFormRows((prev) => prev.filter((_, i) => i !== index))
  }

  const canSubmit = dirty && !saveMutation.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] flex-col gap-4 overflow-y-auto px-6 sm:max-w-[min(96rem,calc(100vw-2rem))]">
        <DialogHeader>
          <DialogTitle>Update/Add organization scopes</DialogTitle>
          <DialogDescription>
            Agency stays on this user’s profile agency. Remove a current scope, or add a
            department, division, or sub division under that agency. Those lists load 20
            at a time; search or scroll for the rest.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {formRows.length === 0 ? (
            <p className="text-sm text-[var(--fms-text-subheading)]">
              No organization scopes. Add one to assign access.
            </p>
          ) : (
            formRows.map((row, index) =>
              row.kind === 'existing' ? (
                <div key={row.id} className="flex items-center gap-2 rounded-md border border-[var(--fms-strokes)] px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--fms-text-header)]">
                      {row.scope.name?.trim() || row.scope.scopeId}
                    </p>
                    <p className="text-xs text-[var(--fms-text-subheading)]">
                      {formatUserOrgScopeTypeLabel(row.scope.scopeType)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    aria-label={`Remove ${row.scope.name?.trim() || 'organization'}`}
                    onClick={() => removeRow(index)}
                  >
                    <Trash2 className="h-4 w-4 text-[var(--fms-delete)]" />
                  </Button>
                </div>
              ) : (
                <OrgScopeFieldRow
                  key={row.id}
                  rowId={row.id}
                  tiers={row.tiers}
                  open={open}
                  profileAgency={profileAgencyNode}
                  profileAgencyLoading={profileAgencyQuery.isLoading}
                  profileAgencyError={profileAgencyQuery.isError}
                  canRemove
                  onRemove={() => removeRow(index)}
                  onChange={(tiers) => updateRow(index, tiers)}
                />
              ),
            )
          )}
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

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={() => saveMutation.mutate()}>
            {saveMutation.isPending
              ? 'Saving…'
              : pendingScopes.length === 0
                ? 'Remove organization scopes'
                : 'Update organization scopes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
