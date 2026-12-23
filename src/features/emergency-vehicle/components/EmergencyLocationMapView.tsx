import { Marker, Popup } from 'react-leaflet'

import {
  emergencyLocationPinIcon,
  FollowMapCenter,
} from '@/features/emergency-vehicle/components/EmergencyLocationMapPicker'
import { GpsMapFrame } from '@/features/vehicles/components/gps/GpsMapChrome'
import { OsmMap } from '@/features/vehicles/components/gps/OsmMap'
import { cn } from '@/lib/utils'

type EmergencyLocationMapViewProps = {
  latitude: number
  longitude: number
  label?: string
  className?: string
}

/** Read-only OpenStreetMap with a marker at the given coordinates. */
export function EmergencyLocationMapView({
  latitude,
  longitude,
  label,
  className,
}: EmergencyLocationMapViewProps) {
  const position: [number, number] = [latitude, longitude]

  return (
    <div className={cn('space-y-2', className)}>
      <GpsMapFrame className="h-[360px]">
        <OsmMap center={position} zoom={16}>
          <FollowMapCenter center={position} zoom={16} />
          <Marker position={position} icon={emergencyLocationPinIcon}>
            {label ? <Popup>{label}</Popup> : null}
          </Marker>
        </OsmMap>
      </GpsMapFrame>
      <p className="text-xs text-[var(--fms-text-subheading)]">
        {latitude.toFixed(5)}, {longitude.toFixed(5)}
        {label ? ` · ${label}` : ''}
      </p>
    </div>
  )
}
