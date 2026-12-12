import assert from 'node:assert/strict'
import test from 'node:test'
import type { ApiErrorBody } from '../src/http.ts'
import type { EventRsvpsView, RsvpView } from '../src/rsvps.ts'
import {
  DEFAULT_EVENT_STARTS_AT,
  DEFAULT_NOW,
  createClock,
  createEvent,
  requestJson,
  startTestServer,
} from './helpers.ts'

test('GET /events/:id/rsvps returns 200 with empty confirmed and waitlist arrays for an event with no RSVPs', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl)

  const res = await requestJson<EventRsvpsView>(server.baseUrl, 'GET', `/events/${event.id}/rsvps`)
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, {
    confirmed: [],
    waitlist: [],
  })
})

test('GET /events/:id/rsvps returns confirmed RSVPs in creation order', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const event = await createEvent(server.baseUrl, { capacity: 5 })

  const inputs = [
    { name: '  Charlie  ', email: 'Charlie@Example.COM' },
    { name: 'Alice', email: 'alice@example.com' },
    { name: 'Bob', email: '  bob+rsvp@example.org  ' },
  ]

  const created: RsvpView[] = []
  for (const input of inputs) {
    const res = await requestJson<RsvpView>(
      server.baseUrl,
      'POST',
      `/events/${event.id}/rsvps`,
      input,
    )
    assert.equal(res.status, 201)
    created.push(res.body)
  }

  const listRes = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${event.id}/rsvps`,
  )
  assert.equal(listRes.status, 200)
  assert.deepEqual(listRes.body, {
    confirmed: [
      {
        id: created[0].id,
        eventId: event.id,
        name: 'Charlie',
        email: 'charlie@example.com',
        status: 'confirmed',
      },
      {
        id: created[1].id,
        eventId: event.id,
        name: 'Alice',
        email: 'alice@example.com',
        status: 'confirmed',
      },
      {
        id: created[2].id,
        eventId: event.id,
        name: 'Bob',
        email: 'bob+rsvp@example.org',
        status: 'confirmed',
      },
    ],
    waitlist: [],
  })
})

test('GET /events/:id/rsvps isolates RSVPs per event and remains readable after event starts', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  const eventA = await createEvent(server.baseUrl, { title: 'Event Alpha', capacity: 5 })
  const eventB = await createEvent(server.baseUrl, { title: 'Event Beta', capacity: 5 })

  const rsvpA = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${eventA.id}/rsvps`, {
    name: 'Alice',
    email: 'alice@example.com',
  })
  assert.equal(rsvpA.status, 201)

  const rsvpB = await requestJson<RsvpView>(server.baseUrl, 'POST', `/events/${eventB.id}/rsvps`, {
    name: 'Bob',
    email: 'bob@example.com',
  })
  assert.equal(rsvpB.status, 201)

  clock.set(DEFAULT_EVENT_STARTS_AT)

  const listA = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${eventA.id}/rsvps`,
  )
  assert.equal(listA.status, 200)
  assert.deepEqual(listA.body, {
    confirmed: [rsvpA.body],
    waitlist: [],
  })

  const listB = await requestJson<EventRsvpsView>(
    server.baseUrl,
    'GET',
    `/events/${eventB.id}/rsvps`,
  )
  assert.equal(listB.status, 200)
  assert.deepEqual(listB.body, {
    confirmed: [rsvpB.body],
    waitlist: [],
  })
})

test('GET /events/:id/rsvps returns 404 not_found for unknown or malformed event ids', async (t) => {
  const clock = createClock(DEFAULT_NOW)
  const server = await startTestServer({ now: clock.now })
  t.after(() => server.close())

  for (const path of ['/events/nonexistent-id/rsvps', '/events/%E0%A4%A/rsvps']) {
    const res = await requestJson<ApiErrorBody>(server.baseUrl, 'GET', path)
    assert.equal(res.status, 404)
    assert.equal(res.body.error.code, 'not_found')
    assert.equal(res.body.error.field, undefined)
  }
})
