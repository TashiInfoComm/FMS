import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  formatNuDisplay,
} from '@/features/fuel/lib/quota-request-mock-data'
import {
  fetchQuotaRequestById,
  formatQuotaRequestSource,
  resubmitQuotaRequestMto,
  reviewQuotaRequestFinance,
  reviewQuotaRequestMto,
  type QuotaRequestForwardTarget,
  topUpQuotaRequest,
  type QuotaRequestListRow,
} from '@/features/fuel/lib/quota-requests-api'
import { cn } from '@/lib/utils'
import { useUserStore } from '@/services/user-store'
import { BackToListButton } from '@/shared/components/BackToListButton'
import { PageHeader } from '@/shared/components/PageHeader'
import { DetailFieldBoxSkeleton } from '@/shared/components/detail-loading'
import { useAccessControl } from '@/shared/hooks/useAccessControl'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { canShowDesignatedFuelLogCreate } from '@/shared/lib/designated-mto-access'
import { showErrorToast, showSuccessToast } from '@/shared/lib/toast'

function RequiredMark() {
  return <span className="text-[var(--fms-delete)]">*</span>
}

function DetailFieldBox({
  label,
  value,
  className,
}: {
  label: string
  value: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'rounded-lg border border-[var(--fms-strokes)] bg-[#f8f8f9] px-4 py-3',
        className,
      )}
    >
      <p className="text-sm text-[var(--fms-text-subheading)]">
        {label} <RequiredMark />
      </p>
      <p className="mt-1 text-base font-semibold text-[var(--fms-text-header)]">
        {value || '—'}
      </p>
    </div>
  )
}

function resolvePrepaymentAmount(request: QuotaRequestListRow): number {
  return (
    request.financeApprovedAmount ??
    request.mtoApprovedAmount ??
    request.recommendedAmount ??
    0
  )
}

type QuotaRequestDetailContentProps = {
  request: QuotaRequestListRow
  replenishMode: boolean
  canActAsMto: boolean
  canActAsFinanceOfficer: boolean
  canResubmitAsMto: boolean
  canMarkPaidAndToppedUp: boolean
  canRouteAsMto: boolean
  requireAssignedDriverName: boolean
  showAssignedDriverName: boolean
}

function QuotaRequestDetailContent({
  request,
  replenishMode,
  canActAsMto,
  canActAsFinanceOfficer,
  canResubmitAsMto,
  canMarkPaidAndToppedUp,
  canRouteAsMto,
  requireAssignedDriverName,
  showAssignedDriverName,
}: QuotaRequestDetailContentProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const crud = useRouteCrudPermissions('/fuel/quota-request-list')

  const [prepaymentAmount, setPrepaymentAmount] = useState(
    String(resolvePrepaymentAmount(request)),
  )
  const [remarks, setRemarks] = useState(request.remarks)
  const [assignedDriverName, setAssignedDriverName] = useState(request.assignedDriverName)
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false)
  const [rejectRemarks, setRejectRemarks] = useState('')
  const [forwardDialogOpen, setForwardDialogOpen] = useState(false)
  const [forwardTo, setForwardTo] = useState<QuotaRequestForwardTarget | null>(null)
  const [forwardRemarks, setForwardRemarks] = useState('')

  useEffect(() => {
    setPrepaymentAmount(String(resolvePrepaymentAmount(request)))
    setRemarks(request.remarks)
    setAssignedDriverName(request.assignedDriverName)
    setRejectRemarks(request.remarks)
  }, [
    request.id,
    request.financeApprovedAmount,
    request.mtoApprovedAmount,
    request.recommendedAmount,
    request.remarks,
    request.assignedDriverName,
  ])

  const currentQuota = formatNuDisplay(request.balanceAtRequest)
  const recommendedAmount = formatNuDisplay(request.recommendedAmount)

  const parsedPrepayment = Number(prepaymentAmount)
  const assignedDriverNameMissing =
    requireAssignedDriverName && assignedDriverName.trim().length === 0
  const hasValidPrepayment = Number.isFinite(parsedPrepayment) && parsedPrepayment > 0
  const mtoForwardsFromDialog = canActAsMto || canRouteAsMto
  const canSubmit =
    replenishMode &&
    hasValidPrepayment &&
    remarks.trim().length > 0 &&
    !assignedDriverNameMissing
  const canForwardSubmit = hasValidPrepayment && forwardRemarks.trim().length > 0 && !assignedDriverNameMissing
  const canRejectSubmit =
    Number.isFinite(parsedPrepayment) &&
    parsedPrepayment > 0 &&
    rejectRemarks.trim().length > 0

  const reviewMutation = useMutation({
    mutationFn: async ({
      action,
      overrideRemarks,
      forwardTo,
    }: {
      action: 'forward' | 'approve' | 'reject'
      overrideRemarks?: string
      forwardTo?: QuotaRequestForwardTarget
    }) => {
      if (!crud.canUpdate && crud.isResolved) {
        throw new Error('You do not have permission to review this request')
      }
      const effectiveRemarks = (overrideRemarks ?? remarks).trim()
      if (!Number.isFinite(parsedPrepayment) || parsedPrepayment <= 0) {
        throw new Error('Enter approved amount before submitting')
      }
      if (!effectiveRemarks) throw new Error('Remarks are required')
      if (action === 'forward' && requireAssignedDriverName && !assignedDriverName.trim()) {
        throw new Error('Enter the driver name before submitting')
      }
      if ((canActAsMto || canRouteAsMto) && (action === 'forward' || action === 'reject')) {
        await reviewQuotaRequestMto(
          request.id,
          action,
          parsedPrepayment,
          effectiveRemarks,
          action === 'forward' && requireAssignedDriverName ? assignedDriverName : undefined,
          action === 'forward' ? forwardTo : undefined,
        )
        return
      }
      if (canActAsFinanceOfficer && (action === 'approve' || action === 'reject')) {
        await reviewQuotaRequestFinance(request.id, action, parsedPrepayment, effectiveRemarks)
        return
      }
      throw new Error('Your role cannot review this request')
    },
    onSuccess: async (_, variables) => {
      const successLabel =
        variables.action === 'forward'
          ? variables.forwardTo === 'ACCOUNTANT'
            ? 'forwarded to Accountant'
            : 'forwarded to Finance office'
          : variables.action === 'approve'
            ? 'approved'
            : 'rejected'
      showSuccessToast(`Fuel request ${successLabel}`)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fuel-quota-requests'] }),
        queryClient.invalidateQueries({ queryKey: ['fuel-quota-request', request.id] }),
      ])
      navigate('/fuel/quota-request-list')
    },
    onError: (error) => {
      showErrorToast(error, 'Failed to review fuel request')
    },
  })

  const resubmitMutation = useMutation({
    mutationFn: async () => {
      if (!crud.canUpdate && crud.isResolved) {
        throw new Error('You do not have permission to resubmit this request')
      }
      if (!canResubmitAsMto) {
        throw new Error('Only MTO can resubmit finance rejected requests')
      }
      if (!canSubmit) {
        throw new Error('Enter approved amount and remarks before resubmitting')
      }
      await resubmitQuotaRequestMto(request.id, parsedPrepayment, remarks)
    },
    onSuccess: async () => {
      showSuccessToast('Fuel request resubmitted')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fuel-quota-requests'] }),
        queryClient.invalidateQueries({ queryKey: ['fuel-quota-request', request.id] }),
      ])
      navigate('/fuel/quota-request-list')
    },
    onError: (error) => {
      showErrorToast(error, 'Failed to resubmit fuel request')
    },
  })

  const topUpMutation = useMutation({
    mutationFn: async () => {
      if (!canMarkPaidAndToppedUp) {
        throw new Error('Only an accountant can mark this request as paid and topped up')
      }
      await topUpQuotaRequest(request.id)
    },
    onSuccess: async () => {
      showSuccessToast('Fuel request marked as paid and topped up')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fuel-quota-requests'] }),
        queryClient.invalidateQueries({ queryKey: ['fuel-quota-request', request.id] }),
      ])
      navigate('/fuel/quota-request-list')
    },
    onError: (error) => {
      showErrorToast(error, 'Failed to mark fuel request as paid and topped up')
    },
  })

  const handleAction = (
    action: 'forward' | 'approve' | 'reject',
    nextForwardTo?: QuotaRequestForwardTarget,
  ) => {
    if (action === 'reject') {
      setRejectDialogOpen(true)
      return
    }
    if (action === 'forward') {
      if (!hasValidPrepayment) {
        showErrorToast('Enter approved amount before submitting')
        return
      }
      if (assignedDriverNameMissing) {
        showErrorToast('Enter the driver name before submitting')
        return
      }
      setForwardTo(nextForwardTo ?? 'FINANCE')
      setForwardRemarks('')
      setForwardDialogOpen(true)
      return
    }
    if (!canSubmit) {
      if (!hasValidPrepayment || remarks.trim().length === 0) {
        showErrorToast('Enter approved amount and remarks before submitting')
        return
      }
      if (assignedDriverNameMissing) {
        showErrorToast('Enter the driver name before submitting')
        return
      }
      showErrorToast('Enter approved amount and remarks before submitting')
      return
    }
    reviewMutation.mutate({ action, forwardTo: nextForwardTo })
  }

  const handleConfirmForward = () => {
    if (!forwardTo) return
    if (!canForwardSubmit) {
      showErrorToast('Enter remarks before forwarding')
      return
    }
    reviewMutation.mutate(
      { action: 'forward', forwardTo, overrideRemarks: forwardRemarks },
      {
        onSuccess: () => {
          setForwardDialogOpen(false)
          setRemarks(forwardRemarks.trim())
        },
      },
    )
  }

  const handleConfirmReject = () => {
    if (!canRejectSubmit) {
      showErrorToast('Enter approved amount and remarks before rejecting')
      return
    }
    reviewMutation.mutate(
      { action: 'reject', overrideRemarks: rejectRemarks },
      {
        onSuccess: () => {
          setRejectDialogOpen(false)
          setRemarks(rejectRemarks.trim())
        },
      },
    )
  }

  return (
    <section className="space-y-5">
      <BackToListButton to="/fuel/quota-request-list" />
      <PageHeader title="Fuel Request Details" />

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white">
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <DetailFieldBox label="Registration No." value={request.registrationNumber} />
            <DetailFieldBox label="Make" value={request.make} />
            <DetailFieldBox label="Model" value={request.model} />
            <DetailFieldBox label="Year" value={request.year} />
            <DetailFieldBox
              label="Request Source"
              value={formatQuotaRequestSource(request.requestSource)}
            />
            <DetailFieldBox label="Current Quota" value={currentQuota} />
            <DetailFieldBox
              label="Recommended Amount"
              value={recommendedAmount}
            />

            {replenishMode ? (
              <div className="space-y-2 sm:col-span-1">
                <Label htmlFor="prepayment-amount">
                  Prepayment Amount <RequiredMark />
                </Label>
                <Input
                  id="prepayment-amount"
                  type="number"
                  min={0}
                  value={prepaymentAmount}
                  onChange={(event) => setPrepaymentAmount(event.target.value)}
                  className="font-semibold text-[var(--fms-text-header)]"
                />
              </div>
            ) : (
              <DetailFieldBox
                label="Prepayment Amount"
                value={formatNuDisplay(resolvePrepaymentAmount(request))}
              />
            )}

            {replenishMode && !mtoForwardsFromDialog ? (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="finance-remarks">
                  Remarks <RequiredMark />
                </Label>
                <textarea
                  id="finance-remarks"
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                  placeholder="Enter remarks for the Finance Officer."
                  className="min-h-[88px] w-full rounded-lg border border-[var(--fms-strokes)] bg-white px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </div>
            ) : replenishMode ? null : (
              <DetailFieldBox
                label="Remarks"
                value={request.remarks || '—'}
                className="sm:col-span-2"
              />
            )}

            {requireAssignedDriverName ? (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="assigned-driver-name">
                  Driver Name <RequiredMark />
                </Label>
                <Input
                  id="assigned-driver-name"
                  value={assignedDriverName}
                  onChange={(event) => setAssignedDriverName(event.target.value)}
                  placeholder="Enter driver name"
                  className="font-semibold text-[var(--fms-text-header)]"
                  required
                />
              </div>
            ) : showAssignedDriverName ? (
              <DetailFieldBox
                label="Driver Name"
                value={request.assignedDriverName}
                className="sm:col-span-2"
              />
            ) : null}
          </div>
        </CardContent>
      </Card>

      {replenishMode && (canActAsMto || canActAsFinanceOfficer || canResubmitAsMto || canRouteAsMto) ? (
        <div className="flex flex-wrap gap-3">
          {canActAsMto || canRouteAsMto ? (
            <>
              <Button
                type="button"
                className="bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)]"
                onClick={() => handleAction('forward', 'FINANCE')}
              >
                Forward to Finance office
              </Button>
              <Button
                type="button"
                className="bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)]"
                onClick={() => handleAction('forward', 'ACCOUNTANT')}
              >
                Forward to Accountant
              </Button>
            </>
          ) : null}
          {canActAsFinanceOfficer ? (
            <Button
              type="button"
              className="bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)]"
              disabled={!canSubmit || (!crud.canUpdate && crud.isResolved) || reviewMutation.isPending}
              onClick={() => handleAction('approve')}
            >
              Approve
            </Button>
          ) : null}
          {canResubmitAsMto ? (
            <Button
              type="button"
              className="bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)]"
              disabled={!canSubmit || (!crud.canUpdate && crud.isResolved) || resubmitMutation.isPending}
              onClick={() => resubmitMutation.mutate()}
            >
              Resubmit
            </Button>
          ) : null}
          {(canActAsMto || canActAsFinanceOfficer) ? (
            <Button
              type="button"
              variant="outline"
              className="border-[#f5c6cb] bg-[#fde8e8] text-[#c53030] hover:bg-[#fde8e8]"
              disabled={(!crud.canUpdate && crud.isResolved) || reviewMutation.isPending}
              onClick={() => handleAction('reject')}
            >
              Reject
            </Button>
          ) : null}
        </div>
      ) : null}

      {canMarkPaidAndToppedUp ? (
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            className="bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)]"
            disabled={topUpMutation.isPending}
            onClick={() => topUpMutation.mutate()}
          >
            {topUpMutation.isPending ? 'Saving…' : 'Paid & Topped Up'}
          </Button>
        </div>
      ) : null}

      <Dialog
        open={forwardDialogOpen}
        onOpenChange={(open) => {
          if (reviewMutation.isPending) return
          setForwardDialogOpen(open)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {forwardTo === 'ACCOUNTANT' ? 'Forward to Accountant' : 'Forward to Finance office'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="forward-remarks">
              Remarks <RequiredMark />
            </Label>
            <textarea
              id="forward-remarks"
              value={forwardRemarks}
              onChange={(event) => setForwardRemarks(event.target.value)}
              placeholder="Enter remarks for this action."
              className="min-h-[88px] w-full rounded-lg border border-[var(--fms-strokes)] bg-white px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setForwardDialogOpen(false)}
              disabled={reviewMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[var(--fms-button)] hover:bg-[var(--fms-button-hover)]"
              onClick={handleConfirmForward}
              disabled={!canForwardSubmit || reviewMutation.isPending}
            >
              {reviewMutation.isPending ? 'Saving…' : 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Fuel Request</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reject-remarks">
              Remarks <RequiredMark />
            </Label>
            <textarea
              id="reject-remarks"
              value={rejectRemarks}
              onChange={(event) => setRejectRemarks(event.target.value)}
              placeholder="Enter reason for rejection."
              className="min-h-[88px] w-full rounded-lg border border-[var(--fms-strokes)] bg-white px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRejectDialogOpen(false)}
              disabled={reviewMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[#c53030] text-white hover:bg-[#b83232]"
              onClick={handleConfirmReject}
              disabled={!canRejectSubmit || reviewMutation.isPending}
            >
              Confirm Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

export default function QuotaRequestDetailPage() {
  const { requestId = '' } = useParams<{ requestId: string }>()
  const { pathname } = useLocation()
  const replenishMode = pathname.endsWith('/replenish')
  const crud = useRouteCrudPermissions('/fuel/quota-request-list')
  const { apiRoleName } = useAccessControl()
  const user = useUserStore((state) => state.user)

  const detailQuery = useQuery({
    queryKey: ['fuel-quota-request', requestId],
    queryFn: () => fetchQuotaRequestById(requestId),
    enabled: Boolean(requestId.trim()) && (!crud.isResolved || crud.canRead),
    staleTime: 30_000,
  })

  const request = detailQuery.data
  const normalizedRole = apiRoleName?.trim().toLowerCase() ?? ''
  const canReviewAsMto = normalizedRole.includes('mto')
  const canReviewAsFinanceOfficer =
    normalizedRole.includes('finance-officer') ||
    normalizedRole.includes('finance_officer') ||
    normalizedRole.includes('finance officer')
  const canActAsMto = canReviewAsMto && request?.status === 'PENDING'
  const canRouteAsMto = canReviewAsMto && request?.status === 'ROUTED'
  const canActAsFinanceOfficer = canReviewAsFinanceOfficer && request?.status === 'FORWARDED'
  const canResubmitAsMto = canReviewAsMto && request?.status === 'FINANCE_REJECTED'
  const isAccountant = normalizedRole.includes('accountant')
  const canMarkPaidAndToppedUp =
    isAccountant &&
    (request?.status === 'APPROVED')
  const secretariatPendingDesignatedMto =
    request?.status === 'PENDING' &&
    request.requestChannel.trim().toUpperCase() === 'SECRETARIAT' &&
    canShowDesignatedFuelLogCreate(apiRoleName, user)
  const requireAssignedDriverName = replenishMode && secretariatPendingDesignatedMto
  const showAssignedDriverName =
    !replenishMode && Boolean(request?.assignedDriverName.trim())

  if (crud.isResolved && !crud.canRead) {
    return (
      <section className="space-y-5">
        <BackToListButton to="/fuel/quota-request-list" />
        <PageHeader title="Fuel Request Details" />
        <p className="text-sm text-[var(--fms-text-subheading)]">
          You do not have permission to view this request.
        </p>
      </section>
    )
  }

  if (detailQuery.isLoading) {
    return (
      <section className="space-y-5">
        <BackToListButton to="/fuel/quota-request-list" />
        <PageHeader title="Fuel Request Details" />

        <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white">
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <DetailFieldBoxSkeleton label="Driver Name" />
              <DetailFieldBoxSkeleton label="Vehicle Number" />
              <DetailFieldBoxSkeleton label="Contact Number" />
              <DetailFieldBoxSkeleton label="Request Source" />
              <DetailFieldBoxSkeleton label="Current Quota" />
              <DetailFieldBoxSkeleton label="Recommended Amount" />
              <DetailFieldBoxSkeleton label="Prepayment Amount" />
            </div>
          </CardContent>
        </Card>
      </section>
    )
  }

  if (detailQuery.isError || !request) {
    return (
      <section className="space-y-5">
        <BackToListButton to="/fuel/quota-request-list" />
        <PageHeader title="Fuel Request Details" subtitle="Request not found" />
        <p className="text-sm text-[var(--fms-text-subheading)]">
          {detailQuery.error instanceof Error
            ? detailQuery.error.message
            : `No quota request matches "${requestId}".`}
        </p>
      </section>
    )
  }

  if (
    request.status !== 'PENDING' && 
    request.status !== 'ROUTED' &&
    request.status !== 'FORWARDED' &&
    request.status !== 'FINANCE_REJECTED' &&
    replenishMode
  ) {
    return (
      <section className="space-y-5">
        <PageHeader title="Fuel Request Details" />
        <p className="text-sm text-[var(--fms-text-subheading)]">
          This request is no longer pending and cannot be replenished.
        </p>
        <Button variant="outline" asChild>
          <Link to={`/fuel/quota-request-list/${encodeURIComponent(request.id)}`}>
            View details
          </Link>
        </Button>
      </section>
    )
  }

  return (
    <QuotaRequestDetailContent
      request={request}
      replenishMode={replenishMode}
      canActAsMto={canActAsMto}
      canRouteAsMto={canRouteAsMto}
      canActAsFinanceOfficer={canActAsFinanceOfficer}
      canResubmitAsMto={canResubmitAsMto}
      canMarkPaidAndToppedUp={canMarkPaidAndToppedUp}
      requireAssignedDriverName={requireAssignedDriverName}
      showAssignedDriverName={showAssignedDriverName}
    />
  )
}
