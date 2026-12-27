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
  assert.match(worker, /APP_VERSION = '0\.84'/);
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
