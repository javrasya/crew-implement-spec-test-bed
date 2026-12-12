import { HttpError } from './http.ts'

export type RsvpStatus = 'confirmed'

export interface RsvpRecord {
  id: string
  eventId: string
  name: string
  email: string
  status: RsvpStatus
}

export interface RsvpView {
  id: string
  eventId: string
  name: string
  email: string
  status: RsvpStatus
}

export interface CreateRsvpInput {
  name: string
  email: string
}

const EMAIL_LOCAL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/
const EMAIL_DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const EMAIL_TLD_RE = /^[a-z]{2,63}$/

function isValidEmail(email: string): boolean {
  if (email.length === 0 || email.length > 254 || /\s/.test(email)) {
    return false
  }

  const atIndex = email.indexOf('@')
  if (atIndex <= 0 || atIndex !== email.lastIndexOf('@')) {
    return false
  }

  const local = email.slice(0, atIndex)
  const domain = email.slice(atIndex + 1)

  if (
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !EMAIL_LOCAL_RE.test(local)
  ) {
    return false
  }

  if (domain.length === 0 || domain.length > 253) {
    return false
  }

  const labels = domain.split('.')
  if (labels.length < 2) {
    return false
  }

  for (const label of labels) {
    if (!EMAIL_DOMAIN_LABEL_RE.test(label)) {
      return false
    }
  }

  const tld = labels[labels.length - 1]
  return EMAIL_TLD_RE.test(tld)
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

export function toRsvpView(rsvp: RsvpRecord): RsvpView {
  return {
    id: rsvp.id,
    eventId: rsvp.eventId,
    name: rsvp.name,
    email: rsvp.email,
    status: rsvp.status,
  }
}
