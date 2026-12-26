-- Szlakownik: private single-operator photo-gallery test access
-- This migration does NOT create public-user access or authentication.
-- Apply only after reviewing the target Supabase project.
-- The service_role key must remain server-side and must never enter the PWA.

BEGIN;

-- Keep the custom schema unavailable to public/anonymous/authenticated clients.
REVOKE ALL ON SCHEMA photo_gallery FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA photo_gallery TO service_role;

-- The current private-test backend is the only intended database client.
-- service_role bypasses RLS, so requests must be mediated by a trusted server.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA photo_gallery
  FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON ALL TABLES IN SCHEMA photo_gallery
  TO service_role;

-- Apply the same default to future tables created by the migration owner.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA photo_gallery
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA photo_gallery
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;

-- Storage policies are deliberately not changed in this migration.
-- Keep the bucket private. Before using Storage, separately verify that
-- storage.objects has RLS enabled and no anon/authenticated access policies.
-- Server-side uploads must use service_role only on a trusted server.

COMMIT;
