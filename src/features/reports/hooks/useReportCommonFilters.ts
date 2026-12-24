import { useEffect, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'

import {
  canShowAgencyFilter,
  EMPTY_REPORT_ORG_FILTER,
  hasReportOrgFilter,
  resolveReportOrgFilterAgencyId,
  toReportCommonFilterParams,
  type ReportCommonFilterParams,
  type ReportCommonFilterValues,
  type ReportOrgFilterValues,
} from '@/features/reports/lib/report-common-filters'
import { useAccessControl } from '@/shared/hooks/useAccessControl'

type UseReportCommonFiltersResult = {
  values: ReportCommonFilterValues
  fromDate: string
  toDate: string
  org: ReportOrgFilterValues
  /** Lowest selected organogram id (for active-filter checks and API `agency_id`). */
  agencyId: string
  setFromDate: (value: string) => void
  setToDate: (value: string) => void
  setOrg: (next: Partial<ReportOrgFilterValues>) => void
  setValues: (next: Partial<ReportCommonFilterValues>) => void
  reset: () => void
  /** True for Highest admin / super-admin; false for MTO and other roles. */
  showAgencyFilter: boolean
  /** Ready-to-send query params (agency omitted when hidden). */
  params: ReportCommonFilterParams
}

function readOrgFromParams(searchParams: URLSearchParams): ReportOrgFilterValues {
  return {
    agencyId: searchParams.get('agency_id') ?? '',
    agencyCode: searchParams.get('agency_code') ?? '',
    departmentId: searchParams.get('department_id') ?? '',
    departmentCode: searchParams.get('department_code') ?? '',
    divisionId: searchParams.get('division_id') ?? '',
    divisionCode: searchParams.get('division_code') ?? '',
    subDivisionId: searchParams.get('sub_division_id') ?? '',
  }
}

function writeOptionalParam(params: URLSearchParams, key: string, value: string) {
  const trimmed = value.trim()
  if (trimmed) params.set(key, trimmed)
  else params.delete(key)
}

function writeOrgParams(params: URLSearchParams, org: ReportOrgFilterValues) {
  writeOptionalParam(params, 'agency_id', org.agencyId)
  writeOptionalParam(params, 'agency_code', org.agencyCode)
  writeOptionalParam(params, 'department_id', org.departmentId)
  writeOptionalParam(params, 'department_code', org.departmentCode)
  writeOptionalParam(params, 'division_id', org.divisionId)
  writeOptionalParam(params, 'division_code', org.divisionCode)
  writeOptionalParam(params, 'sub_division_id', org.subDivisionId)
}

/**
 * Shared From / To / organogram filter state for every report page.
 * Values live in the URL so refresh and Back restore the same filters.
 * Agency hierarchy is only exposed for Highest admin (and super-admin); MTO never receives `agency_id`.
 */
export function useReportCommonFilters(
  initial?: Partial<ReportCommonFilterValues>,
): UseReportCommonFiltersResult {
  const { role } = useAccessControl()
  const showAgencyFilter = canShowAgencyFilter(role)
  const [searchParams, setSearchParams] = useSearchParams()
  const pendingParamsRef = useRef<string | null>(null)

  useEffect(() => {
    pendingParamsRef.current = null
  }, [searchParams])

  const values = useMemo<ReportCommonFilterValues>(
    () => ({
      fromDate: searchParams.get('from_date') ?? initial?.fromDate ?? '',
      toDate: searchParams.get('to_date') ?? initial?.toDate ?? '',
      org: {
        ...EMPTY_REPORT_ORG_FILTER,
        ...initial?.org,
        ...readOrgFromParams(searchParams),
      },
    }),
    [initial?.fromDate, initial?.org, initial?.toDate, searchParams],
  )

  const agencyId = useMemo(
    () => resolveReportOrgFilterAgencyId(values.org),
    [values.org],
  )

  const patchParams = (mutate: (params: URLSearchParams) => void) => {
    setSearchParams(
      (prev) => {
        const base =
          pendingParamsRef.current != null
            ? new URLSearchParams(pendingParamsRef.current)
            : prev
        const next = new URLSearchParams(base)
        mutate(next)
        next.delete('page')
        pendingParamsRef.current = next.toString()
        return next
      },
      { replace: true },
    )
  }

  // Clear organogram when the active role can no longer filter by it (e.g. role switcher).
  useEffect(() => {
    if (!showAgencyFilter && hasReportOrgFilter(values.org)) {
      patchParams((params) => {
        writeOrgParams(params, EMPTY_REPORT_ORG_FILTER)
      })
    }
    // patchParams is recreated each render; values.org is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAgencyFilter, values.org])

  const params = useMemo(
    () =>
      toReportCommonFilterParams(values, {
        includeAgency: showAgencyFilter,
      }),
    [values, showAgencyFilter],
  )

  return {
    values,
    fromDate: values.fromDate,
    toDate: values.toDate,
    org: values.org,
    agencyId,
    setFromDate: (fromDate) =>
      patchParams((next) => {
        writeOptionalParam(next, 'from_date', fromDate)
      }),
    setToDate: (toDate) =>
      patchParams((next) => {
        writeOptionalParam(next, 'to_date', toDate)
      }),
    setOrg: (nextOrg) =>
      patchParams((next) => {
        writeOrgParams(next, { ...values.org, ...nextOrg })
      }),
    setValues: (next) =>
      patchParams((params) => {
        if (next.fromDate !== undefined) writeOptionalParam(params, 'from_date', next.fromDate)
        if (next.toDate !== undefined) writeOptionalParam(params, 'to_date', next.toDate)
        if (next.org) writeOrgParams(params, { ...values.org, ...next.org })
      }),
    reset: () =>
      patchParams((params) => {
        params.delete('from_date')
        params.delete('to_date')
        writeOrgParams(params, EMPTY_REPORT_ORG_FILTER)
      }),
    showAgencyFilter,
    params,
  }
}
