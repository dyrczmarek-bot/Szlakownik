const PEDESTRIAN_ROUTE_TYPES = new Set(['hiking', 'foot', 'walking']);

function asId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = String(value);
  return /^\d+$/.test(id) ? id : null;
}

function safeTag(tags, key) {
  const value = tags?.[key];
  return value === null || value === undefined ? '' : String(value);
}

function isValidCoordinate(coordinate) {
  return Number.isFinite(coordinate[0]) &&
    Number.isFinite(coordinate[1]) &&
    Math.abs(coordinate[0]) <= 180 &&
    Math.abs(coordinate[1]) <= 90;
}

/**
 * Converts a bounded Overpass response into route features and shared-node
 * switch points. A switch point is emitted only when the exact same OSM node
 * ID belongs to at least two distinct pedestrian route relations.
 *
 * The function is deliberately pure: it does not persist or cache OSM data.
 */
export function buildOsmTrailNetwork(elements, acquiredAt = new Date().toISOString()) {
  if (!Array.isArray(elements)) {
    throw new TypeError('Overpass elements must be an array.');
  }

  const waysById = new Map();
  for (const element of elements) {
    if (element?.type !== 'way') continue;
    const wayId = asId(element.id);
    if (!wayId || !Array.isArray(element.geometry)) continue;
    waysById.set(wayId, element);
  }

  const relations = elements.filter(element =>
    element?.type === 'relation' &&
    element.tags?.type === 'route' &&
    PEDESTRIAN_ROUTE_TYPES.has(String(element.tags?.route || '').toLowerCase())
  );

  const features = [];
  const nodeUses = new Map();
  const graphNodes = new Map();
  let relationsWithoutGeometry = 0;
  let memberWaysWithoutNodeRefs = 0;

  for (const relation of relations) {
    const relationId = asId(relation.id);
    if (!relationId) continue;

    const tags = relation.tags || {};
    const route = {
      osmId: relationId,
      name: safeTag(tags, 'name') || safeTag(tags, 'ref') || 'Relacja OSM ' + relationId,
      ref: safeTag(tags, 'ref'),
      route: safeTag(tags, 'route'),
      network: safeTag(tags, 'network'),
      operator: safeTag(tags, 'operator'),
      colour: safeTag(tags, 'colour'),
      osmcSymbol: safeTag(tags, 'osmc:symbol'),
      symbol: safeTag(tags, 'symbol')
    };

    const coordinates = [];
    const memberWays = [];

    for (let memberIndex = 0; memberIndex < (relation.members || []).length; memberIndex += 1) {
      const member = relation.members[memberIndex];
      if (member?.type !== 'way') continue;
      const wayId = asId(member.ref);
      if (!wayId) continue;
      const way = waysById.get(wayId);
      if (!way || !Array.isArray(way.geometry)) continue;

      const hasNodeRefs = Array.isArray(way.nodes) && way.nodes.length === way.geometry.length;
      let points = way.geometry.map((point, index) => {
        const coordinate = [Number(point?.lon), Number(point?.lat)];
        return {
          coordinate,
          valid: isValidCoordinate(coordinate),
          nodeId: hasNodeRefs ? asId(way.nodes[index]) : null
        };
      });

      if (member.role === 'backward' || member.role === 'reverse') {
        points = points.reverse();
      }
      if (points.length < 2) continue;

      // Preserve breaks. Filtering bad coordinates would incorrectly connect
      // the valid node before a gap to the valid node after that gap.
      let currentSegment = [];
      for (const point of points) {
        if (point.valid) {
          currentSegment.push(point.coordinate);
        } else {
          if (currentSegment.length >= 2) coordinates.push(currentSegment);
          currentSegment = [];
        }
      }
      if (currentSegment.length >= 2) coordinates.push(currentSegment);
      if (!coordinates.length && points.every(point => !point.valid)) continue;

      const nodeIds = points.map(point => point.valid ? point.nodeId : null);
      if (!hasNodeRefs || nodeIds.some(nodeId => !nodeId)) {
        memberWaysWithoutNodeRefs += 1;
      }

      const segmentKey = relationId + ':' + wayId + ':' + memberIndex;
      memberWays.push({
        id: segmentKey,
        wayId,
        memberIndex,
        role: String(member.role || ''),
        nodeIds
      });

      for (const point of points) {
        if (!point.valid || !point.nodeId) continue;
        if (!graphNodes.has(point.nodeId)) {
          graphNodes.set(point.nodeId, {
            id: point.nodeId,
            lon: point.coordinate[0],
            lat: point.coordinate[1]
          });
        }
        let uses = nodeUses.get(point.nodeId);
        if (!uses) {
          uses = new Map();
          nodeUses.set(point.nodeId, uses);
        }
        let routeUse = uses.get(relationId);
        if (!routeUse) {
          routeUse = {
            ...route,
            wayIds: new Set()
          };
          uses.set(relationId, routeUse);
        }
        routeUse.wayIds.add(wayId);
        if (!routeUse.coordinate) routeUse.coordinate = point.coordinate;
      }
    }

    if (!coordinates.length) {
      relationsWithoutGeometry += 1;
      continue;
    }

    features.push({
      type: 'Feature',
      id: 'relation/' + relationId,
      geometry: { type: 'MultiLineString', coordinates },
      properties: {
        ...route,
        osmType: 'relation',
        description: safeTag(tags, 'description'),
        from: safeTag(tags, 'from'),
        to: safeTag(tags, 'to'),
        distance: safeTag(tags, 'distance'),
        roundtrip: safeTag(tags, 'roundtrip'),
        source: safeTag(tags, 'source'),
        website: safeTag(tags, 'website'),
        timestamp: safeTag(relation, 'timestamp'),
        version: relation.version ?? null,
        memberWayCount: memberWays.length,
        memberWays,
        tags
      }
    });
  }

  const switchPoints = [];
  for (const [nodeId, uses] of nodeUses) {
    if (uses.size < 2) continue;
    const routeUses = [...uses.values()].map(route => ({
      osmId: route.osmId,
      name: route.name,
      ref: route.ref,
      route: route.route,
      network: route.network,
      operator: route.operator,
      colour: route.colour,
      wayIds: [...route.wayIds].sort()
    })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));

    const coordinate = [...uses.values()].find(route => route.coordinate)?.coordinate;
    if (!coordinate) continue;
    switchPoints.push({
      id: 'node/' + nodeId,
      nodeId,
      lon: coordinate[0],
      lat: coordinate[1],
      routeCount: routeUses.length,
      routes: routeUses
    });
  }

  switchPoints.sort((a, b) => Number(a.nodeId) - Number(b.nodeId));
  const nodes = [...graphNodes.values()].sort((a, b) => Number(a.id) - Number(b.id));

  return {
    acquiredAt,
    routeRelationCount: relations.length,
    featureCount: features.length,
    graphNodeCount: nodes.length,
    relationsWithoutGeometry,
    memberWaysWithoutNodeRefs,
    switchPointCount: switchPoints.length,
    features,
    network: { nodes, switchPoints }
  };
}
