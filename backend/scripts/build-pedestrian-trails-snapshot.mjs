import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildOsmTrailNetwork } from '../src/osm-trail-network.mjs';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error('Usage: node build-pedestrian-trails-snapshot.mjs INPUT.json OUTPUT.json.gz');
}

const input = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
if (!Array.isArray(input?.elements)) {
  throw new Error('Input must contain an elements array.');
}

const generatedAt = new Date().toISOString();
const network = buildOsmTrailNetwork(input.elements, generatedAt);
if (network.featureCount === 0 || network.graphNodeCount === 0) {
  throw new Error('The regional snapshot contains no routable pedestrian route geometry.');
}

const snapshot = {
  schemaVersion: 1,
  region: 'Województwo dolnośląskie',
  source: 'OpenStreetMap via BBBike regional extract',
  sourceUrl: 'https://data.bbbike.org/osm/region/europe/poland/dolnoslaskie/',
  sourceFileUrl: 'https://data.bbbike.org/osm/pbf/region/europe/poland/dolnoslaskie.osm.pbf',
  sourceLastModified: process.env.OSM_SOURCE_LAST_MODIFIED || null,
  sourceSha256: process.env.OSM_SOURCE_SHA256 || null,
  generatedAt,
  license: 'ODbL 1.0',
  licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
  attribution: '© OpenStreetMap contributors',
  licenseNotice: 'This regional database is derived from OpenStreetMap data and is distributed under ODbL 1.0. Any redistributed derivative database must retain ODbL 1.0 and OpenStreetMap attribution.',
  routeRelationCount: network.routeRelationCount,
  featureCount: network.featureCount,
  relationsWithoutGeometry: network.relationsWithoutGeometry,
  memberWaysWithoutNodeRefs: network.memberWaysWithoutNodeRefs,
  switchPointCount: network.switchPointCount,
  features: network.features,
  network: network.network
};

const json = Buffer.from(JSON.stringify(snapshot), 'utf8');
const maxJsonBytes = 60 * 1024 * 1024;
if (json.length > maxJsonBytes) {
  throw new Error('Uncompressed pedestrian snapshot exceeds 60 MiB; refusing a regional database that may overrun the Render free instance memory.');
}
const compressed = gzipSync(json, { level: 9 });
const maxCompressedBytes = 20 * 1024 * 1024;
if (compressed.length > maxCompressedBytes) {
  throw new Error('Compressed pedestrian snapshot exceeds 20 MiB; refusing to commit a large regional database.');
}

await mkdir(dirname(resolve(outputPath)), { recursive: true });
await writeFile(resolve(outputPath), compressed);
console.log(JSON.stringify({
  region: snapshot.region,
  routeRelationCount: snapshot.routeRelationCount,
  featureCount: snapshot.featureCount,
  graphNodeCount: snapshot.network.nodes.length,
  switchPointCount: snapshot.switchPointCount,
  jsonBytes: json.length,
  gzipBytes: compressed.length,
  generatedAt,
  sourceLastModified: snapshot.sourceLastModified,
  license: snapshot.license
}, null, 2));
