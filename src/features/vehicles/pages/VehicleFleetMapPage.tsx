import { lazy, Suspense } from 'react'

import { GpsMapMessage } from '@/features/vehicles/components/gps/GpsMapChrome'
import { PageHeader } from '@/shared/components/PageHeader'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'

const FleetPositionMap = lazy(() =>
  import('@/features/vehicles/components/gps/FleetPositionMap').then((module) => ({
    default: module.FleetPositionMap,
  })),
)

export function VehicleFleetMapPage() {
  const crud = useRouteCrudPermissions('/vehicle/list')

  return (
    <section className="space-y-5">
      <PageHeader
        title="Fleet map"
        subtitle="Latest GPS positions for tracked vehicles visible to your role."
      />
      {crud.isLoading ? (
        <p className="text-sm text-[var(--fms-text-subheading)]">Loading…</p>
      ) : !crud.canRead ? (
        <p className="text-sm text-[var(--fms-text-subheading)]">
          You do not have permission to view this data.
        </p>
      ) : (
        <Suspense fallback={<GpsMapMessage>Loading map…</GpsMapMessage>}>
          <FleetPositionMap />
        </Suspense>
      )}
    </section>
  )
}
