import { createHash, timingSafeEqual } from 'node:crypto'
import type { APIGatewayProxyStructuredResultV2 as Reply, LambdaFunctionURLEvent } from 'aws-lambda'
import { matchRoute, type TargetName } from './routes.js'
import type { Outcome, Target } from './target.js'

/**
 * Receives the Pebble Index 01 webhook and routes each recording by its opening words
 * (src/routes.ts) to a target (src/targets/).
 *
 * The Index app allows one webhook per gesture, so this relay is the single entry point for
 * every ring integration. Recordings that match no route are acknowledged and dropped, which is
 * the common case when the gesture also goes to the Index agent with "Also send to webhook" on.
 *
 * Webhook format: https://developer.repebble.com/index-01/webhooks/
 */

export interface Deps {
  webhookToken(): Promise<string>
  /** Records a delivery id; resolves false if it was already recorded. */
  claim(deliveryId: string): Promise<boolean>
  release(deliveryId: string): Promise<void>
  targets: Record<TargetName, Target>
  log(message: string, fields?: Record<string, unknown>): void
}

export function createHandler(deps: Deps) {
  return async (event: LambdaFunctionURLEvent): Promise<Reply> => {
    if (event.requestContext.http.method !== 'POST') return reply(405, 'method not allowed')

    const headers = lowercaseKeys(event.headers)
    if (!sameSecret(headers['authorization'] ?? '', `Bearer ${await deps.webhookToken()}`)) {
      // Length only, never the value: enough to spot the wrong token pasted into the app.
      deps.log('unauthorized', { length: headers['authorization']?.length ?? 0 })
      return reply(401, 'unauthorized')
    }

    let form: FormData
    try {
      form = await parseMultipart(event, headers['content-type'])
    } catch {
      return reply(400, 'expected multipart/form-data')
    }

    // "Send test event" in the Index app: reaching here proves the URL and token are right.
    if (form.get('test') === 'true') return reply(200, 'test event received')

    const transcription = form.get('transcription')
    if (typeof transcription !== 'string') {
      return reply(400, 'no transcription: set the gesture payload to "Transcription only" or "Both"')
    }

    const match = matchRoute(transcription)
    if (!match) return reply(200, 'ignored: no trigger phrase')
    if (!match.request) return reply(200, `ignored: nothing said after the ${match.route.name} phrase`)

    // The app retries failed deliveries with the same id, and targets generally aren't
    // idempotent (Claude's fire endpoint has no idempotency key), so a lost response would
    // otherwise run the request twice.
    const deliveryId = headers['x-index-delivery']
    if (deliveryId && !(await deps.claim(deliveryId))) return reply(200, 'duplicate delivery')

    const target = match.route.target
    const outcome = await deps.targets[target](match.request)
      .catch((err: unknown): Outcome => ({ ok: false, status: 0, detail: String(err) }))

    const fields = { route: match.route.name, target, deliveryId, chars: match.request.length, status: outcome.status }
    if (outcome.ok) {
      deps.log('delivered', { ...fields, detail: outcome.detail })
      return reply(200, outcome.detail)
    }

    if (deliveryId) await deps.release(deliveryId)
    deps.log('failed', { ...fields, detail: outcome.detail })
    // The app retries 408, 429 and 5xx every minute, up to 10 times. Report transient failures
    // as 503 so it does; anything else as 424, which it won't retry but lists under Recent runs
    // with a Retry button for after the cause (say, a revoked routine token) is fixed.
    const transient = outcome.status === 0 || outcome.status === 408 || outcome.status === 429 || outcome.status >= 500
    return reply(transient ? 503 : 424, `${match.route.name} failed (${outcome.status}): ${outcome.detail}`)
  }
}

async function parseMultipart(event: LambdaFunctionURLEvent, contentType: string | undefined): Promise<FormData> {
  const body = Buffer.from(event.body ?? '', event.isBase64Encoded ? 'base64' : 'utf8')
  return new Response(body, { headers: { 'content-type': contentType ?? '' } }).formData()
}

/** Constant-time comparison that does not leak the expected length. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(given), digest(expected))
}

function lowercaseKeys(headers: Record<string, string | undefined>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
}

function reply(statusCode: number, body: string): Reply {
  return { statusCode, headers: { 'content-type': 'text/plain; charset=utf-8' }, body }
}
