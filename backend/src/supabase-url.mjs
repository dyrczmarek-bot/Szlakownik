/**
 * Convert the Supabase URL accepted by supabase-js into the project root URL.
 *
 * The Supabase Dashboard's Data API page shows an API URL ending in /rest/v1.
 * supabase-js adds /rest/v1 itself, so passing that endpoint directly creates
 * /rest/v1/rest/v1/... requests and PostgREST responds with PGRST125.
 */
export function normalizeSupabaseProjectUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') return undefined;

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('SUPABASE_URL must be a valid Supabase Project URL.');
  }

  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost')) {
    throw new Error('SUPABASE_URL must use HTTPS (HTTP is allowed only for localhost).');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('SUPABASE_URL must not contain credentials, query parameters, or a fragment.');
  }

  const path = url.pathname.replace(/\\/+$/, '');
  if (path === '/rest/v1') {
    // Accept the Dashboard's Data API URL and reduce it to the project root.
    return url.origin;
  }
  if (path !== '') {
    throw new Error('SUPABASE_URL must be the project root URL, not a service endpoint. Remove the path after the hostname.');
  }

  return url.origin;
}
