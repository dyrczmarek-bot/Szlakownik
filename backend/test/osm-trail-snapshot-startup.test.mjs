import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';

const backendRoot = fileURLToPath(new URL('../', import.meta.url));
const operatorToken = 'szlakownik-integration-test-token-123456789';
const ownerId = '00000000-0000-4000-8000-000000000001';
const existingPhotoId = '11111111-1111-4111-8111-111111111111';
const createdPhotoId = '22222222-2222-4222-8222-222222222222';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

async function freePort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res, status, payload, contentType = 'application/json; charset=utf-8') {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': contentType, 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

async function waitForReady(child, baseUrl, output) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error('Backend exited before becoming ready.\n' + output.stdout + '\n' + output.stderr);
    }
    try {
      const response = await fetch(baseUrl + '/health');
      if (response.status === 200 && output.stdout.includes('Szlakownik photo gallery API listening')) return;
    } catch {
      // The child process may still be starting or initializing the operator.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Backend did not become ready in time.\n' + output.stdout + '\n' + output.stderr);
}

async function startScenario({ flag, snapshotMode, codeMode = 'valid' }) {
  const tempRoot = await mkdtemp(join(tmpdir(), 'szlakownik-backend-smoke-'));
  let mockSupabase;
  let child;
  try {
    await cp(backendRoot, tempRoot, {
      recursive: true,
      filter: source => !source.split('/').includes('node_modules')
    });
    await symlink(join(backendRoot, 'node_modules'), join(tempRoot, 'node_modules'), 'dir');

    if (codeMode === 'missing-region-module') {
      await rm(join(tempRoot, 'src', 'osm-trail-region.mjs'), { force: true });
    }

    const snapshotPath = join(tempRoot, 'data', 'pedestrian-trails-swidnica.json.gz');
    if (snapshotMode === 'missing') {
      await rm(snapshotPath, { force: true });
    } else if (snapshotMode === 'corrupt') {
      await writeFile(snapshotPath, Buffer.from('not-a-gzip-snapshot'));
    }

    // In-memory PostgREST stub: no real Supabase project or photo data is contacted.
    const mockPhotos = [{
      id: existingPhotoId,
      owner_user_id: ownerId,
      photo_type: 'ordinary',
      publication_status: 'draft',
      quality_review_status: 'not_required',
      caption: 'Opis szkicu przed testem',
      gps_accuracy_m: 16.5,
      capture_mode: 'pedestrian',
      created_at: '2027-01-01T10:00:00.000Z',
      captured_at: '2027-01-01T09:59:00.000Z',
      route_name_snapshot: null
    }];

    mockSupabase = createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const path = url.pathname;

      if (req.method === 'POST' && path === '/rest/v1/app_users') {
        res.writeHead(201, { 'content-type': 'application/json; charset=utf-8' });
        res.end();
        return;
      }

      if (path === '/rest/v1/photos' && req.method === 'GET') {
        const requestedId = (url.searchParams.get('id') || '').replace(/^eq\./, '');
        if (requestedId) {
          const photo = mockPhotos.find(item => item.id === requestedId);
          if (!photo) {
            sendJson(res, 406, { code: 'PGRST116', message: 'No rows found.' });
          } else {
            sendJson(res, 200, photo, 'application/vnd.pgrst.object+json');
          }
          return;
        }
        sendJson(res, 200, mockPhotos);
        return;
      }

      if (path === '/rest/v1/photo_assets' && req.method === 'GET') {
        sendJson(res, 200, []);
        return;
      }

      if (path === '/rest/v1/photos' && req.method === 'POST') {
        const body = JSON.parse(await readRequestBody(req));
        const photo = {
          id: createdPhotoId,
          ...body,
          created_at: '2027-01-02T00:00:00.000Z'
        };
        mockPhotos.push(photo);
        sendJson(res, 201, photo, 'application/vnd.pgrst.object+json');
        return;
      }

      if (path === '/rest/v1/photos' && req.method === 'PATCH') {
        const requestedId = (url.searchParams.get('id') || '').replace(/^eq\./, '');
        const photo = mockPhotos.find(item => item.id === requestedId);
        if (!photo) {
          sendJson(res, 406, { code: 'PGRST116', message: 'No rows found.' });
          return;
        }
        const body = JSON.parse(await readRequestBody(req));
        Object.assign(photo, body);
        sendJson(res, 200, { id: photo.id, caption: photo.caption }, 'application/vnd.pgrst.object+json');
        return;
      }

      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: 'Unexpected request in the local Supabase stub: ' + req.method + ' ' + path }));
    });
    const supabasePort = await listen(mockSupabase);
    const servicePort = await freePort();
    const baseUrl = 'http://127.0.0.1:' + servicePort;
    const output = { stdout: '', stderr: '' };

    child = spawn(process.execPath, ['src/server.mjs'], {
      cwd: tempRoot,
      env: {
        PATH: process.env.PATH || '',
        HOME: process.env.HOME || tmpdir(),
        NODE_ENV: 'test',
        PORT: String(servicePort),
        SUPABASE_URL: 'http://localhost:' + supabasePort,
        SUPABASE_SECRET_KEY: 'local-integration-test-key',
        PHOTO_GALLERY_OWNER_ID: ownerId,
        PHOTO_GALLERY_OPERATOR_TOKEN: operatorToken,
        TRAILS_PREVIEW_ENABLED: flag
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout.on('data', chunk => { output.stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { output.stderr += chunk.toString(); });

    await waitForReady(child, baseUrl, output);
    return {
      baseUrl,
      child,
      output,
      mockSupabase,
      tempRoot,
      async close() {
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill('SIGTERM');
          await Promise.race([
            once(child, 'exit'),
            new Promise(resolve => setTimeout(resolve, 2500))
          ]);
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        }
        if (mockSupabase?.listening) {
          await new Promise(resolve => mockSupabase.close(() => resolve()));
        }
        await rm(tempRoot, { recursive: true, force: true });
      }
    };
  } catch (error) {
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    if (mockSupabase?.listening) {
      await new Promise(resolve => mockSupabase.close(() => resolve()));
    }
    await rm(tempRoot, { recursive: true, force: true });
    throw error;
  }
}

async function assertGalleryAndHealth(baseUrl) {
  const health = await fetch(baseUrl + '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    ok: true,
    service: 'szlakownik-photo-gallery-api'
  });

  const gallery = await fetch(baseUrl + '/operator-gallery');
  assert.equal(gallery.status, 200);
  assert.match(gallery.headers.get('content-type') || '', /text\/html/);
  const html = await gallery.text();
  assert.match(html, /Moje zdjęcia|prywatn|galer/i);

  const bearer = { authorization: 'Bearer ' + operatorToken };
  const unauthorizedDrafts = await fetch(baseUrl + '/v1/operator/drafts');
  assert.equal(unauthorizedDrafts.status, 401);

  const draftsBefore = await fetch(baseUrl + '/v1/operator/drafts', { headers: bearer });
  assert.equal(draftsBefore.status, 200);
  const beforePayload = await draftsBefore.json();
  assert.equal(beforePayload.items.length, 1);
  assert.equal(beforePayload.items[0].id, existingPhotoId);
  assert.equal(beforePayload.items[0].caption, 'Opis szkicu przed testem');
  assert.equal(beforePayload.items[0].publication_status, 'draft');

  const captionResponse = await fetch(baseUrl + '/v1/photos/' + existingPhotoId + '/caption', {
    method: 'PATCH',
    headers: { ...bearer, 'content-type': 'application/json' },
    body: JSON.stringify({ caption: 'Opis szkicu po teście' })
  });
  assert.equal(captionResponse.status, 200);
  assert.deepEqual(await captionResponse.json(), {
    updated: true,
    photo_id: existingPhotoId,
    caption: 'Opis szkicu po teście'
  });

  const draftsAfterEdit = await fetch(baseUrl + '/v1/operator/drafts', { headers: bearer });
  assert.equal(draftsAfterEdit.status, 200);
  const afterEditPayload = await draftsAfterEdit.json();
  assert.equal(afterEditPayload.items[0].caption, 'Opis szkicu po teście');

  const createDraft = await fetch(baseUrl + '/v1/photos', {
    method: 'POST',
    headers: { ...bearer, 'content-type': 'application/json' },
    body: JSON.stringify({
      capture_mode: 'pedestrian',
      photo_type: 'ordinary',
      caption: 'Nowy szkic testowy',
      location: { latitude: 50.84, longitude: 16.49 },
      gps_accuracy_m: 16.5,
      location_source: 'navigation-gps-before-camera',
      captured_at: '2027-01-02T00:01:00.000Z',
      route_context: null
    })
  });
  assert.equal(createDraft.status, 201);
  const createdPhoto = await createDraft.json();
  assert.equal(createdPhoto.id, createdPhotoId);
  assert.equal(createdPhoto.publication_status, 'draft');

  const draftsAfterCreate = await fetch(baseUrl + '/v1/operator/drafts', { headers: bearer });
  assert.equal(draftsAfterCreate.status, 200);
  const finalPayload = await draftsAfterCreate.json();
  assert.equal(finalPayload.items.length, 2);
  assert.ok(finalPayload.items.some(item =>
    item.id === createdPhotoId &&
    item.caption === 'Nowy szkic testowy' &&
    item.capture_mode === 'pedestrian'
  ));

  const panoramaAuth = 'Basic ' + Buffer.from('szlakownik-preview:' + operatorToken).toString('base64');
  const panorama = await fetch(baseUrl + '/panorama-guide', {
    headers: { authorization: panoramaAuth }
  });
  assert.equal(panorama.status, 200);
}

const boundsQuery = '?west=16.4&south=50.75&east=16.6&north=50.95';
const operatorAuthorization = 'Basic ' +
  Buffer.from('szlakownik-preview:' + operatorToken).toString('base64');

test('live backend keeps photo drafts, caption editing and panorama available when trails are disabled', {
  timeout: 30000
}, async () => {
  const scenario = await startScenario({ flag: 'false', snapshotMode: 'missing' });
  try {
    await assertGalleryAndHealth(scenario.baseUrl);
    const preview = await fetch(scenario.baseUrl + '/trails-preview', {
      headers: { authorization: operatorAuthorization }
    });
    assert.equal(preview.status, 404);
    const data = await fetch(scenario.baseUrl + '/trails-preview-osm-data' + boundsQuery, {
      headers: { authorization: operatorAuthorization }
    });
    assert.equal(data.status, 404);
  } finally {
    await scenario.close();
  }
});

for (const snapshotMode of ['missing', 'corrupt']) {
  test('live backend keeps photo gallery and panorama available when enabled trails have a ' + snapshotMode + ' snapshot', {
    timeout: 30000
  }, async () => {
    const scenario = await startScenario({ flag: 'true', snapshotMode });
    try {
      await assertGalleryAndHealth(scenario.baseUrl);
      const data = await fetch(scenario.baseUrl + '/trails-preview-osm-data' + boundsQuery, {
        headers: { authorization: operatorAuthorization }
      });
      assert.equal(data.status, 503);
      const payload = await data.json();
      assert.equal(payload.ok, false);
    } finally {
      await scenario.close();
    }
  });
}

test('live backend loads the valid regional snapshot and serves the private OSM preview data', {
  timeout: 30000
}, async () => {
  const scenario = await startScenario({ flag: 'true', snapshotMode: 'valid' });
  try {
    await assertGalleryAndHealth(scenario.baseUrl);
    const data = await fetch(scenario.baseUrl + '/trails-preview-osm-data' + boundsQuery, {
      headers: { authorization: operatorAuthorization }
    });
    assert.equal(data.status, 200);
    const payload = await data.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.license, 'ODbL 1.0');
    assert.equal(payload.attribution, '© OpenStreetMap contributors');
    assert.ok(Array.isArray(payload.features));
    assert.ok(Array.isArray(payload.network?.nodes));
  } finally {
    await scenario.close();
  }
});

test('live backend keeps photo gallery and panorama available when an optional trail code module is missing', {
  timeout: 30000
}, async () => {
  const scenario = await startScenario({
    flag: 'true',
    snapshotMode: 'valid',
    codeMode: 'missing-region-module'
  });
  try {
    await assertGalleryAndHealth(scenario.baseUrl);

    for (const pathname of [
      '/trails-preview',
      '/trails-preview.mjs',
      '/trails-preview-pathfinder.mjs',
      '/trails-preview-osm-data' + boundsQuery
    ]) {
      const response = await fetch(scenario.baseUrl + pathname, {
        headers: { authorization: operatorAuthorization }
      });
      assert.equal(response.status, 503, pathname);
    }
  } finally {
    await scenario.close();
  }
});

test('live backend keeps photo gallery and panorama available when trails are disabled and the optional trail code module is missing', {
  timeout: 30000
}, async () => {
  const scenario = await startScenario({
    flag: 'false',
    snapshotMode: 'missing',
    codeMode: 'missing-region-module'
  });
  try {
    await assertGalleryAndHealth(scenario.baseUrl);

    for (const pathname of [
      '/trails-preview',
      '/trails-preview.mjs',
      '/trails-preview-pathfinder.mjs',
      '/trails-preview-osm-data' + boundsQuery
    ]) {
      const response = await fetch(scenario.baseUrl + pathname, {
        headers: { authorization: operatorAuthorization }
      });
      assert.equal(response.status, 404, pathname);
    }
  } finally {
    await scenario.close();
  }
});
