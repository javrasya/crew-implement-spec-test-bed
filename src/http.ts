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

export class InvalidJsonError extends Error {
  constructor(message = 'Request body must be valid JSON') {
    super(message)
    this.name = 'InvalidJsonError'
  }
}

export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (/^[ \t\r\n]*$/.test(raw)) {
    throw new InvalidJsonError('Request body is empty')
  }
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw new InvalidJsonError()
  }
}
