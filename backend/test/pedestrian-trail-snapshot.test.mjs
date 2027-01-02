import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const snapshotUrl = new URL('../data/pedestrian-trails-swidnica.json.gz', import.meta.url);
const MAX_GZIP_BYTES = 12 * 1024 * 1024;
const MAX_JSON_BYTES = 35 * 1024 * 1024;
const RELATION_TAGS = new Set([
  'type', 'route', 'name', 'ref', 'network', 'colour', 'osmc:symbol',
  'symbol', 'from', 'to', 'distance', 'roundtrip'
]);
const WAY_FIELDS = new Set([
  'id', 'wayId', 'memberIndex', 'role', 'nodeIds', 'accessTag', 'footTag'
]);

test('committed Świdnica pedestrian snapshot is bounded, compressed and privacy-filtered', async () => {
  const compressed = await readFile(snapshotUrl);
  assert.ok(compressed.length > 0, 'snapshot file must not be empty');
  assert.ok(compressed.length <= MAX_GZIP_BYTES,
    'compressed snapshot must remain within the 12 MiB Render limit');

  const json = gunzipSync(compressed);
  assert.ok(json.length > 0, 'decompressed snapshot must not be empty');
  assert.ok(json.length <= MAX_JSON_BYTES,
    'uncompressed snapshot must remain within the 35 MiB memory guard');

  const snapshot = JSON.parse(json.toString('utf8'));
  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.license, 'ODbL 1.0');
  assert.equal(snapshot.attribution, '© OpenStreetMap contributors');
  assert.match(snapshot.sourceUrl, /^https:\/\/data\.bbbike\.org\//);
  assert.match(snapshot.sourceSha256, /^[a-f0-9]{64}$/);
  assert.ok(Number.isFinite(Date.parse(snapshot.sourceLastModified)));
  assert.ok(Number.isFinite(Date.parse(snapshot.generatedAt)));
  assert.deepEqual(snapshot.coverageBounds, {
    west: 16.15, south: 50.6, east: 16.85, north: 51.1
  });

  const bounds = snapshot.coverageBounds;
  const inside = (lon, lat) =>
    Number.isFinite(lon) && Number.isFinite(lat) &&
    lon >= bounds.west && lon <= bounds.east &&
    lat >= bounds.south && lat <= bounds.north;

  assert.ok(Array.isArray(snapshot.features) && snapshot.features.length > 0);
  assert.equal(snapshot.featureCount, snapshot.features.length);
  assert.equal(snapshot.routeRelationCount, snapshot.features.length);
  assert.ok(Array.isArray(snapshot.network?.nodes) && snapshot.network.nodes.length > 0);
  assert.ok(Array.isArray(snapshot.network?.switchPoints));

  // The explicitly reviewed Hodowlana way must remain a visual diagnostic only.
  // This guards the exact, manually verified topological connector in the green route.
  assert.ok(Array.isArray(snapshot.diagnosticConnectors));
  assert.equal(snapshot.diagnosticConnectors.length, 1);
  const [hodowlanaConnector] = snapshot.diagnosticConnectors;
  assert.equal(hodowlanaConnector.relationId, '14245357');
  assert.equal(hodowlanaConnector.connectorWayId, '532491244');
  assert.equal(hodowlanaConnector.fromNodeId, '14440263949');
  assert.equal(hodowlanaConnector.toNodeId, '5167083144');
  assert.ok(Math.abs(hodowlanaConnector.segmentDistanceMeters - 5.35) < 0.02);
  assert.deepEqual(hodowlanaConnector.connectorWayTags, {
    highway: 'track',
    name: 'Hodowlana'
  });
  assert.equal(hodowlanaConnector.accessAssessment.status, 'unconfirmed');
  assert.equal(hodowlanaConnector.accessAssessment.requiresManualReview, true);
  assert.match(hodowlanaConnector.accessAssessment.reason, /Brak jawnych tagów foot\/access/);

  const nodeById = new Map(snapshot.network.nodes.map(node => [String(node.id), node]));
  assert.equal(nodeById.size, snapshot.network.nodes.length);

  for (const node of snapshot.network.nodes) {
    assert.ok(inside(Number(node.lon), Number(node.lat)),
      'every graph node must remain inside the Świdnica pilot window');
  }

  for (const feature of snapshot.features) {
    assert.equal(feature.type, 'Feature');
    assert.equal(feature.geometry?.type, 'MultiLineString');
    assert.ok(['hiking', 'foot', 'walking'].includes(feature.properties?.route));

    const tags = feature.properties?.tags || {};
    for (const key of Object.keys(tags)) {
      assert.ok(RELATION_TAGS.has(key), 'unexpected OSM relation tag: ' + key);
    }
    assert.equal(feature.properties.timestamp, '',
      'source timestamps must not be retained in the runtime snapshot');
    assert.equal(feature.properties.version, null,
      'source versions must not be retained in the runtime snapshot');

    for (const line of feature.geometry.coordinates || []) {
      assert.ok(line.length >= 2);
      for (const coordinate of line) {
        assert.ok(inside(Number(coordinate[0]), Number(coordinate[1])),
          'every rendered route coordinate must remain inside the pilot window');
      }
    }

    for (const way of feature.properties?.memberWays || []) {
      for (const field of Object.keys(way)) {
        assert.ok(WAY_FIELDS.has(field), 'unexpected OSM way field: ' + field);
      }
      assert.ok(Array.isArray(way.nodeIds));
      for (const nodeId of way.nodeIds) {
        if (nodeId === null) continue;
        assert.ok(nodeById.has(String(nodeId)),
          'every retained way node reference must exist in the clipped graph');
      }
    }
  }

  for (const point of snapshot.network.switchPoints) {
    assert.ok(nodeById.has(String(point.nodeId)),
      'every switch point must reference a retained graph node');
    assert.ok(inside(Number(point.lon), Number(point.lat)));
    assert.ok(Array.isArray(point.routes) && point.routes.length >= 2);
  }

  const serialized = json.toString('utf8');
  assert.doesNotMatch(serialized, /personal@example\.test|Jan Kowalski|contact:email|changeset|\\"uid\\"|\\"user\\"/i);
});
