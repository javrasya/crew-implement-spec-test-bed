import { randomUUID } from 'node:crypto'
import { HttpError } from './http.ts'
import {
  type ConfirmedRsvpRecord,
  type ConfirmedRsvpView,
  type EventRsvpsView,
  type RsvpRecord,
  type RsvpView,
  type WaitlistedRsvpRecord,
  type WaitlistedRsvpView,
  toRsvpView,
  validateCreateRsvpInput,
} from './rsvps.ts'

export interface EventRecord {
  id: string
  title: string
  capacity: number
  startsAt: string
  startsAtMs: number
  confirmedCount: number
  waitlist: string[]
  rsvps: Map<string, RsvpRecord>
  activeEmails: Set<string>
}

export interface EventView {
  id: string
  title: string
  capacity: number
  startsAt: string
  confirmedCount: number
  waitlistCount: number
  spotsLeft: number
}

export interface CreateEventInput {
  title: string
  capacity: number
  startsAt: string
  startsAtMs: number
}

const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|([+-])(\d{2}):(\d{2}))$/

function parseStrictIsoTimestamp(value: string): number | null {
  const match = ISO_TIMESTAMP_RE.exec(value)
  if (!match) {
    return null
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] === undefined ? 0 : Number(match[6])
  const fraction = match[7]

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  if (hour > 24 || minute > 59 || second > 59) {
    return null
  }
  if (
    hour === 24 &&
    (minute !== 0 || second !== 0 || (fraction !== undefined && !/^0+$/.test(fraction)))
  ) {
    return null
  }

  // Validate calendar day independently of timezone offset and without Date.UTC's 0..99 -> 1900..1999 remapping.
  const calendarDate = new Date(0)
  calendarDate.setUTCFullYear(year, month - 1, day)
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return null
  }

  if (match[8] !== 'Z') {
    const offsetHour = Number(match[10])
    const offsetMinute = Number(match[11])
    if (offsetHour > 23 || offsetMinute > 59) {
      return null
    }
  }

  const parsedMs = Date.parse(value)
  return Number.isNaN(parsedMs) ? null : parsedMs
}

export function validateCreateEventInput(
  body: Record<string, unknown>,
  nowMs: number,
): CreateEventInput {
  if (typeof body.title !== 'string') {
    throw new HttpError(400, 'validation_failed', 'title must be a string', 'title')
  }
  const title = body.title.trim()
  if (title.length < 3 || title.length > 100) {
    throw new HttpError(
      400,
      'validation_failed',
      'title must be between 3 and 100 characters',
      'title',
    )
  }

  if (
    typeof body.capacity !== 'number' ||
    !Number.isInteger(body.capacity) ||
    body.capacity < 1 ||
    body.capacity > 1000
  ) {
    throw new HttpError(
      400,
      'validation_failed',
      'capacity must be an integer between 1 and 1000',
      'capacity',
    )
  }

  if (typeof body.startsAt !== 'string') {
    throw new HttpError(
      400,
      'validation_failed',
      'startsAt must be an ISO-8601 timestamp with timezone',
      'startsAt',
    )
  }
  const startsAtMs = parseStrictIsoTimestamp(body.startsAt)
  if (startsAtMs === null) {
    throw new HttpError(
      400,
      'validation_failed',
      'startsAt must be a valid ISO-8601 timestamp with explicit timezone (Z or ±HH:MM)',
      'startsAt',
    )
  }
  if (startsAtMs <= nowMs) {
    throw new HttpError(400, 'validation_failed', 'startsAt must be in the future', 'startsAt')
  }

  return {
    title,
    capacity: body.capacity,
    startsAt: body.startsAt,
    startsAtMs,
  }
}

export function toEventView(event: EventRecord): EventView {
  return {
    id: event.id,
    title: event.title,
    capacity: event.capacity,
    startsAt: event.startsAt,
    confirmedCount: event.confirmedCount,
    waitlistCount: event.waitlist.length,
    spotsLeft: Math.max(0, event.capacity - event.confirmedCount),
  }
}

export class EventStore {
  readonly #events = new Map<string, EventRecord>()

  #getEventOrThrow(id: string): EventRecord {
    const event = this.#events.get(id)
    if (!event) {
      throw new HttpError(404, 'not_found', `Event not found: ${id}`)
    }
    return event
  }

  create(input: CreateEventInput): EventView {
    const record: EventRecord = {
      id: randomUUID(),
      title: input.title,
      capacity: input.capacity,
      startsAt: input.startsAt,
      startsAtMs: input.startsAtMs,
      confirmedCount: 0,
      waitlist: [],
      rsvps: new Map(),
      activeEmails: new Set(),
    }
    this.#events.set(record.id, record)
    return toEventView(record)
  }

  get(id: string): EventView {
    return toEventView(this.#getEventOrThrow(id))
  }

  listRsvps(eventId: string): EventRsvpsView {
    const event = this.#getEventOrThrow(eventId)
    const confirmed: ConfirmedRsvpView[] = []

    for (const rsvp of event.rsvps.values()) {
      if (rsvp.status === 'confirmed') {
        confirmed.push(toRsvpView(rsvp))
      }
    }

    const waitlist: WaitlistedRsvpView[] = []
    for (const [index, rsvpId] of event.waitlist.entries()) {
      const rsvp = event.rsvps.get(rsvpId)
      if (rsvp?.status === 'waitlisted') {
        waitlist.push(toRsvpView(rsvp, index + 1))
      }
    }

    return { confirmed, waitlist }
  }

  createRsvp(eventId: string, body: Record<string, unknown>, nowMs: number): RsvpView {
    const event = this.#getEventOrThrow(eventId)
    const input = validateCreateRsvpInput(body)
    if (nowMs >= event.startsAtMs) {
      throw new HttpError(409, 'conflict', 'Event has already started')
    }
    if (event.activeEmails.has(input.email)) {
      throw new HttpError(409, 'conflict', 'Email already has an active RSVP for this event')
    }

    if (event.confirmedCount < event.capacity) {
      const rsvp: ConfirmedRsvpRecord = {
        id: randomUUID(),
        eventId,
        name: input.name,
        email: input.email,
        status: 'confirmed',
      }
      event.rsvps.set(rsvp.id, rsvp)
      event.activeEmails.add(rsvp.email)
      event.confirmedCount += 1
      return toRsvpView(rsvp)
    }

    const rsvp: WaitlistedRsvpRecord = {
      id: randomUUID(),
      eventId,
      name: input.name,
      email: input.email,
      status: 'waitlisted',
    }
    event.rsvps.set(rsvp.id, rsvp)
    event.activeEmails.add(rsvp.email)
    event.waitlist.push(rsvp.id)
    return toRsvpView(rsvp, event.waitlist.length)
  }

  cancelRsvp(eventId: string, rsvpId: string, nowMs: number): void {
    const event = this.#getEventOrThrow(eventId)
    const rsvp = event.rsvps.get(rsvpId)
    if (!rsvp) {
      throw new HttpError(404, 'not_found', `RSVP not found: ${rsvpId}`)
    }
    if (nowMs >= event.startsAtMs) {
      throw new HttpError(409, 'conflict', 'Event has already started')
    }

    event.rsvps.delete(rsvpId)
    event.activeEmails.delete(rsvp.email)

    if (rsvp.status === 'waitlisted') {
      const waitlistIndex = event.waitlist.indexOf(rsvpId)
      if (waitlistIndex !== -1) {
        event.waitlist.splice(waitlistIndex, 1)
      }
      return
    }

    const promotedId = event.waitlist.shift()
    if (promotedId !== undefined) {
      const promoted = event.rsvps.get(promotedId)
      if (promoted) {
        event.rsvps.set(promotedId, {
          id: promoted.id,
          eventId: promoted.eventId,
          name: promoted.name,
          email: promoted.email,
          status: 'confirmed',
        })
      }
      return
    }

    event.confirmedCount -= 1
  }
}
