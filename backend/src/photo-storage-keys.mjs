const PHOTO_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PRIVATE_ASSET_ROLES = new Set([
  'source',
  'display',
  'thumbnail',
  'panorama_preview',
  'panorama_tile',
  'panorama_manifest'
]);

function validatePrivateStorageKey(photoId, role, storageKey) {
  if (!PRIVATE_ASSET_ROLES.has(role)) {
    throw new TypeError('Unsupported private photo asset role.');
  }
  if (typeof storageKey !== 'string') {
    throw new TypeError('Private photo storage key is missing.');
  }

  const prefix = role + '/' + photoId + '/';
  if (!storageKey.startsWith(prefix)) {
    throw new TypeError('Private photo storage key does not match its owner record.');
  }

  const suffix = storageKey.slice(prefix.length);
  const segments = suffix.split('/');
  if (!suffix || segments.some(segment =>
    !segment ||
    segment === '.' ||
    segment === '..' ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment)
  )) {
    throw new TypeError('Private photo storage key contains an unsafe path.');
  }

  return storageKey;
}

/**
 * Collect only private objects whose keys are scoped to this exact photo ID.
 * This is a guardrail for server-side deletion; it never constructs storage keys.
 */
export function collectPrivatePhotoStorageKeys({ photoId, assets = [], uploadIntents = [] } = {}) {
  if (typeof photoId !== 'string' || !PHOTO_ID_RE.test(photoId)) {
    throw new TypeError('Photo ID is invalid.');
  }
  if (!Array.isArray(assets) || !Array.isArray(uploadIntents)) {
    throw new TypeError('Photo storage records must be arrays.');
  }

  const keys = new Set();

  for (const asset of assets) {
    if (!asset || asset.photo_id !== photoId) {
      throw new TypeError('Photo asset does not belong to the requested photo.');
    }
    keys.add(validatePrivateStorageKey(photoId, asset.asset_role, asset.storage_key));
  }

  for (const intent of uploadIntents) {
    if (!intent || intent.photo_id !== photoId || intent.asset_role !== 'source') {
      throw new TypeError('Upload intent does not belong to the requested private photo.');
    }
    keys.add(validatePrivateStorageKey(photoId, 'source', intent.storage_key));
  }

  return [...keys];
}
