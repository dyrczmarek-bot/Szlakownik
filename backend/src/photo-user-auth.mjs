const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PhotoUserAuthError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.name = 'PhotoUserAuthError';
    this.status = status;
  }
}

export function extractBearerToken(header) {
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

function serviceUnavailable(message) {
  return new PhotoUserAuthError(message, 503);
}

/**
 * Verify a Supabase access token with the Auth service, then resolve the
 * provider subject to the stable internal Szlakownik app_user UUID.
 *
 * The service-role Supabase client is used only server-side. No JWT payload,
 * browser metadata, email or user_metadata role is trusted as identity/role.
 */
export async function resolveSupabaseUser({
  supabase,
  db,
  token,
  bootstrapOwnerAuthSubject = null,
  bootstrapOwnerAppUserId = null
}) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 8192) {
    throw new PhotoUserAuthError('A valid Supabase access token is required.', 401);
  }
  if (!supabase?.auth || typeof supabase.auth.getUser !== 'function' ||
      !db || typeof db.rpc !== 'function' || typeof db.from !== 'function') {
    throw serviceUnavailable('User authentication is not configured on the server.');
  }

  let authResult;
  try {
    authResult = await supabase.auth.getUser(token);
  } catch {
    throw serviceUnavailable('Supabase Auth could not verify the access token. Try again later.');
  }

  const authErrorStatus = Number(authResult?.error?.status || authResult?.error?.statusCode);
  if (authResult?.error) {
    if (authErrorStatus === 401 || authErrorStatus === 403) {
      throw new PhotoUserAuthError('The Supabase access token is invalid or expired.', 401);
    }
    throw serviceUnavailable('Supabase Auth could not verify the access token. Try again later.');
  }

  const authUserId = authResult?.data?.user?.id;
  if (typeof authUserId !== 'string' || !UUID_PATTERN.test(authUserId)) {
    throw new PhotoUserAuthError('The Supabase access token did not identify a valid user.', 401);
  }

  let identityResult;
  try {
    const isConfiguredOwner = typeof bootstrapOwnerAuthSubject === 'string' &&
      bootstrapOwnerAuthSubject.toLowerCase() === authUserId.toLowerCase() &&
      typeof bootstrapOwnerAppUserId === 'string' &&
      UUID_PATTERN.test(bootstrapOwnerAppUserId);
    identityResult = await db.rpc('resolve_supabase_auth_identity', {
      p_provider_subject: authUserId,
      p_existing_app_user_id: isConfiguredOwner ? bootstrapOwnerAppUserId : null
    });
  } catch {
    throw serviceUnavailable('The Szlakownik identity service is temporarily unavailable.');
  }
  if (identityResult?.error) {
    throw serviceUnavailable('The Szlakownik identity migration is not available or the identity could not be resolved.');
  }

  const appUserId = identityResult?.data;
  if (typeof appUserId !== 'string' || !UUID_PATTERN.test(appUserId)) {
    throw serviceUnavailable('The Szlakownik identity service returned an invalid user mapping.');
  }

  let userResult;
  try {
    userResult = await db.from('app_users')
      .select('id,public_name,account_status')
      .eq('id', appUserId)
      .maybeSingle();
  } catch {
    throw serviceUnavailable('The Szlakownik account could not be loaded.');
  }
  if (userResult?.error) {
    throw serviceUnavailable('The Szlakownik account could not be loaded.');
  }
  if (!userResult?.data || userResult.data.id !== appUserId) {
    throw new PhotoUserAuthError('The Szlakownik account is unavailable.', 403);
  }
  if (userResult.data.account_status !== 'active') {
    throw new PhotoUserAuthError('This Szlakownik account is not active.', 403);
  }

  let roleResult;
  try {
    roleResult = await db.from('user_roles')
      .select('role_key')
      .eq('app_user_id', appUserId);
  } catch {
    throw serviceUnavailable('Szlakownik roles could not be loaded.');
  }
  if (roleResult?.error || !Array.isArray(roleResult?.data)) {
    throw serviceUnavailable('Szlakownik roles could not be loaded.');
  }

  const roles = [...new Set(roleResult.data
    .map(row => row?.role_key)
    .filter(role => role === 'moderator' || role === 'admin'))];

  return Object.freeze({
    userId: appUserId,
    authUserId,
    publicName: typeof userResult.data.public_name === 'string'
      ? userResult.data.public_name
      : null,
    roles: Object.freeze(roles)
  });
}
