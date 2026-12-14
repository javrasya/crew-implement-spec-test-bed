import type { AddressInfo } from 'node:net'
import type { TestContext } from 'node:test'
import { type CreateServerOptions, createServer } from '../src/server.ts'

export interface TestServer {
  baseUrl: string
  close: () => Promise<void>
}

export async function startEvents(t: TestContext, now: () => number): Promise<string> {
  const server = await startTestServer({ now })
  t.after(() => server.close())
  return `${server.baseUrl}/events`
}

export function postRaw(url: string, body?: string) {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
}

export function postJson(url: string, body: unknown) {
  return postRaw(url, JSON.stringify(body))
}

export async function startTestServer(options: CreateServerOptions = {}): Promise<TestServer> {
  const server = createServer(options)
  const ports = (process.env.CREW_PORTS || '0').split(',').flatMap((range) => {
    const [first, last = first] = range.split('-').map(Number)
    return Array.from({ length: last - first + 1 }, (_, index) => first + index)
  })
  for (const [index, port] of ports.entries()) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', () => {
          server.off('error', reject)
          resolve()
        })
      })
      break
    } catch (error) {
      if (
        index === ports.length - 1 ||
        !(error instanceof Error && 'code' in error && error.code === 'EADDRINUSE')
      ) {
        throw error
      }
    }
  }

  const address = server.address() as AddressInfo
  const baseUrl = `http://127.0.0.1:${address.port}`

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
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
