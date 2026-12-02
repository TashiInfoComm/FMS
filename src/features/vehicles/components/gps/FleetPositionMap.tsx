import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Marker, Popup } from 'react-leaflet'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { GpsMapFrame, GpsMapMessage } from '@/features/vehicles/components/gps/GpsMapChrome'
import { FitMapOnce, FlyToSelected, OsmMap } from '@/features/vehicles/components/gps/OsmMap'
import {
  canViewFleetGpsMap,
  formatGpsActivity,
  formatGpsCoordinates,
  formatGpsDateTime,
  formatGpsIgnition,
  formatGpsMod,
  formatGpsSpeed,
  hasGpsDevice,
  reconnectVehicleLivePositions,
  type LiveVehicleFix,
  type VehicleGpsPosition,
} from '@/features/vehicles/lib/vehicle-gps-api'
import { useVehicleLivePositions } from '@/features/vehicles/lib/use-vehicle-live-positions'
import {
  GPS_PIN_COLOR,
  GPS_PIN_SELECTED_COLOR,
  vehiclePinIcon,
} from '@/features/vehicles/lib/vehicle-gps-map'
import { fetchVehicles, type VehicleListRow } from '@/features/vehicles/lib/vehicles-api'
import { cn } from '@/lib/utils'
import { useAccessControl } from '@/shared/hooks/useAccessControl'

type PositionSource = 'live' | 'last-known'

type FleetEntry = {
  id: string
  registrationNumber: string
  makeModel: string
  latest: VehicleGpsPosition | null
  /** `last-known` is the vehicle list fix, used until that vehicle appears on the live stream. */
  source: PositionSource | null
}

/**
 * Every vehicle on the live-positions stream for the signed-in role.
 * Names come from the vehicle list when that vehicle is already known.
 */
export function FleetPositionMap() {
  const { role } = useAccessControl()
  const allowed = canViewFleetGpsMap(role)
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusNonce, setFocusNonce] = useState(0)
  const live = useVehicleLivePositions(allowed)

  const vehiclesQuery = useQuery({
    queryKey: ['vehicles', 'fleet-map', 'has-gps'],
    queryFn: () => fetchVehicles({ hasGps: true }),
    enabled: allowed,
    staleTime: 60_000,
  })

  const entries = useMemo(
    () => mergeFleetEntries(vehiclesQuery.data ?? [], live.byVehicleId),
    [vehiclesQuery.data, live.byVehicleId],
  )

  const plotted = useMemo(
    () => entries.flatMap((entry) => (entry.latest ? [{ entry, latest: entry.latest }] : [])),
    [entries],
  )

  const bounds = useMemo(
    () => plotted.map(({ latest }) => [latest.latitude, latest.longitude] as [number, number]),
    [plotted],
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return entries
    return entries.filter((entry) => {
      const haystack = `${entry.registrationNumber} ${entry.makeModel}`.toLowerCase()
      return haystack.includes(query)
    })
  }, [entries, search])

  const focusPosition = useMemo(() => {
    const selected = entries.find((entry) => entry.id === selectedId)
    if (!selected?.latest) return null
    return [selected.latest.latitude, selected.latest.longitude] as [number, number]
  }, [entries, selectedId])

  const selectVehicle = (vehicleId: string) => {
    setSelectedId(vehicleId)
    setFocusNonce((nonce) => nonce + 1)
  }

  if (!allowed) {
    return (
      <p className="text-sm text-[var(--fms-text-subheading)]">
        The fleet map is available to super admins, highest admins, agency admins, and motor
        transport officers.
      </p>
    )
  }

  const liveCount = plotted.filter(({ entry }) => entry.source === 'live').length
  const lastKnownCount = plotted.filter(({ entry }) => entry.source === 'last-known').length
  const streamPending = !live.hasReceivedData && live.status !== 'error'
  const showingLastKnown = lastKnownCount > 0 && liveCount === 0
  const statusLabel =
    live.status === 'error'
      ? (live.error ?? 'Live connection failed')
      : live.status === 'connecting' && liveCount > 0
        ? 'Reconnecting…'
        : streamPending && showingLastKnown
          ? 'Showing last known positions'
          : streamPending
            ? 'Fetching live positions…'
            : liveCount > 0
              ? `${liveCount} ${liveCount === 1 ? 'vehicle' : 'vehicles'} live`
              : showingLastKnown
                ? 'Showing last known positions'
                : live.status === 'live'
                  ? 'Live · waiting for positions'
                  : 'No live positions yet'

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          className={cn(
            'flex items-center gap-2 text-sm',
            live.status === 'error'
              ? 'text-[var(--fms-error-text)]'
              : 'text-[var(--fms-text-subheading)]',
          )}
        >
          {streamPending ? <Spinner className="size-3.5" /> : null}
          {statusLabel}
        </p>
        {live.status === 'error' ? (
          <Button type="button" variant="outline" size="sm" onClick={reconnectVehicleLivePositions}>
            Reconnect
          </Button>
        ) : null}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex h-[min(320px,40vh)] flex-col overflow-hidden rounded-xl border border-[var(--fms-strokes)] bg-white lg:h-[min(640px,70vh)]">
          <div className="border-b border-[var(--fms-strokes)] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--fms-text-subheading)]" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search vehicles"
                className="pl-9"
                aria-label="Search GPS vehicles"
              />
            </div>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-sm text-[var(--fms-text-subheading)]">
                {vehiclesQuery.isLoading || (streamPending && !vehiclesQuery.isSuccess) ? (
                  <span className="inline-flex items-center gap-2">
                    <Spinner className="size-3.5" />
                    Fetching live positions…
                  </span>
                ) : (
                  'No vehicles on the live feed yet.'
                )}
              </li>
            ) : (
              filtered.map((entry) => {
                const selected = entry.id === selectedId
                const activity = entry.latest ? formatGpsActivity(entry.latest) : null
                return (
                  <li key={entry.id} className="border-b border-[var(--fms-strokes)] last:border-b-0">
                    <button
                      type="button"
                      className={cn(
                        'flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2.5 text-left hover:bg-[#f6f6f7]',
                        selected && 'bg-[var(--fms-info-fill)]',
                      )}
                      onClick={() => selectVehicle(entry.id)}
                    >
                      <span className="text-sm font-semibold text-[var(--fms-text-header)]">
                        {entry.registrationNumber}
                      </span>
                      <span className="truncate text-xs text-[var(--fms-text-subheading)]">
                        {entry.makeModel}
                      </span>
                      {activity ? (
                        <span className="text-xs font-medium text-[var(--fms-text-header)]">
                          {activity}
                        </span>
                      ) : null}
                      <span className="text-xs text-[var(--fms-text-subheading)]">
                        {entry.latest
                          ? entry.source === 'last-known'
                            ? `Last known · ${formatGpsDateTime(entry.latest.recordedAt)}`
                            : formatGpsDateTime(entry.latest.recordedAt)
                          : streamPending
                            ? 'Fetching position…'
                            : 'Waiting for position'}
                      </span>
                    </button>
                  </li>
                )
              })
            )}
          </ul>
        </div>

        <GpsMapFrame className="h-[min(420px,55vh)] lg:h-[min(640px,70vh)]">
          {live.status === 'error' && plotted.length === 0 ? (
            <GpsMapMessage tone="error">
              {live.error ?? 'Could not open live positions.'}
            </GpsMapMessage>
          ) : live.status === 'connecting' && plotted.length === 0 ? (
            <GpsMapMessage>
              <span className="inline-flex items-center gap-2">
                <Spinner />
                Fetching live positions…
              </span>
            </GpsMapMessage>
          ) : (
            <OsmMap>
              <FitMapOnce positions={bounds} />
              <FlyToSelected nonce={focusNonce} position={focusPosition} />
              {plotted.map(({ entry, latest }) => {
                const selected = entry.id === selectedId
                return (
                  <Marker
                    key={entry.id}
                    position={[latest.latitude, latest.longitude]}
                    icon={vehiclePinIcon(selected ? GPS_PIN_SELECTED_COLOR : GPS_PIN_COLOR)}
                    zIndexOffset={selected ? 1000 : 0}
                    eventHandlers={{ click: () => selectVehicle(entry.id) }}
                  >
                    <Popup>
                      <div className="space-y-0.5 text-[13px] leading-snug text-neutral-900">
                        <p className="font-semibold">{entry.registrationNumber}</p>
                        <p>{entry.makeModel}</p>
                        {entry.source === 'last-known' ? <p>Last known position</p> : null}
                        <p>{formatGpsDateTime(latest.recordedAt)}</p>
                        <p>{formatGpsCoordinates(latest)}</p>
                        {formatGpsIgnition(latest.ignition) ? (
                          <p>{formatGpsIgnition(latest.ignition)}</p>
                        ) : null}
                        {formatGpsMod(latest.mod) ? <p>{formatGpsMod(latest.mod)}</p> : null}
                        {latest.speedKmh != null ? <p>{formatGpsSpeed(latest.speedKmh)}</p> : null}
                      </div>
                    </Popup>
                  </Marker>
                )
              })}
            </OsmMap>
          )}
        </GpsMapFrame>
      </div>
    </div>
  )
}

function mergeFleetEntries(
  vehicles: VehicleListRow[],
  fixes: ReadonlyMap<string, LiveVehicleFix>,
): FleetEntry[] {
  const rows = new Map<string, FleetEntry>()
  const idByImei = new Map<string, string>()

  for (const vehicle of vehicles) {
    if (!hasGpsDevice(vehicle.gps_device_imei)) continue
    const lastKnown = vehicle.last_position
    rows.set(vehicle.id, {
      id: vehicle.id,
      registrationNumber: vehicle.registration_number,
      makeModel: vehicle.makeModel,
      latest: lastKnown,
      source: lastKnown ? 'last-known' : null,
    })
    if (vehicle.gps_device_imei) idByImei.set(vehicle.gps_device_imei, vehicle.id)
  }

  for (const fix of fixes.values()) {
    const listId = rows.has(fix.vehicleId)
      ? fix.vehicleId
      : fix.imei
        ? idByImei.get(fix.imei)
        : undefined
    if (listId && rows.has(listId)) {
      const row = rows.get(listId)
      if (!row) continue
      rows.set(listId, {
        ...row,
        registrationNumber: row.registrationNumber || fix.registrationNumber || row.id,
        latest: fix.position,
        source: 'live',
      })
      continue
    }
    rows.set(fix.vehicleId, {
      id: fix.vehicleId,
      registrationNumber: fix.registrationNumber || fix.vehicleId,
      makeModel: fix.imei ? `GPS ${fix.imei}` : 'Live vehicle',
      latest: fix.position,
      source: 'live',
    })
  }

  return [...rows.values()]
}
