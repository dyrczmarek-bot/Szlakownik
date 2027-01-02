import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildOsmTrailNetwork } from '../src/osm-trail-network.mjs';
import { filterPedestrianTrailSnapshot, SWIDNICA_PILOT_BOUNDS } from '../src/osm-trail-region.mjs';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error('Usage: node build-pedestrian-trails-snapshot.mjs INPUT.json OUTPUT.json.gz');
}

const input = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
if (!Array.isArray(input?.elements)) {
  throw new Error('Input must contain an elements array.');
}

const generatedAt = new Date().toISOString();
const diagnosticConnectorWays = Array.isArray(input.diagnosticConnectorWays)
  ? input.diagnosticConnectorWays
  : [];
const fullNetwork = buildOsmTrailNetwork(input.elements, generatedAt, diagnosticConnectorWays);
if (fullNetwork.featureCount === 0 || fullNetwork.graphNodeCount === 0) {
  throw new Error('The regional source contains no routable pedestrian route geometry.');
}

const fullSnapshot = {
  schemaVersion: 1,
  region: 'Świdnica i okolice — pilotaż lokalny (wycinek Dolnego Śląska)',
  sourceRegion: 'Województwo dolnośląskie',
  source: 'OpenStreetMap via BBBike regional extract',
  sourceUrl: 'https://data.bbbike.org/osm/region/europe/poland/dolnoslaskie/',
  sourceFileUrl: 'https://data.bbbike.org/osm/pbf/region/europe/poland/dolnoslaskie.osm.pbf',
  sourceLastModified: process.env.OSM_SOURCE_LAST_MODIFIED || null,
  sourceSha256: process.env.OSM_SOURCE_SHA256 || null,
  generatedAt,
  coverageBounds: SWIDNICA_PILOT_BOUNDS,
  license: 'ODbL 1.0',
  licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
  attribution: '© OpenStreetMap contributors',
  licenseNotice: 'This regional database is derived from OpenStreetMap data and is distributed under ODbL 1.0. Any redistributed derivative database must retain ODbL 1.0 and OpenStreetMap attribution.',
  routeRelationCount: fullNetwork.routeRelationCount,
  featureCount: fullNetwork.featureCount,
  relationsWithoutGeometry: fullNetwork.relationsWithoutGeometry,
  memberWaysWithoutNodeRefs: fullNetwork.memberWaysWithoutNodeRefs,
  switchPointCount: fullNetwork.switchPointCount,
  features: fullNetwork.features,
  diagnosticConnectors: fullNetwork.diagnosticConnectors,
  network: fullNetwork.network
};

const snapshot = filterPedestrianTrailSnapshot(fullSnapshot, SWIDNICA_PILOT_BOUNDS);
if (snapshot.featureCount === 0 || snapshot.network.nodes.length === 0) {
  throw new Error('No pedestrian route relations overlap the Świdnica pilot window.');
}

const json = Buffer.from(JSON.stringify(snapshot), 'utf8');
const maxJsonBytes = 35 * 1024 * 1024;
if (json.length > maxJsonBytes) {
  throw new Error('Uncompressed Świdnica pedestrian pilot snapshot exceeds 35 MiB; refusing a regional database that may overrun the Render free instance memory.');
}
const compressed = gzipSync(json, { level: 9 });
const maxCompressedBytes = 12 * 1024 * 1024;
if (compressed.length > maxCompressedBytes) {
  throw new Error('Compressed Świdnica pedestrian pilot snapshot exceeds 12 MiB; refusing to commit a large regional database.');
}

await mkdir(dirname(resolve(outputPath)), { recursive: true });
await writeFile(resolve(outputPath), compressed);
console.log(JSON.stringify({
  region: snapshot.region,
  selectedRelationCount: snapshot.featureCount,
  pilotBounds: snapshot.coverageBounds,
  routeRelationCount: snapshot.routeRelationCount,
  featureCount: snapshot.featureCount,
  graphNodeCount: snapshot.network.nodes.length,
  switchPointCount: snapshot.switchPointCount,
  diagnosticConnectorCount: snapshot.diagnosticConnectors.length,
  diagnosticConnectors: snapshot.diagnosticConnectors.map(connector => ({
    relationId: connector.relationId,
    relationName: connector.relationName,
    precedingWayId: connector.precedingWayId,
    followingWayId: connector.followingWayId,
    connectorWayId: connector.connectorWayId,
    fromNodeId: connector.fromNodeId,
    toNodeId: connector.toNodeId,
    segmentDistanceMeters: connector.segmentDistanceMeters
  })),
  jsonBytes: json.length,
  gzipBytes: compressed.length,
  generatedAt,
  sourceLastModified: snapshot.sourceLastModified,
  license: snapshot.license
}, null, 2));
