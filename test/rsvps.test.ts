import assert from 'node:assert/strict'
import test from 'node:test'
import type { EventView } from '../src/events.ts'
import type { ApiErrorBody } from '../src/http.ts'
import type { EventRsvpsView, RsvpView, WaitlistedRsvpView } from '../src/rsvps.ts'
import {
  DEFAULT_NOW,
  createClock,
  createEvent,
  requestJson,
  requestRaw,
  startTestServer,
} from './helpers.ts'

test('POST /events/:id/rsvps creates a confirmed RSVP with trimmed name and normalized email', async (t) => {
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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

  const invalidPayloadOnMissingEvent = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    '/events/nonexistent-id/rsvps',
    { name: '', email: 'not-an-email' },
  )
  assert.equal(invalidPayloadOnMissingEvent.status, 404)
  assert.equal(invalidPayloadOnMissingEvent.body.error.code, 'not_found')
  assert.equal(invalidPayloadOnMissingEvent.body.error.field, undefined)

  const invalidJsonOnMissingEvent = await requestRaw<ApiErrorBody>(
    server.baseUrl,
    'POST',
    '/events/nonexistent-id/rsvps',
    '{bad',
    { 'content-type': 'application/json' },
  )
  assert.equal(invalidJsonOnMissingEvent.status, 400)
  assert.equal(invalidJsonOnMissingEvent.body.error.code, 'invalid_json')
  assert.equal(invalidJsonOnMissingEvent.body.error.field, undefined)
})

test('POST /events/:id/rsvps rejects duplicate email case-insensitively on same event but allows it on another event', async (t) => {
  const clock = createClock(DEFAULT_NOW)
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
  const clock = createClock(DEFAULT_NOW)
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

test('POST /events/:id/rsvps places overflow RSVPs on FIFO waitlist with 1-based positions and updates GET /events/:id', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 2 })

  const confirmed1 = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Alice', email: 'alice@example.com' },
  )
  assert.equal(confirmed1.status, 201)
  assert.equal(confirmed1.body.status, 'confirmed')

  const confirmed2 = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Bob', email: 'bob@example.com' },
  )
  assert.equal(confirmed2.status, 201)
  assert.equal(confirmed2.body.status, 'confirmed')

  const fullEvent = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(fullEvent.status, 200)
  assert.equal(fullEvent.body.confirmedCount, 2)
  assert.equal(fullEvent.body.waitlistCount, 0)
  assert.equal(fullEvent.body.spotsLeft, 0)

  const seenIds = new Set([confirmed1.body.id, confirmed2.body.id])
  const overflowAttendees = [
    {
      rawName: '  Carol Danvers  ',
      expectedName: 'Carol Danvers',
      rawEmail: '  Carol@Example.COM  ',
      expectedEmail: 'carol@example.com',
    },
    {
      rawName: 'Dan',
      expectedName: 'Dan',
      rawEmail: 'dan@example.com',
      expectedEmail: 'dan@example.com',
    },
    {
      rawName: 'Eve',
      expectedName: 'Eve',
      rawEmail: 'eve@example.com',
      expectedEmail: 'eve@example.com',
    },
  ]

  for (const [index, attendee] of overflowAttendees.entries()) {
    const position = index + 1
    const res = await requestJson<WaitlistedRsvpView>(
      server.baseUrl,
      'POST',
      `/events/${event.id}/rsvps`,
      { name: attendee.rawName, email: attendee.rawEmail },
    )
    assert.equal(res.status, 201)
    assert.equal(typeof res.body.id, 'string')
    assert.ok(res.body.id.length > 0)
    assert.ok(!seenIds.has(res.body.id))
    seenIds.add(res.body.id)
    assert.deepEqual(res.body, {
      id: res.body.id,
      eventId: event.id,
      name: attendee.expectedName,
      email: attendee.expectedEmail,
      status: 'waitlisted',
      position,
    })

    const eventRes = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
    assert.equal(eventRes.status, 200)
    assert.equal(eventRes.body.confirmedCount, 2)
    assert.equal(eventRes.body.waitlistCount, position)
    assert.equal(eventRes.body.spotsLeft, 0)
  }
})

test('POST /events/:id/rsvps rejects duplicate emails across confirmed and waitlisted RSVPs on a full event', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const eventA = await createEvent(server.baseUrl, { title: 'Event Alpha', capacity: 1 })
  const eventB = await createEvent(server.baseUrl, { title: 'Event Beta', capacity: 1 })

  const confirmedA = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${eventA.id}/rsvps`,
    { name: 'Alice', email: 'alice@example.com' },
  )
  assert.equal(confirmedA.status, 201)
  assert.equal(confirmedA.body.status, 'confirmed')

  const waitlisted1 = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${eventA.id}/rsvps`,
    { name: 'Bob', email: 'bob@example.com' },
  )
  assert.equal(waitlisted1.status, 201)
  assert.equal(waitlisted1.body.status, 'waitlisted')
  assert.equal(waitlisted1.body.position, 1)

  for (const duplicateEmail of [
    'alice@example.com',
    'ALICE@EXAMPLE.COM',
    '  Alice@Example.Com  ',
    'bob@example.com',
    'BOB@EXAMPLE.COM',
    '  Bob@Example.Com  ',
  ]) {
    const dup = await requestJson<ApiErrorBody>(
      server.baseUrl,
      'POST',
      `/events/${eventA.id}/rsvps`,
      { name: 'Duplicate', email: duplicateEmail },
    )
    assert.equal(dup.status, 409)
    assert.equal(dup.body.error.code, 'conflict')
    assert.equal(dup.body.error.field, undefined)
  }

  const waitlisted2 = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${eventA.id}/rsvps`,
    { name: 'Carol', email: 'carol@example.com' },
  )
  assert.equal(waitlisted2.status, 201)
  assert.equal(waitlisted2.body.status, 'waitlisted')
  assert.equal(waitlisted2.body.position, 2)

  const eventAAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${eventA.id}`)
  assert.equal(eventAAfter.status, 200)
  assert.equal(eventAAfter.body.confirmedCount, 1)
  assert.equal(eventAAfter.body.waitlistCount, 2)
  assert.equal(eventAAfter.body.spotsLeft, 0)

  const confirmedB = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${eventB.id}/rsvps`,
    { name: 'Other', email: 'other@example.com' },
  )
  assert.equal(confirmedB.status, 201)

  const waitlistedOnB = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${eventB.id}/rsvps`,
    { name: 'Bob', email: 'BOB@EXAMPLE.COM' },
  )
  assert.equal(waitlistedOnB.status, 201)
  assert.equal(waitlistedOnB.body.status, 'waitlisted')
  assert.equal(waitlistedOnB.body.position, 1)
})

test('POST /events/:id/rsvps enforces validation, invalid JSON, unknown event, and already-started rules when event is full', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, {
    capacity: 1,
    startsAt: '2026-05-01T14:00:00+02:00',
  })

  const confirmed = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Alice', email: 'alice@example.com' },
  )
  assert.equal(confirmed.status, 201)

  const badName = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: '   ', email: 'valid@example.com' },
  )
  assert.equal(badName.status, 400)
  assert.equal(badName.body.error.code, 'validation_failed')
  assert.equal(badName.body.error.field, 'name')

  const badEmail = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Bob', email: 'not-an-email' },
  )
  assert.equal(badEmail.status, 400)
  assert.equal(badEmail.body.error.code, 'validation_failed')
  assert.equal(badEmail.body.error.field, 'email')

  const badJson = await requestRaw<ApiErrorBody>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    '{bad',
    { 'content-type': 'application/json' },
  )
  assert.equal(badJson.status, 400)
  assert.equal(badJson.body.error.code, 'invalid_json')
  assert.equal(badJson.body.error.field, undefined)

  const unknownEvent = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    '/events/missing-event/rsvps',
    { name: 'Bob', email: 'bob@example.com' },
  )
  assert.equal(unknownEvent.status, 404)
  assert.equal(unknownEvent.body.error.code, 'not_found')
  assert.equal(unknownEvent.body.error.field, undefined)

  const beforeStartWaitlist = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Bob', email: 'bob@example.com' },
  )
  assert.equal(beforeStartWaitlist.status, 201)
  assert.equal(beforeStartWaitlist.body.status, 'waitlisted')
  assert.equal(beforeStartWaitlist.body.position, 1)

  clock.set('2026-05-01T12:00:00.000Z')
  const atStart = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Carol', email: 'carol@example.com' },
  )
  assert.equal(atStart.status, 409)
  assert.equal(atStart.body.error.code, 'conflict')
  assert.equal(atStart.body.error.field, undefined)

  clock.set('2026-05-01T12:00:00.001Z')
  const afterStart = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Dan', email: 'dan@example.com' },
  )
  assert.equal(afterStart.status, 409)
  assert.equal(afterStart.body.error.code, 'conflict')
  assert.equal(afterStart.body.error.field, undefined)

  const eventAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfter.status, 200)
  assert.equal(eventAfter.body.confirmedCount, 1)
  assert.equal(eventAfter.body.waitlistCount, 1)
  assert.equal(eventAfter.body.spotsLeft, 0)
})

test('DELETE /events/:id/rsvps/:rsvpId cancels a confirmed RSVP, returns 204 with empty body, and updates event counts', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 2 })

  const aliceRes = await requestJson<RsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    {
      name: 'Alice',
      email: 'alice@example.com',
    },
  )
  assert.equal(aliceRes.status, 201)

  const bobRes = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Bob',
    email: 'bob@example.com',
  })
  assert.equal(bobRes.status, 201)

  const deleteAlice = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${aliceRes.body.id}`,
  )
  assert.equal(deleteAlice.status, 204)
  assert.equal(deleteAlice.raw, '')
  assert.equal(deleteAlice.body, undefined)

  const eventAfterFirst = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfterFirst.status, 200)
  assert.equal(eventAfterFirst.body.confirmedCount, 1)
  assert.equal(eventAfterFirst.body.spotsLeft, 1)
  assert.equal(eventAfterFirst.body.waitlistCount, 0)

  const deleteBob = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${bobRes.body.id}`,
  )
  assert.equal(deleteBob.status, 204)
  assert.equal(deleteBob.raw, '')

  const eventAfterSecond = await requestJson<EventView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}`,
  )
  assert.equal(eventAfterSecond.status, 200)
  assert.equal(eventAfterSecond.body.confirmedCount, 0)
  assert.equal(eventAfterSecond.body.spotsLeft, 2)
  assert.equal(eventAfterSecond.body.waitlistCount, 0)
})

test('DELETE /events/:id/rsvps/:rsvpId allows the cancelled email to RSVP again and frees capacity', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 1 })

  const first = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  assert.equal(first.status, 201)

  const eventBefore = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventBefore.status, 200)
  assert.equal(eventBefore.body.confirmedCount, 1)
  assert.equal(eventBefore.body.spotsLeft, 0)

  const cancelRes = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${first.body.id}`,
  )
  assert.equal(cancelRes.status, 204)
  assert.equal(cancelRes.raw, '')

  const reRsvp = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Alice Returned',
    email: 'ALICE@EXAMPLE.COM',
  })
  assert.equal(reRsvp.status, 201)
  assert.notEqual(reRsvp.body.id, first.body.id)
  assert.deepEqual(reRsvp.body, {
    id: reRsvp.body.id,
    eventId: event.id,
    name: 'Alice Returned',
    email: 'alice@example.com',
    status: 'confirmed',
  })

  const eventAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfter.status, 200)
  assert.equal(eventAfter.body.confirmedCount, 1)
  assert.equal(eventAfter.body.spotsLeft, 0)
})

test('DELETE /events/:id/rsvps/:rsvpId returns 404 not_found for unknown event, unknown RSVP, mismatched event, and already-cancelled RSVP', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const eventA = await createEvent(server.baseUrl, { title: 'Event Alpha', capacity: 1 })
  const eventB = await createEvent(server.baseUrl, { title: 'Event Beta', capacity: 5 })

  const rsvpA = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${eventA.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  assert.equal(rsvpA.status, 201)

  const notFoundCases = [
    {
      path: `/events/nonexistent-event/rsvps/${rsvpA.body.id}`,
      expectedMessage: 'Event not found: nonexistent-event',
    },
    {
      path: `/events/%E0%A4%A/rsvps/${rsvpA.body.id}`,
      expectedMessage: 'Event not found: %E0%A4%A',
    },
    {
      path: `/events/${eventA.id}/rsvps/nonexistent-rsvp`,
      expectedMessage: 'RSVP not found: nonexistent-rsvp',
    },
    {
      path: `/events/${eventA.id}/rsvps/%E0%A4%A`,
      expectedMessage: 'RSVP not found: %E0%A4%A',
    },
    {
      path: `/events/${eventB.id}/rsvps/${rsvpA.body.id}`,
      expectedMessage: `RSVP not found: ${rsvpA.body.id}`,
    },
  ]

  for (const { path, expectedMessage } of notFoundCases) {
    const res = await requestJson<ApiErrorBody>(server.baseUrl, 'DELETE', path)
    assert.equal(res.status, 404, `Expected 404 for ${path}`)
    assert.equal(res.body.error.code, 'not_found')
    assert.equal(res.body.error.message, expectedMessage)
    assert.equal(res.body.error.field, undefined)
  }

  const eventAAfterMismatched = await requestJson<EventView>(
    server.baseUrl,
    'GET',
    `/events/${eventA.id}`,
  )
  assert.equal(eventAAfterMismatched.status, 200)
  assert.equal(eventAAfterMismatched.body.confirmedCount, 1)
  assert.equal(eventAAfterMismatched.body.spotsLeft, 0)
  assert.equal(eventAAfterMismatched.body.waitlistCount, 0)

  const firstCancel = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${eventA.id}/rsvps/${rsvpA.body.id}`,
  )
  assert.equal(firstCancel.status, 204)
  assert.equal(firstCancel.raw, '')

  const secondCancel = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'DELETE',
    `/events/${eventA.id}/rsvps/${rsvpA.body.id}`,
  )
  assert.equal(secondCancel.status, 404)
  assert.equal(secondCancel.body.error.code, 'not_found')
  assert.equal(secondCancel.body.error.field, undefined)
})

test('DELETE /events/:id/rsvps/:rsvpId returns 409 conflict when now() is at or after event.startsAt and leaves the RSVP intact', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  // 2026-05-01T14:00:00+02:00 equals 2026-05-01T12:00:00.000Z
  const event = await createEvent(server.baseUrl, {
    capacity: 2,
    startsAt: '2026-05-01T14:00:00+02:00',
  })

  const rsvp1 = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Before Start',
    email: 'before@example.com',
  })
  assert.equal(rsvp1.status, 201)

  const rsvp2 = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Stays Confirmed',
    email: 'stays@example.com',
  })
  assert.equal(rsvp2.status, 201)

  clock.set('2026-05-01T11:59:59.999Z')
  const justBefore = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${rsvp1.body.id}`,
  )
  assert.equal(justBefore.status, 204)
  assert.equal(justBefore.raw, '')

  clock.set('2026-05-01T12:00:00.000Z')
  const atStart = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${rsvp2.body.id}`,
  )
  assert.equal(atStart.status, 409)
  assert.equal(atStart.body.error.code, 'conflict')
  assert.equal(atStart.body.error.field, undefined)

  clock.set('2026-05-01T12:00:00.001Z')
  const afterStart = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${rsvp2.body.id}`,
  )
  assert.equal(afterStart.status, 409)
  assert.equal(afterStart.body.error.code, 'conflict')
  assert.equal(afterStart.body.error.field, undefined)

  const eventAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfter.status, 200)
  assert.equal(eventAfter.body.confirmedCount, 1)
  assert.equal(eventAfter.body.spotsLeft, 1)
})

test('DELETE /events/:id/rsvps/:rsvpId promotes position 1 waitlisted RSVP and shifts remaining positions when cancelling a confirmed RSVP', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 2 })

  const alice = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  const bob = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Bob',
    email: 'bob@example.com',
  })
  const carol = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Carol', email: 'carol@example.com' },
  )
  const dan = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Dan', email: 'dan@example.com' },
  )
  const eve = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Eve', email: 'eve@example.com' },
  )

  assert.equal(carol.body.position, 1)
  assert.equal(dan.body.position, 2)
  assert.equal(eve.body.position, 3)

  const cancelAlice = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${alice.body.id}`,
  )
  assert.equal(cancelAlice.status, 204)
  assert.equal(cancelAlice.raw, '')

  const eventAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfter.status, 200)
  assert.equal(eventAfter.body.confirmedCount, 2)
  assert.equal(eventAfter.body.spotsLeft, 0)
  assert.equal(eventAfter.body.waitlistCount, 2)

  const listAfter = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}/rsvps`,
  )
  assert.equal(listAfter.status, 200)
  assert.deepEqual(listAfter.body, {
    confirmed: [
      {
        id: bob.body.id,
        eventId: event.id,
        name: 'Bob',
        email: 'bob@example.com',
        status: 'confirmed',
      },
      {
        id: carol.body.id,
        eventId: event.id,
        name: 'Carol',
        email: 'carol@example.com',
        status: 'confirmed',
      },
    ],
    waitlist: [
      {
        id: dan.body.id,
        eventId: event.id,
        name: 'Dan',
        email: 'dan@example.com',
        status: 'waitlisted',
        position: 1,
      },
      {
        id: eve.body.id,
        eventId: event.id,
        name: 'Eve',
        email: 'eve@example.com',
        status: 'waitlisted',
        position: 2,
      },
    ],
  })
  assert.equal('position' in listAfter.body.confirmed[1], false)
})

test('DELETE /events/:id/rsvps/:rsvpId promotes waitlisted RSVPs in FIFO order and decrements confirmedCount once waitlist empties', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 1 })

  const alice = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  const bob = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Bob', email: 'bob@example.com' },
  )
  const carol = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Carol', email: 'carol@example.com' },
  )

  const cancelAlice = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${alice.body.id}`,
  )
  assert.equal(cancelAlice.status, 204)

  const afterFirst = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(afterFirst.body.confirmedCount, 1)
  assert.equal(afterFirst.body.spotsLeft, 0)
  assert.equal(afterFirst.body.waitlistCount, 1)

  const listAfterFirst = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}/rsvps`,
  )
  assert.deepEqual(listAfterFirst.body, {
    confirmed: [
      {
        id: bob.body.id,
        eventId: event.id,
        name: 'Bob',
        email: 'bob@example.com',
        status: 'confirmed',
      },
    ],
    waitlist: [
      {
        id: carol.body.id,
        eventId: event.id,
        name: 'Carol',
        email: 'carol@example.com',
        status: 'waitlisted',
        position: 1,
      },
    ],
  })

  const cancelBob = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${bob.body.id}`,
  )
  assert.equal(cancelBob.status, 204)

  const afterSecond = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(afterSecond.body.confirmedCount, 1)
  assert.equal(afterSecond.body.spotsLeft, 0)
  assert.equal(afterSecond.body.waitlistCount, 0)

  const listAfterSecond = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}/rsvps`,
  )
  assert.deepEqual(listAfterSecond.body, {
    confirmed: [
      {
        id: carol.body.id,
        eventId: event.id,
        name: 'Carol',
        email: 'carol@example.com',
        status: 'confirmed',
      },
    ],
    waitlist: [],
  })

  const cancelCarol = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${carol.body.id}`,
  )
  assert.equal(cancelCarol.status, 204)

  const afterThird = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(afterThird.body.confirmedCount, 0)
  assert.equal(afterThird.body.spotsLeft, 1)
  assert.equal(afterThird.body.waitlistCount, 0)

  const listAfterThird = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}/rsvps`,
  )
  assert.deepEqual(listAfterThird.body, { confirmed: [], waitlist: [] })
})

test('DELETE /events/:id/rsvps/:rsvpId cancels a waitlisted RSVP, re-numbers later entries, keeps confirmed counts unchanged, and frees the email', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 1 })

  const alice = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  const bob = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Bob', email: 'bob@example.com' },
  )
  const carol = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Carol', email: 'carol@example.com' },
  )
  const dan = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Dan', email: 'dan@example.com' },
  )

  const cancelCarol = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${carol.body.id}`,
  )
  assert.equal(cancelCarol.status, 204)
  assert.equal(cancelCarol.raw, '')
  assert.equal(cancelCarol.body, undefined)

  const repeatCancelCarol = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${carol.body.id}`,
  )
  assert.equal(repeatCancelCarol.status, 404)
  assert.equal(repeatCancelCarol.body.error.code, 'not_found')

  const eventAfterMiddle = await requestJson<EventView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}`,
  )
  assert.equal(eventAfterMiddle.body.confirmedCount, 1)
  assert.equal(eventAfterMiddle.body.spotsLeft, 0)
  assert.equal(eventAfterMiddle.body.waitlistCount, 2)

  const listAfterMiddle = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}/rsvps`,
  )
  assert.deepEqual(listAfterMiddle.body, {
    confirmed: [
      {
        id: alice.body.id,
        eventId: event.id,
        name: 'Alice',
        email: 'alice@example.com',
        status: 'confirmed',
      },
    ],
    waitlist: [
      {
        id: bob.body.id,
        eventId: event.id,
        name: 'Bob',
        email: 'bob@example.com',
        status: 'waitlisted',
        position: 1,
      },
      {
        id: dan.body.id,
        eventId: event.id,
        name: 'Dan',
        email: 'dan@example.com',
        status: 'waitlisted',
        position: 2,
      },
    ],
  })

  const carolReRsvp = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Carol Returned', email: 'CAROL@EXAMPLE.COM' },
  )
  assert.equal(carolReRsvp.status, 201)
  assert.notEqual(carolReRsvp.body.id, carol.body.id)
  assert.deepEqual(carolReRsvp.body, {
    id: carolReRsvp.body.id,
    eventId: event.id,
    name: 'Carol Returned',
    email: 'carol@example.com',
    status: 'waitlisted',
    position: 3,
  })

  const cancelBob = await requestJson(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${bob.body.id}`,
  )
  assert.equal(cancelBob.status, 204)

  const eventAfterFront = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfterFront.body.confirmedCount, 1)
  assert.equal(eventAfterFront.body.spotsLeft, 0)
  assert.equal(eventAfterFront.body.waitlistCount, 2)

  const listAfterFront = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}/rsvps`,
  )
  assert.deepEqual(listAfterFront.body.waitlist, [
    {
      id: dan.body.id,
      eventId: event.id,
      name: 'Dan',
      email: 'dan@example.com',
      status: 'waitlisted',
      position: 1,
    },
    {
      id: carolReRsvp.body.id,
      eventId: event.id,
      name: 'Carol Returned',
      email: 'carol@example.com',
      status: 'waitlisted',
      position: 2,
    },
  ])
})

test('DELETE /events/:id/rsvps/:rsvpId returns 409 conflict when cancelling a waitlisted RSVP at or after event.startsAt', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, {
    capacity: 1,
    startsAt: '2026-05-01T12:00:00Z',
  })

  await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${event.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  const bob = await requestJson<WaitlistedRsvpView>(
    server.baseUrl,
    'POST',
    `/events/${event.id}/rsvps`,
    { name: 'Bob', email: 'bob@example.com' },
  )

  clock.set('2026-05-01T12:00:00Z')
  const cancelAtStart = await requestJson<ApiErrorBody>(
    server.baseUrl,
    'DELETE',
    `/events/${event.id}/rsvps/${bob.body.id}`,
  )
  assert.equal(cancelAtStart.status, 409)
  assert.equal(cancelAtStart.body.error.code, 'conflict')
  assert.equal(cancelAtStart.body.error.field, undefined)

  const eventAfter = await requestJson<EventView>(server.baseUrl, 'GET', `/events/${event.id}`)
  assert.equal(eventAfter.body.confirmedCount, 1)
  assert.equal(eventAfter.body.waitlistCount, 1)
  assert.equal(eventAfter.body.spotsLeft, 0)
})
