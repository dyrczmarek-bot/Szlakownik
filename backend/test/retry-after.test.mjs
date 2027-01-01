import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRetryAfterMs } from '../src/retry-after.mjs';

test('Retry-After supports delta-seconds', () => {
  assert.equal(parseRetryAfterMs('30', 0), 30_000);
  assert.equal(parseRetryAfterMs('0', 0), 0);
});

test('Retry-After supports HTTP-date', () => {
  assert.equal(parseRetryAfterMs('Thu, 01 Jan 1970 00:01:00 GMT', 0), 60_000);
  assert.equal(parseRetryAfterMs('Thu, 01 Jan 1970 00:00:10 GMT', 20_000), 0);
});

test('Retry-After rejects values that would overflow milliseconds', () => {
  assert.equal(parseRetryAfterMs(String(Number.MAX_SAFE_INTEGER), 0), 60_000);
});

test('Retry-After uses fallback for missing or invalid values', () => {
  assert.equal(parseRetryAfterMs(null, 0), 60_000);
  assert.equal(parseRetryAfterMs('', 0), 60_000);
  assert.equal(parseRetryAfterMs('not-a-date', 0), 60_000);
});
