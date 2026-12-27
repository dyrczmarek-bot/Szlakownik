-- Szlakownik: Supabase Auth identity bridge and moderator roles (SZ-074 phase 1)
-- This migration is intentionally separate from the live private-test migrations.
-- Review the target Supabase project before applying it. It does not expose
-- photo_gallery tables to anon/authenticated and does not enable photo APIs.

BEGIN;

CREATE TABLE IF NOT EXISTS photo_gallery.user_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    app_user_id UUID NOT NULL REFERENCES photo_gallery.app_users(id) ON DELETE CASCADE,
    role_key TEXT NOT NULL CHECK (role_key IN ('moderator', 'admin')),
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (app_user_id, role_key)
);

ALTER TABLE photo_gallery.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_gallery.user_roles FORCE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON photo_gallery.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON photo_gallery.user_roles TO service_role;

-- Server-side identity resolution only. The API must first verify the Supabase
-- access token with Supabase Auth getUser(); this function must never be called
-- with an unverified subject supplied directly by a browser.
CREATE OR REPLACE FUNCTION photo_gallery.resolve_supabase_auth_identity(
    p_provider_subject TEXT,
    p_existing_app_user_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, photo_gallery
AS $$
DECLARE
    v_app_user_id UUID;
    v_existing_subject TEXT;
BEGIN
    IF p_provider_subject IS NULL OR
       p_provider_subject !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid Supabase Auth subject'
            USING ERRCODE = '22023';
    END IF;

    SELECT ui.app_user_id
      INTO v_app_user_id
      FROM photo_gallery.user_identities AS ui
     WHERE ui.provider_key = 'supabase-auth'
       AND ui.provider_subject = p_provider_subject;

    IF FOUND THEN
        IF p_existing_app_user_id IS NOT NULL
           AND v_app_user_id <> p_existing_app_user_id THEN
            RAISE EXCEPTION 'identity_subject_already_linked'
                USING ERRCODE = '23505';
        END IF;
        IF p_existing_app_user_id IS NOT NULL THEN
            INSERT INTO photo_gallery.user_roles (app_user_id, role_key)
            VALUES (v_app_user_id, 'admin')
            ON CONFLICT (app_user_id, role_key) DO NOTHING;
        END IF;
        RETURN v_app_user_id;
    END IF;

    IF p_existing_app_user_id IS NOT NULL THEN
        SELECT au.id
          INTO v_app_user_id
          FROM photo_gallery.app_users AS au
         WHERE au.id = p_existing_app_user_id
           AND au.account_status = 'active'
         FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'identity_owner_account_unavailable'
                USING ERRCODE = '42501';
        END IF;

        SELECT ui.provider_subject
          INTO v_existing_subject
          FROM photo_gallery.user_identities AS ui
         WHERE ui.app_user_id = v_app_user_id
           AND ui.provider_key = 'supabase-auth';
        IF FOUND AND v_existing_subject <> p_provider_subject THEN
            RAISE EXCEPTION 'identity_owner_account_already_linked'
                USING ERRCODE = '23505';
        END IF;

        BEGIN
            INSERT INTO photo_gallery.user_identities (
                app_user_id, provider_key, provider_subject
            ) VALUES (
                v_app_user_id, 'supabase-auth', p_provider_subject
            );
        EXCEPTION WHEN unique_violation THEN
            SELECT ui.app_user_id
              INTO v_app_user_id
              FROM photo_gallery.user_identities AS ui
             WHERE ui.provider_key = 'supabase-auth'
               AND ui.provider_subject = p_provider_subject;
            IF NOT FOUND OR v_app_user_id <> p_existing_app_user_id THEN
                RAISE;
            END IF;
        END;

        INSERT INTO photo_gallery.user_roles (app_user_id, role_key)
        VALUES (v_app_user_id, 'admin')
        ON CONFLICT (app_user_id, role_key) DO NOTHING;
        RETURN v_app_user_id;
    END IF;

    INSERT INTO photo_gallery.app_users DEFAULT VALUES
        RETURNING id INTO v_app_user_id;

    BEGIN
        INSERT INTO photo_gallery.user_identities (
            app_user_id, provider_key, provider_subject
        ) VALUES (
            v_app_user_id, 'supabase-auth', p_provider_subject
        );
    EXCEPTION WHEN unique_violation THEN
        DELETE FROM photo_gallery.app_users AS au
         WHERE au.id = v_app_user_id
           AND NOT EXISTS (
               SELECT 1
                 FROM photo_gallery.user_identities AS ui
                WHERE ui.app_user_id = au.id
           );
        SELECT ui.app_user_id
          INTO v_app_user_id
          FROM photo_gallery.user_identities AS ui
         WHERE ui.provider_key = 'supabase-auth'
           AND ui.provider_subject = p_provider_subject;
        IF NOT FOUND THEN
            RAISE;
        END IF;
    END;

    RETURN v_app_user_id;
END;
$$;

REVOKE ALL ON FUNCTION photo_gallery.resolve_supabase_auth_identity(TEXT, UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION photo_gallery.resolve_supabase_auth_identity(TEXT, UUID)
    TO service_role;

COMMENT ON TABLE photo_gallery.user_roles IS
    'Server-managed Szlakownik roles. Never trust role claims from browser metadata or JWT user_metadata.';
COMMENT ON FUNCTION photo_gallery.resolve_supabase_auth_identity(TEXT, UUID) IS
    'Called only by the trusted API after Supabase Auth has verified the access token. Creates or returns a stable Szlakownik app_user identity. Optional owner binding is accepted only from the trusted server bootstrap configuration.';

COMMIT;
