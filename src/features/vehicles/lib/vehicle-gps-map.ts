import { divIcon, type DivIcon, type LatLngExpression } from 'leaflet'

/** Official public OpenStreetMap tile server. The map must keep the copyright attribution. */
export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

export const OSM_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

/** Used until at least one GPS fix is available. */
export const BHUTAN_MAP_CENTER: LatLngExpression = [27.5142, 90.4336]

export const GPS_PIN_COLOR = '#1d4ed8'
export const GPS_PIN_SELECTED_COLOR = '#0f8e5c'

const pinCache = new Map<string, DivIcon>()

function carMarkup(color: string): string {
  const fill = /^#[0-9a-fA-F]{6}$/.test(color) ? color : GPS_PIN_COLOR
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="52" viewBox="0 0 48 52" aria-hidden="true"><ellipse cx="24" cy="46.5" rx="10" ry="2.6" fill="#0f172a" opacity="0.22"/><circle cx="24" cy="22" r="17" fill="${fill}" stroke="#ffffff" stroke-width="3"/><path fill="#ffffff" d="M16.4 13.5h8.4c1.6 0 3 .9 3.7 2.3l1.4 2.7H13.6l1.2-2.5c.6-1.4 2-2.5 3.6-2.5z"/><path fill="#ffffff" d="M11 19h26c1.2 0 2.2 1 2.2 2.2v2.3c0 .8-.6 1.4-1.4 1.4H10.2c-.8 0-1.4-.6-1.4-1.4v-2.3c0-1.2 1-2.2 2.2-2.2z"/><path fill="${fill}" opacity="0.28" d="M17.1 14.6h6.8c.8 0 1.5.4 1.9 1.1l.8 1.6H15.2l.6-1.5c.3-.7 1-1.2 1.7-1.2z"/><rect x="35.1" y="20" width="2.1" height="2.2" rx="0.5" fill="#fde68a"/><circle cx="16.4" cy="25.4" r="2.7" fill="#111827"/><circle cx="32.2" cy="25.4" r="2.7" fill="#111827"/><circle cx="16.4" cy="25.4" r="1" fill="#e5e7eb"/><circle cx="32.2" cy="25.4" r="1" fill="#e5e7eb"/></svg>`
}

export function vehiclePinIcon(color: string): DivIcon {
  const cached = pinCache.get(color)
  if (cached) return cached
  const icon = divIcon({
    className: 'fms-gps-pin',
    html: carMarkup(color),
    iconSize: [48, 52],
    iconAnchor: [24, 22],
    popupAnchor: [0, -20],
  })
  pinCache.set(color, icon)
  return icon
}
