import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PhotoUserAuthError,
  extractBearerToken,
  resolveSupabaseUser
} from '../src/photo-user-auth.mjs';

const AUTH_ID = '123e4567-e89b-12d3-a456-426614174000';
const APP_ID = '987e6543-e21b-12d3-a456-426614174999';

function makeDb({ identityError = null, user = null, userError = null, roles = [], rolesError = null } = {}) {
  const calls = [];
  function queryFor(table) {
    const query = {
      select(columns) { calls.push(['select', table, columns]); return query; },
      eq(column, value) { calls.push(['eq', table, column, value]); return query; },
      maybeSingle() {
        return Promise.resolve(table === 'app_users'
          ? { data: user, error: userError }
          : { data: null, error: null });
      },
      then(resolve, reject) {
        return Promise.resolve(table === 'user_roles'
          ? { data: roles, error: rolesError }
          : { data: null, error: null }).then(resolve, reject);
      }
    };
    return query;
  }
  return {
    calls,
    async rpc(name, args) {
      calls.push(['rpc', name, args]);
      return { data: identityError ? null : APP_ID, error: identityError };
    },
    from(table) {
      calls.push(['from', table]);
      return queryFor(table);
    }
  };
}

function makeSupabase({ userId = AUTH_ID, error = null, throws = false } = {}) {
  const calls = [];
  return {
    calls,
    auth: {
      async getUser(token) {
        calls.push(token);
        if (throws) throw new Error('network down');
        return { data: { user: userId ? { id: userId } : null }, error };
      }
    }
  };
}

test('extractBearerToken accepts only a single Bearer token', () => {
  assert.equal(extractBearerToken('Bearer eyJhbGciOi.test'), 'eyJhbGciOi.test');
  assert.equal(extractBearerToken('bearer token-value'), 'token-value');
  assert.equal(extractBearerToken('Basic token-value'), null);
  assert.equal(extractBearerToken('Bearer one two'), null);
  assert.equal(extractBearerToken(null), null);
});

test('rejects a missing or malformed access token before contacting Auth', async () => {
  const supabase = makeSupabase();
  const db = makeDb();
  await assert.rejects(
    resolveSupabaseUser({ supabase, db, token: '' }),
    error => error instanceof PhotoUserAuthError && error.status === 401
  );
  assert.equal(supabase.calls.length, 0);
});

test('verifies identity remotely and returns only database-assigned roles', async () => {
  const supabase = makeSupabase();
  const db = makeDb({
    user: { id: APP_ID, public_name: 'Wędrowiec', account_status: 'active' },
    roles: [{ role_key: 'moderator' }, { role_key: 'moderator' }, { role_key: 'not-a-role' }]
  });
  const result = await resolveSupabaseUser({ supabase, db, token: 'signed-access-token-value' });
  assert.equal(supabase.calls[0], 'signed-access-token-value');
  assert.deepEqual(db.calls.find(call => call[0] === 'rpc'), [
    'rpc',
    'resolve_supabase_auth_identity',
    { p_provider_subject: AUTH_ID, p_existing_app_user_id: null }
  ]);
  assert.equal(result.userId, APP_ID);
  assert.equal(result.authUserId, AUTH_ID);
  assert.equal(result.publicName, 'Wędrowiec');
  assert.deepEqual(result.roles, ['moderator']);
  assert.equal(Object.isFrozen(result), true);
});

test('only the configured Supabase Auth subject can bind to the existing owner account', async () => {
  const supabase = makeSupabase();
  const db = makeDb({
    user: { id: APP_ID, public_name: 'Operator testowy', account_status: 'active' },
    roles: [{ role_key: 'admin' }]
  });
  const result = await resolveSupabaseUser({
    supabase,
    db,
    token: 'signed-access-token-value',
    bootstrapOwnerAuthSubject: AUTH_ID,
    bootstrapOwnerAppUserId: APP_ID
  });
  assert.equal(result.userId, APP_ID);
  assert.deepEqual(db.calls.find(call => call[0] === 'rpc'), [
    'rpc',
    'resolve_supabase_auth_identity',
    { p_provider_subject: AUTH_ID, p_existing_app_user_id: APP_ID }
  ]);
  assert.deepEqual(result.roles, ['admin']);
});

test('a different Supabase Auth subject never receives the configured owner ID', async () => {
  const otherAuthId = '223e4567-e89b-12d3-a456-426614174111';
  const supabase = makeSupabase({ userId: otherAuthId });
  const db = makeDb({
    user: { id: APP_ID, public_name: 'Nowe konto', account_status: 'active' },
    roles: []
  });
  await resolveSupabaseUser({
    supabase,
    db,
    token: 'signed-access-token-value',
    bootstrapOwnerAuthSubject: AUTH_ID,
    bootstrapOwnerAppUserId: APP_ID
  });
  assert.deepEqual(db.calls.find(call => call[0] === 'rpc'), [
    'rpc',
    'resolve_supabase_auth_identity',
    { p_provider_subject: otherAuthId, p_existing_app_user_id: null }
  ]);
});

test('never trusts role claims supplied in Supabase user metadata', async () => {
  const supabase = {
    auth: { async getUser() { return { data: { user: { id: AUTH_ID, user_metadata: { role: 'admin' } } }, error: null }; } }
  };
  const db = makeDb({
    user: { id: APP_ID, public_name: null, account_status: 'active' },
    roles: []
  });
  const result = await resolveSupabaseUser({ supabase, db, token: 'signed-access-token-value' });
  assert.deepEqual(result.roles, []);
});

test('rejects inactive Szlakownik accounts', async () => {
  const supabase = makeSupabase();
  const db = makeDb({ user: { id: APP_ID, public_name: null, account_status: 'suspended' } });
  await assert.rejects(
    resolveSupabaseUser({ supabase, db, token: 'signed-access-token-value' }),
    error => error instanceof PhotoUserAuthError && error.status === 403
  );
});

test('treats a failed Supabase Auth network request as service unavailable', async () => {
  const supabase = makeSupabase({ throws: true });
  const db = makeDb();
  await assert.rejects(
    resolveSupabaseUser({ supabase, db, token: 'signed-access-token-value' }),
    error => error instanceof PhotoUserAuthError && error.status === 503
  );
});

test('treats a missing identity migration as service unavailable', async () => {
  const supabase = makeSupabase();
  const db = makeDb({ identityError: { message: 'function missing' } });
  await assert.rejects(
    resolveSupabaseUser({ supabase, db, token: 'signed-access-token-value' }),
    error => error instanceof PhotoUserAuthError && error.status === 503
  );
});
