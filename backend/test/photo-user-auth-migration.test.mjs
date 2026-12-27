import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Supabase identity migration keeps role data server-only', async () => {
  const sql = await readFile(new URL('../migrations/004_photo_gallery_supabase_identity.sql', import.meta.url), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS photo_gallery\.user_roles/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL PRIVILEGES ON photo_gallery\.user_roles FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON photo_gallery\.user_roles TO service_role/);
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /resolve_supabase_auth_identity/);
  assert.match(sql, /p_existing_app_user_id UUID DEFAULT NULL/);
  assert.match(sql, /INSERT INTO photo_gallery\.user_roles \(app_user_id, role_key\)[\s\S]*'admin'/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION photo_gallery\.resolve_supabase_auth_identity\(TEXT, UUID\)\s+TO service_role/);
  assert.doesNotMatch(sql, /GRANT .* TO anon/i);
  assert.doesNotMatch(sql, /GRANT .* TO authenticated/i);
});
