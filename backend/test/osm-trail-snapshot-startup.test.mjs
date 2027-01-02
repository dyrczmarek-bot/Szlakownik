import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');

test('trail preview is disabled by default and its optional snapshot cannot block photo API startup', () => {
  assert.match(server, /const TRAILS_PREVIEW_ENABLED = process\.env\.TRAILS_PREVIEW_ENABLED === 'true';/);
  assert.match(server, /import \{ loadPedestrianTrailSnapshot \} from '\.\/osm-trail-snapshot\.mjs'/);
  assert.match(
    server,
    /if \(TRAILS_PREVIEW_ENABLED\) \{\s*try \{\s*regionalPedestrianTrailSnapshot = await loadPedestrianTrailSnapshot\(REGIONAL_TRAIL_SNAPSHOT_FILE\);\s*\} catch \(error\) \{[\s\S]*?regionalPedestrianTrailSnapshot = null;\s*\}\s*\}/
  );
  for (const pathname of [
    '/trails-preview',
    '/trails-preview.mjs',
    '/trails-preview-pathfinder.mjs',
    '/trails-preview-osm-data'
  ]) {
    const escaped = pathname.replaceAll('.', '\\.');
    assert.match(
      server,
      new RegExp("path === '" + escaped + "'[\\s\\S]*?if \\(!TRAILS_PREVIEW_ENABLED\\) return json\\(res, 404")
    );
  }
  assert.match(
    server,
    /Trail data is optional:[\s\S]*?must never[\s\S]*?photo gallery API from starting/
  );
});
