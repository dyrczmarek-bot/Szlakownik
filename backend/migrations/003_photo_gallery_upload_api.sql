-- Szlakownik: private single-operator API upload intents and nearby lookup
-- Run after 002_photo_gallery_private_test_security.sql.
-- No public Storage policies are created. All table access is server-side.

BEGIN;

CREATE TABLE IF NOT EXISTS photo_gallery.photo_upload_intents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    photo_id UUID NOT NULL REFERENCES photo_gallery.photos(id) ON DELETE CASCADE,
    asset_id UUID NOT NULL UNIQUE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    storage_key TEXT NOT NULL UNIQUE,
    asset_role TEXT NOT NULL CHECK (asset_role IN ('source')),
    mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    byte_size BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 52428800),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS photo_upload_intents_expiry_idx
    ON photo_gallery.photo_upload_intents (expires_at);

ALTER TABLE photo_gallery.photo_upload_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.photo_upload_intents FORCE ROW LEVEL SECURITY;

REVOKE ALL ON photo_gallery.photo_upload_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
    ON photo_gallery.photo_upload_intents TO service_role;

CREATE OR REPLACE FUNCTION photo_gallery.photos_nearby(
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION,
    p_radius_m INTEGER DEFAULT 5000
)
RETURNS TABLE (
    id UUID,
    photo_type TEXT,
    caption VARCHAR,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    published_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, photo_gallery, extensions
AS $$
    SELECT
        p.id,
        p.photo_type,
        p.caption,
        ST_Y(p.location::extensions.geometry) AS latitude,
        ST_X(p.location::extensions.geometry) AS longitude,
        p.published_at
    FROM photo_gallery.photos p
    WHERE p.publication_status = 'published'
      AND ST_DWithin(
          p.location,
          ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::extensions.geography,
          p_radius_m
      )
    ORDER BY p.location <-> ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::extensions.geography
    LIMIT 200;
$$;

REVOKE ALL ON FUNCTION photo_gallery.photos_nearby(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION photo_gallery.photos_nearby(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER)
    TO service_role;

COMMIT;
