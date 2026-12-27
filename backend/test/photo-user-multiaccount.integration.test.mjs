import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const AUTH_A = '123e4567-e89b-12d3-a456-426614174001';
const AUTH_B = '123e4567-e89b-12d3-a456-426614174002';
const APP_A = '987e6543-e21b-12d3-a456-426614174001';
const APP_B = '987e6543-e21b-12d3-a456-426614174002';
const OPERATOR_ID = '987e6543-e21b-12d3-a456-426614174099';
const OPERATOR_TOKEN = 'test-operator-token-0123456789-abcdefghijkl';
const PHOTO_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const PHOTO_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const ASSET_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

const usersByToken = new Map([
  ['user-a-access-token-for-integration-test', AUTH_A],
  ['user-b-access-token-for-integration-test', AUTH_B]
]);
const appUserByAuthId = new Map([[AUTH_A, APP_A], [AUTH_B, APP_B]]);
const rolesByUser = new Map();
const appUsers = new Map([
  [APP_A, { id: APP_A, public_name: 'Test A', account_status: 'active' }],
  [APP_B, { id: APP_B, public_name: 'Test B', account_status: 'active' }],
  [OPERATOR_ID, { id: OPERATOR_ID, public_name: 'Operator testowy', account_status: 'active' }]
]);
const photos = [
  {
    id: PHOTO_A, owner_user_id: APP_A, photo_type: 'ordinary',
    publication_status: 'draft', quality_review_status: 'not_required',
    caption: 'Prywatne zdjęcie A', gps_accuracy_m: 5, capture_mode: 'pedestrian',
    created_at: '2026-12-27T10:00:00.000Z', captured_at: null,
    route_name_snapshot: null
  },
  {
    id: PHOTO_B, owner_user_id: APP_B, photo_type: 'ordinary',
    publication_status: 'draft', quality_review_status: 'not_required',
    caption: 'Prywatne zdjęcie B', gps_accuracy_m: 8, capture_mode: 'pedestrian',
    created_at: '2026-12-27T11:00:00.000Z', captured_at: null,
    route_name_snapshot: null
  }
];

let mockSupabase;
let backendProcess;
let apiBase;
let supabaseBaseUrl;
let processOutput = '';
let insertedPhoto = null;
let photoPatchRequests = 0;
let uploadIntentInserts = 0;
let photoAssetQueries = 0;

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  if (!bytes.length) return null;
  try { return JSON.parse(bytes.toString('utf8')); } catch { return null; }
}

function eqFilter(value) {
  return typeof value === 'string' && value.startsWith('eq.') ? value.slice(3) : null;
}

function returnMaybeSingle(req, res, rows) {
  const accept = String(req.headers.accept || '');
  if (accept.includes('application/vnd.pgrst.object+json')) {
    if (rows.length === 1) return sendJson(res, 200, rows[0]);
    return sendJson(res, 406, { code: 'PGRST116', message: 'No rows found' });
  }
  return sendJson(res, 200, rows);
}

async function handleMockSupabase(req, res) {
  const url = new URL(req.url, 'http://mock-supabase.local');

  if (url.pathname === '/auth/v1/user' && req.method === 'GET') {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const authId = usersByToken.get(token);
    if (!authId) return sendJson(res, 401, { message: 'Invalid access token', status: 401 });
    return sendJson(res, 200, {
      id: authId, aud: 'authenticated', role: 'authenticated',
      user_metadata: { role: 'admin' }
    });
  }

  if (url.pathname === '/rest/v1/rpc/resolve_supabase_auth_identity' && req.method === 'POST') {
    const body = await readBody(req);
    const appUserId = appUserByAuthId.get(body?.p_provider_subject);
    if (!appUserId) return sendJson(res, 400, { message: 'unknown test identity', code: 'P0001' });
    return sendJson(res, 200, appUserId);
  }

  if (url.pathname === '/rest/v1/app_users' && req.method === 'POST') {
    await readBody(req); // ensureOwner upsert during private API startup
    res.writeHead(204);
    return res.end();
  }

  if (url.pathname === '/rest/v1/app_users' && req.method === 'GET') {
    const id = eqFilter(url.searchParams.get('id'));
    const row = appUsers.get(id);
    return returnMaybeSingle(req, res, row ? [row] : []);
  }

  if (url.pathname === '/rest/v1/user_roles' && req.method === 'GET') {
    const appUserId = eqFilter(url.searchParams.get('app_user_id'));
    return sendJson(res, 200, rolesByUser.get(appUserId) || []);
  }

  if (url.pathname === '/rest/v1/photo_reports' && req.method === 'GET') {
    return sendJson(res, 200, []);
  }

  if (url.pathname === '/rest/v1/photos' && req.method === 'GET') {
    let rows = [...photos];
    const ownerId = eqFilter(url.searchParams.get('owner_user_id'));
    const photoId = eqFilter(url.searchParams.get('id'));
    const publicationStatus = eqFilter(url.searchParams.get('publication_status'));
    if (ownerId) rows = rows.filter(photo => photo.owner_user_id === ownerId);
    if (photoId) rows = rows.filter(photo => photo.id === photoId);
    if (publicationStatus) rows = rows.filter(photo => photo.publication_status === publicationStatus);
    return returnMaybeSingle(req, res, rows);
  }

  if (url.pathname === '/rest/v1/photo_assets' && req.method === 'GET') {
    photoAssetQueries += 1;
    const assetId = eqFilter(url.searchParams.get('id'));
    if (assetId === ASSET_A) {
      return returnMaybeSingle(req, res, [{
        id: ASSET_A, photo_id: PHOTO_A, asset_role: 'source',
        mime_type: 'image/jpeg', byte_size: 100,
        storage_key: 'source/' + PHOTO_A + '/' + ASSET_A
      }]);
    }
    return sendJson(res, 200, []);
  }

  if (url.pathname === '/rest/v1/photo_upload_intents' && req.method === 'POST') {
    uploadIntentInserts += 1;
    return sendJson(res, 201, {});
  }

  if (url.pathname === '/rest/v1/photos' && req.method === 'POST') {
    insertedPhoto = await readBody(req);
    const row = {
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
      photo_type: insertedPhoto.photo_type,
      publication_status: insertedPhoto.publication_status,
      quality_review_status: insertedPhoto.quality_review_status,
      created_at: '2026-12-27T12:00:00.000Z'
    };
    return sendJson(res, 201, row);
  }

  if (url.pathname === '/rest/v1/photos' && req.method === 'PATCH') {
    photoPatchRequests += 1;
    return sendJson(res, 200, []);
  }

  return sendJson(res, 404, {
    message: 'Unhandled test Supabase request',
    method: req.method,
    path: url.pathname
  });
}

async function getFreePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function waitForHealth(url, child) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < 12000) {
    if (child.exitCode !== null) {
      throw new Error('Backend exited before health check. Output: ' + processOutput);
    }
    try {
      const response = await fetch(url + '/health');
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Backend did not become healthy. ' + (lastError?.message || '') + ' ' + processOutput);
}

before(async () => {
  mockSupabase = createServer((req, res) => {
    handleMockSupabase(req, res).catch(error => {
      sendJson(res, 500, { message: error.message || 'Mock Supabase error' });
    });
  });
  mockSupabase.listen(0, 'localhost');
  await once(mockSupabase, 'listening');
  const supabasePort = mockSupabase.address().port;
  supabaseBaseUrl = 'http://localhost:' + supabasePort;

  const apiPort = await getFreePort();
  apiBase = 'http://127.0.0.1:' + apiPort;
  const backendDirectory = fileURLToPath(new URL('../', import.meta.url));
  backendProcess = spawn(process.execPath, ['src/server.mjs'], {
    cwd: backendDirectory,
    env: {
      ...process.env,
      PORT: String(apiPort),
      SUPABASE_URL: supabaseBaseUrl,
      SUPABASE_SECRET_KEY: 'test-only-service-role-key',
      PHOTO_GALLERY_OPERATOR_TOKEN: OPERATOR_TOKEN,
      PHOTO_GALLERY_OWNER_ID: OPERATOR_ID,
      PHOTO_GALLERY_MULTI_USER_AUTH_ENABLED: 'true',
      PUBLIC_API_BASE_URL: 'http://localhost:' + apiPort
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  backendProcess.stdout.on('data', chunk => { processOutput += chunk.toString(); });
  backendProcess.stderr.on('data', chunk => { processOutput += chunk.toString(); });
  await waitForHealth(apiBase, backendProcess);
});

after(async () => {
  if (backendProcess && backendProcess.exitCode === null) {
    backendProcess.kill('SIGTERM');
    await Promise.race([
      once(backendProcess, 'exit'),
      new Promise(resolve => setTimeout(resolve, 1500))
    ]);
  }
  if (mockSupabase) await new Promise(resolve => mockSupabase.close(resolve));
});

test('two authenticated users receive only their own private drafts', async () => {
  const [responseA, responseB] = await Promise.all([
    fetch(apiBase + '/v1/photos/mine', {
      headers: { Authorization: 'Bearer user-a-access-token-for-integration-test' }
    }),
    fetch(apiBase + '/v1/photos/mine', {
      headers: { Authorization: 'Bearer user-b-access-token-for-integration-test' }
    })
  ]);

  assert.equal(responseA.status, 200, processOutput);
  assert.equal(responseB.status, 200, processOutput);
  const [dataA, dataB] = await Promise.all([responseA.json(), responseB.json()]);
  assert.deepEqual(dataA.items.map(photo => photo.id), [PHOTO_A]);
  assert.deepEqual(dataB.items.map(photo => photo.id), [PHOTO_B]);
  assert.ok(dataA.items.every(photo => photo.owner_user_id === undefined),
    'private gallery response must not expose internal owner IDs');
  assert.ok(dataB.items.every(photo => photo.owner_user_id === undefined),
    'private gallery response must not expose internal owner IDs');
});

test('an authenticated user cannot edit another account’s private draft', async () => {
  photoPatchRequests = 0;
  const response = await fetch(apiBase + '/v1/photos/' + PHOTO_A + '/caption', {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer user-b-access-token-for-integration-test',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ caption: 'Próba nieuprawnionej zmiany' })
  });

  assert.equal(response.status, 404);
  assert.equal(photoPatchRequests, 0,
    'the API must reject the foreign photo before issuing an UPDATE');
});

test('a browser-supplied owner ID cannot redirect a new draft to another account', async () => {
  insertedPhoto = null;
  const response = await fetch(apiBase + '/v1/photos', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer user-b-access-token-for-integration-test',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      owner_user_id: APP_A,
      photo_type: 'ordinary',
      caption: 'Test bezpiecznego właściciela',
      capture_mode: 'pedestrian',
      location: { latitude: 50.84, longitude: 16.48 },
      gps_accuracy_m: 10,
      location_source: 'navigation-gps-before-camera'
    })
  });

  assert.equal(response.status, 201, processOutput);
  assert.equal(insertedPhoto.owner_user_id, APP_B,
    'the server must derive owner_user_id from verified authentication');
  assert.notEqual(insertedPhoto.owner_user_id, APP_A);
});

test('an authenticated user without a moderator role cannot access the moderation queue', async () => {
  const response = await fetch(apiBase + '/v1/moderation/reports', {
    headers: { Authorization: 'Bearer user-b-access-token-for-integration-test' }
  });
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.match(body.error, /Moderator role required/);
});


test('an authenticated user cannot delete another account’s private draft', async () => {
  photoAssetQueries = 0;
  const response = await fetch(apiBase + '/v1/photos/' + PHOTO_A, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer user-b-access-token-for-integration-test' }
  });
  assert.equal(response.status, 404);
  assert.equal(photoAssetQueries, 0,
    'foreign draft deletion must stop before reading assets or touching Storage');
});

test('an authenticated user cannot reprocess another account’s private draft', async () => {
  photoAssetQueries = 0;
  const response = await fetch(apiBase + '/v1/photos/' + PHOTO_A + '/reprocess', {
    method: 'POST',
    headers: { Authorization: 'Bearer user-b-access-token-for-integration-test' }
  });
  assert.equal(response.status, 404);
  assert.equal(photoAssetQueries, 0,
    'foreign draft reprocessing must stop before reading the source asset');
});

test('an authenticated user cannot fetch another account’s private image preview', async () => {
  photoAssetQueries = 0;
  const response = await fetch(apiBase + '/v1/photos/' + PHOTO_A + '/private-preview');
  assert.equal(response.status, 401,
    'private preview requires an authenticated user token');
  const ownedRequest = await fetch(apiBase + '/v1/photos/' + PHOTO_A + '/private-preview', {
    headers: { Authorization: 'Bearer user-b-access-token-for-integration-test' }
  });
  assert.equal(ownedRequest.status, 404);
  assert.equal(photoAssetQueries, 0,
    'foreign preview must stop before reading preview assets');
});

test('an authenticated user cannot create an upload intent for another account’s draft', async () => {
  uploadIntentInserts = 0;
  const response = await fetch(apiBase + '/v1/photos/' + PHOTO_A + '/upload-intents', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer user-b-access-token-for-integration-test',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      asset_role: 'source',
      mime_type: 'image/jpeg',
      byte_size: 100,
      file_name: 'test.jpg'
    })
  });
  assert.equal(response.status, 404);
  assert.equal(uploadIntentInserts, 0,
    'the API must not create upload intents for another account’s photo');
});

test('an authenticated user cannot complete an upload for another account’s draft', async () => {
  const response = await fetch(
    apiBase + '/v1/photos/' + PHOTO_A + '/assets/' + ASSET_A + '/complete',
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-b-access-token-for-integration-test',
        'Content-Type': 'application/json'
      },
      body: '{}'
    }
  );
  assert.equal(response.status, 404,
    'processing must confirm the expected owner before downloading the source file');
});

test('a moderator role stored in the database permits moderation queue access', async () => {
  rolesByUser.set(APP_B, [{ role_key: 'moderator' }]);
  try {
    const response = await fetch(apiBase + '/v1/moderation/reports', {
      headers: { Authorization: 'Bearer user-b-access-token-for-integration-test' }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.moderation_scope, 'role_based');
  } finally {
    rolesByUser.delete(APP_B);
  }
});

test('private mode stays single-operator when multi-user authentication is disabled', async () => {
  const privatePort = await getFreePort();
  const privateBase = 'http://127.0.0.1:' + privatePort;
  const privateEnvironment = {
    ...process.env,
    PORT: String(privatePort),
    SUPABASE_URL: supabaseBaseUrl,
    SUPABASE_SECRET_KEY: 'test-only-service-role-key',
    PHOTO_GALLERY_OPERATOR_TOKEN: OPERATOR_TOKEN,
    PHOTO_GALLERY_OWNER_ID: OPERATOR_ID,
    PUBLIC_API_BASE_URL: 'http://localhost:' + privatePort
  };
  delete privateEnvironment.PHOTO_GALLERY_MULTI_USER_AUTH_ENABLED;
  delete privateEnvironment.PHOTO_GALLERY_OWNER_AUTH_SUBJECT;

  const privateBackend = spawn(process.execPath, ['src/server.mjs'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: privateEnvironment,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  privateBackend.stdout.on('data', chunk => { processOutput += chunk.toString(); });
  privateBackend.stderr.on('data', chunk => { processOutput += chunk.toString(); });

  try {
    await waitForHealth(privateBase, privateBackend);

    const identityResponse = await fetch(privateBase + '/v1/auth/me', {
      headers: { Authorization: 'Bearer user-a-access-token-for-integration-test' }
    });
    assert.equal(identityResponse.status, 404);

    const userDraftsResponse = await fetch(privateBase + '/v1/photos/mine', {
      headers: { Authorization: 'Bearer user-a-access-token-for-integration-test' }
    });
    assert.equal(userDraftsResponse.status, 401);

    const operatorDraftsResponse = await fetch(privateBase + '/v1/operator/drafts', {
      headers: { Authorization: 'Bearer ' + OPERATOR_TOKEN }
    });
    assert.equal(operatorDraftsResponse.status, 200, processOutput);
    const operatorDrafts = await operatorDraftsResponse.json();
    assert.ok(Array.isArray(operatorDrafts.items));
  } finally {
    if (privateBackend.exitCode === null) {
      privateBackend.kill('SIGTERM');
      await Promise.race([
        once(privateBackend, 'exit'),
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
    }
  }
});

test('an invalid Supabase token cannot access private drafts', async () => {
  const response = await fetch(apiBase + '/v1/photos/mine', {
    headers: { Authorization: 'Bearer invalid-user-token-for-integration-test' }
  });
  assert.equal(response.status, 401);
});
