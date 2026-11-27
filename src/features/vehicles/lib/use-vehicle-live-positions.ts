import { useEffect, useState } from 'react'

import {
  EMPTY_LIVE_POSITIONS,
  subscribeVehicleLivePositions,
  type LivePositionsSnapshot,
} from '@/features/vehicles/lib/vehicle-gps-api'

/** Subscribes to the fleet stream `GET /vehicles/live-positions` while `enabled` is true. */
export function useVehicleLivePositions(enabled: boolean): LivePositionsSnapshot {
  const [snapshot, setSnapshot] = useState<LivePositionsSnapshot>(EMPTY_LIVE_POSITIONS)

  useEffect(() => {
    if (!enabled) return
    return subscribeVehicleLivePositions(setSnapshot)
  }, [enabled])

  return enabled ? snapshot : EMPTY_LIVE_POSITIONS
}
