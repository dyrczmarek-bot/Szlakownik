import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { normalizeSupabaseProjectUrl } from './supabase-url.mjs';

const PORT = Number(process.env.PORT || 8787);
const SUPABASE_URL = normalizeSupabaseProjectUrl(process.env.SUPABASE_URL);
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const PHOTO_GALLERY_OPERATOR_TOKEN = process.env.PHOTO_GALLERY_OPERATOR_TOKEN;
const PHOTO_GALLERY_OWNER_ID = process.env.PHOTO_GALLERY_OWNER_ID;
const PHOTO_GALLERY_BUCKET = process.env.PHOTO_GALLERY_BUCKET || 'szlakownik-photo-gallery';
const PUBLIC_API_BASE_URL = process.env.PUBLIC_API_BASE_URL;
const APP_ORIGIN = process.env.APP_ORIGIN;

for (const [name, value] of Object.entries({
  SUPABASE_URL, SUPABASE_SECRET_KEY, PHOTO_GALLERY_OPERATOR_TOKEN,
  PHOTO_GALLERY_OWNER_ID
})) {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
}
if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(PHOTO_GALLERY_OWNER_ID)) {
  throw new Error('PHOTO_GALLERY_OWNER_ID must be a UUID.');
}
if (PHOTO_GALLERY_OPERATOR_TOKEN.length < 32) {
  throw new Error('PHOTO_GALLERY_OPERATOR_TOKEN must contain at least 32 characters.');
}
const apiBase = PUBLIC_API_BASE_URL ? new URL(PUBLIC_API_BASE_URL) : null;
const appOriginUrl = APP_ORIGIN ? new URL(APP_ORIGIN) : null;
const appOrigin = appOriginUrl ? appOriginUrl.origin : null;
if (appOriginUrl && appOriginUrl.protocol !== 'https:' && appOriginUrl.hostname !== 'localhost') {
  throw new Error('APP_ORIGIN must use HTTPS outside localhost.');
}
if (apiBase && apiBase.protocol !== 'https:' && apiBase.hostname !== 'localhost') {
  throw new Error('PUBLIC_API_BASE_URL must use HTTPS outside localhost.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const db = supabase.schema('photo_gallery');
const MAX_BODY_BYTES = 50 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(body);
}
function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
function authorized(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  return safeEqual(token, PHOTO_GALLERY_OPERATOR_TOKEN);
}
async function readBody(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request body is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  const raw = await readBody(req);
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON body.'), { status: 400 }); }
}
function validPoint(location) {
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw Object.assign(new Error('Valid latitude and longitude are required.'), { status: 400 });
  }
  return { latitude, longitude };
}
function routeFields(route) {
  if (!route) return { route_reference_type: null, route_reference: null, route_name_snapshot: null, route_fingerprint: null };
  const types = new Set(['public_trail', 'planned_route', 'imported_gpx']);
  if (!types.has(route.type) || typeof route.reference !== 'string' || !route.reference.trim()) {
    throw Object.assign(new Error('Invalid route context.'), { status: 400 });
  }
  return {
    route_reference_type: route.type,
    route_reference: route.reference.slice(0, 180),
    route_name_snapshot: typeof route.name === 'string' ? route.name.slice(0, 180) : null,
    route_fingerprint: typeof route.fingerprint === 'string' && /^[a-f0-9]{64}$/i.test(route.fingerprint) ? route.fingerprint : null
  };
}
async function ensureOwner() {
  const { error } = await db.from('app_users').upsert({
    id: PHOTO_GALLERY_OWNER_ID,
    public_name: 'Operator testowy',
    account_status: 'active'
  }, { onConflict: 'id' });
  if (error) throw error;
}
async function handle(req, res) {
  const requestOrigin = req.headers.origin;
  if (requestOrigin) {
    if (!appOrigin || requestOrigin !== appOrigin) return json(res, 403, { error: 'Origin not allowed or APP_ORIGIN is not configured.' });
    res.setHeader('Access-Control-Allow-Origin', appOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    if (!appOrigin || requestOrigin !== appOrigin) return json(res, 403, { error: 'Origin not allowed or APP_ORIGIN is not configured.' });
    res.writeHead(204, {
      'Access-Control-Allow-Origin': appOrigin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin'
    });
    return res.end();
  }
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname.replace(/\/$/, '') || '/';

  if (req.method === 'GET' && path === '/health') {
    return json(res, 200, { ok: true, service: 'szlakownik-photo-gallery-api' });
  }
  if (!path.startsWith('/v1/')) return json(res, 404, { error: 'Not found.' });

  // One private operator only. The unguessable one-time upload URL is the sole
  // exception because the browser's binary PUT does not send the API bearer token.
  if (!(req.method === 'PUT' && path.startsWith('/v1/uploads/')) && !authorized(req)) {
    return json(res, 401, { error: 'Unauthorized.' });
  }

  if (req.method === 'GET' && path === '/v1/photos/nearby') {
    const lat = Number(url.searchParams.get('lat'));
    const lng = Number(url.searchParams.get('lng'));
    const radius = Number(url.searchParams.get('radius_m') || 5000);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180 ||
        !Number.isInteger(radius) || radius < 100 || radius > 100000) {
      return json(res, 400, { error: 'Invalid coordinates or radius.' });
    }
    const { data, error } = await db.rpc('photos_nearby', {
      p_latitude: lat, p_longitude: lng, p_radius_m: radius
    });
    if (error) throw error;
    return json(res, 200, { items: data || [] });
  }

  if (req.method === 'POST' && path === '/v1/photos') {
    const body = await readJson(req);
    if (body.capture_mode !== 'pedestrian') return json(res, 400, { error: 'Photos can only be captured in pedestrian mode.' });
    const point = validPoint(body.location);
    if (!['navigation-gps-before-camera', 'navigation-gps-gallery-confirmed'].includes(body.location_source)) {
      return json(res, 400, { error: 'Unsupported GPS source.' });
    }
    const photoType = body.photo_type || 'ordinary';
    if (!['ordinary', 'panorama_360'].includes(photoType)) return json(res, 400, { error: 'Unsupported photo type.' });
    const caption = String(body.caption || '').trim();
    if (caption.length > 240) return json(res, 400, { error: 'Caption cannot exceed 240 characters.' });
    const accuracy = body.gps_accuracy_m == null ? null : Number(body.gps_accuracy_m);
    if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) return json(res, 400, { error: 'Invalid GPS accuracy.' });
    const route = routeFields(body.route_context);
    const insert = {
      owner_user_id: PHOTO_GALLERY_OWNER_ID,
      photo_type: photoType,
      publication_status: 'draft',
      quality_review_status: photoType === 'ordinary' ? 'not_required' : 'pending_author',
      caption,
      location: `SRID=4326;POINT(${point.longitude} ${point.latitude})`,
      gps_accuracy_m: accuracy,
      capture_mode: 'pedestrian',
      location_source: body.location_source,
      captured_at: body.captured_at || null,
      ...route
    };
    const { data, error } = await db.from('photos').insert(insert).select('id,photo_type,publication_status,quality_review_status,created_at').single();
    if (error) throw error;
    return json(res, 201, data);
  }

  const intentMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/upload-intents$/i);
  if (req.method === 'POST' && intentMatch) {
    if (!apiBase) return json(res, 503, { error: 'Upload URL is not configured yet.' });
    const body = await readJson(req);
    const photoId = intentMatch[1];
    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,publication_status').eq('id', photoId).maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID || photo.publication_status !== 'draft') {
      return json(res, 404, { error: 'Draft photo not found.' });
    }
    const mime = String(body.mime_type || '').toLowerCase();
    const size = Number(body.byte_size);
    if (!ALLOWED_MIME.has(mime) || !Number.isSafeInteger(size) || size <= 0 || size > MAX_BODY_BYTES) {
      return json(res, 400, { error: 'Only JPEG, PNG or WebP images up to 50 MB are accepted.' });
    }
    if ((body.asset_role || 'source') !== 'source') return json(res, 400, { error: 'Only private source uploads are enabled in this test stage.' });
    const assetId = randomUUID();
    const token = randomBytes(32).toString('base64url');
    const storageKey = `source/${photoId}/${assetId}`;
    const { error } = await db.from('photo_upload_intents').insert({
      photo_id: photoId, asset_id: assetId, token_hash: sha256(token),
      storage_key: storageKey, asset_role: 'source', mime_type: mime,
      byte_size: size, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
    });
    if (error) throw error;
    return json(res, 201, {
      asset_id: assetId,
      upload_url: new URL(`v1/uploads/${token}`, apiBase).toString(),
      method: 'PUT',
      headers: { 'Content-Type': mime },
      expires_in: 600
    });
  }

  const uploadMatch = path.match(/^\/v1\/uploads\/([A-Za-z0-9_-]{30,})$/);
  if (req.method === 'PUT' && uploadMatch) {
    const token = uploadMatch[1];
    const { data: intent, error } = await db.from('photo_upload_intents').select('*')
      .eq('token_hash', sha256(token)).is('consumed_at', null).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (error) throw error;
    if (!intent) return json(res, 404, { error: 'Upload link is invalid, expired or already used.' });
    const mime = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (mime !== intent.mime_type || declaredLength !== Number(intent.byte_size)) {
      return json(res, 400, { error: 'Upload type or size does not match the upload intent.' });
    }
    const bytes = await readBody(req, MAX_BODY_BYTES);
    if (bytes.length !== Number(intent.byte_size)) return json(res, 400, { error: 'Uploaded file size mismatch.' });
    const { error: storageError } = await supabase.storage.from(PHOTO_GALLERY_BUCKET)
      .upload(intent.storage_key, bytes, { contentType: mime, upsert: false });
    if (storageError) throw storageError;
    const { error: assetError } = await db.from('photo_assets').insert({
      id: intent.asset_id, photo_id: intent.photo_id, asset_role: 'source',
      storage_key: intent.storage_key, mime_type: mime, byte_size: bytes.length
    });
    if (assetError) {
      await supabase.storage.from(PHOTO_GALLERY_BUCKET).remove([intent.storage_key]);
      throw assetError;
    }
    const { error: consumeError } = await db.from('photo_upload_intents')
      .update({ consumed_at: new Date().toISOString() }).eq('id', intent.id).is('consumed_at', null);
    if (consumeError) throw consumeError;
    return json(res, 201, { uploaded: true, asset_id: intent.asset_id });
  }

  const completeMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/assets\/([0-9a-f-]{36})\/complete$/i);
  if (req.method === 'POST' && completeMatch) {
    const { data, error } = await db.from('photo_assets').select('id,photo_id,asset_role,mime_type,byte_size')
      .eq('id', completeMatch[2]).eq('photo_id', completeMatch[1]).maybeSingle();
    if (error) throw error;
    if (!data) return json(res, 404, { error: 'Uploaded asset not found.' });
    return json(res, 200, { complete: true, asset: data, processing_status: 'pending' });
  }

  if (/^\/v1\/photos\/[0-9a-f-]+\/publish$/i.test(path)) {
    return json(res, 409, { error: 'Publishing is disabled until a safe image-processing step creates EXIF-stripped display and thumbnail assets.' });
  }
  return json(res, 404, { error: 'Not found.' });
}

const server = createServer((req, res) => {
  handle(req, res).catch(error => {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error('[photo-gallery-api]', error);
    if (!res.headersSent) json(res, status, { error: status >= 500 ? 'Internal server error.' : error.message });
    else res.destroy();
  });
});
server.listen(PORT, '0.0.0.0', async () => {
  try {
    await ensureOwner();
    console.log(`Szlakownik photo gallery API listening on ${PORT}`);
  } catch (error) {
    console.error('Could not initialize the private operator:', error);
    process.exitCode = 1;
    server.close();
  }
});
