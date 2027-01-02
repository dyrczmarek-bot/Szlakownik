import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { loadPedestrianTrailSnapshot } from '../src/osm-trail-snapshot.mjs';

function validSnapshot() {
  return {
    schemaVersion: 1,
    license: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    sourceUrl: 'https://data.bbbike.org/osm/region/europe/poland/dolnoslaskie/',
    sourceFileUrl: 'https://data.bbbike.org/osm/pbf/region/europe/poland/dolnoslaskie.osm.pbf',
    sourceSha256: 'a'.repeat(64),
    coverageBounds: { west: 16.15, south: 50.6, east: 16.85, north: 51.1 },
    features: [],
    diagnosticConnectors: [],
    network: { nodes: [], switchPoints: [] }
  };
}

async function withTemporaryFile(bytes, callback) {
  const directory = await mkdtemp(join(tmpdir(), 'szlakownik-osm-snapshot-'));
  const path = join(directory, 'snapshot.json.gz');
  try {
    await writeFile(path, bytes);
    return await callback(path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('loads a valid ODbL snapshot within compressed and uncompressed limits', async () => {
  const expected = validSnapshot();
  await withTemporaryFile(gzipSync(Buffer.from(JSON.stringify(expected))), async path => {
    const actual = await loadPedestrianTrailSnapshot(path);
    assert.deepEqual(actual, expected);
  });
});

test('rejects compressed snapshot larger than the configured startup limit', async () => {
  await withTemporaryFile(gzipSync(Buffer.from(JSON.stringify(validSnapshot()))), async path => {
    await assert.rejects(
      loadPedestrianTrailSnapshot(path, { maxCompressedBytes: 10 }),
      /Compressed regional pedestrian OSM snapshot exceeds/
    );
  });
});

test('rejects decompression that exceeds the configured startup limit', async () => {
  const payload = { ...validSnapshot(), padding: 'x'.repeat(100_000) };
  await withTemporaryFile(gzipSync(Buffer.from(JSON.stringify(payload))), async path => {
    await assert.rejects(
      loadPedestrianTrailSnapshot(path, { maxUncompressedBytes: 1024 }),
      /could not be safely decompressed/
    );
  });
});

test('rejects invalid gzip, invalid JSON and unsupported snapshot schema', async () => {
  await withTemporaryFile(Buffer.from('not gzip'), async path => {
    await assert.rejects(loadPedestrianTrailSnapshot(path), /could not be safely decompressed/);
  });
  await withTemporaryFile(gzipSync(Buffer.from('{bad json')), async path => {
    await assert.rejects(loadPedestrianTrailSnapshot(path), /does not contain valid JSON/);
  });
  const invalid = { ...validSnapshot(), license: 'unknown' };
  await withTemporaryFile(gzipSync(Buffer.from(JSON.stringify(invalid))), async path => {
    await assert.rejects(loadPedestrianTrailSnapshot(path), /unsupported schema or missing provenance/);
  });
});

test('reports a missing optional snapshot as an error the server can safely handle', async () => {
  await assert.rejects(
    loadPedestrianTrailSnapshot(join(tmpdir(), 'szlakownik-file-that-does-not-exist.json.gz')),
    error => error?.code === 'ENOENT'
  );
});
