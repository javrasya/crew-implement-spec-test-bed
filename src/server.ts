import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createEventStore, EventValidationError } from './events.ts'
import { InvalidJsonError, readJsonBody, sendError, sendJson } from './http.ts'

export interface CreateServerOptions {
  /** Clock function returning epoch milliseconds; defaults to Date.now. */
  now?: () => number
}

export function createServer(options: CreateServerOptions = {}): Server {
  const now = options.now ?? Date.now

  const events = createEventStore()

  return http.createServer((req: IncomingMessage, res: ServerResponse) => {
    void handleRequest(req, res, now, events).catch((err: unknown) => {
      if (err instanceof InvalidJsonError) {
        sendError(res, 400, 'invalid_json', err.message)
        return
      }
      if (err instanceof EventValidationError) {
        sendError(res, 400, 'validation_failed', err.message, err.field)
        return
      }
      const message = err instanceof Error ? err.message : 'Unexpected server error'
      if (!res.headersSent) {
        sendJson(res, 500, { error: { code: 'internal_error', message } })
      }
    })
  })
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  now: () => number,
  events: ReturnType<typeof createEventStore>,
): Promise<void> {
  const method = req.method ?? 'GET'
  const url = new URL(req.url ?? '/', 'http://localhost')

  if (method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { status: 'ok' })
    return
  }

  if (method === 'POST' && url.pathname === '/events') {
    const body = await readJsonBody(req)
    if (!isJsonObject(body)) throw new InvalidJsonError('Request body must be a JSON object')
    sendJson(res, 201, events.create(body, now()))
    return
  }

  const eventRoute = method === 'GET' && /^\/events\/([^/]+)$/u.exec(url.pathname)
  if (eventRoute) {
    const event = events.get(eventRoute[1])
    if (event) {
      sendJson(res, 200, event)
    } else {
      sendError(res, 404, 'not_found', 'Event not found')
    }
    return
  }

  sendError(res, 404, 'not_found', `Route not found: ${method} ${url.pathname}`)
}

function isJsonObject(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body)
}
