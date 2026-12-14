import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { postJson as postEvent, postRaw, startEvents as startTestEvents } from './helpers.ts'

const now = () => Date.UTC(2032, 1, 28, 19)
const validEvent = { title: 'Board game night', capacity: 2, startsAt: '2032-02-29T00:15:00Z' }

function startEvents(t: TestContext, clock = now) {
  return startTestEvents(t, clock)
}

test('creates and retrieves an Event with a trimmed title and empty Capacity counts', async (t) => {
  const url = await startEvents(t)
  const payload = JSON.stringify({ ...validEvent, title: '  Board game night\t' })
  const created = await postRaw(url, ` \t${payload}\r\n`)
  assert.equal(created.status, 201)
  const body = await created.json()
  assert.equal(typeof body.id, 'string')
  assert.notEqual(body.id, '')
  const expected = { id: body.id, ...validEvent, confirmedCount: 0, waitlistCount: 0, spotsLeft: 2 }
  assert.deepEqual(body, expected)

  const found = await fetch(`${url}/${body.id}`)
  assert.equal(found.status, 200)
  assert.deepEqual(await found.json(), expected)
})

test('accepts inclusive title and Capacity bounds and preserves offset timestamps', async (t) => {
  const url = await startEvents(t)
  const minimum = await postEvent(url, {
    title: 'ABC',
    capacity: 1,
    startsAt: '2032-02-29T00:45:00+05:30',
  })
  assert.equal(minimum.status, 201)
  const first = await minimum.json()
  assert.equal(first.startsAt, '2032-02-29T00:45:00+05:30')
  assert.equal(first.spotsLeft, 1)

  const maximum = await postEvent(url, {
    title: 'x'.repeat(100),
    capacity: 1000,
    startsAt: '2032-02-29T23:45:00.123-03:30',
  })
  assert.equal(maximum.status, 201)
  const second = await maximum.json()
  assert.equal(second.startsAt, '2032-02-29T23:45:00.123-03:30')
  assert.equal(second.spotsLeft, 1000)
  assert.notEqual(second.id, first.id)
})

test('rejects missing, non-string, and out-of-range trimmed titles', async (t) => {
  const url = await startEvents(t)
  for (const title of [undefined, 123, '  ab  ', 'x'.repeat(101)]) {
    await assertValidationFailure(url, 'title', title)
  }
})

test('rejects missing, non-integer, and out-of-range capacities', async (t) => {
  const url = await startEvents(t)
  for (const capacity of [undefined, '2', 1.5, 0, 1001]) {
    await assertValidationFailure(url, 'capacity', capacity)
  }
})

test('rejects invalid startsAt values and instants at or before the injected clock', async (t) => {
  const url = await startEvents(t)
  for (const startsAt of [
    undefined,
    now() + 1,
    'Sun, 29 Feb 2032 12:00:00 GMT',
    '2032-02-29T12:00:00',
    '2032-02-29T12:00:00+0530',
    '2032-02-30T00:15:00+05:30',
    '2033-02-29T12:00:00Z',
    '2032-04-31T23:45:00-03:30',
    '2032-02-29T12:60:00Z',
    '2032-02-29T12:00:00+24:00',
    '2032-02-29T00:30:00+05:30',
    '2032-02-29T00:15:00+05:30',
  ]) {
    await assertValidationFailure(url, 'startsAt', startsAt)
  }
})

test('rejects Event creation at the parsed start millisecond even with finer precision', async (t) => {
  const startsAt = '2032-02-29T00:15:00.0001Z'
  const url = await startEvents(t, () => Date.parse(startsAt))
  await assertValidationFailure(url, 'startsAt', startsAt)
})

async function assertValidationFailure(
  url: string,
  field: keyof typeof validEvent,
  value: unknown,
) {
  const label = `${field}: ${JSON.stringify(value)}`
  const res = await postEvent(url, { ...validEvent, [field]: value })
  assert.equal(res.status, 400, label)
  const { error } = await res.json()
  assert.equal(error.code, 'validation_failed', label)
  assert.equal(error.field, field, label)
}

test('rejects empty, malformed, and non-object JSON as invalid_json', async (t) => {
  const url = await startEvents(t)
  const nonJsonWhitespace = `\u00a0${JSON.stringify(validEvent)}\u00a0`
  for (const body of [
    undefined,
    '  \n',
    '{',
    'null',
    '[]',
    '"event"',
    '42',
    'true',
    nonJsonWhitespace,
  ]) {
    const res = await postRaw(url, body)
    assert.equal(res.status, 400, JSON.stringify(body))
    const { error } = await res.json()
    assert.equal(error.code, 'invalid_json', JSON.stringify(body))
    assert.equal(error.field, undefined)
  }
})

test('returns not_found for an unknown Event id', async (t) => {
  const url = await startEvents(t)
  const res = await fetch(`${url}/not-an-event`)
  assert.equal(res.status, 404)
  const { error } = await res.json()
  assert.equal(error.code, 'not_found')
})
