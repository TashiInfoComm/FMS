import { useMemo, useState } from 'react'

import { fetchVehiclesPage } from '@/features/vehicles/lib/vehicles-api'
import { usePagedDropdown } from '@/shared/hooks/usePagedDropdown'
import { SearchableAutocomplete } from '@/shared/components/SearchableAutocomplete'

type VehicleListFilterProps = {
  value: string
  onChange: (value: string) => void
}

export function VehicleListFilter({ value, onChange }: VehicleListFilterProps) {
  const [search, setSearch] = useState('')
  const vehicles = usePagedDropdown({
    queryKey: ['vehicles', 'list-filter'],
    search,
    fetchPage: async (page, pageSize, query) => {
      const result = await fetchVehiclesPage(query, page, pageSize)
      return { rows: result.rows, totalPages: result.totalPages }
    },
  })

  const options = useMemo(
    () => [
      ...(search.trim()
        ? []
        : [{ value: '', label: 'All vehicles', searchText: 'all vehicles' }]),
      ...vehicles.rows.map((vehicle) => {
        const registration = vehicle.registration_number.trim()
        const makeModel = vehicle.makeModel.trim()
        return {
          value: vehicle.id,
          label: registration && registration !== '—' ? registration : vehicle.id,
          description: makeModel && makeModel !== '—' ? makeModel : undefined,
          searchText: [registration, makeModel, vehicle.id].filter(Boolean).join(' '),
        }
      }),
    ],
    [search, vehicles.rows],
  )

  return (
    <SearchableAutocomplete
      value={value}
      onChange={onChange}
      options={options}
      loading={vehicles.isLoading}
      error={vehicles.isError}
      hasMore={vehicles.hasMore}
      loadingMore={vehicles.isFetchingNextPage}
      onLoadMore={vehicles.fetchNextPage}
      onQueryChange={setSearch}
      remoteSearch
      placeholder="All vehicles"
      searchPlaceholder="Search vehicle…"
      emptyMessage={vehicles.isError ? 'Could not load vehicles.' : 'No matching vehicle.'}
      loadingMessage="Loading vehicles…"
      className="w-full sm:w-[220px] [&_button]:h-8"
    />
  )
}
