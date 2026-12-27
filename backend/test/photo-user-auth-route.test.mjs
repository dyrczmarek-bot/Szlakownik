import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Supabase identity endpoint is opt-in and does not replace private operator authorization', async () => {
  const source = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(source, /PHOTO_GALLERY_MULTI_USER_AUTH_ENABLED === 'true'/);
  assert.match(source, /path === '\/v1\/auth\/me'/);
  assert.match(source, /resolveSupabaseUser\(/);
  assert.match(source, /Supabase Auth identity bootstrap is disabled/);
  assert.match(source, /One private operator only/);
  assert.match(source, /!authorized\(req\)/);
  assert.match(source, /operator\/status/);
});
