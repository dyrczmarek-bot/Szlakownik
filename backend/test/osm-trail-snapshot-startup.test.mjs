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

async function startScenario({ flag, snapshotMode }) {
  const tempRoot = await mkdtemp(join(tmpdir(), 'szlakownik-backend-smoke-'));
  let mockSupabase;
  let child;
  try {
    await cp(backendRoot, tempRoot, {
      recursive: true,
      filter: source => !source.split('/').includes('node_modules')
    });
    await symlink(join(backendRoot, 'node_modules'), join(tempRoot, 'node_modules'), 'dir');

    const snapshotPath = join(tempRoot, 'data', 'pedestrian-trails-swidnica.json.gz');
    if (snapshotMode === 'missing') {
      await rm(snapshotPath, { force: true });
    } else if (snapshotMode === 'corrupt') {
      await writeFile(snapshotPath, Buffer.from('not-a-gzip-snapshot'));
    }

    // Isolated local PostgREST stub: startup's ensureOwner() must succeed
    // without contacting the real Supabase project or changing any data.
    mockSupabase = createServer((req, res) => {
      if (req.method === 'POST' && String(req.url || '').startsWith('/rest/v1/app_users')) {
        res.writeHead(201, { 'content-type': 'application/json; charset=utf-8' });
        res.end();
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: 'Unexpected request in the local Supabase stub.' }));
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

  const panoramaAuth = 'Basic ' + Buffer.from('szlakownik-preview:' + operatorToken).toString('base64');
  const panorama = await fetch(baseUrl + '/panorama-guide', {
    headers: { authorization: panoramaAuth }
  });
  assert.equal(panorama.status, 200);
}

const boundsQuery = '?west=16.4&south=50.75&east=16.6&north=50.95';
const operatorAuthorization = 'Basic ' +
  Buffer.from('szlakownik-preview:' + operatorToken).toString('base64');

test('live backend keeps gallery and panorama available when trails are disabled and the snapshot is absent', {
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
  test('live backend keeps gallery and panorama available when enabled trails have a ' + snapshotMode + ' snapshot', {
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
