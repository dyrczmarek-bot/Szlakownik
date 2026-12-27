import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('CORS permits PATCH requests for private photo caption updates', async () => {
  const source = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  const expected = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
  assert.equal(source.split(expected).length - 1, 2,
    'both normal CORS headers and OPTIONS preflight must permit PATCH');
  assert.match(source, /req\.method === 'PATCH' && captionMatch/,
    'the private caption endpoint must remain implemented');
});
