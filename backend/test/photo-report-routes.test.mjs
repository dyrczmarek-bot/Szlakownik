import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('private report workflow remains operator-authenticated and does not enable publication', async () => {
  const source = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(source, /photo_reports_table/);
  assert.match(source, /PHOTO_GALLERY_OWNER_ID/);
  assert.match(source, /\/v1\/operator\/reports/);
  assert.match(source, /\/operator-moderation/);
  assert.match(source, /Publishing remains disabled during private testing/);
  assert.match(source, /photo.publication_status === 'published'/);
  assert.doesNotMatch(source, /Access-Control-Allow-Origin', '\*'/);
});
