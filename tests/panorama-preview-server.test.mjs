import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createPreviewServer } from '../preview-server.mjs';

const USERNAME = 'szlakownik-test';
const PASSWORD = 'this-is-a-test-password-never-reuse';

async function withServer(run) {
  const server = createPreviewServer({
    root: new URL('../', import.meta.url).pathname,
    username: USERNAME,
    password: PASSWORD
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    await run(base);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

function authHeader(username = USERNAME, password = PASSWORD) {
  return 'Basic ' + Buffer.from(username + ':' + password).toString('base64');
}

test('preview server refuses to start without a long unique password', () => {
  assert.throws(
    () => createPreviewServer({ username: USERNAME, password: 'short' }),
    /at least 20 characters/
  );
});

test('preview server serves the app only after HTTP Basic authentication', async () => {
  await withServer(async base => {
    const denied = await fetch(base + '/');
    assert.equal(denied.status, 401);
    assert.match(denied.headers.get('www-authenticate') || '', /Basic realm=/);
    const allowed = await fetch(base + '/', { headers: { Authorization: authHeader() } });
    assert.equal(allowed.status, 200);
    assert.match(allowed.headers.get('content-type') || '', /text\/html/);
    const html = await allowed.text();
    assert.match(html, /Panorama sferyczna 360°/);
  });
});

test('preview server rejects incorrect credentials', async () => {
  await withServer(async base => {
    const response = await fetch(base + '/', {
      headers: { Authorization: authHeader(USERNAME, 'incorrect-password-never-use') }
    });
    assert.equal(response.status, 401);
  });
});

test('preview server never exposes backend, tests, docs or hidden repository files', async () => {
  await withServer(async base => {
    for (const path of [
      '/backend/src/server.mjs',
      '/tests/panorama-capture.test.mjs',
      '/docs/',
      '/.git/config',
      '/.github/workflows/photo-gallery-pwa.yml'
    ]) {
      const response = await fetch(base + path, { headers: { Authorization: authHeader() } });
      assert.equal(response.status, 404, path);
    }
  });
});

test('preview server is read-only and sets browser camera permissions safely', async () => {
  await withServer(async base => {
    const response = await fetch(base + '/', {
      method: 'POST',
      headers: { Authorization: authHeader() }
    });
    assert.equal(response.status, 405);
    const page = await fetch(base + '/', { headers: { Authorization: authHeader() } });
    assert.match(page.headers.get('permissions-policy') || '', /camera=\(self\)/);
    assert.equal(page.headers.get('cache-control'), 'private, no-store, max-age=0');
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
  });
});

test('health endpoint is minimal and does not require credentials', async () => {
  await withServer(async base => {
    const response = await fetch(base + '/health');
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'ok');
  });
});
