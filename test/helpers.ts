import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import type { EventView } from '../src/events.ts'
import { type CreateServerOptions, createServer } from '../src/server.ts'

export const DEFAULT_NOW = '2026-01-01T12:00:00.000Z'
export const DEFAULT_EVENT_STARTS_AT = '2026-05-01T12:00:00Z'

export interface TestServer {
  baseUrl: string
  close: () => Promise<void>
}

export interface TestClock {
  now: () => number
  set: (time: string | number) => void
  advanceMs: (ms: number) => void
}

export interface JsonResponse<T = unknown> {
  status: number
  headers: Headers
  body: T
  raw: string
}

export function createClock(initial: string | number = DEFAULT_NOW): TestClock {
  let current = typeof initial === 'number' ? initial : Date.parse(initial)
  return {
    now: () => current,
    set: (time) => {
      current = typeof time === 'number' ? time : Date.parse(time)
    },
    advanceMs: (ms) => {
      current += ms
    },
  }
}

export async function startTestServer(options: CreateServerOptions = {}): Promise<TestServer> {
  const server = createServer(options)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address() as AddressInfo
  const baseUrl = `http://127.0.0.1:${address.port}`

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeIdleConnections()
        server.close((err) => {
          if (err) {
            reject(err)
          } else {
            resolve()
          }
        })
      }),
  }
}

export async function requestRaw<T = unknown>(
  baseUrl: string,
  method: string,
  path: string,
  rawBody?: string,
  headers?: Record<string, string>,
): Promise<JsonResponse<T>> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: rawBody,
  })
  const raw = await res.text()
  let body: unknown = undefined
  if (raw.length > 0) {
    try {
      body = JSON.parse(raw) as unknown
    } catch {
      body = raw
    }
  }
  return {
    status: res.status,
    headers: res.headers,
    body: body as T,
    raw,
  }
}

export async function requestJson<T = unknown>(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse<T>> {
  return requestRaw<T>(
    baseUrl,
    method,
    path,
    body === undefined ? undefined : JSON.stringify(body),
    body === undefined ? undefined : { 'content-type': 'application/json' },
  )
}

export async function createEvent(
  baseUrl: string,
  overrides: Partial<{ title: string; capacity: number; startsAt: string }> = {},
): Promise<EventView> {
  const res = await requestJson<EventView>(baseUrl, 'POST', '/events', {
    title: overrides.title ?? 'Design Review',
    capacity: overrides.capacity ?? 10,
    startsAt: overrides.startsAt ?? DEFAULT_EVENT_STARTS_AT,
  })
  assert.equal(res.status, 201)
  return res.body
}
