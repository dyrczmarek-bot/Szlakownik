import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('private operator gallery inline script is valid after HTML template rendering', async () => {
  const source = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  const marker = 'const OPERATOR_GALLERY_HTML = `';
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'operator gallery HTML template must exist');

  const contentStart = start + marker.length;
  const end = source.indexOf('`;\n\nasync function inspectStoredVariant', contentStart);
  assert.notEqual(end, -1, 'operator gallery HTML template must have a closing delimiter');

  const templateSource = source.slice(contentStart, end);
  assert.equal(templateSource.includes('${'), false, 'gallery template must not interpolate runtime values');

  // Render the same template literal used by the server, so escaped characters
  // are interpreted exactly as they are in the HTTP response.
  const html = new vm.Script('`' + templateSource + '`', {
    filename: 'operator-gallery-template.vm'
  }).runInNewContext();

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch, 'gallery page must contain its inline script');
  assert.ok(html.includes('Sprawdź kopie WebP'), 'gallery must expose the derivative verification control');
  assert.ok(scriptMatch[1].includes('/private-preview'), 'gallery verification must call the private derivative check');
  assert.ok(scriptMatch[1].includes('exif_absent'), 'gallery must report metadata-removal checks');
  assert.ok(scriptMatch[1].includes('Utwórz brakujące kopie WebP'), 'gallery must expose safe processing recovery for source-only drafts');
  assert.ok(scriptMatch[1].includes("photo.source_ready && !photo.display_ready && !photo.thumbnail_ready"), 'reprocessing control must only appear when a source exists and no derivatives exist');
  assert.ok(scriptMatch[1].includes("'/v1/photos/'+encodeURIComponent(photo.id)+'/reprocess'"), 'gallery must call the private reprocessing endpoint');

  const reprocessRoute = source.indexOf('const reprocessMatch = path.match(');
  assert.notEqual(reprocessRoute, -1, 'server must register the operator reprocessing endpoint');
  const reprocessSection = source.slice(reprocessRoute, source.indexOf('const sourceMetadataMatch', reprocessRoute));
  assert.ok(reprocessSection.includes("photo.owner_user_id !== requestIdentity.userId"), 'reprocessing must be restricted to the authenticated photo owner');
  assert.ok(reprocessSection.includes("photo.publication_status !== 'draft'"), 'reprocessing must be restricted to private drafts');
  assert.ok(reprocessSection.includes("photo.photo_type !== 'ordinary'"), 'reprocessing must reject panoramas');
  assert.ok(reprocessSection.includes('Automatic retry is blocked'), 'reprocessing must block partial derivative sets');

  // Parsing the rendered JavaScript catches escape sequences that accidentally
  // turn into literal line breaks inside quoted strings.
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1], {
    filename: 'operator-gallery-inline.js'
  }));
});
