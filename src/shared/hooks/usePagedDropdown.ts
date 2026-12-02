import { useInfiniteQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

export const DROPDOWN_PAGE_SIZE = 20

export type PagedDropdownPage<T> = {
  rows: T[]
  totalPages: number
}

export function usePagedDropdown<T>({
  queryKey,
  search,
  fetchPage,
  enabled = true,
  pageSize = DROPDOWN_PAGE_SIZE,
}: {
  queryKey: readonly unknown[]
  search: string
  enabled?: boolean
  pageSize?: number
  fetchPage: (page: number, pageSize: number, search: string) => Promise<PagedDropdownPage<T>>
}) {
  const query = useInfiniteQuery({
    queryKey: [...queryKey, search, pageSize],
    enabled,
    initialPageParam: 1,
    staleTime: 60_000,
    queryFn: ({ pageParam }) => fetchPage(pageParam, pageSize, search),
    getNextPageParam: (lastPage, _pages, lastPageParam) => {
      const page = typeof lastPageParam === 'number' ? lastPageParam : 1
      if (page >= 50 || lastPage.rows.length === 0) return undefined
      return lastPage.totalPages > page ? page + 1 : undefined
    },
  })

  const fetchNextPage = useCallback(() => {
    if (!query.hasNextPage || query.isFetchingNextPage) return
    void query.fetchNextPage()
  }, [query])

  const rows = useMemo(
    () => query.data?.pages.flatMap((page) => page.rows) ?? [],
    [query.data],
  )

  return {
    rows,
    isLoading: query.isLoading,
    isError: query.isError,
    hasMore: Boolean(query.hasNextPage),
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage,
  }
}
