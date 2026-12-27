import test from 'node:test';
import assert from 'node:assert/strict';
import { collectPrivatePhotoStorageKeys } from '../src/photo-storage-keys.mjs';

const photoId = '123e4567-e89b-42d3-a456-426614174000';

test('collects only storage objects scoped to one private photo', () => {
  const keys = collectPrivatePhotoStorageKeys({
    photoId,
    assets: [
      { photo_id: photoId, asset_role: 'source', storage_key: 'source/' + photoId + '/source-id' },
      { photo_id: photoId, asset_role: 'display', storage_key: 'display/' + photoId + '/display-id.webp' },
      { photo_id: photoId, asset_role: 'thumbnail', storage_key: 'thumbnail/' + photoId + '/thumb-id.webp' }
    ],
    uploadIntents: [
      { photo_id: photoId, asset_role: 'source', storage_key: 'source/' + photoId + '/source-id' }
    ]
  });

  assert.deepEqual(keys, [
    'source/' + photoId + '/source-id',
    'display/' + photoId + '/display-id.webp',
    'thumbnail/' + photoId + '/thumb-id.webp'
  ]);
});

test('supports safe nested panorama tile keys for the same photo', () => {
  const keys = collectPrivatePhotoStorageKeys({
    photoId,
    assets: [
      { photo_id: photoId, asset_role: 'panorama_tile', storage_key: 'panorama_tile/' + photoId + '/0/0.webp' }
    ]
  });
  assert.deepEqual(keys, ['panorama_tile/' + photoId + '/0/0.webp']);
});

test('rejects storage keys outside the selected photo prefix', () => {
  assert.throws(() => collectPrivatePhotoStorageKeys({
    photoId,
    assets: [
      { photo_id: photoId, asset_role: 'source', storage_key: 'source/other-photo/source-id' }
    ]
  }), /does not match/);
});

test('rejects traversal segments and malformed path segments', () => {
  for (const suffix of ['../other/file', 'folder/../../other', 'folder//file', '/absolute']) {
    assert.throws(() => collectPrivatePhotoStorageKeys({
      photoId,
      assets: [
        { photo_id: photoId, asset_role: 'display', storage_key: 'display/' + photoId + '/' + suffix }
      ]
    }), /unsafe path/);
  }
});

test('rejects mismatched photo records, unknown asset roles and non-source upload intents', () => {
  assert.throws(() => collectPrivatePhotoStorageKeys({
    photoId,
    assets: [{ photo_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', asset_role: 'source', storage_key: 'source/' + photoId + '/id' }]
  }), /does not belong/);
  assert.throws(() => collectPrivatePhotoStorageKeys({
    photoId,
    assets: [{ photo_id: photoId, asset_role: 'unknown', storage_key: 'unknown/' + photoId + '/id' }]
  }), /Unsupported/);
  assert.throws(() => collectPrivatePhotoStorageKeys({
    photoId,
    uploadIntents: [{ photo_id: photoId, asset_role: 'display', storage_key: 'display/' + photoId + '/id' }]
  }), /does not belong/);
});

test('rejects an invalid photo ID before constructing any deletion keys', () => {
  assert.throws(() => collectPrivatePhotoStorageKeys({
    photoId: '../private',
    assets: []
  }), /Photo ID is invalid/);
});
