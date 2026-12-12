import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { EventStore, validateCreateEventInput } from './events.ts'
import {
  HttpError,
  InvalidJsonError,
  readJsonObject,
  sendError,
  sendJson,
  sendNoContent,
} from './http.ts'
import { validateCreateRsvpInput } from './rsvps.ts'

export interface CreateServerOptions {
  /** Clock function returning epoch milliseconds; defaults to Date.now. */
  now?: () => number
}

interface ServerContext {
  now: () => number
  events: EventStore
}

export function createServer(options: CreateServerOptions = {}): Server {
  const ctx: ServerContext = {
    now: options.now ?? Date.now,
    events: new EventStore(),
  }

  return http.createServer((req: IncomingMessage, res: ServerResponse) => {
    void handleRequest(req, res, ctx).catch((err: unknown) => {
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
  ctx: ServerContext,
): Promise<void> {
  const method = req.method ?? 'GET'
  const url = new URL(req.url ?? '/', 'http://localhost')

  try {
    if (method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { status: 'ok' })
      return
    }

    if (method === 'POST' && url.pathname === '/events') {
      const body = await readJsonObject(req)
      const input = validateCreateEventInput(body, ctx.now())
      const event = ctx.events.create(input)
      sendJson(res, 201, event)
      return
    }

    if (method === 'POST') {
      const rsvpMatch = /^\/events\/([^/]+)\/rsvps$/.exec(url.pathname)
      if (rsvpMatch) {
        const body = await readJsonObject(req)
        let eventId: string
        try {
          eventId = decodeURIComponent(rsvpMatch[1])
        } catch {
          throw new HttpError(404, 'not_found', `Event not found: ${rsvpMatch[1]}`)
        }
        if (!ctx.events.has(eventId)) {
          throw new HttpError(404, 'not_found', `Event not found: ${eventId}`)
        }
        const input = validateCreateRsvpInput(body)
        const rsvp = ctx.events.createRsvp(eventId, input, ctx.now())
        sendJson(res, 201, rsvp)
        return
      }
    }

    if (method === 'DELETE') {
      const cancelRsvpMatch = /^\/events\/([^/]+)\/rsvps\/([^/]+)$/.exec(url.pathname)
      if (cancelRsvpMatch) {
        let eventId: string
        let rsvpId: string
        try {
          eventId = decodeURIComponent(cancelRsvpMatch[1])
          rsvpId = decodeURIComponent(cancelRsvpMatch[2])
        } catch {
          throw new HttpError(404, 'not_found', `RSVP not found: ${cancelRsvpMatch[2]}`)
        }
        ctx.events.cancelRsvp(eventId, rsvpId, ctx.now())
        sendNoContent(res)
        return
      }
    }

    if (method === 'GET') {
      const rsvpsMatch = /^\/events\/([^/]+)\/rsvps$/.exec(url.pathname)
      if (rsvpsMatch) {
        let eventId: string
        try {
          eventId = decodeURIComponent(rsvpsMatch[1])
        } catch {
          throw new HttpError(404, 'not_found', `Event not found: ${rsvpsMatch[1]}`)
        }
        const rsvps = ctx.events.listRsvps(eventId)
        if (!rsvps) {
          throw new HttpError(404, 'not_found', `Event not found: ${eventId}`)
        }
        sendJson(res, 200, rsvps)
        return
      }

      const eventMatch = /^\/events\/([^/]+)$/.exec(url.pathname)
      if (eventMatch) {
        let id: string
        try {
          id = decodeURIComponent(eventMatch[1])
        } catch {
          throw new HttpError(404, 'not_found', `Event not found: ${eventMatch[1]}`)
        }
        const event = ctx.events.get(id)
        if (!event) {
          throw new HttpError(404, 'not_found', `Event not found: ${id}`)
        }
        sendJson(res, 200, event)
        return
      }
    }

    sendError(res, 404, 'not_found', `Route not found: ${method} ${url.pathname}`)
  } catch (err: unknown) {
    if (err instanceof InvalidJsonError) {
      sendError(res, 400, 'invalid_json', err.message)
      return
    }
    if (err instanceof HttpError) {
      sendError(res, err.status, err.code, err.message, err.field)
      return
    }
    throw err
  }
}
