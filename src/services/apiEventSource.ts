// Authenticated Server-Sent Events.
// The browser EventSource constructor cannot send Authorization, and this API uses a bearer token.
// This client speaks the same SSE framing (event, data, id, retry) over fetch.
import { extractApiErrorMessageFromPayload } from '@/shared/lib/api-error'

import { resolveApiUrl, tryRefreshAccessToken } from '@/services/apiClient'

const DEFAULT_RETRY_MS = 3_000

export type ApiSseMessage = {
  event: string
  data: string
  id: string | null
}

type OpenApiEventSourceOptions = {
  onOpen?: () => void
  onError?: (message: string) => void
}

/** Opens `path` as an SSE stream and returns a close function. Reconnects until closed. */
export function openApiEventSource(
  path: string,
  onMessage: (message: ApiSseMessage) => void,
  options?: OpenApiEventSourceOptions,
): () => void {
  let closed = false
  let generation = 0
  let retryMs = DEFAULT_RETRY_MS
  let lastEventId: string | null = null
  let attemptedRefresh = false
  let controller: AbortController | null = null
  let retryTimer: number | null = null

  const clearRetry = () => {
    if (retryTimer == null) return
    window.clearTimeout(retryTimer)
    retryTimer = null
  }

  const schedule = () => {
    if (closed) return
    clearRetry()
    retryTimer = window.setTimeout(() => {
      retryTimer = null
      attemptedRefresh = false
      void connect()
    }, retryMs)
  }

  const connect = async () => {
    if (closed) return
    const current = ++generation
    controller?.abort()
    controller = new AbortController()

    const headers = new Headers()
    headers.set('Accept', 'text/event-stream')
    headers.set('ngrok-skip-browser-warning', 'true')
    const token = localStorage.getItem('fms-access-token')
    if (token) headers.set('Authorization', `Bearer ${token}`)
    if (lastEventId) headers.set('Last-Event-ID', lastEventId)

    try {
      const response = await fetch(resolveApiUrl(path), {
        method: 'GET',
        headers,
        signal: controller.signal,
        cache: 'no-store',
      })
      if (closed || current !== generation) return

      if (response.status === 401 && !attemptedRefresh) {
        attemptedRefresh = true
        await response.body?.cancel()
        const refreshed = await tryRefreshAccessToken()
        if (closed || current !== generation) return
        if (refreshed) {
          void connect()
          return
        }
      }

      if (!response.ok || !response.body) {
        const message = await readErrorMessage(response)
        if (closed || current !== generation) return
        options?.onError?.(message)
        schedule()
        return
      }

      attemptedRefresh = false
      options?.onOpen?.()
      await readSseStream(response.body, (block) => {
        const parsed = parseSseBlock(block)
        if (!parsed) return
        if (parsed.id) lastEventId = parsed.id
        if (parsed.retryMs != null) retryMs = parsed.retryMs
        if (!parsed.data) return
        onMessage(parsed)
      })
      if (!closed && current === generation) schedule()
    } catch (error) {
      if (closed || current !== generation || isAbortError(error)) return
      options?.onError?.(error instanceof Error ? error.message : 'Live connection failed')
      schedule()
    }
  }

  void connect()

  return () => {
    closed = true
    generation += 1
    clearRetry()
    controller?.abort()
    controller = null
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text()
    if (!text.trim()) return `Live positions failed (${response.status})`
    try {
      const payload = JSON.parse(text) as unknown
      return (
        extractApiErrorMessageFromPayload(payload, response.status) ??
        `Live positions failed (${response.status})`
      )
    } catch {
      return text.trim().slice(0, 180)
    }
  } catch {
    return `Live positions failed (${response.status})`
  }
}

async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onBlock: (block: string) => void,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        buffer += decoder.decode()
        buffer = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        if (buffer.trim()) onBlock(buffer)
        break
      }
      buffer += decoder.decode(value, { stream: true })
      buffer = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        if (block.trim()) onBlock(block)
        boundary = buffer.indexOf('\n\n')
      }
    }
  } finally {
    reader.releaseLock()
  }
}

function parseSseBlock(block: string): (ApiSseMessage & { retryMs: number | null }) | null {
  let event = 'message'
  const data: string[] = []
  let id: string | null = null
  let retryMs: number | null = null

  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue
    const separator = line.indexOf(':')
    const field = separator === -1 ? line : line.slice(0, separator)
    const rawValue = separator === -1 ? '' : line.slice(separator + 1)
    const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue
    if (field === 'event') event = value || 'message'
    else if (field === 'data') data.push(value)
    else if (field === 'id' && !value.includes('\0')) id = value
    else if (field === 'retry') {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed >= 0) retryMs = parsed
    }
  }

  if (data.length === 0 && !id && retryMs == null) return null
  return { event, data: data.join('\n'), id, retryMs }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}
