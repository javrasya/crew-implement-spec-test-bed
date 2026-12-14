import { randomUUID } from 'node:crypto'

interface EventFields {
  title: string
  capacity: number
  startsAt: string
}

interface RsvpFields {
  name: string
  email: string
}

interface Rsvp extends RsvpFields {
  id: string
}

interface ConfirmedRsvp extends Rsvp {
  eventId: string
  status: 'confirmed'
}

interface WaitlistedRsvp extends Rsvp {
  eventId: string
  status: 'waitlisted'
  position: number
}

interface Event extends EventFields {
  id: string
  confirmed: Rsvp[]
  waitlist: Rsvp[]
}

type ValidationField = keyof EventFields | keyof RsvpFields

export class ValidationError extends Error {
  readonly field: ValidationField

  constructor(field: ValidationField, message: string) {
    super(message)
    this.field = field
  }
}

export class RsvpConflictError extends Error {}

const dateTime =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):\d{2}(?::\d{2}(?:\.(\d+))?)?(?:Z|[+-]\d{2}:\d{2})$/u

function isFutureDateTime(value: unknown, now: number): value is string {
  if (typeof value !== 'string') return false
  const parts = dateTime.exec(value)
  if (!parts) return false
  const [, yearText, monthText, dayText, hour, fraction = ''] = parts
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  // Date.parse can roll invalid calendar dates into the next month.
  if (month < 1 || month > 12 || day < 1 || day > monthLengths[month - 1]) return false
  if (hour === '24' && /[1-9]/u.test(fraction)) return false
  return startsAfter(value, now)
}

function startsAfter(startsAt: string, now: number): boolean {
  return Date.parse(startsAt) > now
}

function validateEvent(body: Record<string, unknown>, now: number): EventFields {
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (title.length < 3 || title.length > 100) {
    throw new ValidationError('title', 'Title must have 3 to 100 characters after trimming')
  }
  const { capacity, startsAt } = body
  if (
    typeof capacity !== 'number' ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    capacity > 1000
  ) {
    throw new ValidationError('capacity', 'Capacity must be an integer from 1 to 1000')
  }
  if (!isFutureDateTime(startsAt, now)) {
    throw new ValidationError(
      'startsAt',
      'StartsAt must be a future ISO-8601 datetime with a timezone',
    )
  }
  return { title, capacity, startsAt }
}

// Quoted local parts allow visible ASCII, with quotes and backslashes escaped.
const emailAddress =
  /^(?:[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*|"(?:[\x21\x23-\x5b\x5d-\x7e]|\\[!-~])+")@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u

function validateRsvp(body: Record<string, unknown>): RsvpFields {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (name.length < 1 || name.length > 80) {
    throw new ValidationError('name', 'Name must have 1 to 80 characters after trimming')
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!emailAddress.test(email)) {
    throw new ValidationError('email', 'Email must be a valid email address')
  }
  return { name, email }
}

function eventDetails(event: Event) {
  const { id, title, capacity, startsAt, confirmed, waitlist } = event
  return {
    id,
    title,
    capacity,
    startsAt,
    confirmedCount: confirmed.length,
    waitlistCount: waitlist.length,
    spotsLeft: capacity - confirmed.length,
  }
}

function confirmedRsvp(rsvp: Rsvp, eventId: string): ConfirmedRsvp {
  return { ...rsvp, eventId, status: 'confirmed' }
}

function waitlistedRsvp(rsvp: Rsvp, eventId: string, queueIndex: number): WaitlistedRsvp {
  return { ...rsvp, eventId, status: 'waitlisted', position: queueIndex + 1 }
}

export function createEventStore() {
  const events = new Map<string, Event>()
  return {
    create(body: Record<string, unknown>, now: number) {
      const event: Event = {
        ...validateEvent(body, now),
        id: randomUUID(),
        confirmed: [],
        waitlist: [],
      }
      events.set(event.id, event)
      return eventDetails(event)
    },
    get(id: string) {
      const event = events.get(id)
      return event && eventDetails(event)
    },
    listRsvps(eventId: string) {
      const event = events.get(eventId)
      if (!event) return undefined
      return {
        confirmed: event.confirmed.map((rsvp) => confirmedRsvp(rsvp, eventId)),
        waitlist: event.waitlist.map((rsvp, index) => waitlistedRsvp(rsvp, eventId, index)),
      }
    },
    submitRsvp(eventId: string, body: Record<string, unknown>, now: number) {
      const event = events.get(eventId)
      if (!event) return undefined
      const attendee = validateRsvp(body)
      if (!startsAfter(event.startsAt, now)) {
        throw new RsvpConflictError('Event has already started')
      }
      const matchesEmail = (rsvp: Rsvp) => rsvp.email === attendee.email
      if (event.confirmed.some(matchesEmail) || event.waitlist.some(matchesEmail)) {
        throw new RsvpConflictError('Email already has an active RSVP for this Event')
      }
      const rsvp = { id: randomUUID(), ...attendee }
      if (event.confirmed.length >= event.capacity) {
        const queueIndex = event.waitlist.length
        event.waitlist.push(rsvp)
        return waitlistedRsvp(rsvp, eventId, queueIndex)
      }
      event.confirmed.push(rsvp)
      return confirmedRsvp(rsvp, eventId)
    },
    cancelRsvp(eventId: string, rsvpId: string, now: number): boolean {
      const event = events.get(eventId)
      if (!event) return false
      const matchesId = (rsvp: Rsvp) => rsvp.id === rsvpId
      const confirmedIndex = event.confirmed.findIndex(matchesId)
      const waitlistIndex = confirmedIndex === -1 ? event.waitlist.findIndex(matchesId) : -1
      if (confirmedIndex === -1 && waitlistIndex === -1) return false
      if (!startsAfter(event.startsAt, now)) {
        throw new RsvpConflictError('Event has already started')
      }
      if (confirmedIndex !== -1) {
        event.confirmed.splice(confirmedIndex, 1)
        const promoted = event.waitlist.shift()
        if (promoted) event.confirmed.push(promoted)
      } else {
        event.waitlist.splice(waitlistIndex, 1)
      }
      return true
    },
  }
}
