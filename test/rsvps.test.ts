import assert from 'node:assert/strict'
import test from 'node:test'
import type { EventView } from '../src/events.ts'
import type { ApiErrorBody } from '../src/http.ts'
import type { RsvpView } from '../src/rsvps.ts'
import { createClock, requestJson, requestRaw, startTestServer } from './helpers.ts'

const FIXED_NOW = '2026-01-01T12:00:00.000Z'
const FUTURE_STARTS_AT = '2026-05-01T12:00:00Z'

async function createEvent(
  baseUrl: string,
  overrides: Partial<{ title: string; capacity: number; startsAt: string }> = {},
): Promise<EventView> {
  const res = await requestJson<EventView>(baseUrl, 'POST', '/events', {
    title: overrides.title ?? 'Design Review',
    capacity: overrides.capacity ?? 10,
    startsAt: overrides.startsAt ?? FUTURE_STARTS_AT,
  })
  assert.equal(res.status, 201)
  return res.body
}

test('POST /events/:id/rsvps creates a confirmed RSVP with trimmed name and normalized email', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 5 })

  const res = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: '  Ada Lovelace  ',
    email: '  Ada.Lovelace+VIP@Example.COM  ',
  })

  assert.equal(res.status, 201)
  assert.equal(typeof res.body.id, 'string')
  assert.ok(res.body.id.length > 0)
  assert.deepEqual(res.body, {
    id: res.body.id,
    eventId: event.id,
    name: 'Ada Lovelace',
    email: 'ada.lovelace+vip@example.com',
    status: 'confirmed',
  })
})

test('POST /events/:id/rsvps accepts valid emails with punycoded final labels', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 5 })

  const res = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'International Attendee',
    email: 'attendee@example.xn--p1ai',
  })

  assert.equal(res.status, 201)
  assert.deepEqual(res.body, {
    id: res.body.id,
    eventId: event.id,
    name: 'International Attendee',
    email: 'attendee@example.xn--p1ai',
    status: 'confirmed',
  })
})

test('POST /events/:id/rsvps accepts name boundary lengths of 1 and 80 characters', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 5 })

  const minRes = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: '  A  ',
    email: 'min@example.com',
  })
  assert.equal(minRes.status, 201)
  assert.equal(minRes.body.name, 'A')

  const maxName = 'a'.repeat(80)
  const maxRes = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: `  ${maxName}  `,
    email: 'max@example.com',
  })
  assert.equal(maxRes.status, 201)
  assert.equal(maxRes.body.name, maxName)
  assert.notEqual(minRes.body.id, maxRes.body.id)
})

test('GET /events/:id updates confirmedCount and spotsLeft after each confirmed RSVP', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 3 })

  for (const [index, email] of [
    'one@example.com',
    'two@example.com',
    'three@example.com',
  ].entries()) {
    const rsvpRes = await requestJson<RsvpView>(
      server.baseUrl,
      'POST',
      `/events/${event.id}/rsvps`,
      {
        name: `Attendee ${index + 1}`,
        email,
      },
    )
    assert.equal(rsvpRes.status, 201)
    assert.equal(rsvpRes.body.status, 'confirmed')

    const eventRes = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
    assert.equal(eventRes.status, 200)
    assert.equal(eventRes.body.confirmedCount, index + 1)
    assert.equal(eventRes.body.spotsLeft, 3 - (index + 1))
    assert.equal(eventRes.body.waitlistCount, 0)
  }
})

test('POST /events/:id/rsvps rejects invalid names with 400 validation_failed', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl)

  const invalidBodies: Record<string, unknown>[] = [
    { email: 'alice@example.com' },
    { name: null, email: 'alice@example.com' },
    { name: 123, email: 'alice@example.com' },
    { name: true, email: 'alice@example.com' },
    { name: {}, email: 'alice@example.com' },
    { name: '', email: 'alice@example.com' },
    { name: '   ', email: 'alice@example.com' },
    { name: 'a'.repeat(81), email: 'alice@example.com' },
    { name: `  ${'a'.repeat(81)}  `, email: 'alice@example.com' },
  ]

  for (const body of invalidBodies) {
    const res = await requestJson<ApiErrorBody>(
      server.baseUrl,
      'POST',
      `/events/${event.id}/rsvps`,
      body,
    )
    assert.equal(res.status, 400)
    assert.equal(res.body.error.code, 'validation_failed')
    assert.equal(res.body.error.field, 'name')
  }
})

test('POST /events/:id/rsvps rejects missing, non-string, or malformed emails with 400 validation_failed', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl)

  const invalidEmails: unknown[] = [
    undefined,
    null,
    123,
    true,
    {},
    '',
    '   ',
    'not-an-email',
    '@example.com',
    'alice@',
    'alice@localhost',
    'alice@.example.com',
    'alice@example.com.',
    'alice@example..com',
    'alice bob@example.com',
    'alice@exam ple.com',
    'a@b@example.com',
  ]

  for (const email of invalidEmails) {
    const body = email === undefined ? { name: 'Alice' } : { name: 'Alice', email }
    const res = await requestJson<ApiErrorBody>(
      server.baseUrl,
      'POST',
      `/events/${event.id}/rsvps`,
      body,
    )
    assert.equal(res.status, 400, `Expected 400 for email=${String(email)}`)
    assert.equal(res.body.error.code, 'validation_failed')
    assert.equal(res.body.error.field, 'email')
  }
})

test('POST /events/:id/rsvps rejects empty, malformed, and non-object JSON bodies with 400 invalid_json', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl)

  const invalidRawBodies = ['', '   ', '\u00A0', '{invalid', 'null', '[]', '"hello"', '42', 'true']

  for (const rawBody of invalidRawBodies) {
    const res = await requestRaw<ApiErrorBody>(
      server.baseUrl,
      'POST',
      `/events/${event.id}/rsvps`,
      rawBody,
      { 'content-type': 'application/json' },
    )
    assert.equal(res.status, 400, `Expected 400 for body=${JSON.stringify(rawBody)}`)
    assert.equal(res.body.error.code, 'invalid_json')
    assert.equal(res.body.error.field, undefined)
  }
})

test('POST /events/:id/rsvps returns 404 not_found when the event does not exist', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  for (const path of ['/events/nonexistent-id/rsvps', '/events/%E0%A4%A/rsvps']) {
    const res = await requestJson<ApiErrorBody>(server.baseUrl, 'POST', path, {
      name: 'Alice',
      email: 'alice@example.com',
    })
    assert.equal(res.status, 404)
    assert.equal(res.body.error.code, 'not_found')
    assert.equal(res.body.error.field, undefined)
  }
})

test('POST /events/:id/rsvps rejects duplicate email case-insensitively on same event but allows it on another event', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const eventA = await createEvent(server.baseUrl, { title: 'Event Alpha', capacity: 5 })
  const eventB = await createEvent(server.baseUrl, { title: 'Event Beta', capacity: 5 })

  const first = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${eventA.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  assert.equal(first.status, 201)

  for (const duplicateEmail of [
    'alice@example.com',
    'ALICE@EXAMPLE.COM',
    '  Alice@Example.Com  ',
  ]) {
    const dup = await requestJson<ApiErrorBody>(
      server.baseUrl,
      'POST',
      `/events/${eventA.id}/rsvps`,
      {
        name: 'Alice Again',
        email: duplicateEmail,
      },
    )
    assert.equal(dup.status, 409)
    assert.equal(dup.body.error.code, 'conflict')
    assert.equal(dup.body.error.field, undefined)
  }

  const eventAAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${eventA.id}`)
  assert.equal(eventAAfter.status, 200)
  assert.equal(eventAAfter.body.confirmedCount, 1)
  assert.equal(eventAAfter.body.spotsLeft, 4)

  const otherEventRes = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${eventB.id}/rsvps`,
    {
      name: 'Alice',
      email: 'ALICE@EXAMPLE.COM',
    },
  )
  assert.equal(otherEventRes.status, 201)
  assert.equal(otherEventRes.body.eventId, eventB.id)
  assert.equal(otherEventRes.body.email, 'alice@example.com')
  assert.equal(otherEventRes.body.status, 'confirmed')
})

test('POST /events/:id/rsvps returns 409 conflict when now() is at or after event.startsAt', async (t) => {
  const clock = createClock(FIXED_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  // 2026-05-01T14:00:00+02:00 equals 2026-05-01T12:00:00.000Z
  const event = await createEvent(server.baseUrl, {
    capacity: 5,
    startsAt: '2026-05-01T14:00:00+02:00',
  })

  clock.set('2026-05-01T11:59:59.999Z')
  const justBefore = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    {
      name: 'Before Start',
      email: 'before@example.com',
    },
  )
  assert.equal(justBefore.status, 201)

  clock.set('2026-05-01T12:00:00.000Z')
  const atStart = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    {
      name: 'At Start',
      email: 'at@example.com',
    },
  )
  assert.equal(atStart.status, 409)
  assert.equal(atStart.body.error.code, 'conflict')
  assert.equal(atStart.body.error.field, undefined)

  clock.set('2026-05-01T12:00:00.001Z')
  const afterStart = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    {
      name: 'After Start',
      email: 'after@example.com',
    },
  )
  assert.equal(afterStart.status, 409)
  assert.equal(afterStart.body.error.code, 'conflict')
  assert.equal(afterStart.body.error.field, undefined)

  const eventAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfter.status, 200)
  assert.equal(eventAfter.body.confirmedCount, 1)
  assert.equal(eventAfter.body.spotsLeft, 4)
})
