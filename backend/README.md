# Szlakownik Photo Gallery API — private test

This is a single-operator private test service. It is not a public gallery and does not implement multi-user authentication.

## Requirements

- Node.js 20.9+
- `sharp` 0.35.6 for server-side image inspection and conversion
- A Supabase project with migrations 001, 002 and 003 applied
- A private Storage bucket named `szlakownik-photo-gallery`
- The custom schema `photo_gallery` added to Supabase Dashboard → Project Settings → API → Exposed schemas. Do not grant `anon` or `authenticated` table access; migration 002/003 deliberately withhold it.

## Render deployment (private test)

Create a **Web Service** from this repository in Render:
- Repository: `dyrczmarek-bot/Szlakownik`
- Branch: `security/photo-gallery-private-test`
- Root Directory: `backend`
- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`
- Instance Type: `Free` for initial testing only
- Health Check Path: `/health`

The server binds to `0.0.0.0` and uses Render's `PORT` environment variable.

Free Render services sleep after 15 minutes without inbound traffic and can take about a minute to wake. They have no persistent local disk and are not intended for production. This API stores files in Supabase Storage, not on the Render filesystem. Check current usage and limits in Render before relying on the free tier.

## Environment

Set the required variables in Render before the first deploy. `PUBLIC_API_BASE_URL` and `APP_ORIGIN` may be added after Render provides the service URL and the exact PWA origin is confirmed. Never put secrets in the PWA or commit them:

- `SUPABASE_URL` — the Supabase **Project URL** root, for example `https://<project-ref>.supabase.co`. Do not paste the Data API endpoint ending in `/rest/v1`; the server accepts that suffix and removes it automatically, but the root URL is preferred.
- `SUPABASE_SECRET_KEY` — current Supabase server-side secret key (`sb_secret_...`), server-side only; never paste it into the PWA or commit it. The code temporarily accepts the legacy `SUPABASE_SERVICE_ROLE_KEY` variable name as a fallback.
- `PHOTO_GALLERY_OPERATOR_TOKEN` — random secret, at least 32 characters
- `PHOTO_GALLERY_OWNER_ID` — stable UUID for the one test operator
- `PUBLIC_API_BASE_URL` — public HTTPS URL assigned to the Render service; required before upload-intent requests can be used
- `APP_ORIGIN` — exact HTTPS origin of the Szlakownik PWA (origin only, no path); required before browser requests from the PWA are allowed
- `PHOTO_GALLERY_BUCKET` — optional, defaults to `szlakownik-photo-gallery`
- `PORT` — optional; Render supplies this automatically

The API allows browser requests only from the exact `APP_ORIGIN` and answers preflight requests for the PWA's Authorization header. Do not use a wildcard origin.

## Run locally

```sh
npm install
npm start
```

Health check: `GET /health`. Private operator diagnostics: open `/operator-check` on the same Render service, paste the `PHOTO_GALLERY_OPERATOR_TOKEN` locally, and run the read-only test. The page never stores the token or sends it in the URL. The diagnostic endpoint is `GET /v1/operator/status` and checks the operator row, core gallery tables, nearby-photo RPC, and that the configured Storage bucket remains private.

All `/v1` routes require `Authorization: Bearer <PHOTO_GALLERY_OPERATOR_TOKEN>`, except the one-time upload URL returned by an authenticated upload-intent request. Upload URLs are random, single-use, expire after 10 minutes and accept only JPEG, PNG or WebP up to 50 MB. Uploaded originals remain in the private bucket.

## Private draft gallery (v0.88)

Open `/operator-gallery` on the Render service and enter the operator token. The page lists up to 100 ordinary and panorama draft records owned by the configured operator. It does not show exact GPS coordinates, source files, storage keys, or publish controls.

For ordinary drafts with processed derivatives, thumbnails load through authenticated `GET /v1/photos/{photoId}/private-preview/thumbnail` requests. The operator can request the display-size WebP through the authenticated display endpoint. Images are delivered with `Cache-Control: private, no-store` and held in Blob URLs only for the current page session. The page clears the token and revokes Blob URLs when disconnected or when the page is left.

For ordinary source-only drafts with no `display` or `thumbnail` asset records, the gallery offers **Create missing WebP copies**. This sends an authenticated `POST /v1/photos/{photoId}/reprocess` request. The server verifies that the photo belongs to the configured operator, remains a draft, is an ordinary photo, has a valid private source key, and has no existing derivatives. It then invokes the same server-side processing pipeline used after upload completion. The original source is downloaded from the private bucket and is not changed or returned to the browser. The endpoint refuses photos that already have both derivatives or a partial derivative set; it never overwrites or removes existing variants. After processing, the gallery calls the stored-variant verifier and exposes the standard preview controls. This endpoint is only for source-only drafts and does not add a general retry/delete facility.

For each ordinary draft with both derivatives ready, the gallery also offers **Verify WebP copies**. This calls the existing authenticated `GET /v1/photos/{photoId}/private-preview` verification endpoint. The server independently downloads and validates both display and thumbnail variants against their stored records: WebP format, dimensions, byte size, SHA-256, and absence of EXIF, IPTC, XMP and ICC metadata. The page reports each check without exposing the source file, GPS values, or storage keys. Drafts missing either variant are explicitly marked as not yet verifiable.

The authenticated `GET /v1/operator/drafts` endpoint returns only the operator's draft metadata and readiness flags; it never returns coordinates or object paths.

The page also offers a source metadata check. The authenticated `GET /v1/photos/{photoId}/source-metadata-check` endpoint reads the private original on the server and reports whether EXIF, GPS coordinates, IPTC, XMP and ICC data are present. It never returns GPS values. The original itself is not served to the browser. This check is diagnostic only; the original remains private and may contain GPS metadata.

This remains a single-operator private test gallery, not multi-user access or a public gallery. Private test reports and moderation queue controls are available through the operator-only workflow above; public user reports and publication are not enabled.

## Private report and moderation workflow (v0.92 test-only)

Open `/operator-moderation` on the Render service and enter the operator token. The page can create a **test report** against one of the operator's own private drafts and display the moderation queue. This deliberately simulates the workflow only; it is not a report from another tourist and is not public moderation.

The authenticated endpoints:
- `POST /v1/photos/{photoId}/reports` validates the reason and details, checks the photo belongs to the configured test operator, and stores the report with that operator as the test reporter.
- `GET /v1/operator/reports` returns the moderation queue with limited photo metadata. It never returns GPS coordinates, source files, storage keys or image URLs.
- `PATCH /v1/operator/reports/{reportId}` supports one-way transitions from open to reviewing, dismissed or actioned, and from reviewing to dismissed or actioned. Terminal states cannot be reopened.
- An actioned report hides a photo only when it is already published. A private draft is never changed by this action. The existing publish route remains disabled and still returns HTTP 409.

The operator status diagnostic now checks that `photo_gallery.photo_reports` exists. If it does not, stop and inspect the target database; this code change does not run SQL or alter RLS, Storage policies, buckets, tokens or database tables.

**Important boundary:** all API routes still use the one operator token and the same configured owner ID. The report endpoint is therefore a private workflow simulation, not multi-user reporting. Before real users can report other people's photos, SZ-074 must supply verified user identity, owner/reporter authorization, anti-spam/rate limits, privacy controls and a production-safe moderation role. Public publication remains disabled.

## Private operator preview (v0.85)

Open `/operator-preview` on the Render service to verify and view one processed draft. Enter the photo UUID and the operator token locally. The token is sent only in the HTTPS Authorization header, cleared from the form immediately, and is not stored.

The authenticated endpoints:
- `GET /v1/photos/{photoId}/private-preview` checks an ordinary draft belonging to the configured operator. It downloads both stored WebP variants and verifies actual format, dimensions, byte size, SHA-256, and absence of EXIF/IPTC/XMP/ICC metadata.
- `GET /v1/photos/{photoId}/private-preview/display` and `/thumbnail` deliver only the corresponding verified WebP bytes after a separate operator-token check.

The image endpoints return `Cache-Control: private, no-store`, and the derivatives are uploaded with zero cache age. The page fetches images with the operator Authorization header and displays them through in-memory Blob URLs. It creates no signed or shareable Storage URL and never returns or signs the original source object.

The preview does not publish photos, change bucket visibility, create public URLs, or create Storage access policies. The original source remains private and may still contain EXIF/GPS metadata.

## Ordinary photo processing (v0.84 backend test)

After a source upload, `POST /v1/photos/{photoId}/assets/{assetId}/complete` processes ordinary photographs before reporting `processing_status: ready`:

- The backend downloads the source only from the configured private bucket and checks the actual image format against the declared JPEG, PNG or WebP MIME type.
- Invalid images, animated images and images above 32 megapixels are rejected. The request size remains limited to 50 MB.
- EXIF orientation is applied to the pixels, then two WebP derivatives are created: a display image with a maximum edge of 1920 px and a thumbnail with a maximum edge of 480 px.
- Sharp removes embedded metadata by default during output. The backend reopens both derivatives and verifies that EXIF, IPTC, XMP and ICC metadata are absent before storing them.
- Derivatives are written under `display/` and `thumbnail/` in the same private bucket. The source remains an unchanged private original; it may still contain EXIF/GPS data and is never intended for public delivery.
- SHA-256, byte size and pixel dimensions are recorded in `photo_gallery.photo_assets`. Processing is idempotent for a photo that already has both derivative records.

This step does not create public URLs, change bucket visibility, enable public access policies or publish the photo. The derivatives remain private until a separately reviewed serving/publication design is implemented. Panorama 360 processing remains disabled.

## Current implementation boundary

- Creates private photo drafts from pedestrian-navigation GPS context.
- Creates one-time upload intents and stores source files privately.
- Lists only already-published nearby photos through a PostGIS RPC.
- Publishing remains deliberately disabled. v0.84 adds processing for ordinary still images only: format validation, EXIF orientation, EXIF/IPTC/XMP/ICC-stripped display and thumbnail WebP variants, and private storage of those derivatives.
- Panorama 360 processing/review, deletion/report endpoints and public publication are not enabled.
- The PWA 0.83 is connected to the single-operator API for controlled private tests. This is not a multi-user authentication model and must not be treated as a public release design.

Before any public release, implement and test multi-user authentication/authorization, the remaining API endpoints, rate limits, monitoring, backups, privacy controls, operational recovery and production hosting. Test processed output on representative Android/iPhone images in the deployed service. Do not expose the Supabase secret/service-role key to the browser.

## SZ-074 phase 1 — Supabase identity bootstrap (opt-in)

The first multi-user foundation adds a server-verified Supabase Auth identity bridge and a server-managed role table. It is deliberately **not** a public gallery or multi-user photo API yet.

Before enabling this phase on a hosted service:
1. Review and apply `backend/migrations/004_photo_gallery_supabase_identity.sql` to the intended Supabase test project, after confirming migrations 001–003 and the existing photo data.
2. Configure Supabase Auth for the intended test accounts.
3. Set `PHOTO_GALLERY_MULTI_USER_AUTH_ENABLED=true` on the backend only after the migration is applied.

The new `GET /v1/auth/me` endpoint accepts a Supabase access token in the HTTPS Authorization header. The API verifies it with Supabase Auth `getUser()`, maps the verified provider subject to a stable `photo_gallery.app_users.id`, checks that the Szlakownik account is active, and reads `moderator` / `admin` roles from the server-only `photo_gallery.user_roles` table. It does not trust role claims in browser metadata or the decoded JWT payload. The response exposes only the internal user ID, public display name and assigned role names; it does not return the email or token.

The flag defaults to disabled. The existing operator-token workflow remains unchanged, and **all photo, upload, draft, report and moderation endpoints still require the existing operator token** in this phase. The new endpoint only verifies and initializes identity; it does not grant access to photos. No public sign-up UI, multi-user photo access, public reporting, publication, Storage policy, RLS policy or database migration is enabled automatically.

The next SZ-074 work must add owner-scoped private gallery endpoints, user-initiated reports against other users' published photos, moderator-only queue actions, server-side rate limits/anti-spam protections, and negative cross-account tests. Keep publication disabled until those tests and the privacy review pass.
