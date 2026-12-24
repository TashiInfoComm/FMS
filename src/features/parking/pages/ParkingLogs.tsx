import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Car, CloudUpload, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { ParkingLogStatusCell } from '@/features/parking/components/ParkingLogStatusCell'
import {
    canDeleteParkingLog,
    canEditParkingLog,
    canWithdrawParkingLog,
    createParkingLog,
    deleteParkingLog,
    fetchDesignatedOfficialParkingVehicles,
    fetchDriverParkingVehicles,
    fetchParkingLogsPage,
    MAX_PARKING_LOG_ATTACHMENTS,
    updateParkingLog,
    withdrawParkingLog,
} from '@/features/parking/lib/parking-logs-api'
import {
    formatParkingAmount,
    formatParkingLogDate,
    getParkingLogAutoDateIso,
    type ParkingLogAttachment,
    type ParkingLogListRow,
} from '@/features/parking/lib/parking-logs-mock-data'
import { DesignatedTypeListFilter } from '@/features/fuel/components/DesignatedTypeListFilter'
import { FuelTableListToolbar } from '@/features/fuel/components/FuelTableListToolbar'
import { formatFileSizeLabel } from '@/features/trips/lib/trip-form-utils'
import { cn } from '@/lib/utils'
import { useUserStore } from '@/services/user-store'
import {
    ListPanelMessage,
    MobileListCard,
    MobileListField,
} from '@/shared/components/MobileListCard'
import { TablePagination } from '@/shared/components/TablePagination'
import { todayDateInputValue } from '@/shared/lib/date-input'
import { DeleteDialog } from '@/shared/components/DeleteDialog'
import {
    CancelRowActionButton,
    DeleteRowActionButton,
    DetailRowActionButton,
    EditRowActionButton,
    rowActionsContainerClassName,
} from '@/shared/components/TableRowActionButtons'
import { useAccessControl } from '@/shared/hooks/useAccessControl'
import { useListQueryState, withListReturnTo } from '@/shared/hooks/useListQueryState'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import {
    canShowDesignatedParkingLog,
    userHandlesDesignatedVehicles,
} from '@/shared/lib/designated-mto-access'
import { showErrorToast, showSuccessToast } from '@/shared/lib/toast'

const TABLE_COLUMNS = ['Date', 'Vehicle', 'Amount', 'Status'] as const

type ParkingLogFormValues = {
    date: string
    vehicleId: string
    amount: string
    driverNotes: string
    receiptFiles: File[]
    existingAttachments: ParkingLogAttachment[]
}

function emptyFormValues(): ParkingLogFormValues {
    return {
        date: getParkingLogAutoDateIso(),
        vehicleId: '',
        amount: '',
        driverNotes: '',
        receiptFiles: [],
        existingAttachments: [],
    }
}

function formValuesFromRow(row: ParkingLogListRow): ParkingLogFormValues {
    return {
        date: row.date,
        vehicleId: row.vehicleId ?? '',
        amount: String(row.amount),
        driverNotes: row.driverNotes,
        receiptFiles: [],
        existingAttachments: row.attachments,
    }
}

function isAllowedParkingReceipt(file: File): boolean {
    if (
        file.type === 'image/jpeg' ||
        file.type === 'image/png' ||
        file.type === 'application/pdf'
    ) {
        return true
    }
    const name = file.name.trim().toLowerCase()
    return (
        name.endsWith('.jpg') ||
        name.endsWith('.jpeg') ||
        name.endsWith('.png') ||
        name.endsWith('.pdf')
    )
}

function isFutureParkingLogDate(value: string): boolean {
    const trimmed = value.trim()
    if (!trimmed) return false
    return trimmed > getParkingLogAutoDateIso()
}

function AmountField({
    id,
    label,
    value,
    placeholder,
    onChange,
}: {
    id: string
    label: string
    value: string
    placeholder: string
    onChange: (value: string) => void
}) {
    return (
        <div className="space-y-2">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                type="number"
                min={0}
                step="0.01"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder={placeholder}
            />
        </div>
    )
}

function ReceiptUploadField({
    files,
    existingAttachments,
    onFilesAdd,
    onRemoveFile,
    onRemoveExisting,
}: {
    files: File[]
    existingAttachments: ParkingLogAttachment[]
    onFilesAdd: (files: File[]) => void
    onRemoveFile: (index: number) => void
    onRemoveExisting: (index: number) => void
}) {
    const fileInputRef = useRef<HTMLInputElement>(null)
    const totalCount = files.length + existingAttachments.length
    const atLimit = totalCount >= MAX_PARKING_LOG_ATTACHMENTS

    return (
        <div className="space-y-2">
            <Label>Upload Receipt</Label>
            <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                multiple
                className="sr-only"
                onChange={(event) => {
                    const picked = Array.from(event.target.files ?? [])
                    event.target.value = ''
                    if (picked.length === 0) return

                    const room = MAX_PARKING_LOG_ATTACHMENTS - totalCount
                    if (room <= 0) {
                        showErrorToast(`You can upload up to ${MAX_PARKING_LOG_ATTACHMENTS} files.`)
                        return
                    }

                    const accepted: File[] = []
                    let rejectedType = false
                    let overLimit = false
                    for (const file of picked) {
                        if (!isAllowedParkingReceipt(file)) {
                            rejectedType = true
                            continue
                        }
                        if (accepted.length >= room) {
                            overLimit = true
                            break
                        }
                        accepted.push(file)
                    }

                    if (rejectedType) {
                        showErrorToast('Only JPG, PNG, and PDF files are allowed.')
                    } else if (overLimit) {
                        showErrorToast(`You can upload up to ${MAX_PARKING_LOG_ATTACHMENTS} files.`)
                    }
                    if (accepted.length > 0) onFilesAdd(accepted)
                }}
            />
            <button
                type="button"
                disabled={atLimit}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                    'flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--fms-strokes)] bg-[#fafafa] px-4 py-8 text-center transition-colors hover:bg-[#f3f4f6] disabled:cursor-not-allowed disabled:opacity-60',
                    totalCount > 0 && 'border-[var(--fms-primary)] bg-[#f8fbff]',
                )}
            >
                <CloudUpload className="h-8 w-8 text-[var(--fms-text-subheading)]" />
                <span className="text-sm font-medium text-[var(--fms-text-header)]">
                    {totalCount > 0 ? `${totalCount} of ${MAX_PARKING_LOG_ATTACHMENTS} files` : 'Upload Receipt'}
                </span>
                <span className="text-xs text-[var(--fms-text-subheading)]">
                    JPG, PNG, or PDF · up to {MAX_PARKING_LOG_ATTACHMENTS} files
                </span>
            </button>
            {totalCount > 0 ? (
                <ul className="space-y-2">
                    {existingAttachments.map((attachment, index) => (
                        <li
                            key={`${attachment.path}-${index}`}
                            className="flex items-center justify-between gap-3 rounded-lg border border-[var(--fms-strokes)] px-3 py-2"
                        >
                            <span className="min-w-0 truncate text-sm text-[var(--fms-text-header)]">
                                {attachment.fileName || 'Attachment'}
                            </span>
                            <button
                                type="button"
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fms-text-subheading)] hover:bg-[#f3f4f6] hover:text-[var(--fms-text-header)]"
                                aria-label={`Remove ${attachment.fileName || 'attachment'}`}
                                onClick={() => onRemoveExisting(index)}
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </li>
                    ))}
                    {files.map((file, index) => (
                        <li
                            key={`${file.name}-${file.size}-${index}`}
                            className="flex items-center justify-between gap-3 rounded-lg border border-[var(--fms-strokes)] px-3 py-2"
                        >
                            <span className="min-w-0">
                                <span className="block truncate text-sm text-[var(--fms-text-header)]">
                                    {file.name}
                                </span>
                                <span className="text-xs text-[var(--fms-text-subheading)]">
                                    {formatFileSizeLabel(file.size)}
                                </span>
                            </span>
                            <button
                                type="button"
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fms-text-subheading)] hover:bg-[#f3f4f6] hover:text-[var(--fms-text-header)]"
                                aria-label={`Remove ${file.name}`}
                                onClick={() => onRemoveFile(index)}
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    )
}

export default function ParkingLogs() {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const crud = useRouteCrudPermissions('/parking/expense-log')
    const { apiRoleName } = useAccessControl()
    const user = useUserStore((state) => state.user)
    const designatedMtoParking = canShowDesignatedParkingLog(apiRoleName, user)
    const showDesignatedTypeFilter = userHandlesDesignatedVehicles(user)
    const canAddParkingLog = crud.canCreate && !designatedMtoParking
    const canViewParkingLogs = designatedMtoParking || !crud.isResolved || crud.canRead
    const {
        search,
        setSearch,
        page,
        setPage,
        pageSize,
        setPageSize,
        getFilter,
        setFilter,
        returnTo,
    } = useListQueryState()
    const channel = getFilter('channel')
    const setChannel = (next: string) => setFilter('channel', next)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [deleteOpen, setDeleteOpen] = useState(false)
    const [selectedDeleteId, setSelectedDeleteId] = useState<string | null>(null)
    const [withdrawOpen, setWithdrawOpen] = useState(false)
    const [selectedWithdrawId, setSelectedWithdrawId] = useState<string | null>(null)
    const [form, setForm] = useState<ParkingLogFormValues>(() => emptyFormValues())
    const initialAttachmentPathsRef = useRef<string[]>([])
    const isEditing = editingId !== null

    const driverId = (() => {
        if (!user || typeof user !== 'object' || Array.isArray(user)) return ''
        const profile = user as Record<string, unknown>
        const rawId = profile.id ?? profile.user_id ?? profile.userId ?? profile.uuid
        return typeof rawId === 'string' ? rawId.trim() : ''
    })()

    const driverVehiclesQuery = useQuery({
        queryKey: designatedMtoParking
            ? ['parking-logs', 'secretariat-vehicles']
            : ['parking-logs', 'driver-vehicles', driverId],
        queryFn: () =>
            designatedMtoParking
                ? fetchDesignatedOfficialParkingVehicles()
                : fetchDriverParkingVehicles(driverId),
        enabled: designatedMtoParking
            ? canAddParkingLog || crud.canUpdate
            : Boolean(driverId) && (!crud.isResolved || crud.canCreate || crud.canUpdate),
        staleTime: 60_000,
    })
    const vehicleOptions = driverVehiclesQuery.data ?? []

    const channelParam = showDesignatedTypeFilter ? channel.trim() : ''

    const listQuery = useQuery({
        queryKey: ['parking-logs', search, page, pageSize, channelParam],
        queryFn: () =>
            fetchParkingLogsPage(
                search,
                page,
                pageSize,
                channelParam || undefined,
            ),
        enabled: canViewParkingLogs,
        staleTime: 30_000,
    })

    const createMutation = useMutation({
        mutationFn: createParkingLog,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['parking-logs'] })
            showSuccessToast('Parking expense logged successfully.')
            setDialogOpen(false)
            setEditingId(null)
            setForm(emptyFormValues())
            setPage(1)
        },
        onError: (error) => {
            showErrorToast(
                error instanceof Error ? error.message : 'Could not log parking expense.',
            )
        },
    })

    const updateMutation = useMutation({
        mutationFn: ({ logId, input }: { logId: string; input: Parameters<typeof updateParkingLog>[1] }) =>
            updateParkingLog(logId, input),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['parking-logs'] })
            showSuccessToast('Parking log updated successfully.')
            setDialogOpen(false)
            setEditingId(null)
            setForm(emptyFormValues())
        },
        onError: (error) => {
            showErrorToast(
                error instanceof Error ? error.message : 'Could not update parking log.',
            )
        },
    })

    const deleteMutation = useMutation({
        mutationFn: deleteParkingLog,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['parking-logs'] })
            showSuccessToast('Parking log deleted successfully.')
            setSelectedDeleteId(null)
        },
        onError: (error) => {
            showErrorToast(
                error instanceof Error ? error.message : 'Could not delete parking log.',
            )
        },
    })

    const withdrawMutation = useMutation({
        mutationFn: withdrawParkingLog,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['parking-logs'] })
            showSuccessToast('Parking log withdrawn successfully.')
            setSelectedWithdrawId(null)
        },
        onError: (error) => {
            showErrorToast(
                error instanceof Error ? error.message : 'Could not withdraw parking log.',
            )
        },
    })

    const isSaving = createMutation.isPending || updateMutation.isPending

    const rows = listQuery.data?.rows ?? []
    const totalCount = listQuery.data?.totalCount ?? rows.length
    const effectivePageSize = listQuery.data?.effectivePageSize ?? pageSize
    const totalPages =
        listQuery.data?.totalPages ??
        Math.max(1, Math.ceil(totalCount / Math.max(1, effectivePageSize)))

    useEffect(() => {
        if (page > totalPages) setPage(totalPages)
    }, [page, totalPages])

    useEffect(() => {
        if (designatedMtoParking) return
        if (form.vehicleId || vehicleOptions.length === 0) return
        setForm((current) => ({ ...current, vehicleId: vehicleOptions[0]!.value }))
    }, [designatedMtoParking, form.vehicleId, vehicleOptions])

    const parsedAmount = Number(form.amount)
    const expenseDate = form.date.trim()
    const hasValidDate =
        expenseDate.length > 0 && !isFutureParkingLogDate(expenseDate)
    const attachmentCount = form.receiptFiles.length + form.existingAttachments.length
    const hasReceipt = attachmentCount > 0 && attachmentCount <= MAX_PARKING_LOG_ATTACHMENTS
    const hasVehicle = form.vehicleId.trim().length > 0
    const canSubmit =
        hasValidDate &&
        hasVehicle &&
        Number.isFinite(parsedAmount) &&
        parsedAmount > 0 &&
        hasReceipt &&
        !isSaving

    const onOpenCreate = () => {
        initialAttachmentPathsRef.current = []
        setEditingId(null)
        setForm(emptyFormValues())
        setDialogOpen(true)
    }

    const onOpenEdit = (row: ParkingLogListRow) => {
        initialAttachmentPathsRef.current = row.attachments.map((attachment) => attachment.path)
        setEditingId(row.id)
        setForm(formValuesFromRow(row))
        setDialogOpen(true)
    }

    const onOpenDetail = (row: ParkingLogListRow) => {
        navigate(`/parking/expense-log/${encodeURIComponent(row.id)}`, {
            state: withListReturnTo(returnTo),
        })
    }

    const onAskDelete = (row: ParkingLogListRow) => {
        setSelectedDeleteId(row.id)
        setDeleteOpen(true)
    }

    const onConfirmDelete = () => {
        if (!selectedDeleteId) return
        deleteMutation.mutate(selectedDeleteId)
    }

    const onAskWithdraw = (row: ParkingLogListRow) => {
        setSelectedWithdrawId(row.id)
        setWithdrawOpen(true)
    }

    const onConfirmWithdraw = () => {
        if (!selectedWithdrawId) return
        withdrawMutation.mutate(selectedWithdrawId)
    }

    const closeDialog = () => {
        setDialogOpen(false)
        setEditingId(null)
        initialAttachmentPathsRef.current = []
        setForm(emptyFormValues())
    }

    const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canSubmit) return

        if (!expenseDate) {
            showErrorToast('Please select a date.')
            return
        }

        if (isFutureParkingLogDate(form.date)) {
            showErrorToast('Parking log date cannot be in the future.')
            return
        }
        const vehicleId = form.vehicleId.trim()
        if (!vehicleId) {
            showErrorToast('Please select a vehicle.')
            return
        }

        const driverNotes = form.driverNotes.trim()

        if (isEditing && editingId) {
            const retainedAttachmentPaths = form.existingAttachments
                .map((attachment) => attachment.path)
                .filter((path) => path.trim().length > 0)
            const initialPaths = initialAttachmentPathsRef.current
            const attachmentsUnchanged =
                form.receiptFiles.length === 0 &&
                retainedAttachmentPaths.length === initialPaths.length &&
                retainedAttachmentPaths.every((path, index) => path === initialPaths[index])

            updateMutation.mutate({
                logId: editingId,
                input: {
                    expenseDate,
                    vehicleId,
                    driverNotes,
                    amount: parsedAmount,
                    attachmentFiles: form.receiptFiles,
                    retainedAttachmentPaths: attachmentsUnchanged
                        ? undefined
                        : retainedAttachmentPaths,
                },
            })
            return
        }

        if (form.receiptFiles.length === 0) {
            showErrorToast('Upload at least one receipt.')
            return
        }

        createMutation.mutate({
            expenseDate,
            vehicleId,
            driverNotes,
            amount: parsedAmount,
            attachmentFiles: form.receiptFiles,
        })
    }

    return (
        <section className="space-y-5">
            <Card className="min-w-0 rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
                <CardContent className="min-w-0 space-y-4 p-0">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <h1 className="text-xl font-semibold text-[var(--fms-text-header)] sm:text-2xl">
                            My Parking Logs
                        </h1>
                        {canAddParkingLog ? (
                            <Button
                                type="button"
                                onClick={onOpenCreate}
                                className="w-full bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)] sm:w-auto"
                            >
                                <Plus className="mr-1 h-4 w-4" />
                                Add New
                            </Button>
                        ) : null}
                    </div>

                    <FuelTableListToolbar
                        search={search}
                        onSearchChange={(next) => {
                            setSearch(next)
                        }}
                        searchPlaceholder="Search logs"
                        searchAriaLabel="Search parking logs"
                        leading={
                            showDesignatedTypeFilter ? (
                                <DesignatedTypeListFilter
                                    value={channel}
                                    onChange={(next) => {
                                        setChannel(next)
                                    }}
                                />
                            ) : null
                        }
                    />

                    <div className="hidden w-full min-w-0 overflow-x-auto rounded-lg border border-[var(--fms-strokes)] md:block">
                        <table className="w-max min-w-full text-sm">
                            <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                                <tr>
                                    {TABLE_COLUMNS.map((column) => (
                                        <th
                                            key={column}
                                            className="px-4 py-3 text-left font-semibold"
                                        >
                                            {column}
                                        </th>
                                    ))}
                                    <th className="px-4 py-3 text-center font-semibold">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {crud.isResolved && !crud.canRead && !designatedMtoParking ? (
                                    <tr className="border-t border-[var(--fms-strokes)]">
                                        <td
                                            colSpan={TABLE_COLUMNS.length + 1}
                                            className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                                        >
                                            You do not have permission to view parking logs.
                                        </td>
                                    </tr>
                                ) : listQuery.isLoading ? (
                                    <tr className="border-t border-[var(--fms-strokes)]">
                                        <td
                                            colSpan={TABLE_COLUMNS.length + 1}
                                            className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                                        >
                                            Loading parking logs…
                                        </td>
                                    </tr>
                                ) : listQuery.isError ? (
                                    <tr className="border-t border-[var(--fms-strokes)]">
                                        <td
                                            colSpan={TABLE_COLUMNS.length + 1}
                                            className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                                        >
                                            {listQuery.error instanceof Error
                                                ? listQuery.error.message
                                                : 'Could not load parking logs.'}
                                        </td>
                                    </tr>
                                ) : rows.length === 0 ? (
                                    <tr className="border-t border-[var(--fms-strokes)]">
                                        <td
                                            colSpan={TABLE_COLUMNS.length + 1}
                                            className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                                        >
                                            {search.trim() || channelParam
                                                ? 'No parking logs match your filters.'
                                                : 'No parking logs found.'}
                                        </td>
                                    </tr>
                                ) : (
                                    rows.map((row) => (
                                        <tr
                                            key={row.id}
                                            className="border-t border-[var(--fms-strokes)]"
                                        >
                                            <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                                                {formatParkingLogDate(row.date)}
                                            </td>
                                            <td className="px-4 py-3 text-[var(--fms-text-header)]">
                                                {row.vehicleRegistrationNumber || '—'}
                                            </td>
                                            <td className="px-4 py-3 text-[var(--fms-text-subheading)]">
                                                {formatParkingAmount(row.amount)}
                                            </td>
                                            <td className="px-4 py-3">
                                                <ParkingLogStatusCell status={row.status} />
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className={rowActionsContainerClassName}>
                                                    <DetailRowActionButton
                                                        type="button"
                                                        tooltip="View parking log"
                                                        onClick={() => onOpenDetail(row)}
                                                    />
                                                    <EditRowActionButton
                                                        type="button"
                                                        tooltip="Edit parking log"
                                                        disabled={
                                                            !crud.canUpdate ||
                                                            !canEditParkingLog(row.status) ||
                                                            isSaving
                                                        }
                                                        onClick={() => onOpenEdit(row)}
                                                    />
                                                    <DeleteRowActionButton
                                                        type="button"
                                                        tooltip="Delete parking log"
                                                        disabled={
                                                            !crud.canDelete ||
                                                            !canDeleteParkingLog(row.status) ||
                                                            deleteMutation.isPending
                                                        }
                                                        onClick={() => onAskDelete(row)}
                                                    />
                                                    <CancelRowActionButton
                                                        type="button"
                                                        tooltip="Withdraw parking log"
                                                        disabled={
                                                            !crud.canUpdate ||
                                                            !canWithdrawParkingLog(row.status) ||
                                                            withdrawMutation.isPending
                                                        }
                                                        onClick={() => onAskWithdraw(row)}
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
                        {crud.isResolved && !crud.canRead && !designatedMtoParking ? (
                            <ListPanelMessage>
                                You do not have permission to view parking logs.
                            </ListPanelMessage>
                        ) : listQuery.isLoading ? (
                            <ListPanelMessage>Loading parking logs…</ListPanelMessage>
                        ) : listQuery.isError ? (
                            <ListPanelMessage tone="error">
                                {listQuery.error instanceof Error
                                    ? listQuery.error.message
                                    : 'Could not load parking logs.'}
                            </ListPanelMessage>
                        ) : rows.length === 0 ? (
                            <ListPanelMessage>
                                {search.trim() || channelParam
                                    ? 'No parking logs match your filters.'
                                    : 'No parking logs found.'}
                            </ListPanelMessage>
                        ) : (
                            rows.map((row) => (
                                <MobileListCard key={row.id}>
                                    <MobileListField label="Date">
                                        {formatParkingLogDate(row.date)}
                                    </MobileListField>
                                    <MobileListField label="Vehicle">
                                        {row.vehicleRegistrationNumber || '—'}
                                    </MobileListField>
                                    <MobileListField label="Amount">
                                        {formatParkingAmount(row.amount)}
                                    </MobileListField>
                                    <p className="text-sm text-[var(--fms-text-subheading)]">
                                        <span className="font-medium text-[var(--fms-text-header)]">
                                            Status:
                                        </span>{' '}
                                        <ParkingLogStatusCell status={row.status} />
                                    </p>
                                    <div className={`mt-3 ${rowActionsContainerClassName}`}>
                                        <DetailRowActionButton
                                            type="button"
                                            tooltip="View parking log"
                                            onClick={() => onOpenDetail(row)}
                                        />
                                        <EditRowActionButton
                                            type="button"
                                            disabled={
                                                !crud.canUpdate ||
                                                !canEditParkingLog(row.status) ||
                                                isSaving
                                            }
                                            onClick={() => onOpenEdit(row)}
                                        />
                                        <DeleteRowActionButton
                                            type="button"
                                            disabled={
                                                !crud.canDelete ||
                                                !canDeleteParkingLog(row.status) ||
                                                deleteMutation.isPending
                                            }
                                            onClick={() => onAskDelete(row)}
                                        />
                                        <CancelRowActionButton
                                            type="button"
                                            tooltip="Withdraw"
                                            disabled={
                                                !crud.canUpdate ||
                                                !canWithdrawParkingLog(row.status) ||
                                                withdrawMutation.isPending
                                            }
                                            onClick={() => onAskWithdraw(row)}
                                        />
                                    </div>
                                </MobileListCard>
                            ))
                        )}
                    </div>

                    <TablePagination
                        page={page}
                        totalPages={totalPages}
                        pageSize={pageSize}
                        totalCount={totalCount}
                        onPageChange={(nextPage) =>
                            setPage(Math.max(1, Math.min(nextPage, totalPages)))
                        }
                        onPageSizeChange={(nextPageSize) => {
                            setPageSize(nextPageSize)
                        }}
                    />
                </CardContent>
            </Card>

            <Dialog
                open={dialogOpen}
                onOpenChange={(open) => {
                    if (!open) closeDialog()
                    else setDialogOpen(true)
                }}
            >
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Car className="h-5 w-5 text-[var(--fms-primary)]" />
                            {isEditing ? 'Edit Parking Expense' : 'Log Parking Expense'}
                        </DialogTitle>
                    </DialogHeader>

                    <form className="space-y-4" onSubmit={onSubmit} noValidate>
                        <div className="space-y-2">
                            <Label htmlFor="parking-log-date">Date</Label>
                            <Input
                                id="parking-log-date"
                                type="date"
                                value={form.date}
                                max={todayDateInputValue()}
                                onChange={(event) =>
                                    setForm((current) => ({
                                        ...current,
                                        date: event.target.value,
                                    }))
                                }
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="parking-log-vehicle">Vehicle</Label>
                            <Select
                                value={form.vehicleId || undefined}
                                onValueChange={(value) =>
                                    setForm((current) => ({ ...current, vehicleId: value }))
                                }
                            >
                                <SelectTrigger id="parking-log-vehicle">
                                    <SelectValue placeholder="Select a vehicle" />
                                </SelectTrigger>
                                <SelectContent>
                                    {vehicleOptions.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>
                                            {option.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {driverVehiclesQuery.isLoading ? (
                                <p className="text-xs text-[var(--fms-text-subheading)]">
                                    Loading your vehicles...
                                </p>
                            ) : driverVehiclesQuery.isError ? (
                                <p className="text-xs text-[var(--fms-delete)]">
                                    Could not load your vehicle list.
                                </p>
                            ) : null}
                        </div>

                        <AmountField
                            id="parking-log-amount"
                            label="Fee Amount"
                            value={form.amount}
                            placeholder="Enter Amount"
                            onChange={(value) =>
                                setForm((current) => ({ ...current, amount: value }))
                            }
                        />

                        <div className="space-y-2">
                            <Label htmlFor="parking-log-remarks">Remarks</Label>
                            <textarea
                                id="parking-log-remarks"
                                value={form.driverNotes}
                                onChange={(event) =>
                                    setForm((current) => ({
                                        ...current,
                                        driverNotes: event.target.value,
                                    }))
                                }
                                placeholder="Enter remarks"
                                className="min-h-[88px] w-full rounded-lg border border-[var(--fms-strokes)] bg-white px-3 py-2 text-sm text-[var(--fms-text-header)] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                            />
                        </div>

                        <ReceiptUploadField
                            files={form.receiptFiles}
                            existingAttachments={form.existingAttachments}
                            onFilesAdd={(nextFiles) =>
                                setForm((current) => {
                                    const room =
                                        MAX_PARKING_LOG_ATTACHMENTS -
                                        current.existingAttachments.length -
                                        current.receiptFiles.length
                                    if (room <= 0) return current
                                    return {
                                        ...current,
                                        receiptFiles: [
                                            ...current.receiptFiles,
                                            ...nextFiles.slice(0, room),
                                        ],
                                    }
                                })
                            }
                            onRemoveFile={(index) =>
                                setForm((current) => ({
                                    ...current,
                                    receiptFiles: current.receiptFiles.filter(
                                        (_, fileIndex) => fileIndex !== index,
                                    ),
                                }))
                            }
                            onRemoveExisting={(index) =>
                                setForm((current) => ({
                                    ...current,
                                    existingAttachments: current.existingAttachments.filter(
                                        (_, attachmentIndex) => attachmentIndex !== index,
                                    ),
                                }))
                            }
                        />

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={closeDialog}>
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={!canSubmit}
                                className="bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)]"
                            >
                                {isSaving ? 'Saving…' : isEditing ? 'Update' : 'Submit'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <DeleteDialog
                open={deleteOpen}
                onOpenChange={setDeleteOpen}
                onConfirm={onConfirmDelete}
                title="Delete Parking Log"
                description="Are you sure you want to delete this parking log pending consolidation? This action cannot be undone."
            />

            <DeleteDialog
                open={withdrawOpen}
                onOpenChange={setWithdrawOpen}
                onConfirm={onConfirmWithdraw}
                title="Withdraw Parking Log"
                description="Are you sure you want to withdraw this parking log? This action cannot be undone."
                confirmLabel="Withdraw"
            />

        </section>
    )
}
