import type { IncomingMessage, ServerResponse } from 'node:http'

export type ErrorCode = 'validation_failed' | 'not_found' | 'conflict' | 'invalid_json'

export interface ApiErrorBody {
  error: {
    code: ErrorCode
    message: string
    field?: string
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

export function sendNoContent(res: ServerResponse): void {
  res.writeHead(204)
  res.end()
}

export function sendError(
  res: ServerResponse,
  status: number,
  code: ErrorCode,
  message: string,
  field?: string,
): void {
  const body: ApiErrorBody = {
    error: field === undefined ? { code, message } : { code, message, field },
  }
  sendJson(res, status, body)
}

export class HttpError extends Error {
  readonly status: number
  readonly code: ErrorCode
  readonly field?: string

  constructor(status: number, code: ErrorCode, message: string, field?: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
    this.field = field
  }
}

export class InvalidJsonError extends Error {
  constructor(message = 'Request body must be valid JSON') {
    super(message)
    this.name = 'InvalidJsonError'
  }
}

const JSON_WHITESPACE_ONLY_RE = /^[ \t\n\r]*$/

export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (JSON_WHITESPACE_ONLY_RE.test(raw)) {
    throw new InvalidJsonError('Request body is empty')
  }
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw new InvalidJsonError()
  }
}

export async function readJsonObject(req: IncomingMessage): Promise<Record<string, unknown>> {
  const body = await readJsonBody(req)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new InvalidJsonError('Request body must be a JSON object')
  }
  return body as Record<string, unknown>
}
