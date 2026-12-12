import assert from 'node:assert/strict'
import test from 'node:test'
import type { EventView } from '../src/events.ts'
import type { ApiErrorBody } from '../src/http.ts'
import { createClock, requestJson, requestRaw, startTestServer } from './helpers.ts'

const FIXED_NOW = '2026-01-01T12:00:00.000Z'
const FUTURE_STARTS_AT = '2026-05-01T12:00:00Z'

test('POST /events creates an event with trimmed title and initial capacity counts', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const res = await requestJson<EventView>(server.baseUrl, 'POST', '/events', {
    title: '  Design Review  ',
    capacity: 25,
    startsAt: FUTURE_STARTS_AT,
  })

  assert.equal(res.status, 201)
  assert.equal(typeof res.body.id, 'string')
  assert.ok(res.body.id.length > 0)
  assert.deepEqual(res.body, {
    id: res.body.id,
    title: 'Design Review',
    capacity: 25,
    startsAt: FUTURE_STARTS_AT,
    confirmedCount: 0,
    waitlistCount: 0,
    spotsLeft: 25,
  })
})

test('POST /events accepts title and capacity boundary values', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const minRes = await requestJson<EventView>(server.baseUrl, 'POST', '/events', {
    title: 'abc',
    capacity: 1,
    startsAt: FUTURE_STARTS_AT,
  })
  assert.equal(minRes.status, 201)
  assert.equal(minRes.body.title, 'abc')
  assert.equal(minRes.body.capacity, 1)
  assert.equal(minRes.body.spotsLeft, 1)

  const maxTitle = 'a'.repeat(100)
  const maxRes = await requestJson<EventView>(server.baseUrl, 'POST', '/events', {
    title: `  ${maxTitle}  `,
    capacity: 1000,
    startsAt: FUTURE_STARTS_AT,
  })
  assert.equal(maxRes.status, 201)
  assert.equal(maxRes.body.title, maxTitle)
  assert.equal(maxRes.body.capacity, 1000)
  assert.equal(maxRes.body.spotsLeft, 1000)
})

test('POST /events accepts valid ISO-8601 startsAt variants and tight future boundaries', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const validTimestamps = [
    '2028-02-29T12:00:00Z',
    '2026-05-01T12:00Z',
    '2026-05-01T12:00+02:00',
    '2026-05-01T12:00-05:30',
    '2026-05-01T00:30:00+02:00',
    '2026-04-30T23:30:00-02:00',
    '2026-05-01T12:00:00+00:00',
    '2026-05-01T12:00:00.123Z',
    '2026-05-01T24:00Z',
    '2026-05-01T24:00:00Z',
    '2026-05-01T24:00:00.000Z',
    '2026-05-01T24:00:00+02:00',
    '2026-01-01T12:00:00.001Z',
    '2026-01-01T10:00:01-02:00',
  ]

  for (const startsAt of validTimestamps) {
    const res = await requestJson<EventView>(server.baseUrl, 'POST', '/events', {
      title: 'Valid Timestamp Event',
      capacity: 10,
      startsAt,
    })
    assert.equal(res.status, 201, `Expected 201 for startsAt=${startsAt}`)
    assert.equal(res.body.startsAt, startsAt)
  }
})

test('POST /events validates ISO-8601 timestamps in years 0000-0099 without 1900s remapping', async (t) => {
  const clock = createClock('0099-01-01T00:00:00Z')
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  for (const startsAt of ['0099-05-01T12:00:00Z', '0099-05-01T12:00Z']) {
    const res = await requestJson<EventView>(server.baseUrl, 'POST', '/events', {
      title: 'Early Century Event',
      capacity: 10,
      startsAt,
    })
    assert.equal(res.status, 201, `Expected 201 for startsAt=${startsAt}`)
    assert.equal(res.body.startsAt, startsAt)
  }

  for (const startsAt of ['0099-02-29T12:00:00Z', '0098-12-31T23:59:59Z']) {
    const res = await requestJson<ApiErrorBody>(server.baseUrl, 'POST', '/events', {
      title: 'Early Century Event',
      capacity: 10,
      startsAt,
    })
    assert.equal(res.status, 400, `Expected 400 for startsAt=${startsAt}`)
    assert.equal(res.body.error.code, 'validation_failed')
    assert.equal(res.body.error.field, 'startsAt')
  }
})

test('POST /events rejects invalid titles with 400 validation_failed', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const invalidBodies: Record<string, unknown>[] = [
    { capacity: 10, startsAt: FUTURE_STARTS_AT },
    { title: null, capacity: 10, startsAt: FUTURE_STARTS_AT },
    { title: 123, capacity: 10, startsAt: FUTURE_STARTS_AT },
    { title: '', capacity: 10, startsAt: FUTURE_STARTS_AT },
    { title: '   ', capacity: 10, startsAt: FUTURE_STARTS_AT },
    { title: '  ab  ', capacity: 10, startsAt: FUTURE_STARTS_AT },
    { title: 'a'.repeat(101), capacity: 10, startsAt: FUTURE_STARTS_AT },
  ]

  for (const body of invalidBodies) {
    const res = await requestJson<ApiErrorBody>(server.baseUrl, 'POST', '/events', body)
    assert.equal(res.status, 400)
    assert.equal(res.body.error.code, 'validation_failed')
    assert.equal(res.body.error.field, 'title')
  }
})

test('POST /events rejects invalid capacities with 400 validation_failed', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const invalidBodies: Record<string, unknown>[] = [
    { title: 'Workshop', startsAt: FUTURE_STARTS_AT },
    { title: 'Workshop', capacity: null, startsAt: FUTURE_STARTS_AT },
    { title: 'Workshop', capacity: '10', startsAt: FUTURE_STARTS_AT },
    { title: 'Workshop', capacity: true, startsAt: FUTURE_STARTS_AT },
    { title: 'Workshop', capacity: 1.5, startsAt: FUTURE_STARTS_AT },
    { title: 'Workshop', capacity: 0, startsAt: FUTURE_STARTS_AT },
    { title: 'Workshop', capacity: -5, startsAt: FUTURE_STARTS_AT },
    { title: 'Workshop', capacity: 1001, startsAt: FUTURE_STARTS_AT },
  ]

  for (const body of invalidBodies) {
    const res = await requestJson<ApiErrorBody>(server.baseUrl, 'POST', '/events', body)
    assert.equal(res.status, 400)
    assert.equal(res.body.error.code, 'validation_failed')
    assert.equal(res.body.error.field, 'capacity')
  }
})

test('POST /events rejects invalid, timezone-missing, or non-future startsAt with 400 validation_failed', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const invalidValues: unknown[] = [
    undefined,
    null,
    1777636800000,
    '',
    'not-a-date',
    'Fri, 01 May 2026 12:00:00 GMT',
    '2026-05-01',
    '2026-05-01T12:00',
    '2026-05-01T12:00.123Z',
    '2026-05-01T12:00:00',
    '2026-05-01 12:00:00',
    '2026-05-01 12:00:00Z',
    '2026-05-01T12:00:00+0200',
    '2026-05-01T12:00:00+24:00',
    '2026-05-01T12:00:00+02:60',
    '2026-02-29T12:00:00Z',
    '2100-02-29T12:00:00Z',
    '2026-04-31T12:00:00Z',
    '2026-02-30T12:00:00+02:00',
    '2026-05-01T24:01:00Z',
    '2026-05-01T24:00:01Z',
    '2026-05-01T24:00:00.001Z',
    '2026-05-01T25:00:00Z',
    '2026-01-01T24:00:00+12:00',
    '2026-01-01T12:00Z',
    '2026-01-01T12:00:00Z',
    '2026-01-01T14:00:00+02:00',
    '2026-01-01T11:59:59.999Z',
  ]

  for (const startsAt of invalidValues) {
    const body =
      startsAt === undefined
        ? { title: 'Workshop', capacity: 10 }
        : { title: 'Workshop', capacity: 10, startsAt }
    const res = await requestJson<ApiErrorBody>(server.baseUrl, 'POST', '/events', body)
    assert.equal(res.status, 400, `Expected 400 for startsAt=${String(startsAt)}`)
    assert.equal(res.body.error.code, 'validation_failed')
    assert.equal(res.body.error.field, 'startsAt')
  }
})

test('POST /events rejects empty, malformed, and non-object JSON bodies with 400 invalid_json', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const validEventJson = JSON.stringify({
    title: 'Workshop',
    capacity: 10,
    startsAt: FUTURE_STARTS_AT,
  })
  const invalidRawBodies = [
    '',
    '   ',
    '\u00A0',
    `\u00A0${validEventJson}`,
    `${validEventJson}\u00A0`,
    '{invalid',
    'null',
    '[]',
    '"hello"',
    '42',
    'true',
  ]

  for (const rawBody of invalidRawBodies) {
    const res = await requestRaw<ApiErrorBody>(server.baseUrl, 'POST', '/events', rawBody, {
      'content-type': 'application/json',
    })
    assert.equal(res.status, 400, `Expected 400 for body=${JSON.stringify(rawBody)}`)
    assert.equal(res.body.error.code, 'invalid_json')
    assert.equal(res.body.error.field, undefined)
  }
})

test('GET /events/:id returns created event with counts and 404 not_found for unknown id', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const created = await requestJson<EventView>(server.baseUrl, 'POST', '/events', {
    title: 'Launch Party',
    capacity: 50,
    startsAt: FUTURE_STARTS_AT,
  })
  assert.equal(created.status, 201)

  const fetched = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${created.body.id}`)
  assert.equal(fetched.status, 200)
  assert.deepEqual(fetched.body, created.body)

  const missing = await requestJson<ApiErrorBody>(server.baseUrl, 'GET', '/events/nonexistent-id')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error.code, 'not_found')
  assert.equal(missing.body.error.field, undefined)
})

test('GET /events/:id isolates event state across server instances', async (t) => {
  const clock = createClock(FIXED_NOW)
  const serverA = await startTestServer({ now: clock.now })
  const serverB = await startTestServer({ now: clock.now })
  t.after(() => Promise.all([serverA.close(), serverB.close()]))

  const created = await requestJson<EventView>(serverA.baseUrl, 'POST', '/events', {
    title: 'Isolated Event',
    capacity: 10,
    startsAt: FUTURE_STARTS_AT,
  })
  assert.equal(created.status, 201)

  const resFromB = await requestJson<ApiErrorBody>(
    serverB.baseUrl,
    'GET',
    `/events/${created.body.id}`,
  )
  assert.equal(resFromB.status, 404)
  assert.equal(resFromB.body.error.code, 'not_found')
})
