import { useCallback, useEffect, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'

const DEFAULT_PAGE_SIZE = 10

type ListQueryStateOptions = {
  defaultPageSize?: number
  pageKey?: string
  pageSizeKey?: string
  searchKey?: string
}

function parsePositiveInt(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function writeParam(params: URLSearchParams, key: string, value: string, defaultValue = '') {
  if (!value || value === defaultValue) params.delete(key)
  else params.set(key, value)
}

/** Current list path plus query string, used so Back returns to the same page and filters. */
export function currentListReturnTo(pathname: string, search: string): string {
  return `${pathname}${search}`
}

function pathnameOf(url: string): string {
  const queryIndex = url.indexOf('?')
  return queryIndex === -1 ? url : url.slice(0, queryIndex)
}

/** Prefer the saved list URL when it points at the same list path as `fallback`. */
export function resolveListReturnTo(state: unknown, fallback: string): string {
  if (!state || typeof state !== 'object') return fallback
  const value = (state as { returnTo?: unknown }).returnTo
  const returnTo = typeof value === 'string' ? value.trim() : ''
  if (returnTo && pathnameOf(returnTo) === pathnameOf(fallback)) return returnTo
  return fallback
}

export function withListReturnTo(
  returnTo: string,
  state?: Record<string, unknown> | null,
): Record<string, unknown> {
  return { ...(state ?? {}), returnTo }
}

/**
 * Keeps table page, page size, search, and named filters in the URL.
 * Changing search, page size, or a filter resets to page 1, matching the previous list behavior.
 */
export function useListQueryState(options?: ListQueryStateOptions) {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const pendingParamsRef = useRef<string | null>(null)
  const pageKey = options?.pageKey ?? 'page'
  const pageSizeKey = options?.pageSizeKey ?? 'page_size'
  const searchKey = options?.searchKey ?? 'search'
  const defaultPageSize = options?.defaultPageSize ?? DEFAULT_PAGE_SIZE

  const page = parsePositiveInt(searchParams.get(pageKey), 1)
  const pageSize = parsePositiveInt(searchParams.get(pageSizeKey), defaultPageSize)
  const search = searchParams.get(searchKey) ?? ''
  const returnTo = currentListReturnTo(location.pathname, location.search)

  // React Router applies functional search-param updates against the current
  // render, so a following setPage(1) would otherwise wipe page_size/search/filters.
  useEffect(() => {
    pendingParamsRef.current = null
  }, [searchParams])

  const patchParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const base =
            pendingParamsRef.current != null
              ? new URLSearchParams(pendingParamsRef.current)
              : prev
          const next = new URLSearchParams(base)
          mutate(next)
          pendingParamsRef.current = next.toString()
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const setPage = useCallback(
    (nextPage: number) => {
      const safePage = Math.max(1, Math.floor(nextPage) || 1)
      patchParams((params) => {
        writeParam(params, pageKey, safePage <= 1 ? '' : String(safePage))
      })
    },
    [pageKey, patchParams],
  )

  const setPageSize = useCallback(
    (nextSize: number) => {
      const safeSize = Math.max(1, Math.floor(nextSize) || defaultPageSize)
      patchParams((params) => {
        writeParam(
          params,
          pageSizeKey,
          safeSize === defaultPageSize ? '' : String(safeSize),
          '',
        )
        params.delete(pageKey)
      })
    },
    [defaultPageSize, pageKey, pageSizeKey, patchParams],
  )

  const setSearch = useCallback(
    (nextSearch: string) => {
      patchParams((params) => {
        writeParam(params, searchKey, nextSearch)
        params.delete(pageKey)
      })
    },
    [pageKey, patchParams, searchKey],
  )

  const getFilter = useCallback(
    (key: string, fallback = '') => searchParams.get(key) ?? fallback,
    [searchParams],
  )

  const setFilter = useCallback(
    (key: string, value: string, defaultValue = '') => {
      patchParams((params) => {
        writeParam(params, key, value, defaultValue)
        params.delete(pageKey)
      })
    },
    [pageKey, patchParams],
  )

  const setFilters = useCallback(
    (updates: Record<string, { value: string; defaultValue?: string }>) => {
      patchParams((params) => {
        for (const [key, entry] of Object.entries(updates)) {
          writeParam(params, key, entry.value, entry.defaultValue ?? '')
        }
        params.delete(pageKey)
      })
    },
    [pageKey, patchParams],
  )

  return {
    page,
    setPage,
    pageSize,
    setPageSize,
    search,
    setSearch,
    getFilter,
    setFilter,
    setFilters,
    returnTo,
  }
}
