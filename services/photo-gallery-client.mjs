/**
 * Szlakownik photo gallery API client.
 * Vendor-neutral HTTP adapter. It talks only to Szlakownik's own /v1 API.
 * No provider SDK, provider URL, credentials, or direct database access.
 * Used for private single-operator uploads after an operator unlocks the current tab.
 * The operator token is supplied at runtime and is never embedded or persisted by this module.
 */

export class PhotoGalleryHttpError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'PhotoGalleryHttpError';
    this.status = status;
    this.details = details ?? null;
  }
}

function requireId(value, label) {
  const id = String(value ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new TypeError(label + ' is invalid.');
  return encodeURIComponent(id);
}

function validatePoint(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new TypeError('Latitude must be between -90 and 90.');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new TypeError('Longitude must be between -180 and 180.');
  }
  return { latitude: lat, longitude: lng };
}

function validateCaption(value) {
  const caption = String(value ?? '').trim();
  if (caption.length > 240) throw new TypeError('Caption cannot exceed 240 characters.');
  return caption;
}

function readErrorMessage(payload, fallback) {
  if (payload && typeof payload === 'object') {
    if (typeof payload.message === 'string' && payload.message.trim()) return payload.message;
    if (typeof payload.error === 'string' && payload.error.trim()) return payload.error;
  }
  return fallback;
}

export function createPhotoGalleryClient(options = {}) {
  const baseUrl = options.baseUrl;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const getAccessToken = options.getAccessToken;

  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    throw new TypeError('A Szlakownik API base URL is required.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('A Fetch-compatible function is required.');
  }

  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' && base.protocol !== 'http:') {
    throw new TypeError('The API URL must use HTTP or HTTPS.');
  }
  base.search = '';
  base.hash = '';
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const apiRoot = new URL('v1/', base);

  async function request(path, requestOptions = {}) {
    const url = new URL(String(path).replace(/^\/+/, ''), apiRoot);
    const headers = { Accept: 'application/json', ...(requestOptions.headers ?? {}) };
    let body = requestOptions.body;

    if (body !== undefined && body !== null && typeof body !== 'string') {
      body = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }
    if (typeof getAccessToken === 'function') {
      const token = await getAccessToken();
      if (token) headers.Authorization = 'Bearer ' + token;
    }

    const response = await fetchImpl(url.toString(), {
      method: requestOptions.method ?? 'GET',
      headers,
      body,
      credentials: 'omit',
      cache: requestOptions.cache ?? 'no-store',
      signal: requestOptions.signal
    });

    let payload = null;
    if (response.status !== 204) {
      try { payload = await response.json(); } catch { payload = null; }
    }
    if (!response.ok) {
      throw new PhotoGalleryHttpError(
        readErrorMessage(payload, 'Photo gallery request failed (' + response.status + ').'),
        response.status,
        payload
      );
    }
    return payload;
  }

  async function requestBlob(path, requestOptions = {}) {
    const url = new URL(String(path).replace(/^\/+/, ''), apiRoot);
    const headers = { Accept: 'image/webp', ...(requestOptions.headers ?? {}) };
    if (typeof getAccessToken === 'function') {
      const token = await getAccessToken();
      if (token) headers.Authorization = 'Bearer ' + token;
    }

    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers,
      credentials: 'omit',
      cache: 'no-store',
      signal: requestOptions.signal
    });
    if (!response.ok) {
      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      throw new PhotoGalleryHttpError(
        readErrorMessage(payload, 'Private photo preview failed (' + response.status + ').'),
        response.status,
        payload
      );
    }
    const contentType = response.headers?.get?.('content-type') ?? '';
    if (contentType && !/^image\/webp(?:\s*;|$)/i.test(contentType)) {
      throw new PhotoGalleryHttpError('The private preview did not return a WebP image.', response.status, null);
    }
    if (typeof response.blob !== 'function') {
      throw new PhotoGalleryHttpError('The browser cannot read the private preview response.', response.status, null);
    }
    return response.blob();
  }

  return Object.freeze({
    listNearby({ latitude, longitude, radiusM = 5000, routeReference } = {}, requestOptions = {}) {
      const point = validatePoint(latitude, longitude);
      const radius = Number(radiusM);
      if (!Number.isFinite(radius) || radius < 100 || radius > 100000) {
        throw new TypeError('Radius must be between 100 and 100000 metres.');
      }
      const query = new URLSearchParams({
        lat: String(point.latitude),
        lng: String(point.longitude),
        radius_m: String(Math.round(radius))
      });
      if (routeReference) query.set('route_ref', String(routeReference));
      return request('photos/nearby?' + query.toString(), { signal: requestOptions.signal });
    },

    listPrivateDrafts(requestOptions = {}) {
      return request('operator/drafts', { signal: requestOptions.signal, cache: 'no-store' });
    },

    getPrivatePreviewBlob(photoId, role = 'thumbnail', requestOptions = {}) {
      if (!['display', 'thumbnail'].includes(role)) {
        throw new TypeError('Private preview role must be display or thumbnail.');
      }
      return requestBlob(
        'photos/' + requireId(photoId, 'Photo ID') + '/private-preview/' + role,
        { signal: requestOptions.signal }
      );
    },

    createDraft(input = {}, requestOptions = {}) {
      if (input.captureMode && input.captureMode !== 'pedestrian') {
        throw new TypeError('Photos can only be captured in pedestrian mode.');
      }
      const point = validatePoint(input.latitude, input.longitude);
      const source = input.locationSource;
      if (!['navigation-gps-before-camera', 'navigation-gps-gallery-confirmed'].includes(source)) {
        throw new TypeError('A supported pedestrian GPS source is required.');
      }
      const photoType = input.photoType ?? 'ordinary';
      const accuracy = input.accuracyM == null ? null : Number(input.accuracyM);
      if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) {
        throw new TypeError('GPS accuracy must be a non-negative number.');
      }
      if (!['ordinary', 'panorama_360'].includes(photoType)) {
        throw new TypeError('Unsupported photo type.');
      }
      return request('photos', {
        method: 'POST',
        body: {
          photo_type: photoType,
          caption: validateCaption(input.caption),
          capture_mode: 'pedestrian',
          location: point,
          gps_accuracy_m: accuracy,
          location_source: source,
          captured_at: input.capturedAt ? new Date(input.capturedAt).toISOString() : null,
          route_context: input.routeContext ?? null
        },
        signal: requestOptions.signal
      });
    },

    createUploadIntent(photoId, asset = {}, requestOptions = {}) {
      const byteSize = Number(asset.byteSize);
      if (!Number.isSafeInteger(byteSize) || byteSize <= 0) {
        throw new TypeError('A positive file size is required.');
      }
      const mimeType = String(asset.mimeType ?? '').toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new TypeError('The private test API accepts only JPEG, PNG or WebP images.');
      }
      return request('photos/' + requireId(photoId, 'Photo ID') + '/upload-intents', {
        method: 'POST',
        body: {
          asset_role: asset.assetRole ?? 'source',
          file_name: String(asset.fileName ?? 'photo'),
          mime_type: mimeType,
          byte_size: byteSize,
          sha256: asset.sha256 ?? null
        },
        signal: requestOptions.signal
      });
    },

    async uploadAsset(uploadIntent, blob, requestOptions = {}) {
      if (!uploadIntent || typeof uploadIntent.upload_url !== 'string') {
        throw new TypeError('A valid upload intent is required.');
      }
      if (!blob || typeof blob.size !== 'number') throw new TypeError('A Blob or File is required.');
      const uploadUrl = new URL(uploadIntent.upload_url);
      if (uploadUrl.protocol !== 'https:' && uploadUrl.protocol !== 'http:') {
        throw new TypeError('The signed upload URL must use HTTP or HTTPS.');
      }
      const method = String(uploadIntent.method ?? 'PUT').toUpperCase();
      if (method !== 'PUT') throw new TypeError('Only signed PUT uploads are supported.');
      const response = await fetchImpl(uploadUrl.toString(), {
        method,
        headers: uploadIntent.headers ?? {},
        body: blob,
        credentials: 'omit',
        signal: requestOptions.signal
      });
      if (!response.ok) {
        throw new PhotoGalleryHttpError('Photo upload failed (' + response.status + ').', response.status, null);
      }
      return { uploaded: true, etag: response.headers?.get?.('ETag') ?? null };
    },

    completeUpload(photoId, assetId, requestOptions = {}) {
      return request(
        'photos/' + requireId(photoId, 'Photo ID') + '/assets/' + requireId(assetId, 'Asset ID') + '/complete',
        { method: 'POST', body: {}, signal: requestOptions.signal }
      );
    },

    confirmPanoramaQuality(photoId, review = {}, requestOptions = {}) {
      if (typeof review.approved !== 'boolean') {
        throw new TypeError('Panorama approval must be an explicit yes/no decision.');
      }
      return request('photos/' + requireId(photoId, 'Photo ID') + '/quality-review', {
        method: 'POST',
        body: {
          approved: review.approved,
          keep_asset_ids: Array.isArray(review.keepAssetIds) ? review.keepAssetIds : [],
          retake_asset_ids: Array.isArray(review.retakeAssetIds) ? review.retakeAssetIds : [],
          note: String(review.note ?? '').slice(0, 1000)
        },
        signal: requestOptions.signal
      });
    },

    publishPhoto(photoId, requestOptions = {}) {
      return request('photos/' + requireId(photoId, 'Photo ID') + '/publish', {
        method: 'POST', body: {}, signal: requestOptions.signal
      });
    },

    deleteOwnPhoto(photoId, requestOptions = {}) {
      return request('photos/' + requireId(photoId, 'Photo ID'), {
        method: 'DELETE', signal: requestOptions.signal
      });
    },

    updateOwnPhotoCaption(photoId, caption, requestOptions = {}) {
      return request('photos/' + requireId(photoId, 'Photo ID') + '/caption', {
        method: 'PATCH',
        body: { caption: validateCaption(caption) },
        signal: requestOptions.signal
      });
    },

    reportPhoto(photoId, report = {}, requestOptions = {}) {
      const allowedReasons = ['inappropriate', 'incorrect_location', 'privacy', 'copyright', 'spam', 'other'];
      if (!allowedReasons.includes(report.reason)) throw new TypeError('A valid report reason is required.');
      return request('photos/' + requireId(photoId, 'Photo ID') + '/reports', {
        method: 'POST',
        body: {
          reason: report.reason,
          details: String(report.details ?? '').slice(0, 1000)
        },
        signal: requestOptions.signal
      });
    }
  });
}
