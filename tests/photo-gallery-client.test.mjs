import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoGalleryClient, PhotoGalleryHttpError } from '../services/photo-gallery-client.mjs';

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    headers: { get: () => null }
  };
}

test('nearby query uses Szlakownik API and validates coordinates', async () => {
  let requestedUrl = '';
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test/',
    fetchImpl: async url => { requestedUrl = url; return response({ items: [] }); }
  });
  await client.listNearby({ latitude: 50.84, longitude: 16.49, radiusM: 2500 });
  assert.match(requestedUrl, /^https:\/\/api\.example\.test\/v1\/photos\/nearby\?/);
  assert.match(requestedUrl, /lat=50\.84/);
  assert.match(requestedUrl, /lng=16\.49/);
  assert.throws(() => client.listNearby({ latitude: 91, longitude: 16 }), /Latitude must be/);
});

test('photo drafts are marked as pedestrian captures and use bearer auth', async () => {
  let requestInit;
  let requestUrl = '';
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: async () => 'test-token',
    fetchImpl: async (url, init) => {
      requestUrl = url;
      requestInit = init;
      return response({ id: 'photo-1', publication_status: 'draft' }, 201);
    }
  });
  await client.createDraft({
    photoType: 'ordinary',
    caption: 'Widok ze szlaku',
    latitude: 50.84,
    longitude: 16.49,
    accuracyM: 8,
    locationSource: 'navigation-gps-before-camera'
  });
  assert.equal(requestUrl, 'https://api.example.test/v1/photos');
  assert.equal(requestInit.method, 'POST');
  assert.equal(requestInit.credentials, 'omit');
  assert.equal(requestInit.headers.Authorization, 'Bearer test-token');
  const sent = JSON.parse(requestInit.body);
  assert.equal(sent.capture_mode, 'pedestrian');
  assert.equal(sent.caption, 'Widok ze szlaku');
});

test('non-pedestrian capture and unsupported location source are rejected', async () => {
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () => response({})
  });
  assert.throws(() => client.createDraft({
    captureMode: 'car', latitude: 50, longitude: 16,
    locationSource: 'navigation-gps-before-camera'
  }), /pedestrian mode/);
  assert.throws(() => client.createDraft({
    latitude: 50, longitude: 16, locationSource: 'unknown'
  }), /GPS source/);
});

test('unsafe identifiers and negative GPS accuracy are rejected', async () => {
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () => response({})
  });
  assert.throws(() => client.deleteOwnPhoto('../escape'), /Photo ID is invalid/);
  assert.throws(() => client.createDraft({
    latitude: 50, longitude: 16,
    accuracyM: -2,
    locationSource: 'navigation-gps-before-camera'
  }), /GPS accuracy must be/);
});

test('HTTP API errors are returned as typed errors', async () => {
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () => response({ message: 'Not allowed' }, 403)
  });
  await assert.rejects(
    client.listNearby({ latitude: 50, longitude: 16 }),
    error => error instanceof PhotoGalleryHttpError && error.status === 403 && error.message === 'Not allowed'
  );
});

test('signed binary upload uses PUT without forwarding API bearer token', async () => {
  let uploadInit;
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: async () => 'api-token',
    fetchImpl: async (url, init) => { uploadInit = init; return response({}, 200); }
  });
  const blob = new Blob(['image bytes'], { type: 'image/jpeg' });
  await client.uploadAsset({
    upload_url: 'https://objects.example.test/signed-upload',
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' }
  }, blob);
  assert.equal(uploadInit.method, 'PUT');
  assert.equal(uploadInit.credentials, 'omit');
  assert.equal(uploadInit.headers.Authorization, undefined);
  assert.equal(uploadInit.body, blob);
});


test('private server drafts use the authenticated no-store operator endpoint', async () => {
  let requestedUrl = '';
  let requestInit;
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: async () => 'operator-token',
    fetchImpl: async (url, init) => {
      requestedUrl = url;
      requestInit = init;
      return response({ items: [{ id: 'photo-1', publication_status: 'draft' }] });
    }
  });
  const result = await client.listPrivateDrafts();
  assert.equal(requestedUrl, 'https://api.example.test/v1/operator/drafts');
  assert.equal(requestInit.method, 'GET');
  assert.equal(requestInit.headers.Authorization, 'Bearer operator-token');
  assert.equal(requestInit.credentials, 'omit');
  assert.equal(requestInit.cache, 'no-store');
  assert.equal(result.items[0].publication_status, 'draft');
});

test('private preview downloads only authenticated WebP derivatives without cache', async () => {
  let requestedUrl = '';
  let requestInit;
  const image = new Blob(['webp-bytes'], { type: 'image/webp' });
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: async () => 'operator-token',
    fetchImpl: async (url, init) => {
      requestedUrl = url;
      requestInit = init;
      return {
        ok: true,
        status: 200,
        headers: { get: name => String(name).toLowerCase() === 'content-type' ? 'image/webp' : null },
        blob: async () => image
      };
    }
  });
  const result = await client.getPrivatePreviewBlob('123e4567-e89b-12d3-a456-426614174000', 'display');
  assert.equal(requestedUrl, 'https://api.example.test/v1/photos/123e4567-e89b-12d3-a456-426614174000/private-preview/display');
  assert.equal(requestInit.headers.Authorization, 'Bearer operator-token');
  assert.equal(requestInit.credentials, 'omit');
  assert.equal(requestInit.cache, 'no-store');
  assert.equal(result, image);
  assert.throws(
    () => client.getPrivatePreviewBlob('123e4567-e89b-12d3-a456-426614174000', 'source'),
    /role must be display or thumbnail/
  );
});


test('deleteOwnPhoto sends an authenticated DELETE request for the selected photo', async () => {
  let requestedUrl = '';
  let requestInit;
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: async () => 'operator-token',
    fetchImpl: async (url, init) => {
      requestedUrl = url;
      requestInit = init;
      return response({ deleted: true, photo_id: '123e4567-e89b-12d3-a456-426614174000' });
    }
  });
  const result = await client.deleteOwnPhoto('123e4567-e89b-12d3-a456-426614174000');
  assert.equal(requestedUrl, 'https://api.example.test/v1/photos/123e4567-e89b-12d3-a456-426614174000');
  assert.equal(requestInit.method, 'DELETE');
  assert.equal(requestInit.headers.Authorization, 'Bearer operator-token');
  assert.equal(requestInit.credentials, 'omit');
  assert.equal(result.deleted, true);
});


test('updateOwnPhotoCaption sends only a validated caption in an authenticated PATCH', async () => {
  let requestedUrl = '';
  let requestInit;
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: async () => 'operator-token',
    fetchImpl: async (url, init) => {
      requestedUrl = url;
      requestInit = init;
      return response({ updated: true, photo_id: '123e4567-e89b-12d3-a456-426614174000', caption: 'Widok na dolinę' });
    }
  });
  const result = await client.updateOwnPhotoCaption(
    '123e4567-e89b-12d3-a456-426614174000',
    '  Widok na dolinę  '
  );
  assert.equal(requestedUrl, 'https://api.example.test/v1/photos/123e4567-e89b-12d3-a456-426614174000/caption');
  assert.equal(requestInit.method, 'PATCH');
  assert.equal(requestInit.headers.Authorization, 'Bearer operator-token');
  assert.equal(requestInit.credentials, 'omit');
  assert.deepEqual(JSON.parse(requestInit.body), { caption: 'Widok na dolinę' });
  assert.equal(result.caption, 'Widok na dolinę');
});

test('updateOwnPhotoCaption rejects captions exceeding 240 characters before network access', async () => {
  let requested = false;
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: async () => 'operator-token',
    fetchImpl: async () => { requested = true; return response({}); }
  });
  assert.throws(
    () => client.updateOwnPhotoCaption('123e4567-e89b-12d3-a456-426614174000', 'x'.repeat(241)),
    /240 characters/
  );
  assert.equal(requested, false);
});
