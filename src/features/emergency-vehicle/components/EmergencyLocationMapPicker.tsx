import { divIcon, type DivIcon, type LatLngExpression } from 'leaflet'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Marker, useMap, useMapEvents } from 'react-leaflet'

import { GpsMapFrame } from '@/features/vehicles/components/gps/GpsMapChrome'
import { OsmMap } from '@/features/vehicles/components/gps/OsmMap'
import { cn } from '@/lib/utils'

/** Fallback map center (Thimphu) when geolocation is unavailable. */
const DEFAULT_CENTER = { lat: 27.4728, lng: 89.6393 }
const PICK_ZOOM = 15
const PIN_ZOOM = 16

export const emergencyLocationPinIcon: DivIcon = divIcon({
  className: 'fms-gps-pin',
  html: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="42" viewBox="0 0 32 42" aria-hidden="true"><path fill="#1d4ed8" stroke="#ffffff" stroke-width="2" d="M16 1.8C8.6 1.8 2.6 7.6 2.6 14.8 2.6 24 16 40.2 16 40.2S29.4 24 29.4 14.8C29.4 7.6 23.4 1.8 16 1.8z"/><circle cx="16" cy="14.6" r="5" fill="#ffffff"/></svg>',
  iconSize: [32, 42],
  iconAnchor: [16, 40],
  popupAnchor: [0, -36],
})

type EmergencyLocationMapPickerProps = {
  address: string
  latitude: number | null
  longitude: number | null
  /** When false, pin drops only update coordinates (location text stays free). Default false. */
  syncAddress?: boolean
  onChange: (next: {
    address: string
    latitude: number | null
    longitude: number | null
  }) => void
  className?: string
}

function formatLatLng(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`
}

function toLatLng(lat: number, lng: number): LatLngExpression {
  return [lat, lng]
}

export function FollowMapCenter({ center, zoom }: { center: LatLngExpression; zoom: number }) {
  const map = useMap()
  const last = useRef('')
  useEffect(() => {
    const key = `${Array.isArray(center) ? center.join(',') : String(center)}:${zoom}`
    if (last.current === key) return
    last.current = key
    map.setView(center, zoom)
  }, [center, map, zoom])
  return null
}

function MapClickCapture({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(event) {
      onPick(event.latlng.lat, event.latlng.lng)
    },
  })
  return null
}

export function EmergencyLocationMapPicker({
  address,
  latitude,
  longitude,
  syncAddress = false,
  onChange,
  className,
}: EmergencyLocationMapPickerProps) {
  const hasUserPinRef = useRef(latitude != null && longitude != null)
  const [mapCenter, setMapCenter] = useState(
    latitude != null && longitude != null ? { lat: latitude, lng: longitude } : DEFAULT_CENTER,
  )
  const addressRef = useRef(address)
  addressRef.current = address

  useEffect(() => {
    if (latitude != null && longitude != null) {
      hasUserPinRef.current = true
      setMapCenter({ lat: latitude, lng: longitude })
    }
  }, [latitude, longitude])

  useEffect(() => {
    if (hasUserPinRef.current || !navigator.geolocation) return

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (hasUserPinRef.current) return
        setMapCenter({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        })
      },
      () => {
        // Keep DEFAULT_CENTER when permission is denied or location is unavailable.
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }, [])

  const applyPin = useCallback(
    (lat: number, lng: number) => {
      hasUserPinRef.current = true
      const typed = addressRef.current
      onChange({
        address: syncAddress ? typed.trim() || formatLatLng(lat, lng) : typed,
        latitude: lat,
        longitude: lng,
      })
    },
    [onChange, syncAddress],
  )

  const handleMapClick = useCallback(
    (lat: number, lng: number) => {
      setMapCenter({ lat, lng })
      applyPin(lat, lng)
    },
    [applyPin],
  )

  const markerPosition =
    latitude != null && longitude != null ? { lat: latitude, lng: longitude } : null
  const viewCenter = toLatLng(mapCenter.lat, mapCenter.lng)
  const viewZoom = markerPosition ? PIN_ZOOM : PICK_ZOOM

  return (
    <div className={cn('space-y-2', className)}>
      <GpsMapFrame className="h-[320px]">
        <OsmMap center={viewCenter} zoom={viewZoom}>
          <FollowMapCenter center={viewCenter} zoom={viewZoom} />
          <MapClickCapture onPick={handleMapClick} />
          {markerPosition ? (
            <Marker
              position={toLatLng(markerPosition.lat, markerPosition.lng)}
              icon={emergencyLocationPinIcon}
            />
          ) : null}
        </OsmMap>
      </GpsMapFrame>

      <p className="text-xs text-[var(--fms-text-subheading)]">
        {markerPosition
          ? `Selected: ${formatLatLng(markerPosition.lat, markerPosition.lng)}. Click the map to move the pin.`
          : 'Click the map to set latitude and longitude.'}
      </p>
    </div>
  )
}
