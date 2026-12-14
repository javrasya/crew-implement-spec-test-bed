import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createEventStore, RsvpConflictError, ValidationError } from './events.ts'
import { InvalidJsonError, readJsonBody, sendError, sendJson, sendNoContent } from './http.ts'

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
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_failed', err.message, err.field)
        return
      }
      if (err instanceof RsvpConflictError) {
        sendError(res, 409, 'conflict', err.message)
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
    const body = await readJsonObject(req)
    sendJson(res, 201, events.create(body, now()))
    return
  }

  const rsvpRoute = method === 'POST' && /^\/events\/([^/]+)\/rsvps$/u.exec(url.pathname)
  if (rsvpRoute) {
    const body = await readJsonObject(req)
    const rsvp = events.register(rsvpRoute[1], body, now())
    if (rsvp) {
      sendJson(res, 201, rsvp)
    } else {
      sendError(res, 404, 'not_found', 'Event not found')
    }
    return
  }

  const cancelRoute =
    method === 'DELETE' && /^\/events\/([^/]+)\/rsvps\/([^/]+)$/u.exec(url.pathname)
  if (cancelRoute) {
    if (events.cancelConfirmed(cancelRoute[1], cancelRoute[2], now())) {
      sendNoContent(res)
    } else {
      sendError(res, 404, 'not_found', 'Confirmed RSVP not found for this Event')
    }
    return
  }

  const rsvpListRoute = method === 'GET' && /^\/events\/([^/]+)\/rsvps$/u.exec(url.pathname)
  if (rsvpListRoute) {
    const rsvps = events.listRsvps(rsvpListRoute[1])
    if (rsvps) {
      sendJson(res, 200, rsvps)
    } else {
      sendError(res, 404, 'not_found', 'Event not found')
    }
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

async function readJsonObject(req: IncomingMessage): Promise<Record<string, unknown>> {
  const body = await readJsonBody(req)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new InvalidJsonError('Request body must be a JSON object')
  }
  return body as Record<string, unknown>
}
