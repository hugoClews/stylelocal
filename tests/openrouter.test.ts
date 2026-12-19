import assert from 'node:assert/strict'
import { test } from 'node:test'

import { classifyProviderFailure, retryDelayMs } from '../src/lib/openrouter'

/** The shape OpenRouter returned on 15 Dec 2026 when Google refused every request. */
const googleRefusal = JSON.stringify({
  error: {
    message: 'Provider returned error',
    code: 502,
    metadata: {
      provider_name: 'Google',
      raw: JSON.stringify({
        error: {
          code: 403,
          message:
            'Request rejected due to terms of use violation. Your account has been flagged for suspicious activity. Please check the email associated with your account for more details.',
          status: 'PERMISSION_DENIED',
        },
      }),
    },
  },
})

test('a Google 403 wrapped in an OpenRouter 502 is a refusal, with the full message', () => {
  const failure = classifyProviderFailure(502, googleRefusal)
  assert.equal(failure.kind, 'refused')
  assert.equal(failure.status, 502)
  assert.equal(failure.upstreamStatus, 403)
  assert.match(failure.message, /flagged for suspicious activity\. Please check the email/)
})

test('an upstream 429 inside a 502 is rate limiting, not an outage', () => {
  const body = JSON.stringify({
    error: { code: 502, message: 'Provider returned error', metadata: { raw: '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded"}}' } },
  })
  assert.equal(classifyProviderFailure(502, body).kind, 'rate_limited')
})

test('a plain 429 is rate limiting and honours Retry-After', () => {
  const failure = classifyProviderFailure(429, '{"error":{"message":"Rate limit exceeded"}}', '7')
  assert.equal(failure.kind, 'rate_limited')
  assert.equal(failure.retryAfterMs, 7000)
  assert.equal(retryDelayMs(1, failure.retryAfterMs), 7000)
})

test('an OpenRouter moderation 403 is a refusal; a bare 403 stays a key problem', () => {
  const moderated = JSON.stringify({ error: { code: 403, message: 'Input was flagged', metadata: { reasons: ['harassment'] } } })
  assert.equal(classifyProviderFailure(403, moderated).kind, 'refused')
  assert.equal(classifyProviderFailure(403, undefined).kind, 'key')
})

test('401, 402 and unwrapped 5xx keep their meanings', () => {
  assert.equal(classifyProviderFailure(401, '{"error":{"message":"No auth"}}').kind, 'key')
  assert.equal(classifyProviderFailure(402, '{"error":{"message":"Insufficient credits"}}').kind, 'credit')
  assert.equal(classifyProviderFailure(503, '{"error":{"message":"No available providers"}}').kind, 'unavailable')
  assert.equal(classifyProviderFailure(400, '{"error":{"message":"Bad request"}}').kind, 'other')
})

test('backoff grows and is capped at 30 seconds', () => {
  assert.ok(retryDelayMs(1) >= 2000 && retryDelayMs(1) < 2500)
  assert.ok(retryDelayMs(2) >= 4000 && retryDelayMs(2) < 4500)
  assert.equal(retryDelayMs(10), 30_000)
  assert.equal(retryDelayMs(1, 120_000), 30_000)
})
