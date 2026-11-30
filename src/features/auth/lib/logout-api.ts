import { apiPost } from '@/services/apiClient'

export type LogoutPayload = {
  refresh_token: string
}

export type LogoutResponse = {
  message?: string
  [key: string]: unknown
}

export function requestLogout(payload: LogoutPayload) {
  return apiPost<LogoutResponse, LogoutPayload>('/auth/logout', {
    refresh_token: payload.refresh_token,
  })
}
