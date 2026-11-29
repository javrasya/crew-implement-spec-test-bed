import type { AddressInfo } from 'node:net'
import { type CreateServerOptions, createServer } from '../src/server.ts'

export interface TestServer {
  baseUrl: string
  close: () => Promise<void>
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
