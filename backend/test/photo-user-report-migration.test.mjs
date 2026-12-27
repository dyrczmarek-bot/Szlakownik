import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('user report creation is server-only, limited, and accepts only another user published photos', async () => {
  const sql = await readFile(new URL('../migrations/005_photo_gallery_user_reports.sql', import.meta.url), 'utf8');
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /FOR UPDATE/);
  assert.match(sql, /FOR SHARE/);
  assert.match(sql, /v_publication_status <> 'published'/);
  assert.match(sql, /v_owner_user_id = p_reporter_user_id/);
  assert.match(sql, /v_recent_reports >= 10/);
  assert.match(sql, /interval '24 hours'/);
  assert.match(sql, /report_duplicate/);
  assert.match(sql, /REVOKE ALL ON FUNCTION photo_gallery\.create_user_photo_report/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION photo_gallery\.create_user_photo_report[\s\S]*TO service_role/);
  assert.doesNotMatch(sql, /GRANT .* TO anon/i);
  assert.doesNotMatch(sql, /GRANT .* TO authenticated/i);
});
