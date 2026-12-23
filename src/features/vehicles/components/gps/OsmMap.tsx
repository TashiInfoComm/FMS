import { latLngBounds, type LatLngExpression, type Map as LeafletMap } from 'leaflet'
import { useEffect, useRef, type ReactNode } from 'react'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

import {
  BHUTAN_MAP_CENTER,
  OSM_TILE_ATTRIBUTION,
  OSM_TILE_URL,
} from '@/features/vehicles/lib/vehicle-gps-map'
import { cn } from '@/lib/utils'

type OsmMapProps = {
  children?: ReactNode
  className?: string
  center?: LatLngExpression
  zoom?: number
}

/** Shared OpenStreetMap canvas. Callers add markers as children. */
export function OsmMap({
  children,
  className,
  center = BHUTAN_MAP_CENTER,
  zoom = 7,
}: OsmMapProps) {
  return (
    <MapContainer
      center={center}
      zoom={zoom}
      minZoom={3}
      maxZoom={19}
      scrollWheelZoom
      className={cn('fms-osm-map', className)}
      style={{ height: '100%', width: '100%' }}
    >
      <TileLayer attribution={OSM_TILE_ATTRIBUTION} maxZoom={19} url={OSM_TILE_URL} />
      <InvalidateMapSize />
      {children}
    </MapContainer>
  )
}

function InvalidateMapSize() {
  const map = useMap()
  useEffect(() => {
    const refresh = () => map.invalidateSize()
    const frame = window.requestAnimationFrame(refresh)
    const timer = window.setTimeout(refresh, 250)
    window.addEventListener('resize', refresh)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('resize', refresh)
    }
  }, [map])
  return null
}

export function MapBridge({ onMap }: { onMap: (map: LeafletMap) => void }) {
  const map = useMap()
  useEffect(() => {
    onMap(map)
  }, [map, onMap])
  return null
}

/** Fits the first time positions arrive, then leaves the user's pan and zoom alone. */
export function FitMapOnce({ positions }: { positions: LatLngExpression[] }) {
  const map = useMap()
  const fitted = useRef(false)
  useEffect(() => {
    if (fitted.current || positions.length === 0) return
    fitted.current = true
    if (positions.length === 1) {
      map.setView(positions[0], 16)
      return
    }
    map.fitBounds(latLngBounds(positions), { padding: [36, 36], maxZoom: 16 })
  }, [map, positions])
  return null
}

export function FlyToSelected({
  nonce,
  position,
}: {
  nonce: number
  position: LatLngExpression | null
}) {
  const map = useMap()
  const seen = useRef(0)
  useEffect(() => {
    if (nonce === 0 || nonce === seen.current) return
    seen.current = nonce
    if (!position) return
    map.flyTo(position, 15, { duration: 0.45 })
  }, [map, nonce, position])
  return null
}
