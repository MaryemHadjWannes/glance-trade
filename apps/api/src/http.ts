// Small HTTP helpers: JSON responses, CORS and typed errors.

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type,x-app-token',
  'Access-Control-Max-Age': '86400',
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS_HEADERS,
    },
  })
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

/** Parses a JSON object body of at most `maxBytes` (64 KB by default; a shared picture needs more). */
export async function readJson(req: Request, maxBytes = 64_000): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > maxBytes) throw new HttpError(413, 'Body too large')
  try {
    const raw = await req.text()
    if (raw.length > maxBytes) throw new HttpError(413, 'Body too large')
    const body = JSON.parse(raw)
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>
  } catch (err) {
    if (err instanceof HttpError) throw err
  }
  throw new HttpError(400, 'Body must be a JSON object')
}

/** Constant-time string comparison for the shared app token. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
