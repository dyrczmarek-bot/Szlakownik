import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');

test('unavailable optional trail snapshot is isolated from the existing server startup', () => {
  assert.match(server, /import \{ loadPedestrianTrailSnapshot \} from '\.\/osm-trail-snapshot\.mjs'/);
  assert.match(
    server,
    /try \{\s*regionalPedestrianTrailSnapshot = await loadPedestrianTrailSnapshot\(REGIONAL_TRAIL_SNAPSHOT_FILE\);\s*\} catch \(error\) \{[\s\S]*?regionalPedestrianTrailSnapshot = null;\s*\}/
  );
  assert.match(
    server,
    /path === '\/trails-preview-osm-data'[\s\S]*?if \(!regionalPedestrianTrailSnapshot\)[\s\S]*?return json\(res, 503/
  );
  assert.match(
    server,
    /Trail data is optional:[\s\S]*?must never[\s\S]*?photo gallery API from starting/
  );
});
