import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { LambdaFunctionURLEvent } from 'aws-lambda'
import { createHandler, type Deps } from '../src/relay.js'
import type { Outcome } from '../src/target.js'

describe('handler', () => {
  const TOKEN = 'secret-token'

  function setup(fire: (request: string) => Promise<Outcome> = async () => ok) {
    const claimed = new Set<string>()
    const asked: string[] = []
    const askedGemini: string[] = []
    const deps: Deps = {
      webhookToken: async () => TOKEN,
      claim: async (id) => (claimed.has(id) ? false : (claimed.add(id), true)),
      release: async (id) => void claimed.delete(id),
      targets: {
        claude: async (request) => (asked.push(request), fire(request)),
        gemini: async (request) => (askedGemini.push(request), ok),
      },
      log: () => {},
    }
    return { handler: createHandler(deps), asked, askedGemini, claimed }
  }
  const ok: Outcome = { ok: true, status: 200, detail: 'https://claude.ai/code/session_123' }

  /** Builds the request the Index app sends: multipart, base64-encoded by the Function URL. */
  async function ringEvent(
    fields: Record<string, string>,
    { token = TOKEN, delivery = 'd-1', method = 'POST' } = {},
  ): Promise<LambdaFunctionURLEvent> {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    const req = new Request('https://relay.example/', { method: 'POST', body: form })
    const body = Buffer.from(await req.arrayBuffer()).toString('base64')
    return {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': req.headers.get('content-type')!,
        'X-Index-Trigger': 'single-click-hold',
        'X-Index-Delivery': delivery,
      },
      body,
      isBase64Encoded: true,
      requestContext: { http: { method } },
    } as unknown as LambdaFunctionURLEvent
  }
  const recording = (transcription: string) => ({ transcription, recordedAt: '1765500000000', client: 'ring' })

  it('starts a Claude session for "Ask Claude …"', async () => {
    const { handler, asked } = setup()
    const res = await handler(await ringEvent(recording('Ask Claude what is a Pebble Index')))
    assert.equal(res.statusCode, 200)
    assert.equal(res.body, ok.detail)
    assert.deepEqual(asked, ['what is a Pebble Index'])
  })

  it('sends "Ask Gemini …" to the Gemini target', async () => {
    const { handler, asked, askedGemini } = setup()
    const res = await handler(await ringEvent(recording('Ask Gemini how far away is the moon')))
    assert.equal(res.statusCode, 200)
    assert.deepEqual(askedGemini, ['how far away is the moon'])
    assert.equal(asked.length, 0)
  })

  it('rejects a wrong token without reading the body', async () => {
    const { handler, asked } = setup()
    const res = await handler(await ringEvent(recording('Ask Claude anything'), { token: 'nope' }))
    assert.equal(res.statusCode, 401)
    assert.equal(asked.length, 0)
  })

  it('acknowledges the app’s test event without firing', async () => {
    const { handler, asked } = setup()
    const res = await handler(await ringEvent({ ...recording('Ask Claude test'), test: 'true' }))
    assert.equal(res.statusCode, 200)
    assert.equal(asked.length, 0)
  })

  it('acknowledges and drops recordings with no trigger phrase', async () => {
    const { handler, asked } = setup()
    const res = await handler(await ringEvent(recording('Pick up dry cleaning')))
    assert.equal(res.statusCode, 200)
    assert.equal(asked.length, 0)
  })

  it('fires once per delivery id, however often the app retries', async () => {
    const { handler, asked } = setup()
    const event = await ringEvent(recording('Ask Claude once only'))
    assert.equal((await handler(event)).statusCode, 200)
    const again = await handler(event)
    assert.equal(again.statusCode, 200)
    assert.equal(again.body, 'duplicate delivery')
    assert.equal(asked.length, 1)
  })

  it('returns 503 on transient failures and lets the retry through', async () => {
    let attempts = 0
    const { handler, asked } = setup(async () =>
      ++attempts === 1 ? { ok: false, status: 529, detail: 'overloaded' } : ok,
    )
    const event = await ringEvent(recording('Ask Claude try again'))
    assert.equal((await handler(event)).statusCode, 503)
    assert.equal((await handler(event)).statusCode, 200)
    assert.equal(asked.length, 2)
  })

  it('treats a network error as transient', async () => {
    const { handler } = setup(async () => {
      throw new Error('ETIMEDOUT')
    })
    assert.equal((await handler(await ringEvent(recording('Ask Claude hello')))).statusCode, 503)
  })

  it('returns 424, which the app does not retry, on permanent failures', async () => {
    const { handler, claimed } = setup(async () => ({ ok: false, status: 401, detail: 'invalid token' }))
    const res = await handler(await ringEvent(recording('Ask Claude hello')))
    assert.equal(res.statusCode, 424)
    assert.equal(claimed.size, 0, 'claim released so a manual Retry can go through')
  })

  it('explains a missing transcription', async () => {
    const { handler } = setup()
    const res = await handler(await ringEvent({ recordedAt: '1', client: 'ring' }))
    assert.equal(res.statusCode, 400)
    assert.match(res.body!, /Transcription only/)
  })

  it('rejects other methods', async () => {
    const { handler } = setup()
    assert.equal((await handler(await ringEvent({}, { method: 'GET' }))).statusCode, 405)
  })
})
