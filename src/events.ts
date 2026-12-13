import { randomUUID } from 'node:crypto'

interface EventFields {
  title: string
  capacity: number
  startsAt: string
}

interface Event extends EventFields {
  id: string
  confirmed: string[]
  waitlist: string[]
}

export class EventValidationError extends Error {
  readonly field: keyof EventFields

  constructor(field: keyof EventFields, message: string) {
    super(message)
    this.field = field
  }
}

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
  const instant = Date.parse(value)
  return instant > now || (instant === now && /[1-9]/u.test(fraction.slice(3)))
}

function validateEvent(body: Record<string, unknown>, now: number): EventFields {
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (title.length < 3 || title.length > 100) {
    throw new EventValidationError('title', 'Title must have 3 to 100 characters after trimming')
  }
  const { capacity, startsAt } = body
  if (
    typeof capacity !== 'number' ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    capacity > 1000
  ) {
    throw new EventValidationError('capacity', 'Capacity must be an integer from 1 to 1000')
  }
  if (!isFutureDateTime(startsAt, now)) {
    throw new EventValidationError(
      'startsAt',
      'StartsAt must be a future ISO-8601 datetime with a timezone',
    )
  }
  return { title, capacity, startsAt }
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
  }
}
