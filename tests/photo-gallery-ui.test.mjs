import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('PWA exposes the private server gallery in the existing trail photo dialog', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="openPrivatePhotoGallery"/);
  assert.match(html, /function openTrailPhotoLibrary\(\)/);
  assert.match(html, /setTrailPhotoLibraryMode\(true\)/);
  assert.match(html, /\$\('trailPhotoChooseStandard'\)\.hidden=trailPhotoLibraryOnly/);
  assert.match(html, /\$\('trailPhotoChoose360'\)\.hidden=trailPhotoLibraryOnly/);
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(worker, /APP_VERSION = '0.88'/);
  assert.match(html, /id="trailPhotoShowServerDrafts"[^>]*disabled/);
  assert.match(html, /id="trailPhotoStepServerDrafts"/);
  assert.match(html, /id="trailPhotoServerDraftList"/);
  assert.match(html, /id="trailPhotoRefreshServerDrafts"/);
  assert.match(html, /listPrivateDrafts\(\)/);
  assert.match(html, /getPrivatePreviewBlob\(photo\.id,role\)/);
  assert.match(html, /prywatne zdjęcia zapisane na serwerze/);
});

test('server gallery previews use in-memory WebP Blob URLs and are cleared', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const start = html.indexOf('function createTrailPhotoServerPreviewControl');
  const end = html.indexOf('function openTrailPhotoDialog', start);
  assert.notEqual(start, -1);
  assert.ok(end > start);
  const galleryCode = html.slice(start, end);
  assert.match(galleryCode, /URL\.createObjectURL\(blob\)/);
  assert.match(galleryCode, /photoGalleryServerPreviewUrls\.add\(state\.url\)/);
  assert.match(html, /function clearTrailPhotoServerPreviewUrls\(\)/);
  assert.match(html, /URL\.revokeObjectURL\(url\)/);
  assert.match(html, /pagehide[\s\S]{0,100}clearTrailPhotoServerPreviewUrls\(\)/);
});

test('in-app server draft summaries do not render exact coordinates or storage keys', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const start = html.indexOf('async function renderTrailPhotoServerDrafts');
  const end = html.indexOf('function openTrailPhotoDialog', start);
  assert.notEqual(start, -1);
  assert.ok(end > start);
  const renderer = html.slice(start, end);
  assert.match(renderer, /gps_accuracy_m/);
  assert.doesNotMatch(renderer, /photo\.latitude|photo\.longitude|storage_key|source_key/);
  assert.match(renderer, /photo\.source_ready/);
});


test('PWA inline JavaScript parses after the gallery integration', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  let cursor = 0;
  let count = 0;
  while (true) {
    const start = html.indexOf('<script', cursor);
    if (start < 0) break;
    const openEnd = html.indexOf('>', start);
    const close = html.indexOf('</script>', openEnd + 1);
    assert.ok(openEnd > start && close > openEnd, 'script element must be closed');
    const source = html.slice(openEnd + 1, close);
    if (source.trim()) {
      assert.doesNotThrow(() => new Function(source), 'inline script must be valid JavaScript');
      count += 1;
    }
    cursor = close + 9;
  }
  assert.ok(count > 0, 'PWA must contain inline JavaScript');
});


test('server draft deletion requires confirmation and leaves local drafts separate', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /Usuń prywatny szkic z serwera/);
  assert.match(html, /window\.confirm\('Usunąć to prywatne zdjęcie z serwera/);
  assert.match(html, /activeClient\.deleteOwnPhoto\(photo\.id\)/);
  assert.match(html, /Lokalna kopia na telefonie/);
  assert.match(html, /photo\.publication_status==='draft'/);
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(worker, /APP_VERSION = '0.88'/);
});


test('local and server private drafts expose separate in-place caption editors', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /Edytuj opis/);
  assert.match(html, /data-trail-photo-caption-form/);
  assert.match(html, /item\.description=caption/);
  assert.match(html, /saveTrailPhotoDraft\(item\)/);
  assert.match(html, /activeClient\.updateOwnPhotoCaption\(photo\.id,editTextarea\.value\)/);
  assert.match(html, /Opis zdjęcia został zmieniony/);
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(worker, /APP_VERSION = '0.88'/);
});

 
test('local private drafts can be uploaded directly to the private server and remain on the device', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /data-trail-photo-upload/);
  assert.match(html, /async function uploadTrailPhotoLocalDraft\(item\)/);
  assert.match(html, /item\.blob/);
  assert.match(html, /photoGalleryClient\.createDraft\(/);
  assert.match(html, /photoGalleryClient\.createUploadIntent\(/);
  assert.match(html, /photoGalleryClient\.uploadAsset\(intent,file\)/);
  assert.match(html, /photoGalleryClient\.completeUpload\(photoId,uploadState\.assetId\)/);
  assert.match(html, /uploadState\.completed=true/);
  assert.match(html, /Kopia lokalna pozostaje na tym telefonie/);
  assert.match(html, /Połącz serwer, aby wysłać/);
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(worker, /APP_VERSION = '0.88'/);
});

test('panorama 360 prototype uses local capture UI and keeps server upload disabled', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="trailPhotoChoose360" class="trail-photo-choice" type="button" aria-describedby=/);
  assert.match(html, /id="trailPhotoStepPanorama360"/);
  assert.match(html, /id="panorama360Video"[^>]*playsinline/);
  assert.match(html, /services\/panorama-capture-ui\.mjs/);
  assert.match(html, /__szlakownikGetPanoramaCaptureContext/);
  assert.match(html, /id="panorama360Save"/);
  assert.match(html, /Nie wysyła ich do Supabase ani Render/);
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(worker, /APP_VERSION = '0\.88'/);
  assert.match(worker, /panorama-capture\.mjs/);
  assert.match(worker, /panorama-capture-ui\.mjs/);
});

test('panorama capture saves every frame locally and exposes per-frame retake without uploading', async () => {
  const source = await readFile(new URL('../services/panorama-capture-ui.mjs', import.meta.url), 'utf8');
  assert.match(source, /saveLocalPanoramaFrame\(session\.id, index, captured\.blob/);
  assert.match(source, /retry\.textContent = record \? 'Powtórz ujęcie'/);
  assert.match(source, /updateLocalPanoramaSession\(session\.id, \{ status: 'local_saved'/);
  assert.doesNotMatch(source, /photoGalleryClient|uploadAsset|completeUpload|publishPhoto/);
});
