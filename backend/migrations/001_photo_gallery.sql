-- Szlakownik: vendor-neutral photo gallery foundation
-- PostgreSQL + PostGIS. Design baseline only; this migration is NOT executed
-- against any hosted database by this repository change.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS photo_gallery;

CREATE TABLE IF NOT EXISTS photo_gallery.app_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    public_name VARCHAR(80),
    account_status TEXT NOT NULL DEFAULT 'active'
        CHECK (account_status IN ('active', 'suspended', 'deleted')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Maps any authentication-provider identity to Szlakownik's own user ID.
CREATE TABLE IF NOT EXISTS photo_gallery.user_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    app_user_id UUID NOT NULL REFERENCES photo_gallery.app_users(id) ON DELETE RESTRICT,
    provider_key TEXT NOT NULL,
    provider_subject TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider_key, provider_subject),
    UNIQUE (app_user_id, provider_key)
);

CREATE TABLE IF NOT EXISTS photo_gallery.photos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id UUID NOT NULL REFERENCES photo_gallery.app_users(id) ON DELETE RESTRICT,
    photo_type TEXT NOT NULL CHECK (photo_type IN ('ordinary', 'panorama_360')),
    publication_status TEXT NOT NULL DEFAULT 'draft'
        CHECK (publication_status IN ('draft', 'published', 'hidden', 'deleted')),
    quality_review_status TEXT NOT NULL DEFAULT 'not_required'
        CHECK (quality_review_status IN (
            'not_required', 'pending_author', 'approved_by_author', 'needs_recapture'
        )),
    caption VARCHAR(240) NOT NULL DEFAULT '',
    location GEOGRAPHY(Point, 4326) NOT NULL,
    gps_accuracy_m NUMERIC(8,2)
        CHECK (gps_accuracy_m IS NULL OR gps_accuracy_m >= 0),
    capture_mode TEXT NOT NULL DEFAULT 'pedestrian' CHECK (capture_mode = 'pedestrian'),
    location_source TEXT NOT NULL CHECK (location_source IN (
        'navigation-gps-before-camera', 'navigation-gps-gallery-confirmed'
    )),
    captured_at TIMESTAMPTZ,
    route_reference_type TEXT
        CHECK (route_reference_type IS NULL OR route_reference_type IN (
            'public_trail', 'planned_route', 'imported_gpx'
        )),
    route_reference TEXT,
    route_name_snapshot VARCHAR(180),
    route_fingerprint CHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    CONSTRAINT photo_quality_type_consistency CHECK (
        (photo_type = 'ordinary' AND quality_review_status = 'not_required')
        OR (photo_type = 'panorama_360' AND quality_review_status IN (
            'pending_author', 'approved_by_author', 'needs_recapture'
        ))
    ),
    CONSTRAINT photo_route_reference_consistency CHECK (
        (route_reference_type IS NULL AND route_reference IS NULL)
        OR (route_reference_type IS NOT NULL AND route_reference IS NOT NULL)
    ),
    CONSTRAINT photo_deleted_timestamp_consistency CHECK (
        (publication_status = 'deleted' AND deleted_at IS NOT NULL)
        OR (publication_status <> 'deleted' AND deleted_at IS NULL)
    ),
    CONSTRAINT photo_published_timestamp_consistency CHECK (
        publication_status <> 'published' OR published_at IS NOT NULL
    )
);

-- A 360 panorama cannot become public before explicit author acceptance.
CREATE OR REPLACE FUNCTION photo_gallery.guard_photo_publication()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.photo_type = 'panorama_360'
       AND NEW.publication_status = 'published'
       AND NEW.quality_review_status <> 'approved_by_author' THEN
        RAISE EXCEPTION 'Panorama 360 must be approved by its author before publication';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS photo_publication_guard ON photo_gallery.photos;
CREATE TRIGGER photo_publication_guard
BEFORE INSERT OR UPDATE OF photo_type, publication_status, quality_review_status
ON photo_gallery.photos
FOR EACH ROW EXECUTE FUNCTION photo_gallery.guard_photo_publication();

CREATE TABLE IF NOT EXISTS photo_gallery.photo_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    photo_id UUID NOT NULL REFERENCES photo_gallery.photos(id) ON DELETE CASCADE,
    asset_role TEXT NOT NULL CHECK (asset_role IN (
        'source', 'display', 'thumbnail',
        'panorama_preview', 'panorama_tile', 'panorama_manifest'
    )),
    asset_sequence INTEGER,
    storage_key TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    byte_size BIGINT NOT NULL CHECK (byte_size > 0),
    width_px INTEGER CHECK (width_px IS NULL OR width_px > 0),
    height_px INTEGER CHECK (height_px IS NULL OR height_px > 0),
    sha256 CHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        (asset_role = 'panorama_tile' AND asset_sequence IS NOT NULL AND asset_sequence >= 0)
        OR (asset_role <> 'panorama_tile' AND asset_sequence IS NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS photo_assets_single_role_idx
    ON photo_gallery.photo_assets(photo_id, asset_role)
    WHERE asset_sequence IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS photo_assets_panorama_sequence_idx
    ON photo_gallery.photo_assets(photo_id, asset_role, asset_sequence)
    WHERE asset_sequence IS NOT NULL;

CREATE TABLE IF NOT EXISTS photo_gallery.photo_quality_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    photo_id UUID NOT NULL REFERENCES photo_gallery.photos(id) ON DELETE CASCADE,
    author_user_id UUID NOT NULL REFERENCES photo_gallery.app_users(id) ON DELETE RESTRICT,
    outcome TEXT NOT NULL CHECK (outcome IN ('approved_by_author', 'needs_recapture')),
    note VARCHAR(1000),
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS photo_gallery.photo_quality_review_items (
    review_id UUID NOT NULL REFERENCES photo_gallery.photo_quality_reviews(id) ON DELETE CASCADE,
    asset_id UUID NOT NULL REFERENCES photo_gallery.photo_assets(id) ON DELETE CASCADE,
    decision TEXT NOT NULL CHECK (decision IN ('keep', 'retake')),
    PRIMARY KEY (review_id, asset_id)
);

CREATE TABLE IF NOT EXISTS photo_gallery.photo_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    photo_id UUID NOT NULL REFERENCES photo_gallery.photos(id) ON DELETE CASCADE,
    reporter_user_id UUID REFERENCES photo_gallery.app_users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL CHECK (reason IN (
        'inappropriate', 'incorrect_location', 'privacy', 'copyright', 'spam', 'other'
    )),
    details VARCHAR(1000),
    report_status TEXT NOT NULL DEFAULT 'open'
        CHECK (report_status IN ('open', 'reviewing', 'dismissed', 'actioned')),
    reviewed_by_user_id UUID REFERENCES photo_gallery.app_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS photos_location_gix
    ON photo_gallery.photos USING GIST (location);
CREATE INDEX IF NOT EXISTS photos_published_created_idx
    ON photo_gallery.photos (published_at DESC)
    WHERE publication_status = 'published';
CREATE INDEX IF NOT EXISTS photos_owner_created_idx
    ON photo_gallery.photos (owner_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS photos_route_reference_idx
    ON photo_gallery.photos (route_reference_type, route_reference)
    WHERE route_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS photo_assets_photo_idx
    ON photo_gallery.photo_assets (photo_id);
CREATE INDEX IF NOT EXISTS photo_reports_status_created_idx
    ON photo_gallery.photo_reports (report_status, created_at);

COMMENT ON SCHEMA photo_gallery IS
    'Szlakownik photo gallery data; independent of auth and object-storage vendors.';
COMMENT ON COLUMN photo_gallery.photos.location IS
    'WGS84 point. API converts latitude/longitude with ST_MakePoint(longitude, latitude).';
COMMENT ON COLUMN photo_gallery.photo_assets.storage_key IS
    'Logical object key only; never persist a provider URL or bucket endpoint here.';
