import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSupabaseProjectUrl } from '../src/supabase-url.mjs';

test('keeps a Supabase Project URL at the root', () => {
  assert.equal(
    normalizeSupabaseProjectUrl('https://example-project.supabase.co'),
    'https://example-project.supabase.co'
  );
});

test('removes the Data API /rest/v1 suffix', () => {
  assert.equal(
    normalizeSupabaseProjectUrl('https://example-project.supabase.co/rest/v1'),
    'https://example-project.supabase.co'
  );
});

test('removes the Data API /rest/v1 suffix with a trailing slash', () => {
  assert.equal(
    normalizeSupabaseProjectUrl('https://example-project.supabase.co/rest/v1/'),
    'https://example-project.supabase.co'
  );
});

test('rejects other API paths rather than creating a malformed client URL', () => {
  assert.throws(
    () => normalizeSupabaseProjectUrl('https://example-project.supabase.co/storage/v1'),
    /project root URL/
  );
});

test('rejects invalid URLs', () => {
  assert.throws(
    () => normalizeSupabaseProjectUrl('not-a-url'),
    /valid Supabase Project URL/
  );
});
