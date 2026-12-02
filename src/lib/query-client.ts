// Configures the shared React Query client defaults.
import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
})

/** Drop every cached query so the next signed-in user cannot see the previous user's lists. */
export function clearAppQueryCache() {
  void queryClient.cancelQueries()
  queryClient.clear()
}

const LOGOUT_NOTICE_KEY = 'fms-logout-notice'

export function rememberLogoutNotice(message: string) {
  sessionStorage.setItem(LOGOUT_NOTICE_KEY, message)
}

export function consumeLogoutNotice(): string | null {
  const message = sessionStorage.getItem(LOGOUT_NOTICE_KEY)
  if (!message) return null
  sessionStorage.removeItem(LOGOUT_NOTICE_KEY)
  return message
}
