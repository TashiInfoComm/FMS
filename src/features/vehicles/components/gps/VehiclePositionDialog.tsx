import { lazy, Suspense } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { GpsMapMessage } from '@/features/vehicles/components/gps/GpsMapChrome'
import type { VehicleListRow } from '@/features/vehicles/lib/vehicles-api'

const VehiclePositionMap = lazy(() =>
  import('@/features/vehicles/components/gps/VehiclePositionMap').then((module) => ({
    default: module.VehiclePositionMap,
  })),
)

type VehiclePositionDialogProps = {
  vehicle: VehicleListRow | null
  onClose: () => void
}

export function VehiclePositionDialog({ vehicle, onClose }: VehiclePositionDialogProps) {
  return (
    <Dialog
      open={vehicle != null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {vehicle ? `${vehicle.registration_number} location` : 'Vehicle location'}
          </DialogTitle>
          {vehicle ? (
            <DialogDescription>
              {vehicle.makeModel}
              {vehicle.gps_device_imei ? ` · ${vehicle.gps_device_imei}` : ''}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {vehicle ? (
          <Suspense
            fallback={
              <div className="h-[min(420px,55vh)]">
                <GpsMapMessage>Loading map…</GpsMapMessage>
              </div>
            }
          >
            <VehiclePositionMap
              key={vehicle.id}
              vehicleId={vehicle.id}
              label={vehicle.registration_number}
              imei={vehicle.gps_device_imei}
            />
          </Suspense>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
