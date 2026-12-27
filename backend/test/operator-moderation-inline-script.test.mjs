import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('private operator moderation inline script is valid after HTML template rendering', async () => {
  const source = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  const tick = String.fromCharCode(96);
  const marker = 'const OPERATOR_MODERATION_HTML = ' + tick;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'operator moderation HTML template must exist');

  const contentStart = start + marker.length;
  const end = source.indexOf(tick + ';\n\nasync function inspectStoredVariant', contentStart);
  assert.notEqual(end, -1, 'operator moderation HTML template must have a closing delimiter');

  const templateSource = source.slice(contentStart, end);
  assert.equal(templateSource.includes('$' + '{'), false, 'moderation template must not interpolate runtime values');

  const html = new vm.Script(tick + templateSource + tick, {
    filename: 'operator-moderation-template.vm'
  }).runInNewContext();

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch, 'moderation page must contain its inline script');
  assert.ok(html.includes('Utwórz zgłoszenie testowe'), 'page must expose the private test report form');
  assert.ok(scriptMatch[1].includes('/operator/reports'), 'page must load the operator-only report queue');
  assert.ok(scriptMatch[1].includes('photo_reports_table'), 'page must require the report table diagnostic');
  assert.ok(scriptMatch[1].includes('Tryb wyłącznie testowy'), 'page must clearly label its test-only scope');
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1], {
    filename: 'operator-moderation-inline.js'
  }));
});
