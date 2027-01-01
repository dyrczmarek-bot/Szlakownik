function isFiniteCoordinate(lon, lat) {
  return Number.isFinite(lon) && Number.isFinite(lat) &&
    Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
}

function pointInsideBounds(lon, lat, bounds) {
  return lon >= bounds.west && lon <= bounds.east &&
    lat >= bounds.south && lat <= bounds.north;
}

function lineIntersectsBounds(coordinates, bounds) {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return false;
  let previous = null;
  for (const rawPoint of coordinates) {
    if (!Array.isArray(rawPoint) || rawPoint.length < 2) {
      previous = null;
      continue;
    }
    const lon = Number(rawPoint[0]);
    const lat = Number(rawPoint[1]);
    if (!isFiniteCoordinate(lon, lat)) {
      previous = null;
      continue;
    }
    if (pointInsideBounds(lon, lat, bounds)) return true;
    if (previous) {
      const overlaps = Math.max(previous[0], lon) >= bounds.west &&
        Math.min(previous[0], lon) <= bounds.east &&
        Math.max(previous[1], lat) >= bounds.south &&
        Math.min(previous[1], lat) <= bounds.north;
      if (overlaps) return true;
    }
    previous = [lon, lat];
  }
  return false;
}

function featureIntersectsBounds(feature, bounds) {
  const geometry = feature?.geometry;
  if (!geometry || geometry.type !== 'MultiLineString' || !Array.isArray(geometry.coordinates)) {
    return false;
  }
  return geometry.coordinates.some(line => lineIntersectsBounds(line, bounds));
}

export function filterPedestrianTrailSnapshot(snapshot, bounds) {
  if (!snapshot || snapshot.schemaVersion !== 1 ||
      !Array.isArray(snapshot.features) ||
      !Array.isArray(snapshot.network?.nodes) ||
      !Array.isArray(snapshot.network?.switchPoints)) {
    throw new TypeError('Invalid regional pedestrian trail snapshot.');
  }
  if (!bounds || !['west', 'south', 'east', 'north'].every(key => Number.isFinite(bounds[key])) ||
      bounds.west >= bounds.east || bounds.south >= bounds.north) {
    throw new TypeError('Invalid map bounds.');
  }

  const features = snapshot.features.filter(feature => featureIntersectsBounds(feature, bounds));
  const neededNodeIds = new Set();
  for (const feature of features) {
    for (const way of feature.properties?.memberWays || []) {
      for (const nodeId of way.nodeIds || []) {
        if (nodeId !== null && nodeId !== undefined) neededNodeIds.add(String(nodeId));
      }
    }
  }

  const nodes = snapshot.network.nodes.filter(node => neededNodeIds.has(String(node.id)));
  const switchPoints = snapshot.network.switchPoints.filter(point =>
    neededNodeIds.has(String(point.nodeId)) &&
    pointInsideBounds(Number(point.lon), Number(point.lat), bounds)
  );

  const memberWaysWithoutNodeRefs = features.reduce((count, feature) =>
    count + (feature.properties?.memberWays || []).filter(way =>
      !Array.isArray(way.nodeIds) || way.nodeIds.some(nodeId => !nodeId)
    ).length, 0);

  return {
    ...snapshot,
    requestedBounds: bounds,
    routeRelationCount: features.length,
    featureCount: features.length,
    memberWaysWithoutNodeRefs,
    switchPointCount: switchPoints.length,
    features,
    network: { nodes, switchPoints }
  };
}

export const DOLNOSLASKIE_BOUNDS = Object.freeze({
  west: 14.5,
  south: 50.0,
  east: 17.9,
  north: 51.95
});


/**
 * Small pilot window around Świdnica. The source PBF covers the Lower Silesia
 * region, but the committed runtime snapshot is intentionally cropped to this
 * test area to keep the Render free instance within memory limits.
 */
export const SWIDNICA_PILOT_BOUNDS = Object.freeze({
  west: 16.15,
  south: 50.6,
  east: 16.85,
  north: 51.1
});
