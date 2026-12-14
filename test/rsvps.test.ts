import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { postJson, postRaw, startEvents as startTestEvents } from './helpers.ts'

const startsAt = '2032-02-29T00:15:00+05:30'
const fixedNow = () => Date.UTC(2032, 1, 28, 18)
const attendee = { name: 'Ada', email: 'ada@example.com' }

function startEvents(t: TestContext, now = fixedNow) {
  return startTestEvents(t, now)
}

async function createEvent(eventsUrl: string, capacity = 2) {
  const res = await postJson(eventsUrl, { title: 'Board game night', capacity, startsAt })
  assert.equal(res.status, 201)
  const { id } = await res.json()
  assert.equal(typeof id, 'string')
  const url = `${eventsUrl}/${id}`
  return { id, url, rsvpsUrl: `${url}/rsvps` }
}

async function assertCounts(
  url: string,
  confirmedCount: number,
  spotsLeft: number,
  waitlistCount = 0,
) {
  const res = await fetch(url)
  assert.equal(res.status, 200)
  const details = await res.json()
  assert.deepEqual(
    {
      confirmedCount: details.confirmedCount,
      spotsLeft: details.spotsLeft,
      waitlistCount: details.waitlistCount,
    },
    { confirmedCount, spotsLeft, waitlistCount },
  )
}

async function assertError(
  res: Response,
  status: number,
  code: string,
  field?: string,
  label?: string,
) {
  assert.equal(res.status, status, label)
  const { error } = await res.json()
  assert.equal(error.code, code, label)
  assert.equal(error.field, field, label)
}

test('lists empty RSVP groups for an Event without RSVPs', async (t) => {
  const event = await createEvent(await startEvents(t))
  const res = await fetch(event.rsvpsUrl)
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { confirmed: [], waitlist: [] })
})

test('lists Confirmed RSVPs in creation order for the requested Event only', async (t) => {
  const eventsUrl = await startEvents(t)
  const event = await createEvent(eventsUrl)
  const otherEvent = await createEvent(eventsUrl)
  const first = await postJson(event.rsvpsUrl, { name: 'Zoe', email: 'zoe@example.com' })
  assert.equal(first.status, 201)
  const { id: firstId } = await first.json()
  const second = await postJson(event.rsvpsUrl, attendee)
  assert.equal(second.status, 201)
  const { id: secondId } = await second.json()
  const other = await postJson(otherEvent.rsvpsUrl, { name: 'Grace', email: 'grace@example.com' })
  assert.equal(other.status, 201)
  await other.json()

  const res = await fetch(event.rsvpsUrl)
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), {
    confirmed: [
      {
        id: firstId,
        eventId: event.id,
        name: 'Zoe',
        email: 'zoe@example.com',
        status: 'confirmed',
      },
      { id: secondId, eventId: event.id, ...attendee, status: 'confirmed' },
    ],
    waitlist: [],
  })
})

test('returns not_found when listing RSVPs for an unknown Event', async (t) => {
  const eventsUrl = await startEvents(t)
  await assertError(await fetch(`${eventsUrl}/missing/rsvps`), 404, 'not_found')
})

test('creates normalized Confirmed RSVPs and updates Event counts after each RSVP', async (t) => {
  const event = await createEvent(await startEvents(t))
  const first = await postJson(event.rsvpsUrl, { name: '  A\t', email: ' Ada+Games@Example.COM ' })
  assert.equal(first.status, 201)
  const one = await first.json()
  assert.equal(typeof one.id, 'string')
  assert.notEqual(one.id, '')
  assert.deepEqual(one, {
    id: one.id,
    eventId: event.id,
    name: 'A',
    email: 'ada+games@example.com',
    status: 'confirmed',
  })
  await assertCounts(event.url, 1, 1)

  const maxName = 'x'.repeat(80)
  const second = await postJson(event.rsvpsUrl, {
    name: ` ${maxName} `,
    email: 'grace@example.com',
  })
  assert.equal(second.status, 201)
  const two = await second.json()
  assert.equal(typeof two.id, 'string')
  assert.notEqual(two.id, '')
  assert.notEqual(two.id, one.id)
  assert.deepEqual(two, {
    id: two.id,
    eventId: event.id,
    name: maxName,
    email: 'grace@example.com',
    status: 'confirmed',
  })
  await assertCounts(event.url, 2, 0)
})

test('rejects missing, non-string, and out-of-range trimmed RSVP names', async (t) => {
  const event = await createEvent(await startEvents(t))
  for (const name of [undefined, 123, '  \t', ` ${'x'.repeat(81)} `]) {
    const res = await postJson(event.rsvpsUrl, { ...attendee, name })
    await assertError(res, 400, 'validation_failed', 'name', JSON.stringify(name))
  }
  await assertCounts(event.url, 0, 2)
})

test('accepts and normalizes RSVP emails with quoted local parts', async (t) => {
  const event = await createEvent(await startEvents(t))
  for (const email of ['"Ada"@Example.COM', '"Ada@\\"Games"@Example.COM']) {
    const res = await postJson(event.rsvpsUrl, { ...attendee, email: ` ${email} ` })
    assert.equal(res.status, 201, email)
    const rsvp = await res.json()
    assert.equal(rsvp.email, email.toLowerCase())
    assert.equal(rsvp.status, 'confirmed')
  }
})

test('rejects missing, non-string, and malformed RSVP emails', async (t) => {
  const event = await createEvent(await startEvents(t))
  for (const email of [
    undefined,
    123,
    ' ',
    'ada.example.com',
    '@example.com',
    'ada@',
    'ada@example',
    'ada@exa mple.com',
    'ada@@example.com',
    'ada..x@example.com',
    'ada@example..com',
    '""@example.com',
    '"ada games"@example.com',
    '"ada@example.com',
    '"ada"example.com',
    '"ada"@example..com',
  ]) {
    const res = await postJson(event.rsvpsUrl, { ...attendee, email })
    await assertError(res, 400, 'validation_failed', 'email', JSON.stringify(email))
  }
  await assertCounts(event.url, 0, 2)
})

test('rejects empty, malformed, and non-object RSVP JSON bodies', async (t) => {
  const event = await createEvent(await startEvents(t))
  for (const body of [undefined, ' \r\n', '{', 'null', '[]', '"ada"', '42', 'true']) {
    const res = await postRaw(event.rsvpsUrl, body)
    await assertError(res, 400, 'invalid_json', undefined, JSON.stringify(body))
  }
  await assertCounts(event.url, 0, 2)
})

test('returns not_found when submitting an RSVP for an unknown Event', async (t) => {
  const eventsUrl = await startEvents(t)
  await assertError(await postJson(`${eventsUrl}/missing/rsvps`, attendee), 404, 'not_found')
})

test('rejects an active duplicate email only on the same Event', async (t) => {
  const eventsUrl = await startEvents(t)
  const first = await createEvent(eventsUrl)
  const second = await createEvent(eventsUrl)
  const created = await postJson(first.rsvpsUrl, attendee)
  assert.equal(created.status, 201)
  await created.json()

  const duplicate = { name: 'Different name', email: ' ADA@EXAMPLE.Com\t' }
  await assertError(await postJson(first.rsvpsUrl, duplicate), 409, 'conflict')
  await assertCounts(first.url, 1, 1)

  const otherEvent = await postJson(second.rsvpsUrl, duplicate)
  assert.equal(otherEvent.status, 201)
  const body = await otherEvent.json()
  assert.equal(body.eventId, second.id)
  assert.equal(body.email, attendee.email)
  await assertCounts(second.url, 1, 1)
})

test('accepts an RSVP just before the Event starts and rejects one at or after start', async (t) => {
  const start = Date.UTC(2032, 1, 28, 18, 45)
  let now = start - 1
  const event = await createEvent(await startEvents(t, () => now))
  const before = await postJson(event.rsvpsUrl, attendee)
  assert.equal(before.status, 201)
  await before.json()

  const other = { name: 'Grace', email: 'grace@example.com' }
  now = start
  await assertError(await postJson(event.rsvpsUrl, other), 409, 'conflict')
  now = start + 1
  await assertError(await postJson(event.rsvpsUrl, other), 409, 'conflict')
  await assertCounts(event.url, 1, 1)
})

async function submitAttendeeRsvp(rsvpsUrl: string): Promise<string> {
  const res = await postJson(rsvpsUrl, attendee)
  assert.equal(res.status, 201)
  const { id, status } = await res.json()
  assert.equal(typeof id, 'string')
  assert.equal(status, 'confirmed')
  return id
}

function cancelRsvp(rsvpsUrl: string, id: string) {
  return fetch(`${rsvpsUrl}/${id}`, { method: 'DELETE' })
}

test('cancels a Confirmed RSVP with an empty 204, frees its spot, and allows a new RSVP', async (t) => {
  const start = Date.parse(startsAt)
  const event = await createEvent(await startEvents(t, () => start - 1), 1)
  const id = await submitAttendeeRsvp(event.rsvpsUrl)
  await assertCounts(event.url, 1, 0)

  const cancelled = await cancelRsvp(event.rsvpsUrl, id)
  assert.equal(cancelled.status, 204)
  assert.equal(await cancelled.text(), '')
  await assertCounts(event.url, 0, 1)

  assert.notEqual(await submitAttendeeRsvp(event.rsvpsUrl), id)
  await assertCounts(event.url, 1, 0)
})

test('returns not_found for unknown, cross-Event, and already-cancelled RSVP targets', async (t) => {
  const eventsUrl = await startEvents(t)
  const event = await createEvent(eventsUrl)
  const otherEvent = await createEvent(eventsUrl)
  const id = await submitAttendeeRsvp(event.rsvpsUrl)

  await assertError(await cancelRsvp(`${eventsUrl}/missing/rsvps`, id), 404, 'not_found')
  await assertError(await cancelRsvp(event.rsvpsUrl, 'missing'), 404, 'not_found')
  await assertError(await cancelRsvp(otherEvent.rsvpsUrl, id), 404, 'not_found')
  await assertCounts(event.url, 1, 1)
  await assertCounts(otherEvent.url, 0, 2)

  const cancelled = await cancelRsvp(event.rsvpsUrl, id)
  assert.equal(cancelled.status, 204)
  await assertError(await cancelRsvp(event.rsvpsUrl, id), 404, 'not_found')
  await assertCounts(event.url, 0, 2)
})

test('rejects cancellation at and after Event start without removing the Confirmed RSVP', async (t) => {
  const start = Date.parse(startsAt)
  let now = start - 1
  const event = await createEvent(await startEvents(t, () => now), 1)
  const id = await submitAttendeeRsvp(event.rsvpsUrl)

  now = start
  await assertError(await cancelRsvp(event.rsvpsUrl, id), 409, 'conflict')
  await assertCounts(event.url, 1, 0)

  now = start + 1
  await assertError(await cancelRsvp(event.rsvpsUrl, id), 409, 'conflict')
  await assertCounts(event.url, 1, 0)
})

test('enqueues overflow RSVPs in FIFO order and increases only the waitlist count', async (t) => {
  const event = await createEvent(await startEvents(t), 1)
  const confirmedId = await submitAttendeeRsvp(event.rsvpsUrl)
  await assertCounts(event.url, 1, 0)

  const overflow = [
    { name: '  Zora ', email: ' ZORA@EXAMPLE.Com ', position: 1 },
    { name: 'Grace', email: 'grace@example.com', position: 2 },
  ]
  const ids = new Set([confirmedId])
  for (const { name, email, position } of overflow) {
    const res = await postJson(event.rsvpsUrl, { name, email })
    assert.equal(res.status, 201)
    const waitlisted = await res.json()
    assert.equal(typeof waitlisted.id, 'string')
    assert.notEqual(waitlisted.id, '')
    assert.equal(ids.has(waitlisted.id), false)
    ids.add(waitlisted.id)
    assert.deepEqual(waitlisted, {
      id: waitlisted.id,
      eventId: event.id,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      status: 'waitlisted',
      position,
    })
    await assertCounts(event.url, 1, 0, position)
  }
})

test('rejects case-insensitive duplicates of confirmed and waitlisted RSVPs at capacity', async (t) => {
  const event = await createEvent(await startEvents(t), 1)
  await submitAttendeeRsvp(event.rsvpsUrl)
  const overflow = await postJson(event.rsvpsUrl, { name: 'Grace', email: 'grace@example.com' })
  assert.equal(overflow.status, 201)
  assert.equal((await overflow.json()).status, 'waitlisted')

  for (const email of ['ADA@EXAMPLE.Com', ' GRACE@EXAMPLE.Com ']) {
    const duplicate = await postJson(event.rsvpsUrl, { name: 'Different name', email })
    await assertError(duplicate, 409, 'conflict', undefined, email)
    await assertCounts(event.url, 1, 0, 1)
  }
})

test('preserves RSVP validation, not-found, and start-time guards at capacity', async (t) => {
  const start = Date.UTC(2032, 1, 28, 18, 45)
  let now = start - 1
  const eventsUrl = await startEvents(t, () => now)
  const event = await createEvent(eventsUrl, 1)
  await submitAttendeeRsvp(event.rsvpsUrl)
  const other = { name: 'Grace', email: 'grace@example.com' }

  await assertError(
    await postJson(event.rsvpsUrl, { ...other, name: ' ' }),
    400,
    'validation_failed',
    'name',
  )
  await assertError(
    await postJson(event.rsvpsUrl, { ...other, email: 'invalid' }),
    400,
    'validation_failed',
    'email',
  )
  await assertError(await postRaw(event.rsvpsUrl, '{'), 400, 'invalid_json')
  await assertError(await postJson(`${eventsUrl}/missing/rsvps`, other), 404, 'not_found')

  now = start
  await assertError(await postJson(event.rsvpsUrl, other), 409, 'conflict')
  await assertCounts(event.url, 1, 0)
})

async function submitNamedAttendeeRsvp(
  event: Awaited<ReturnType<typeof createEvent>>,
  name: string,
) {
  const email = `${name.toLowerCase()}@example.com`
  const res = await postJson(event.rsvpsUrl, { name, email })
  assert.equal(res.status, 201)
  const { id } = await res.json()
  assert.equal(typeof id, 'string')
  return { id, eventId: event.id, name, email }
}

type ListedAttendee = Awaited<ReturnType<typeof submitNamedAttendeeRsvp>>

async function assertRsvpList(
  url: string,
  confirmed: ListedAttendee[],
  waitlist: ListedAttendee[],
) {
  const res = await fetch(url)
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), {
    confirmed: confirmed.map((rsvp) => ({ ...rsvp, status: 'confirmed' })),
    waitlist: waitlist.map((rsvp, index) => ({
      ...rsvp,
      status: 'waitlisted',
      position: index + 1,
    })),
  })
}

async function assertCancelled(url: string, id: string) {
  const res = await cancelRsvp(url, id)
  assert.equal(res.status, 204)
  assert.equal(await res.text(), '')
}

test('promotes in FIFO order and opens a spot only after the Waitlist empties', async (t) => {
  const event = await createEvent(await startEvents(t), 2)
  const first = await submitNamedAttendeeRsvp(event, 'Zoe')
  const second = await submitNamedAttendeeRsvp(event, 'Yasmin')
  const third = await submitNamedAttendeeRsvp(event, 'Uma')
  const fourth = await submitNamedAttendeeRsvp(event, 'Grace')
  const fifth = await submitNamedAttendeeRsvp(event, 'Ada')
  await assertRsvpList(event.rsvpsUrl, [first, second], [third, fourth, fifth])
  await assertCounts(event.url, 2, 0, 3)

  await assertCancelled(event.rsvpsUrl, first.id)
  await assertRsvpList(event.rsvpsUrl, [second, third], [fourth, fifth])
  await assertCounts(event.url, 2, 0, 2)

  await assertCancelled(event.rsvpsUrl, second.id)
  await assertRsvpList(event.rsvpsUrl, [third, fourth], [fifth])
  await assertCounts(event.url, 2, 0, 1)

  await assertCancelled(event.rsvpsUrl, third.id)
  await assertRsvpList(event.rsvpsUrl, [fourth, fifth], [])
  await assertCounts(event.url, 2, 0, 0)

  await assertCancelled(event.rsvpsUrl, fourth.id)
  await assertRsvpList(event.rsvpsUrl, [fifth], [])
  await assertCounts(event.url, 1, 1, 0)
})

test('cancels a middle Waitlisted RSVP without promotion and lets its email rejoin at the tail', async (t) => {
  const event = await createEvent(await startEvents(t), 1)
  const confirmed = await submitNamedAttendeeRsvp(event, 'Zoe')
  const head = await submitNamedAttendeeRsvp(event, 'Uma')
  const middle = await submitNamedAttendeeRsvp(event, 'Grace')
  const tail = await submitNamedAttendeeRsvp(event, 'Ada')
  await assertRsvpList(event.rsvpsUrl, [confirmed], [head, middle, tail])
  await assertCounts(event.url, 1, 0, 3)

  await assertCancelled(event.rsvpsUrl, middle.id)
  await assertRsvpList(event.rsvpsUrl, [confirmed], [head, tail])
  await assertCounts(event.url, 1, 0, 2)

  const res = await postJson(event.rsvpsUrl, { name: middle.name, email: ' GRACE@EXAMPLE.Com ' })
  assert.equal(res.status, 201)
  const rejoined = await res.json()
  assert.equal(typeof rejoined.id, 'string')
  assert.notEqual(rejoined.id, middle.id)
  const replacement = { ...middle, id: rejoined.id }
  assert.deepEqual(rejoined, { ...replacement, status: 'waitlisted', position: 3 })
  await assertRsvpList(event.rsvpsUrl, [confirmed], [head, tail, replacement])
  await assertCounts(event.url, 1, 0, 3)
})

test('rejects cancelling a Waitlisted RSVP at Event start without changing the queue', async (t) => {
  const start = Date.parse(startsAt)
  let now = start - 1
  const event = await createEvent(await startEvents(t, () => now), 1)
  const confirmed = await submitNamedAttendeeRsvp(event, 'Zoe')
  const head = await submitNamedAttendeeRsvp(event, 'Grace')
  const tail = await submitNamedAttendeeRsvp(event, 'Ada')

  now = start
  await assertError(await cancelRsvp(event.rsvpsUrl, head.id), 409, 'conflict')
  await assertRsvpList(event.rsvpsUrl, [confirmed], [head, tail])
  await assertCounts(event.url, 1, 0, 2)
})

test('confirms one RSVP and queues the other when they compete for the last spot', async (t) => {
  const event = await createEvent(await startEvents(t), 1)
  const responses = await Promise.all([
    postJson(event.rsvpsUrl, attendee),
    postJson(event.rsvpsUrl, { name: 'Grace', email: 'grace@example.com' }),
  ])
  const rsvps = await Promise.all(
    responses.map(async (res) => {
      assert.equal(res.status, 201)
      return res.json()
    }),
  )
  assert.deepEqual(rsvps.map((rsvp) => rsvp.status).sort(), ['confirmed', 'waitlisted'])
  assert.equal(rsvps.find((rsvp) => rsvp.status === 'waitlisted')?.position, 1)
  await assertRsvpList(
    event.rsvpsUrl,
    rsvps.filter((rsvp) => rsvp.status === 'confirmed'),
    rsvps.filter((rsvp) => rsvp.status === 'waitlisted'),
  )
  await assertCounts(event.url, 1, 0, 1)
})
