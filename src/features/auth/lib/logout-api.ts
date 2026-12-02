import { apiPost } from '@/services/apiClient'

export type LogoutResponse = {
  message?: string
  [key: string]: unknown
}

/** POST /auth/logout. The session is the bearer token; no refresh token is sent. */
export function requestLogout() {
  return apiPost<LogoutResponse, Record<string, never>>('/auth/logout', {})
}
