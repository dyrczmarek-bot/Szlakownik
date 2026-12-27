-- Szlakownik: published-photo user reports with transactional rate limits (SZ-074)
-- This migration does not enable public photo publication or public Storage access.
-- Apply only after migration 004 has been reviewed and the identity API is tested.
BEGIN;
CREATE OR REPLACE FUNCTION photo_gallery.create_user_photo_report(
    p_photo_id UUID,
    p_reporter_user_id UUID,
    p_reason TEXT,
    p_details TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    photo_id UUID,
    reason TEXT,
    details VARCHAR,
    report_status TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, photo_gallery
AS $$
DECLARE
    v_account_status TEXT;
    v_owner_user_id UUID;
    v_publication_status TEXT;
    v_recent_reports BIGINT;
    v_report_details TEXT;
BEGIN
    IF p_reason IS NULL OR p_reason NOT IN ('inappropriate', 'incorrect_location', 'privacy', 'copyright', 'spam', 'other') THEN
        RAISE EXCEPTION 'report_invalid_reason' USING ERRCODE = '22023';
    END IF;
    v_report_details := NULLIF(btrim(COALESCE(p_details, '')), '');
    IF v_report_details IS NOT NULL AND char_length(v_report_details) > 1000 THEN
        RAISE EXCEPTION 'report_details_too_long' USING ERRCODE = '22023';
    END IF;

    -- Lock the reporter row so parallel requests cannot evade the rolling limit.
    SELECT au.account_status INTO v_account_status
      FROM photo_gallery.app_users AS au
     WHERE au.id = p_reporter_user_id
     FOR UPDATE;
    IF NOT FOUND OR v_account_status <> 'active' THEN
        RAISE EXCEPTION 'report_account_inactive' USING ERRCODE = '42501';
    END IF;

    SELECT p.owner_user_id, p.publication_status
      INTO v_owner_user_id, v_publication_status
      FROM photo_gallery.photos AS p
     WHERE p.id = p_photo_id
     FOR SHARE;
    IF NOT FOUND OR v_publication_status <> 'published' THEN
        RAISE EXCEPTION 'report_photo_unavailable' USING ERRCODE = 'P0001';
    END IF;
    IF v_owner_user_id = p_reporter_user_id THEN
        RAISE EXCEPTION 'report_own_photo' USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*) INTO v_recent_reports
      FROM photo_gallery.photo_reports AS pr
     WHERE pr.reporter_user_id = p_reporter_user_id
       AND pr.created_at >= now() - interval '24 hours';
    IF v_recent_reports >= 10 THEN
        RAISE EXCEPTION 'report_rate_limit' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
        SELECT 1 FROM photo_gallery.photo_reports AS pr
         WHERE pr.photo_id = p_photo_id
           AND pr.reporter_user_id = p_reporter_user_id
           AND pr.report_status IN ('open', 'reviewing')
    ) THEN
        RAISE EXCEPTION 'report_duplicate' USING ERRCODE = 'P0001';
    END IF;

    RETURN QUERY
    INSERT INTO photo_gallery.photo_reports AS pr (
        photo_id, reporter_user_id, reason, details
    ) VALUES (
        p_photo_id, p_reporter_user_id, p_reason, v_report_details
    )
    RETURNING pr.id, pr.photo_id, pr.reason, pr.details, pr.report_status, pr.created_at;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery.create_user_photo_report(UUID, UUID, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION photo_gallery.create_user_photo_report(UUID, UUID, TEXT, TEXT)
    TO service_role;
COMMENT ON FUNCTION photo_gallery.create_user_photo_report(UUID, UUID, TEXT, TEXT) IS
    'Creates a report only for a photo published by a different active account. Serializes per reporter and limits each account to 10 reports per rolling 24 hours. Trusted API only.';
COMMIT;
