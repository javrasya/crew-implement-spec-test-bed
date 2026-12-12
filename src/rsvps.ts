import { HttpError } from './http.ts'

export type RsvpStatus = 'confirmed' | 'waitlisted'

interface RsvpBase {
  id: string
  eventId: string
  name: string
  email: string
}

export interface ConfirmedRsvpRecord extends RsvpBase {
  status: 'confirmed'
}

export interface WaitlistedRsvpRecord extends RsvpBase {
  status: 'waitlisted'
}

export type RsvpRecord = ConfirmedRsvpRecord | WaitlistedRsvpRecord

export interface ConfirmedRsvpView extends RsvpBase {
  status: 'confirmed'
}

export interface WaitlistedRsvpView extends RsvpBase {
  status: 'waitlisted'
  position: number
}

export type RsvpView = ConfirmedRsvpView | WaitlistedRsvpView

export interface EventRsvpsView {
  confirmed: ConfirmedRsvpView[]
  waitlist: WaitlistedRsvpView[]
}

export interface CreateRsvpInput {
  name: string
  email: string
}

function isValidEmail(email: string): boolean {
  if (email.length === 0 || /\s/.test(email)) {
    return false
  }

  const atIndex = email.indexOf('@')
  if (atIndex <= 0 || atIndex !== email.lastIndexOf('@')) {
    return false
  }

  const domain = email.slice(atIndex + 1)
  const labels = domain.split('.')
  if (labels.length < 2) {
    return false
  }

  return labels.every((label) => label.length > 0)
}

export function validateCreateRsvpInput(body: Record<string, unknown>): CreateRsvpInput {
  if (typeof body.name !== 'string') {
    throw new HttpError(400, 'validation_failed', 'name must be a string', 'name')
  }
  const name = body.name.trim()
  if (name.length < 1 || name.length > 80) {
    throw new HttpError(
      400,
      'validation_failed',
      'name must be between 1 and 80 characters',
      'name',
    )
  }

  if (typeof body.email !== 'string') {
    throw new HttpError(400, 'validation_failed', 'email must be a string', 'email')
  }
  const email = body.email.trim().toLowerCase()
  if (!isValidEmail(email)) {
    throw new HttpError(400, 'validation_failed', 'email must be a valid email address', 'email')
  }

  return { name, email }
}

export function toRsvpView(rsvp: ConfirmedRsvpRecord): ConfirmedRsvpView
export function toRsvpView(rsvp: WaitlistedRsvpRecord, position: number): WaitlistedRsvpView
export function toRsvpView(rsvp: RsvpRecord, position?: number): RsvpView {
  if (rsvp.status === 'waitlisted') {
    if (position === undefined) {
      throw new Error(`Waitlisted RSVP ${rsvp.id} requires a queue position`)
    }
    return {
      id: rsvp.id,
      eventId: rsvp.eventId,
      name: rsvp.name,
      email: rsvp.email,
      status: 'waitlisted',
      position,
    }
  }
  return {
    id: rsvp.id,
    eventId: rsvp.eventId,
    name: rsvp.name,
    email: rsvp.email,
    status: 'confirmed',
  }
}
