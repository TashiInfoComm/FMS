// Two GPS reads: SSE `GET /vehicles/live-positions` for the fleet, and a normal
// `GET /vehicles/{vehicle_id}/gps-positions` for one vehicle. The client prefixes `/api/v1`.
import { openApiEventSource } from '@/services/apiEventSource'
import { apiGet } from '@/services/apiClient'

/** Roles that oversee more than their own vehicle and can open the fleet map. */
export const FLEET_GPS_ROLES = [
  'fms-super-admin',
  'fms-highest-admin',
  'fms-agency-admin',
  'fms-mto',
] as const

const LIVE_POSITIONS_PATH = '/vehicles/live-positions'
const IGNORED_SSE_EVENTS = new Set(['ping', 'heartbeat', 'keep-alive'])

export type VehicleGpsPosition = {
  latitude: number
  longitude: number
  recordedAt: string | null
  /** Kilometres per hour. `speed` on the payload is treated as km/h, which vehicle trackers report. */
  speedKmh: number | null
  headingDeg: number | null
  /** `1` engine started, `0` engine not started. */
  ignition: number | null
  /** `1` moving, `2` rest/park, `3` idle. */
  mod: number | null
}

export type LiveVehicleFix = {
  vehicleId: string
  imei: string | null
  registrationNumber: string | null
  position: VehicleGpsPosition
}

export type LivePositionsStatus = 'connecting' | 'live' | 'error' | 'closed'

export type LivePositionsSnapshot = {
  status: LivePositionsStatus
  error: string | null
  /** False until the stream delivers a data event. Keep-alives do not count. */
  hasReceivedData: boolean
  byVehicleId: ReadonlyMap<string, LiveVehicleFix>
}

export const EMPTY_LIVE_POSITIONS: LivePositionsSnapshot = {
  status: 'closed',
  error: null,
  hasReceivedData: false,
  byVehicleId: new Map(),
}

type Listener = (snapshot: LivePositionsSnapshot) => void

let snapshot: LivePositionsSnapshot = EMPTY_LIVE_POSITIONS
const listeners = new Set<Listener>()
let closeStream: (() => void) | null = null

/** One shared stream for the fleet map. The connection closes when the last subscriber leaves. */
export function subscribeVehicleLivePositions(listener: Listener): () => void {
  listeners.add(listener)
  listener(snapshot)
  ensureStream()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) stopStream()
  }
}

export function reconnectVehicleLivePositions(): void {
  if (listeners.size === 0) return
  closeStream?.()
  closeStream = null
  ensureStream()
}

type ApiRecord = Record<string, unknown>

const LIST_KEYS = [
  'positions',
  'gps_positions',
  'gpsPositions',
  'items',
  'results',
  'records',
  'features',
  'history',
  'track',
  'points',
  'vehicles',
  'live_positions',
  'livePositions',
] as const

const NEST_KEYS = ['data', 'result', 'payload'] as const

const LAT_KEYS = ['latitude', 'lat', 'gps_latitude', 'gpsLatitude']
const LNG_KEYS = ['longitude', 'lng', 'lon', 'long', 'gps_longitude', 'gpsLongitude']
const TIME_KEYS = [
  'recorded_at',
  'recordedAt',
  'timestamp',
  'gps_time',
  'gpsTime',
  'fix_time',
  'fixTime',
  'device_time',
  'deviceTime',
  'positioned_at',
  'positionedAt',
  'created_at',
  'createdAt',
]
const HEADING_KEYS = ['heading', 'course', 'bearing', 'direction', 'angle']

export function canViewFleetGpsMap(role: string): boolean {
  return (FLEET_GPS_ROLES as readonly string[]).includes(role.trim().toLowerCase())
}

export function hasGpsDevice(imei: string | null | undefined): boolean {
  const value = imei?.trim() ?? ''
  return value.length > 0 && value.toLowerCase() !== 'null'
}

export function formatGpsDateTime(value: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatGpsCoordinates(position: VehicleGpsPosition): string {
  return `${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}`
}

export function formatGpsSpeed(speedKmh: number | null): string {
  if (speedKmh == null) return '—'
  const rounded = Math.round(speedKmh * 10) / 10
  return `${rounded} km/h`
}

export function formatGpsHeading(headingDeg: number | null): string {
  if (headingDeg == null) return '—'
  return `${Math.round(headingDeg)}°`
}

/** `1` engine started, `0` engine not started. Unknown values return null. */
export function formatGpsIgnition(ignition: number | null): string | null {
  if (ignition === 1) return 'Engine started'
  if (ignition === 0) return 'Engine not started'
  return null
}

/** `1` moving, `2` rest/park, `3` idle. Unknown values return null. */
export function formatGpsMod(mod: number | null): string | null {
  if (mod === 1) return 'Moving'
  if (mod === 2) return 'Rest/park'
  if (mod === 3) return 'Idle'
  return null
}

/** Engine and movement labels from one fix, joined when both are present. */
export function formatGpsActivity(position: VehicleGpsPosition): string | null {
  const parts = [formatGpsIgnition(position.ignition), formatGpsMod(position.mod)].filter(
    (part): part is string => part != null,
  )
  return parts.length > 0 ? parts.join(' · ') : null
}

/** Normal GET for one vehicle. Not the live-positions event stream. */
export async function fetchVehicleGpsPositions(
  vehicleId: string,
  signal?: AbortSignal,
): Promise<VehicleGpsPosition[]> {
  const id = vehicleId.trim()
  if (!id) throw new Error('Missing vehicle id')
  const payload = await apiGet<unknown>(`/vehicles/${encodeURIComponent(id)}/gps-positions`, {
    signal,
  })
  const records = collectRecords(payload)
  const positions: VehicleGpsPosition[] = []
  for (const record of records) {
    const position = positionFromRecord(record)
    if (position) positions.push(position)
  }
  return orderPositions(positions)
}

function timeValue(value: string | null): number {
  if (!value) return 0
  const time = Date.parse(value)
  return Number.isNaN(time) ? 0 : time
}

/** Oldest first. When the payload has no timestamps, the first record is treated as the newest. */
function orderPositions(positions: VehicleGpsPosition[]): VehicleGpsPosition[] {
  const dated = positions.some((position) => timeValue(position.recordedAt) > 0)
  if (!dated) return [...positions].reverse()
  return [...positions].sort((a, b) => timeValue(a.recordedAt) - timeValue(b.recordedAt))
}

function ensureStream() {
  if (closeStream) return
  publish({ ...snapshot, status: 'connecting', error: null, hasReceivedData: false })
  closeStream = openApiEventSource(
    LIVE_POSITIONS_PATH,
    (message) => {
      if (IGNORED_SSE_EVENTS.has(message.event)) return
      applyLiveMessage(message.data)
    },
    {
      onOpen: () => {
        if (snapshot.status === 'live' && !snapshot.error) return
        publish({ ...snapshot, status: 'live', error: null })
      },
      onError: (message) => {
        publish({ ...snapshot, status: 'error', error: message })
      },
    },
  )
}

function stopStream() {
  closeStream?.()
  closeStream = null
  snapshot = EMPTY_LIVE_POSITIONS
}

function publish(next: LivePositionsSnapshot) {
  snapshot = next
  for (const listener of listeners) listener(next)
}

function applyLiveMessage(data: string) {
  let payload: unknown
  try {
    payload = JSON.parse(data) as unknown
  } catch {
    return
  }
  const fixes = parseLiveVehicleFixes(payload)
  if (fixes.length === 0) {
    if (snapshot.hasReceivedData && snapshot.status === 'live' && !snapshot.error) return
    publish({ ...snapshot, status: 'live', error: null, hasReceivedData: true })
    return
  }

  const next = new Map(snapshot.byVehicleId)
  let changed = false
  for (const fix of fixes) {
    const previous = next.get(fix.vehicleId)
    if (previous && sameFix(previous, fix)) continue
    next.set(fix.vehicleId, fix)
    changed = true
  }
  if (!changed && snapshot.status === 'live' && snapshot.hasReceivedData) return
  publish({ status: 'live', error: null, hasReceivedData: true, byVehicleId: next })
}

function sameFix(previous: LiveVehicleFix, next: LiveVehicleFix): boolean {
  return (
    previous.imei === next.imei &&
    previous.registrationNumber === next.registrationNumber &&
    previous.position.latitude === next.position.latitude &&
    previous.position.longitude === next.position.longitude &&
    previous.position.recordedAt === next.position.recordedAt &&
    previous.position.speedKmh === next.position.speedKmh &&
    previous.position.headingDeg === next.position.headingDeg &&
    previous.position.ignition === next.position.ignition &&
    previous.position.mod === next.position.mod
  )
}

export function parseLiveVehicleFixes(payload: unknown): LiveVehicleFix[] {
  const fixes: LiveVehicleFix[] = []
  for (const record of collectRecords(payload)) {
    const position = positionFromRecord(record)
    if (!position) continue
    const source = mergedPositionRecord(record)
    const vehicleId = readString(source, ['vehicle_id', 'vehicleId', 'vehicle_uuid', 'vehicleUuid'])
    const imei = readString(source, ['gps_device_imei', 'gpsDeviceImei', 'imei'])
    const key = vehicleId || (imei ? `imei:${imei}` : '')
    if (!key) continue
    fixes.push({
      vehicleId: key,
      imei,
      registrationNumber: readString(source, [
        'registration_number',
        'registrationNumber',
        'vehicle_number',
        'vehicleNumber',
        'plate_number',
        'plateNumber',
      ]),
      position,
    })
  }
  return fixes
}

function readString(record: ApiRecord, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return null
}

function isRecord(value: unknown): value is ApiRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function readNumber(record: ApiRecord, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return null
}

function readTimestamp(record: ApiRecord): string | null {
  for (const key of TIME_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      const milliseconds = value > 1_000_000_000_000 ? value : value * 1000
      const date = new Date(milliseconds)
      if (!Number.isNaN(date.getTime())) return date.toISOString()
    }
  }
  return null
}

function readSpeedKmh(record: ApiRecord): number | null {
  const kilometres = readNumber(record, ['speed_kmh', 'speedKmh', 'speed_km_h'])
  if (kilometres != null) return kilometres
  const metresPerSecond = readNumber(record, ['speed_mps', 'speedMps'])
  if (metresPerSecond != null) return metresPerSecond * 3.6
  return readNumber(record, ['speed'])
}

function mergedPositionRecord(record: ApiRecord): ApiRecord {
  const properties = isRecord(record.properties) ? record.properties : {}
  const location = isRecord(record.location) ? record.location : {}
  const coordinates =
    isRecord(record.coordinates) && !Array.isArray(record.coordinates) ? record.coordinates : {}
  const position = isRecord(record.position) ? record.position : {}
  const gps = isRecord(record.gps) ? record.gps : {}
  return { ...properties, ...gps, ...location, ...coordinates, ...position, ...record }
}

function readLatLng(record: ApiRecord): { latitude: number; longitude: number } | null {
  const source = mergedPositionRecord(record)
  let latitude = readNumber(source, LAT_KEYS)
  let longitude = readNumber(source, LNG_KEYS)

  const geometry = isRecord(record.geometry)
    ? record.geometry
    : isRecord(source.geometry)
      ? source.geometry
      : null
  const coords = geometry && Array.isArray(geometry.coordinates) ? geometry.coordinates : null
  if ((latitude == null || longitude == null) && coords && coords.length >= 2) {
    const lng = typeof coords[0] === 'number' ? coords[0] : Number(coords[0])
    const lat = typeof coords[1] === 'number' ? coords[1] : Number(coords[1])
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      latitude = lat
      longitude = lng
    }
  }

  if (latitude == null || longitude == null) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  if (latitude === 0 && longitude === 0) return null
  return { latitude, longitude }
}

/** One GPS fix from a vehicle `last_position` object or a live-stream record. */
export function readGpsPosition(value: unknown): VehicleGpsPosition | null {
  if (Array.isArray(value)) {
    for (let index = value.length - 1; index >= 0; index -= 1) {
      const position = readGpsPosition(value[index])
      if (position) return position
    }
    return null
  }
  if (!isRecord(value)) return null
  return positionFromRecord(value)
}

function positionFromRecord(record: ApiRecord): VehicleGpsPosition | null {
  const coords = readLatLng(record)
  if (!coords) return null
  const source = mergedPositionRecord(record)
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    recordedAt: readTimestamp(source),
    speedKmh: readSpeedKmh(source),
    headingDeg: readNumber(source, HEADING_KEYS),
    ignition: readNumber(source, ['ignition']),
    mod: readNumber(source, ['mod']),
  }
}

function collectRecords(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload)) return payload.filter(isRecord)
  if (!isRecord(payload)) return []

  if (payload.type === 'FeatureCollection' && Array.isArray(payload.features)) {
    return payload.features.filter(isRecord)
  }

  for (const key of LIST_KEYS) {
    const value = payload[key]
    if (!Array.isArray(value)) continue
    const records = value.filter(isRecord)
    if (records.length > 0) return records
  }

  for (const key of NEST_KEYS) {
    const value = payload[key]
    if (Array.isArray(value)) {
      const records = value.filter(isRecord)
      if (records.length > 0) return records
      continue
    }
    if (isRecord(value)) {
      const nested = collectRecords(value)
      if (nested.length > 0) return nested
    }
  }

  return readLatLng(payload) ? [payload] : []
}
