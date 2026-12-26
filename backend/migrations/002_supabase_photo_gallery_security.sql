-- Szlakownik: Supabase-specific security layer for the photo gallery.
-- Apply only AFTER 001_photo_gallery.sql, in a Supabase project.
-- This migration does not publish the gallery UI or create an application API.
-- Public variants are readable; original/source objects remain private.
-- Moderation writes remain server-side until a moderator role/API is implemented.

BEGIN;

DO $$
BEGIN
  IF to_regclass('auth.users') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'Supabase Auth (auth.users and auth.uid()) is required for migration 002.';
  END IF;
  IF to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION 'Supabase Storage (storage.objects and storage.buckets) is required for migration 002.';
  END IF;
  IF to_regclass('photo_gallery.photos') IS NULL
     OR to_regclass('photo_gallery.photo_assets') IS NULL
     OR to_regclass('photo_gallery.user_identities') IS NULL THEN
    RAISE EXCEPTION 'Run backend/migrations/001_photo_gallery.sql before migration 002.';
  END IF;
END;
$$;

-- Preserve asset metadata for audit history when a file is replaced. Retired objects
-- are no longer readable or publishable, but remain linked to prior quality reviews.
ALTER TABLE photo_gallery.photo_assets
  ADD COLUMN IF NOT EXISTS retired_at timestamptz;

DROP INDEX IF EXISTS photo_gallery.photo_assets_single_role_idx;
CREATE UNIQUE INDEX photo_assets_single_role_idx
  ON photo_gallery.photo_assets(photo_id, asset_role)
  WHERE asset_sequence IS NULL AND retired_at IS NULL;

DROP INDEX IF EXISTS photo_gallery.photo_assets_panorama_sequence_idx;
CREATE UNIQUE INDEX photo_assets_panorama_sequence_idx
  ON photo_gallery.photo_assets(photo_id, asset_role, asset_sequence)
  WHERE asset_sequence IS NOT NULL AND retired_at IS NULL;

CREATE OR REPLACE FUNCTION photo_gallery.guard_photo_asset_retirement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.retired_at IS NOT DISTINCT FROM OLD.retired_at THEN
    RETURN NEW;
  END IF;

  IF OLD.retired_at IS NOT NULL OR NEW.retired_at IS NULL THEN
    RAISE EXCEPTION 'A photo asset can only be retired once.';
  END IF;

  IF (to_jsonb(NEW) - 'retired_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'retired_at') THEN
    RAISE EXCEPTION 'Retiring an asset cannot modify its metadata.';
  END IF;

  NEW.retired_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery.guard_photo_asset_retirement() FROM PUBLIC;

DROP TRIGGER IF EXISTS photo_assets_guard_retirement ON photo_gallery.photo_assets;
CREATE TRIGGER photo_assets_guard_retirement
BEFORE UPDATE OF retired_at ON photo_gallery.photo_assets
FOR EACH ROW EXECUTE FUNCTION photo_gallery.guard_photo_asset_retirement();

-- Keep all SECURITY DEFINER routines in a schema that must never be exposed through the Data API.
CREATE SCHEMA IF NOT EXISTS photo_gallery_private;
REVOKE ALL ON SCHEMA photo_gallery_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA photo_gallery_private TO anon, authenticated;

-- Map Supabase Auth identities to Szlakownik's vendor-neutral app_users.
CREATE OR REPLACE FUNCTION photo_gallery_private.current_app_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT ui.app_user_id
  FROM photo_gallery.user_identities AS ui
  JOIN photo_gallery.app_users AS au ON au.id = ui.app_user_id
  WHERE ui.provider_key = 'supabase'
    AND ui.provider_subject = auth.uid()::text
    AND au.account_status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION photo_gallery_private.current_app_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION photo_gallery_private.current_app_user_id() TO anon, authenticated;

CREATE OR REPLACE FUNCTION photo_gallery_private.provision_supabase_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app_user_id uuid;
  v_public_name text;
BEGIN
  SELECT ui.app_user_id
    INTO v_app_user_id
  FROM photo_gallery.user_identities AS ui
  WHERE ui.provider_key = 'supabase'
    AND ui.provider_subject = NEW.id::text;

  IF v_app_user_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  v_public_name := NULLIF(
    LEFT(COALESCE(
      NEW.raw_user_meta_data ->> 'display_name',
      NEW.raw_user_meta_data ->> 'full_name',
      NEW.raw_user_meta_data ->> 'name'
    ), 80),
    ''
  );

  INSERT INTO photo_gallery.app_users (public_name)
  VALUES (v_public_name)
  RETURNING id INTO v_app_user_id;

  INSERT INTO photo_gallery.user_identities (
    app_user_id, provider_key, provider_subject
  )
  VALUES (v_app_user_id, 'supabase', NEW.id::text);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery_private.provision_supabase_user() FROM PUBLIC;

DROP TRIGGER IF EXISTS szlakownik_photo_gallery_auth_user_created ON auth.users;
CREATE TRIGGER szlakownik_photo_gallery_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION photo_gallery_private.provision_supabase_user();

-- Backfill existing Supabase Auth users without changing existing app_users.
DO $$
DECLARE
  v_auth_user record;
  v_app_user_id uuid;
  v_public_name text;
BEGIN
  FOR v_auth_user IN
    SELECT id, raw_user_meta_data
    FROM auth.users
    ORDER BY id
  LOOP
    SELECT ui.app_user_id
      INTO v_app_user_id
    FROM photo_gallery.user_identities AS ui
    WHERE ui.provider_key = 'supabase'
      AND ui.provider_subject = v_auth_user.id::text;

    IF v_app_user_id IS NULL THEN
      v_public_name := NULLIF(
        LEFT(COALESCE(
          v_auth_user.raw_user_meta_data ->> 'display_name',
          v_auth_user.raw_user_meta_data ->> 'full_name',
          v_auth_user.raw_user_meta_data ->> 'name'
        ), 80),
        ''
      );

      INSERT INTO photo_gallery.app_users (public_name)
      VALUES (v_public_name)
      RETURNING id INTO v_app_user_id;

      INSERT INTO photo_gallery.user_identities (
        app_user_id, provider_key, provider_subject
      )
      VALUES (v_app_user_id, 'supabase', v_auth_user.id::text)
      ON CONFLICT (provider_key, provider_subject) DO NOTHING;
    END IF;
  END LOOP;
END;
$$;

-- Keep timestamps controlled by the database.
CREATE OR REPLACE FUNCTION photo_gallery.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery.touch_updated_at() FROM PUBLIC;

DROP TRIGGER IF EXISTS app_users_touch_updated_at ON photo_gallery.app_users;
CREATE TRIGGER app_users_touch_updated_at
BEFORE UPDATE ON photo_gallery.app_users
FOR EACH ROW EXECUTE FUNCTION photo_gallery.touch_updated_at();

DROP TRIGGER IF EXISTS photos_touch_updated_at ON photo_gallery.photos;
CREATE TRIGGER photos_touch_updated_at
BEFORE UPDATE ON photo_gallery.photos
FOR EACH ROW EXECUTE FUNCTION photo_gallery.touch_updated_at();

-- A client may create a draft but cannot assign ownership or publication state.
CREATE OR REPLACE FUNCTION photo_gallery.prepare_photo_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_app_user_id uuid;
BEGIN
  v_app_user_id := photo_gallery_private.current_app_user_id();
  IF v_app_user_id IS NULL THEN
    RAISE EXCEPTION 'An active Szlakownik account is required to create a photo.';
  END IF;

  NEW.owner_user_id := v_app_user_id;
  NEW.publication_status := 'draft';
  NEW.published_at := NULL;
  NEW.deleted_at := NULL;

  IF NEW.photo_type = 'ordinary' THEN
    NEW.quality_review_status := 'not_required';
  ELSIF NEW.photo_type = 'panorama_360' THEN
    NEW.quality_review_status := 'pending_author';
  ELSE
    RAISE EXCEPTION 'Unsupported photo type.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery.prepare_photo_insert() FROM PUBLIC;

DROP TRIGGER IF EXISTS photos_prepare_insert ON photo_gallery.photos;
CREATE TRIGGER photos_prepare_insert
BEFORE INSERT ON photo_gallery.photos
FOR EACH ROW EXECUTE FUNCTION photo_gallery.prepare_photo_insert();

-- Report identity/status are assigned by the database, never trusted from the client.
CREATE OR REPLACE FUNCTION photo_gallery.prepare_report_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_app_user_id uuid;
BEGIN
  v_app_user_id := photo_gallery_private.current_app_user_id();
  IF v_app_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign-in is required to report a photo.';
  END IF;

  NEW.reporter_user_id := v_app_user_id;
  NEW.report_status := 'open';
  NEW.reviewed_by_user_id := NULL;
  NEW.reviewed_at := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery.prepare_report_insert() FROM PUBLIC;

DROP TRIGGER IF EXISTS photo_reports_prepare_insert ON photo_gallery.photo_reports;
CREATE TRIGGER photo_reports_prepare_insert
BEFORE INSERT ON photo_gallery.photo_reports
FOR EACH ROW EXECUTE FUNCTION photo_gallery.prepare_report_insert();

-- Retaking an asset after a rejected panorama review reopens author review.
CREATE OR REPLACE FUNCTION photo_gallery_private.reopen_panorama_review_after_asset_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE photo_gallery.photos
  SET quality_review_status = 'pending_author'
  WHERE id = NEW.photo_id
    AND photo_type = 'panorama_360'
    AND publication_status = 'draft'
    AND quality_review_status = 'needs_recapture';
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery_private.reopen_panorama_review_after_asset_insert() FROM PUBLIC;

DROP TRIGGER IF EXISTS photo_assets_reopen_panorama_review ON photo_gallery.photo_assets;
CREATE TRIGGER photo_assets_reopen_panorama_review
AFTER INSERT ON photo_gallery.photo_assets
FOR EACH ROW EXECUTE FUNCTION photo_gallery_private.reopen_panorama_review_after_asset_insert();

-- Helpers used by Supabase Storage RLS. They expose only a boolean result.
CREATE OR REPLACE FUNCTION photo_gallery_private.can_read_storage_key(p_storage_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM photo_gallery.photo_assets AS pa
    JOIN photo_gallery.photos AS p ON p.id = pa.photo_id
    WHERE pa.storage_key = p_storage_key
      AND pa.retired_at IS NULL
      AND p.publication_status <> 'deleted'
      AND (
        p.owner_user_id = photo_gallery_private.current_app_user_id()
        OR (
          p.publication_status = 'published'
          AND pa.asset_role <> 'source'
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION photo_gallery_private.can_write_storage_key(p_storage_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM photo_gallery.photo_assets AS pa
    JOIN photo_gallery.photos AS p ON p.id = pa.photo_id
    WHERE pa.storage_key = p_storage_key
      AND pa.retired_at IS NULL
      AND p.owner_user_id = photo_gallery_private.current_app_user_id()
      AND p.publication_status = 'draft'
  );
$$;

CREATE OR REPLACE FUNCTION photo_gallery_private.can_delete_storage_key(p_storage_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM photo_gallery.photo_assets AS pa
    JOIN photo_gallery.photos AS p ON p.id = pa.photo_id
    WHERE pa.storage_key = p_storage_key
      AND p.owner_user_id = photo_gallery_private.current_app_user_id()
      AND p.publication_status = 'draft'
  );
$$;
REVOKE ALL ON FUNCTION photo_gallery_private.can_read_storage_key(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION photo_gallery_private.can_write_storage_key(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION photo_gallery_private.can_delete_storage_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION photo_gallery_private.can_read_storage_key(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION photo_gallery_private.can_write_storage_key(text) TO authenticated;
GRANT EXECUTE ON FUNCTION photo_gallery_private.can_delete_storage_key(text) TO authenticated;

-- Author review is recorded as a database event, not as a freely editable status field.
CREATE OR REPLACE FUNCTION photo_gallery_private.review_own_panorama(
  p_photo_id uuid,
  p_outcome text,
  p_note text DEFAULT NULL,
  p_decisions jsonb DEFAULT '[]'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app_user_id uuid;
  v_photo photo_gallery.photos%ROWTYPE;
  v_review_id uuid;
  v_item jsonb;
  v_asset_id uuid;
  v_decision text;
  v_last_recapture_review_id uuid;
  v_last_recapture_at timestamptz;
BEGIN
  v_app_user_id := photo_gallery_private.current_app_user_id();
  IF v_app_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign-in is required to review a panorama.';
  END IF;

  IF p_outcome IS NULL OR p_outcome NOT IN ('approved_by_author', 'needs_recapture') THEN
    RAISE EXCEPTION 'Invalid panorama review outcome.';
  END IF;
  IF p_decisions IS NULL OR jsonb_typeof(p_decisions) <> 'array' THEN
    RAISE EXCEPTION 'Review decisions must be a JSON array.';
  END IF;

  SELECT *
    INTO v_photo
  FROM photo_gallery.photos
  WHERE id = p_photo_id
  FOR UPDATE;

  IF NOT FOUND OR v_photo.owner_user_id <> v_app_user_id THEN
    RAISE EXCEPTION 'Photo not found or not owned by the current user.';
  END IF;
  IF v_photo.photo_type <> 'panorama_360'
     OR v_photo.publication_status <> 'draft'
     OR v_photo.quality_review_status <> 'pending_author' THEN
    RAISE EXCEPTION 'This panorama is not awaiting author review.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM photo_gallery.photo_assets
    WHERE photo_id = p_photo_id AND asset_role = 'panorama_preview' AND retired_at IS NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM photo_gallery.photo_assets
    WHERE photo_id = p_photo_id AND asset_role = 'panorama_manifest' AND retired_at IS NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM photo_gallery.photo_assets
    WHERE photo_id = p_photo_id AND asset_role = 'panorama_tile' AND retired_at IS NULL
  ) THEN
    RAISE EXCEPTION 'A preview, manifest and at least one panorama tile are required before review.';
  END IF;

  -- After a rejected review, regenerate the preview/manifest and replace only tiles
  -- marked retake. Tiles marked keep remain active and retain their prior review history.
  SELECT id, reviewed_at
    INTO v_last_recapture_review_id, v_last_recapture_at
  FROM photo_gallery.photo_quality_reviews
  WHERE photo_id = p_photo_id
    AND outcome = 'needs_recapture'
  ORDER BY reviewed_at DESC, id DESC
  LIMIT 1;

  IF v_last_recapture_review_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id
        AND asset_role = 'panorama_preview'
        AND retired_at IS NULL
        AND created_at > v_last_recapture_at
    ) OR NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id
        AND asset_role = 'panorama_manifest'
        AND retired_at IS NULL
        AND created_at > v_last_recapture_at
    ) THEN
      RAISE EXCEPTION 'After retaking panorama images, upload a new preview and manifest before author review.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM photo_gallery.photo_quality_review_items AS qri
      JOIN photo_gallery.photo_assets AS old_asset ON old_asset.id = qri.asset_id
      WHERE qri.review_id = v_last_recapture_review_id
        AND qri.decision = 'keep'
        AND old_asset.retired_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Tiles marked keep must remain active; only tiles marked retake may be replaced.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM photo_gallery.photo_quality_review_items AS qri
      JOIN photo_gallery.photo_assets AS old_asset ON old_asset.id = qri.asset_id
      WHERE qri.review_id = v_last_recapture_review_id
        AND qri.decision = 'retake'
        AND (
          old_asset.retired_at IS NULL
          OR NOT EXISTS (
            SELECT 1
            FROM photo_gallery.photo_assets AS replacement
            WHERE replacement.photo_id = p_photo_id
              AND replacement.asset_role = 'panorama_tile'
              AND replacement.asset_sequence = old_asset.asset_sequence
              AND replacement.retired_at IS NULL
              AND replacement.created_at > v_last_recapture_at
              AND replacement.id <> old_asset.id
          )
        )
    ) THEN
      RAISE EXCEPTION 'Retire and replace every tile marked retake with a new tile using the same sequence before author review.';
    END IF;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_decisions)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each review decision must be a JSON object.';
    END IF;

    v_asset_id := (v_item ->> 'asset_id')::uuid;
    v_decision := v_item ->> 'decision';

    IF v_decision IS NULL OR v_decision NOT IN ('keep', 'retake') THEN
      RAISE EXCEPTION 'Invalid asset review decision.';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM photo_gallery.photo_assets
      WHERE id = v_asset_id
        AND photo_id = p_photo_id
        AND asset_role = 'panorama_tile'
        AND retired_at IS NULL
    ) THEN
      RAISE EXCEPTION 'A review decision must reference a panorama tile belonging to this photo.';
    END IF;
  END LOOP;

  -- Every panorama tile must receive an explicit keep/retake decision.
  IF EXISTS (
    SELECT 1
    FROM photo_gallery.photo_assets AS pa
    WHERE pa.photo_id = p_photo_id
      AND pa.asset_role = 'panorama_tile'
      AND pa.retired_at IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_decisions) AS d(value)
        WHERE (d.value ->> 'asset_id')::uuid = pa.id
      )
  ) THEN
    RAISE EXCEPTION 'Review every panorama tile by marking it keep or retake.';
  END IF;

  IF p_outcome = 'approved_by_author'
     AND EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_decisions) AS d(value)
       WHERE d.value ->> 'decision' = 'retake'
     ) THEN
    RAISE EXCEPTION 'A panorama with assets marked for retake cannot be approved.';
  END IF;

  IF p_outcome = 'needs_recapture'
     AND NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_decisions) AS d(value)
       WHERE d.value ->> 'decision' = 'retake'
     ) THEN
    RAISE EXCEPTION 'Select at least one asset to retake.';
  END IF;

  INSERT INTO photo_gallery.photo_quality_reviews (
    photo_id, author_user_id, outcome, note
  )
  VALUES (p_photo_id, v_app_user_id, p_outcome, p_note)
  RETURNING id INTO v_review_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_decisions)
  LOOP
    INSERT INTO photo_gallery.photo_quality_review_items (
      review_id, asset_id, decision
    )
    VALUES (
      v_review_id,
      (v_item ->> 'asset_id')::uuid,
      v_item ->> 'decision'
    );
  END LOOP;

  UPDATE photo_gallery.photos
  SET quality_review_status = p_outcome
  WHERE id = p_photo_id;

  RETURN v_review_id;
END;
$$;

CREATE OR REPLACE FUNCTION photo_gallery_private.publish_own_photo(p_photo_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app_user_id uuid;
  v_photo photo_gallery.photos%ROWTYPE;
BEGIN
  v_app_user_id := photo_gallery_private.current_app_user_id();
  IF v_app_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign-in is required to publish a photo.';
  END IF;

  SELECT *
    INTO v_photo
  FROM photo_gallery.photos
  WHERE id = p_photo_id
  FOR UPDATE;

  IF NOT FOUND OR v_photo.owner_user_id <> v_app_user_id THEN
    RAISE EXCEPTION 'Photo not found or not owned by the current user.';
  END IF;
  IF v_photo.publication_status <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft photo can be published.';
  END IF;

  IF v_photo.photo_type = 'ordinary' THEN
    IF v_photo.quality_review_status <> 'not_required' THEN
      RAISE EXCEPTION 'Ordinary photo has an invalid quality-review state.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id AND asset_role = 'display' AND retired_at IS NULL
    ) OR NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id AND asset_role = 'thumbnail' AND retired_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Display image and thumbnail are required before publication.';
    END IF;
  ELSIF v_photo.photo_type = 'panorama_360' THEN
    IF v_photo.quality_review_status <> 'approved_by_author' THEN
      RAISE EXCEPTION 'The author must approve the panorama before publication.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id AND asset_role = 'panorama_preview' AND retired_at IS NULL
    ) OR NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id AND asset_role = 'panorama_manifest' AND retired_at IS NULL
    ) OR NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id AND asset_role = 'panorama_tile' AND retired_at IS NULL
    ) OR NOT EXISTS (
      SELECT 1 FROM photo_gallery.photo_assets
      WHERE photo_id = p_photo_id AND asset_role = 'thumbnail' AND retired_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Panorama preview, manifest, tiles and thumbnail are required before publication.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported photo type.';
  END IF;

  -- Metadata alone is not enough: every required object must exist in the private bucket.
  IF EXISTS (
    SELECT 1
    FROM photo_gallery.photo_assets AS pa
    WHERE pa.photo_id = p_photo_id
      AND pa.retired_at IS NULL
      AND pa.asset_role IN (
        'display', 'thumbnail', 'panorama_preview',
        'panorama_tile', 'panorama_manifest'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM storage.objects AS so
        WHERE so.bucket_id = 'szlakownik-photo-gallery'
          AND so.name = pa.storage_key
      )
  ) THEN
    RAISE EXCEPTION 'One or more required photo files have not been uploaded.';
  END IF;

  UPDATE photo_gallery.photos
  SET publication_status = 'published',
      published_at = now(),
      deleted_at = NULL
  WHERE id = p_photo_id;

  RETURN p_photo_id;
END;
$$;

CREATE OR REPLACE FUNCTION photo_gallery_private.delete_own_photo(p_photo_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app_user_id uuid;
  v_owner_user_id uuid;
BEGIN
  v_app_user_id := photo_gallery_private.current_app_user_id();
  IF v_app_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign-in is required to delete a photo.';
  END IF;

  SELECT owner_user_id
    INTO v_owner_user_id
  FROM photo_gallery.photos
  WHERE id = p_photo_id
  FOR UPDATE;

  IF NOT FOUND OR v_owner_user_id <> v_app_user_id THEN
    RAISE EXCEPTION 'Photo not found or not owned by the current user.';
  END IF;

  UPDATE photo_gallery.photos
  SET publication_status = 'deleted',
      deleted_at = now()
  WHERE id = p_photo_id;

  RETURN p_photo_id;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery_private.review_own_panorama(uuid, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION photo_gallery_private.publish_own_photo(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION photo_gallery_private.delete_own_photo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION photo_gallery_private.review_own_panorama(uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION photo_gallery_private.publish_own_photo(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION photo_gallery_private.delete_own_photo(uuid) TO authenticated;

-- Enable row-level security on every gallery table.
ALTER TABLE photo_gallery.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.user_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.photo_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.photo_quality_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.photo_quality_review_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.photo_reports ENABLE ROW LEVEL SECURITY;

-- Remove existing API grants for these roles, then grant only the operations used by this layer.
REVOKE ALL ON SCHEMA photo_gallery FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA photo_gallery TO anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA photo_gallery FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA photo_gallery FROM PUBLIC, anon, authenticated;

GRANT SELECT ON photo_gallery.photos, photo_gallery.photo_assets TO anon;
GRANT SELECT ON photo_gallery.photos, photo_gallery.photo_assets,
  photo_gallery.app_users, photo_gallery.photo_quality_reviews,
  photo_gallery.photo_quality_review_items, photo_gallery.photo_reports
TO authenticated;

GRANT INSERT (
  photo_type, caption, location, gps_accuracy_m, location_source,
  captured_at, route_reference_type, route_reference,
  route_name_snapshot, route_fingerprint
) ON photo_gallery.photos TO authenticated;

GRANT UPDATE (caption) ON photo_gallery.photos TO authenticated;

GRANT INSERT (
  photo_id, asset_role, asset_sequence, storage_key, mime_type,
  byte_size, width_px, height_px, sha256
) ON photo_gallery.photo_assets TO authenticated;
GRANT UPDATE (retired_at) ON photo_gallery.photo_assets TO authenticated;

GRANT INSERT (photo_id, reason, details)
  ON photo_gallery.photo_reports TO authenticated;
GRANT UPDATE (public_name) ON photo_gallery.app_users TO authenticated;

-- User profile: a user can read and rename only their own app_users row.
DROP POLICY IF EXISTS app_users_select_self ON photo_gallery.app_users;
CREATE POLICY app_users_select_self
ON photo_gallery.app_users
FOR SELECT TO authenticated
USING (id = photo_gallery_private.current_app_user_id());

DROP POLICY IF EXISTS app_users_update_self ON photo_gallery.app_users;
CREATE POLICY app_users_update_self
ON photo_gallery.app_users
FOR UPDATE TO authenticated
USING (id = photo_gallery_private.current_app_user_id())
WITH CHECK (id = photo_gallery_private.current_app_user_id());

-- No direct API access to the identity mapping table; the SECURITY DEFINER helper owns that lookup.
-- There are deliberately no policies for user_identities.

DROP POLICY IF EXISTS photos_read_public ON photo_gallery.photos;
CREATE POLICY photos_read_public
ON photo_gallery.photos
FOR SELECT TO anon
USING (publication_status = 'published');

DROP POLICY IF EXISTS photos_read_authenticated ON photo_gallery.photos;
CREATE POLICY photos_read_authenticated
ON photo_gallery.photos
FOR SELECT TO authenticated
USING (
  publication_status = 'published'
  OR owner_user_id = photo_gallery_private.current_app_user_id()
);

DROP POLICY IF EXISTS photos_insert_own_draft ON photo_gallery.photos;
CREATE POLICY photos_insert_own_draft
ON photo_gallery.photos
FOR INSERT TO authenticated
WITH CHECK (
  owner_user_id = photo_gallery_private.current_app_user_id()
  AND publication_status = 'draft'
  AND published_at IS NULL
  AND deleted_at IS NULL
  AND (
    (photo_type = 'ordinary' AND quality_review_status = 'not_required')
    OR
    (photo_type = 'panorama_360' AND quality_review_status = 'pending_author')
  )
);

DROP POLICY IF EXISTS photos_update_own_draft_caption ON photo_gallery.photos;
CREATE POLICY photos_update_own_draft_caption
ON photo_gallery.photos
FOR UPDATE TO authenticated
USING (
  owner_user_id = photo_gallery_private.current_app_user_id()
  AND publication_status = 'draft'
)
WITH CHECK (
  owner_user_id = photo_gallery_private.current_app_user_id()
  AND publication_status = 'draft'
);

DROP POLICY IF EXISTS photo_assets_read_public ON photo_gallery.photo_assets;
CREATE POLICY photo_assets_read_public
ON photo_gallery.photo_assets
FOR SELECT TO anon
USING (
  retired_at IS NULL
  AND asset_role <> 'source'
  AND EXISTS (
    SELECT 1 FROM photo_gallery.photos AS p
    WHERE p.id = photo_assets.photo_id
      AND p.publication_status = 'published'
  )
);

DROP POLICY IF EXISTS photo_assets_read_authenticated ON photo_gallery.photo_assets;
CREATE POLICY photo_assets_read_authenticated
ON photo_gallery.photo_assets
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM photo_gallery.photos AS p
    WHERE p.id = photo_assets.photo_id
      AND (
        p.owner_user_id = photo_gallery_private.current_app_user_id()
        OR (
          p.publication_status = 'published'
          AND photo_assets.retired_at IS NULL
          AND photo_assets.asset_role <> 'source'
        )
      )
  )
);

DROP POLICY IF EXISTS photo_assets_insert_own_draft ON photo_gallery.photo_assets;
CREATE POLICY photo_assets_insert_own_draft
ON photo_gallery.photo_assets
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM photo_gallery.photos AS p
    WHERE p.id = photo_assets.photo_id
      AND p.owner_user_id = photo_gallery_private.current_app_user_id()
      AND p.publication_status = 'draft'
      AND photo_assets.retired_at IS NULL
  )
);

DROP POLICY IF EXISTS photo_assets_delete_own_draft ON photo_gallery.photo_assets;
DROP POLICY IF EXISTS photo_assets_retire_own_draft ON photo_gallery.photo_assets;
CREATE POLICY photo_assets_retire_own_draft
ON photo_gallery.photo_assets
FOR UPDATE TO authenticated
USING (
  retired_at IS NULL
  AND EXISTS (
    SELECT 1 FROM photo_gallery.photos AS p
    WHERE p.id = photo_assets.photo_id
      AND p.owner_user_id = photo_gallery_private.current_app_user_id()
      AND p.publication_status = 'draft'
  )
)
WITH CHECK (
  retired_at IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM photo_gallery.photos AS p
    WHERE p.id = photo_assets.photo_id
      AND p.owner_user_id = photo_gallery_private.current_app_user_id()
      AND p.publication_status = 'draft'
  )
);

DROP POLICY IF EXISTS photo_quality_reviews_read_own ON photo_gallery.photo_quality_reviews;
CREATE POLICY photo_quality_reviews_read_own
ON photo_gallery.photo_quality_reviews
FOR SELECT TO authenticated
USING (author_user_id = photo_gallery_private.current_app_user_id());

DROP POLICY IF EXISTS photo_quality_review_items_read_own ON photo_gallery.photo_quality_review_items;
CREATE POLICY photo_quality_review_items_read_own
ON photo_gallery.photo_quality_review_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM photo_gallery.photo_quality_reviews AS qr
    WHERE qr.id = photo_quality_review_items.review_id
      AND qr.author_user_id = photo_gallery_private.current_app_user_id()
  )
);

DROP POLICY IF EXISTS photo_reports_read_own ON photo_gallery.photo_reports;
CREATE POLICY photo_reports_read_own
ON photo_gallery.photo_reports
FOR SELECT TO authenticated
USING (reporter_user_id = photo_gallery_private.current_app_user_id());

DROP POLICY IF EXISTS photo_reports_insert_own ON photo_gallery.photo_reports;
CREATE POLICY photo_reports_insert_own
ON photo_gallery.photo_reports
FOR INSERT TO authenticated
WITH CHECK (
  reporter_user_id = photo_gallery_private.current_app_user_id()
  AND report_status = 'open'
  AND reviewed_by_user_id IS NULL
  AND reviewed_at IS NULL
  AND EXISTS (
    SELECT 1 FROM photo_gallery.photos AS p
    WHERE p.id = photo_reports.photo_id
      AND p.publication_status = 'published'
  )
);

-- Create/configure the bucket in Supabase Dashboard or Storage API before this migration.
-- The Storage schema is managed by Supabase; this migration only reads its configuration.
DO $$
DECLARE
  v_bucket_public boolean;
  v_file_size_limit bigint;
  v_allowed_mime_types text[];
  v_expected_mime_types text[] := ARRAY[
    'image/jpeg', 'image/png', 'image/webp',
    'image/avif', 'image/heic', 'application/json'
  ];
BEGIN
  SELECT public, file_size_limit, allowed_mime_types
    INTO v_bucket_public, v_file_size_limit, v_allowed_mime_types
  FROM storage.buckets
  WHERE id = 'szlakownik-photo-gallery';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Create the szlakownik-photo-gallery bucket in Supabase Storage before running migration 002.';
  END IF;
  IF v_bucket_public IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Bucket szlakownik-photo-gallery must be private.';
  END IF;
  IF v_file_size_limit IS DISTINCT FROM 52428800 THEN
    RAISE EXCEPTION 'Set the szlakownik-photo-gallery file size limit to 50 MiB.';
  END IF;
  IF v_allowed_mime_types IS NULL
     OR cardinality(v_allowed_mime_types) <> cardinality(v_expected_mime_types)
     OR NOT (v_allowed_mime_types @> v_expected_mime_types)
     OR NOT (v_expected_mime_types @> v_allowed_mime_types) THEN
    RAISE EXCEPTION 'Configure the exact allowed MIME type list for szlakownik-photo-gallery as documented.';
  END IF;
END;
$$;

-- These restrictive policies prevent another permissive Storage policy from widening access
-- to objects in this bucket. Other buckets are unaffected.
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS szlakownik_gallery_select_guard ON storage.objects;
CREATE POLICY szlakownik_gallery_select_guard
ON storage.objects AS RESTRICTIVE
FOR SELECT TO public
USING (
  bucket_id <> 'szlakownik-photo-gallery'
  OR photo_gallery_private.can_read_storage_key(name)
);

DROP POLICY IF EXISTS szlakownik_gallery_select ON storage.objects;
CREATE POLICY szlakownik_gallery_select
ON storage.objects
FOR SELECT TO anon, authenticated
USING (
  bucket_id = 'szlakownik-photo-gallery'
  AND photo_gallery_private.can_read_storage_key(name)
);

DROP POLICY IF EXISTS szlakownik_gallery_insert_guard ON storage.objects;
CREATE POLICY szlakownik_gallery_insert_guard
ON storage.objects AS RESTRICTIVE
FOR INSERT TO public
WITH CHECK (
  bucket_id <> 'szlakownik-photo-gallery'
  OR photo_gallery_private.can_write_storage_key(name)
);

DROP POLICY IF EXISTS szlakownik_gallery_insert ON storage.objects;
CREATE POLICY szlakownik_gallery_insert
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'szlakownik-photo-gallery'
  AND photo_gallery_private.can_write_storage_key(name)
);

DROP POLICY IF EXISTS szlakownik_gallery_update_guard ON storage.objects;
CREATE POLICY szlakownik_gallery_update_guard
ON storage.objects AS RESTRICTIVE
FOR UPDATE TO public
USING (bucket_id <> 'szlakownik-photo-gallery')
WITH CHECK (bucket_id <> 'szlakownik-photo-gallery');

DROP POLICY IF EXISTS szlakownik_gallery_delete_guard ON storage.objects;
CREATE POLICY szlakownik_gallery_delete_guard
ON storage.objects AS RESTRICTIVE
FOR DELETE TO public
USING (
  bucket_id <> 'szlakownik-photo-gallery'
  OR photo_gallery_private.can_delete_storage_key(name)
);

DROP POLICY IF EXISTS szlakownik_gallery_delete ON storage.objects;
CREATE POLICY szlakownik_gallery_delete
ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'szlakownik-photo-gallery'
  AND photo_gallery_private.can_delete_storage_key(name)
);

COMMENT ON FUNCTION photo_gallery_private.current_app_user_id() IS
  'Maps auth.uid() to the internal Szlakownik user ID; returns NULL for anonymous or inactive accounts.';
COMMENT ON FUNCTION photo_gallery_private.review_own_panorama(uuid, text, text, jsonb) IS
  'Records explicit author acceptance or selected retakes; panorama publication remains blocked until accepted.';
COMMENT ON FUNCTION photo_gallery_private.publish_own_photo(uuid) IS
  'Publishes only the current user own photo after required database records and Storage objects exist.';
COMMENT ON TABLE photo_gallery.user_identities IS
  'Private identity mapping; direct anon/authenticated table access is intentionally revoked.';

COMMIT;

-- Supabase Dashboard follow-up (not expressible as SQL):
-- Add photo_gallery to Project Settings -> API -> Exposed schemas only when the app
-- is ready to call this schema through Supabase Data API. RLS and grants above remain mandatory.
-- The photo-gallery screen/client is not connected to this schema yet.
