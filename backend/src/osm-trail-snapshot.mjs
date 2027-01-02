import { readFile, stat } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { assessOsmPedestrianConnectorAccess } from './osm-trail-connector-access.mjs';

export const MAX_PEDESTRIAN_SNAPSHOT_GZIP_BYTES = 12 * 1024 * 1024;
export const MAX_PEDESTRIAN_SNAPSHOT_JSON_BYTES = 35 * 1024 * 1024;

function validBounds(bounds) {
  return bounds && ['west', 'south', 'east', 'north'].every(key =>
    Number.isFinite(bounds[key])
  ) && bounds.west < bounds.east && bounds.south < bounds.north;
}

function validateSnapshot(snapshot) {
  if (!snapshot || snapshot.schemaVersion !== 1 ||
      snapshot.license !== 'ODbL 1.0' ||
      snapshot.attribution !== '© OpenStreetMap contributors' ||
      !Array.isArray(snapshot.features) ||
      !Array.isArray(snapshot.network?.nodes) ||
      !Array.isArray(snapshot.network?.switchPoints) ||
      !validBounds(snapshot.coverageBounds) ||
      typeof snapshot.sourceUrl !== 'string' ||
      typeof snapshot.sourceFileUrl !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(String(snapshot.sourceSha256 || ''))) {
    throw new Error('Regional pedestrian OSM snapshot has an unsupported schema or missing provenance metadata.');
  }
  if (snapshot.diagnosticConnectors !== undefined && !Array.isArray(snapshot.diagnosticConnectors)) {
    throw new Error('Regional pedestrian OSM snapshot has an invalid diagnostic connector collection.');
  }
  // Backward compatibility: older local snapshots remain readable and simply
  // expose no optional connector diagnostics.
  if (!Array.isArray(snapshot.diagnosticConnectors)) snapshot.diagnosticConnectors = [];
  // Re-assess connector tags at load time so existing snapshots gain the latest
  // conservative status model without requiring a data refresh or graph change.
  snapshot.diagnosticConnectors = snapshot.diagnosticConnectors.map(connector => ({
    ...connector,
    accessAssessment: assessOsmPedestrianConnectorAccess(connector?.connectorWayTags || {})
  }));
  return snapshot;
}

/**
 * Loads the optional local hiking-trail snapshot with hard compressed and
 * decompressed size limits. Errors are deliberately thrown to the caller so
 * the HTTP server can disable only the trail preview and keep other APIs alive.
 */
export async function loadPedestrianTrailSnapshot(fileUrl, options = {}) {
  const maxCompressedBytes = options.maxCompressedBytes ?? MAX_PEDESTRIAN_SNAPSHOT_GZIP_BYTES;
  const maxUncompressedBytes = options.maxUncompressedBytes ?? MAX_PEDESTRIAN_SNAPSHOT_JSON_BYTES;
  if (!Number.isSafeInteger(maxCompressedBytes) || maxCompressedBytes <= 0 ||
      !Number.isSafeInteger(maxUncompressedBytes) || maxUncompressedBytes <= 0) {
    throw new TypeError('Snapshot size limits must be positive safe integers.');
  }

  const metadata = await stat(fileUrl);
  if (!metadata.isFile()) {
    throw new Error('Regional pedestrian OSM snapshot path is not a regular file.');
  }
  if (metadata.size > maxCompressedBytes) {
    throw new Error('Compressed regional pedestrian OSM snapshot exceeds the configured size limit.');
  }

  const compressed = await readFile(fileUrl);
  if (compressed.length > maxCompressedBytes) {
    throw new Error('Compressed regional pedestrian OSM snapshot exceeds the configured size limit.');
  }

  let uncompressed;
  try {
    uncompressed = gunzipSync(compressed, { maxOutputLength: maxUncompressedBytes });
  } catch (error) {
    throw new Error('Regional pedestrian OSM snapshot could not be safely decompressed.', { cause: error });
  }
  if (uncompressed.length > maxUncompressedBytes) {
    throw new Error('Uncompressed regional pedestrian OSM snapshot exceeds the configured size limit.');
  }

  let snapshot;
  try {
    snapshot = JSON.parse(uncompressed.toString('utf8'));
  } catch (error) {
    throw new Error('Regional pedestrian OSM snapshot does not contain valid JSON.', { cause: error });
  }
  return validateSnapshot(snapshot);
}
