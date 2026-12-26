# Szlakownik Photo Gallery API — private test

This is a single-operator private test service. It is not a public gallery and does not implement multi-user authentication.

## Requirements

- Node.js 20+
- A Supabase project with migrations 001, 002 and 003 applied
- A private Storage bucket named `szlakownik-photo-gallery`

## Environment

Set these variables in the hosting provider's secret/environment settings. Never put them in the PWA or commit them:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` — server-side only
- `PHOTO_GALLERY_OPERATOR_TOKEN` — generate a random secret of at least 32 characters
- `PHOTO_GALLERY_OWNER_ID` — a stable UUID for the one test operator
- `PHOTO_GALLERY_BUCKET` — optional, defaults to `szlakownik-photo-gallery`
- `PUBLIC_API_BASE_URL` — public HTTPS URL of this API, ending with optional slash
- `PORT` — optional, defaults to 8787

## Run

```sh
npm install
npm start
```

Health check: `GET /health`.

All `/v1` routes require `Authorization: Bearer <PHOTO_GALLERY_OPERATOR_TOKEN>`, except the one-time upload URL returned by an authenticated upload-intent request. Upload URLs are random, single-use, expire after 10 minutes and accept only JPEG, PNG or WebP up to 50 MB. Uploaded originals remain in the private bucket.

## Current implementation boundary

- Creates private photo drafts from pedestrian-navigation GPS context.
- Creates one-time upload intents and stores source files privately.
- Lists only already-published nearby photos through a PostGIS RPC.
- Publishing is deliberately disabled until a media processor creates EXIF-stripped display and thumbnail assets.
- Panorama 360 review and public publication are not enabled in this first backend increment.
- This service is not yet deployed and the PWA is not yet connected to it.

Before deploying, configure HTTPS, secrets, request limits and backups. Do not expose the Supabase service-role key to the browser.
