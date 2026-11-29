import assert from 'node:assert/strict'
import test from 'node:test'
import { startTestServer } from './helpers.ts'

test('GET /health returns 200 ok', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const res = await fetch(`${server.baseUrl}/health`)
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { status: 'ok' })
})

test('unknown route returns 404 not_found error envelope', async (t) => {
  const server = await startTestServer()
  t.after(() => server.close())

  const res = await fetch(`${server.baseUrl}/does-not-exist`)
  assert.equal(res.status, 404)
  assert.deepEqual(await res.json(), {
    error: {
      code: 'not_found',
      message: 'Route not found: GET /does-not-exist',
    },
  })
})
