import { useQuery } from '@tanstack/react-query'
import type { Map as LeafletMap } from 'leaflet'
import { LocateFixed, RefreshCw } from 'lucide-react'
import { useCallback, useMemo, useRef } from 'react'
import { Marker, Polyline, Popup } from 'react-leaflet'

import { Button } from '@/components/ui/button'
import { GpsMapFrame, GpsMapMessage } from '@/features/vehicles/components/gps/GpsMapChrome'
import { FitMapOnce, MapBridge, OsmMap } from '@/features/vehicles/components/gps/OsmMap'
import {
  fetchVehicleGpsPositions,
  formatGpsCoordinates,
  formatGpsDateTime,
  formatGpsHeading,
  formatGpsIgnition,
  formatGpsMod,
  formatGpsSpeed,
  type VehicleGpsPosition,
} from '@/features/vehicles/lib/vehicle-gps-api'
import { GPS_PIN_COLOR, vehiclePinIcon } from '@/features/vehicles/lib/vehicle-gps-map'

type VehiclePositionMapProps = {
  vehicleId: string
  label: string
  imei?: string | null
}

/** One vehicle from GET `/vehicles/{vehicle_id}/gps-positions`. */
export function VehiclePositionMap({ vehicleId, label, imei }: VehiclePositionMapProps) {
  const mapRef = useRef<LeafletMap | null>(null)
  const handleMap = useCallback((map: LeafletMap) => {
    mapRef.current = map
  }, [])

  const positionsQuery = useQuery({
    queryKey: ['vehicles', vehicleId, 'gps-positions'],
    queryFn: ({ signal }) => fetchVehicleGpsPositions(vehicleId, signal),
    enabled: Boolean(vehicleId),
  })

  const positions = positionsQuery.data
  const latest = positions?.at(-1) ?? null
  const trail = useMemo(
    () =>
      (positions ?? []).map(
        (position) => [position.latitude, position.longitude] as [number, number],
      ),
    [positions],
  )

  const recenter = () => {
    if (!latest || !mapRef.current) return
    mapRef.current.setView([latest.latitude, latest.longitude], 16)
  }

  return (
    <div className="space-y-3">
      <GpsMapFrame className="h-[min(420px,55vh)]">
        {positionsQuery.isPending ? (
          <GpsMapMessage>Loading position…</GpsMapMessage>
        ) : positionsQuery.isError && !latest ? (
          <GpsMapMessage tone="error">
            {positionsQuery.error instanceof Error
              ? positionsQuery.error.message
              : 'Could not load GPS positions.'}
          </GpsMapMessage>
        ) : !latest ? (
          <GpsMapMessage>No GPS position has been reported for this vehicle.</GpsMapMessage>
        ) : (
          <OsmMap>
            <MapBridge onMap={handleMap} />
            <FitMapOnce positions={trail} />
            {trail.length > 1 ? (
              <Polyline
                positions={trail}
                pathOptions={{ color: GPS_PIN_COLOR, weight: 4, opacity: 0.85 }}
              />
            ) : null}
            <Marker
              position={[latest.latitude, latest.longitude]}
              icon={vehiclePinIcon(GPS_PIN_COLOR)}
            >
              <Popup>
                <PositionPopup label={label} position={latest} />
              </Popup>
            </Marker>
          </OsmMap>
        )}
      </GpsMapFrame>

      {latest ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
          <Fact label="Recorded" value={formatGpsDateTime(latest.recordedAt)} />
          <Fact label="Coordinates" value={formatGpsCoordinates(latest)} />
          <Fact label="Engine" value={formatGpsIgnition(latest.ignition) ?? '—'} />
          <Fact label="Movement" value={formatGpsMod(latest.mod) ?? '—'} />
          <Fact label="Speed" value={formatGpsSpeed(latest.speedKmh)} />
          {latest.headingDeg != null ? (
            <Fact label="Heading" value={formatGpsHeading(latest.headingDeg)} />
          ) : null}
          {imei ? <Fact label="GPS device" value={imei} /> : null}
        </dl>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--fms-text-subheading)]">
          {positionsQuery.isError && latest
            ? 'The last position is still shown. The latest refresh failed.'
            : trail.length > 1
              ? `${trail.length} reported positions. The car marks the latest.`
              : latest
                ? 'Latest reported position.'
                : 'Map data © OpenStreetMap contributors'}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={!latest} onClick={recenter}>
            <LocateFixed className="mr-1 h-3.5 w-3.5" />
            Latest
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={positionsQuery.isFetching}
            onClick={() => void positionsQuery.refetch()}
          >
            <RefreshCw
              className={`mr-1 h-3.5 w-3.5 ${positionsQuery.isFetching ? 'animate-spin' : ''}`}
            />
            Refresh
          </Button>
        </div>
      </div>
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--fms-text-subheading)]">{label}</dt>
      <dd className="truncate font-medium text-[var(--fms-text-header)]">{value}</dd>
    </div>
  )
}

function PositionPopup({ label, position }: { label: string; position: VehicleGpsPosition }) {
  return (
    <div className="space-y-0.5 text-[13px] leading-snug text-neutral-900">
      <p className="font-semibold">{label}</p>
      <p>{formatGpsDateTime(position.recordedAt)}</p>
      <p>{formatGpsCoordinates(position)}</p>
      {formatGpsIgnition(position.ignition) ? <p>{formatGpsIgnition(position.ignition)}</p> : null}
      {formatGpsMod(position.mod) ? <p>{formatGpsMod(position.mod)}</p> : null}
      {position.speedKmh != null ? <p>{formatGpsSpeed(position.speedKmh)}</p> : null}
    </div>
  )
}
