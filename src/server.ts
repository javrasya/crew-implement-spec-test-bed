import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { sendError, sendJson } from './http.ts'

export interface CreateServerOptions {
  /** Clock function returning epoch milliseconds; defaults to Date.now. */
  now?: () => number
}

export function createServer(options: CreateServerOptions = {}): Server {
  const now = options.now ?? Date.now

  return http.createServer((req: IncomingMessage, res: ServerResponse) => {
    void handleRequest(req, res, now).catch((err: unknown) => {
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
  _now: () => number,
): Promise<void> {
  const method = req.method ?? 'GET'
  const url = new URL(req.url ?? '/', 'http://localhost')

  if (method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { status: 'ok' })
    return
  }

  sendError(res, 404, 'not_found', `Route not found: ${method} ${url.pathname}`)
}
