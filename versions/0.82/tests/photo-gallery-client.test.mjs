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
  await assert.rejects(client.listNearby({ latitude: 91, longitude: 16 }), /Latitude must be/);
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
  await assert.rejects(client.createDraft({
    captureMode: 'car', latitude: 50, longitude: 16,
    locationSource: 'navigation-gps-before-camera'
  }), /pedestrian mode/);
  await assert.rejects(client.createDraft({
    latitude: 50, longitude: 16, locationSource: 'unknown'
  }), /GPS source/);
});

test('unsafe identifiers and negative GPS accuracy are rejected', async () => {
  const client = createPhotoGalleryClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () => response({})
  });
  await assert.rejects(client.deleteOwnPhoto('../escape'), /Photo ID is invalid/);
  await assert.rejects(client.createDraft({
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
