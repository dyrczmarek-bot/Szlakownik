import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('multi-user photo paths use a remotely verified identity and owner-scoped queries', async () => {
  const source = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(source, /PHOTO_GALLERY_MULTI_USER_AUTH_ENABLED &&/);
  assert.match(source, /path === '\/v1\/photos\/mine'/);
  assert.match(source, /\.eq\('owner_user_id', requestIdentity\.userId\)/);
  assert.match(source, /owner_user_id: requestIdentity\.userId/);
  assert.match(source, /photo\.owner_user_id !== requestIdentity\.userId/);
  assert.match(source, /processUploadedPhotoOnce\(photoId, source\.id, requestIdentity\.userId\)/);
  assert.match(source, /photoId \+ ':' \+ expectedOwnerUserId/);
  assert.match(source, /Moderator role required/);
  assert.match(source, /\/v1\/moderation\/reports/);
  assert.match(source, /requestIdentity\?\.roles\?\.some\(role => role === 'moderator' \|\| role === 'admin'\)/);
  assert.match(source, /create_user_photo_report/);
  assert.match(source, /path\.startsWith\('\/v1\/operator\/'\) && !authorized\(req\)/);
});
test('photo owner ID is not accepted from browser input', async () => {
  const source = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /owner_user_id:\s*body\.owner_user_id/);
  assert.doesNotMatch(source, /requestIdentity\.userId\s*=\s*body\./);
});
